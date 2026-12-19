import type { SignalData } from '@derslink/protocol';
import { Emitter } from '../util/emitter';
import type { Logger } from '../util/logger';
import { preferCodecs } from './codecs';
import { computeSafetyCode } from './safetyCode';
import { DEFAULT_OPUS_TUNING, tuneOpus } from './sdp';
import { PROFILES, applySenderProfile, toEncoding, type SenderProfile } from './senderProfiles';
import type { BinaryChannelLike } from '../channels/FileTransfer';
import type { ChannelLike } from '../channels/PeerMessenger';

export type TrackSlot = 'mic' | 'camera' | 'screen' | 'screenAudio';
export type PeerState = 'connecting' | 'connected' | 'reconnecting' | 'failed' | 'closed';

export interface PeerSessionEvents {
  state: PeerState;
  remoteTrack: { track: MediaStreamTrack; streams: readonly MediaStream[]; source?: TrackSlot };
  controlOpen: undefined;
  controlClose: undefined;
  controlMessage: string;
  fileData: ArrayBuffer;
  safetyCode: string;
}

export interface PeerSessionOptions {
  peerId: string;
  /** Perfect negotiation role: the polite peer yields on offer collisions. */
  polite: boolean;
  rtcConfig: RTCConfiguration;
  sendSignal: (data: SignalData) => void;
  log: Logger;
  streams?: { camera: MediaStream; screen: MediaStream };
}

export interface SlotSpec {
  track: MediaStreamTrack | null;
  stream: MediaStream;
  profile: SenderProfile;
  codecs?: readonly string[];
}

export interface PeerTransport extends Emitter<PeerSessionEvents> {
  readonly peerId: string;
  readonly control: ChannelLike;
  readonly files: BinaryChannelLike;
  setSlot(slot: TrackSlot, spec: SlotSpec): Promise<void>;
  updateProfile(slot: TrackSlot, profile: SenderProfile): Promise<void>;
  handleSignal(data: SignalData): Promise<void>;
  nudge(): void;
  getStats(): Promise<RTCStatsReport | null>;
  close(): void;
}

const DISCONNECTED_RESTART_MS = { impolite: 2_500, polite: 6_000 };
const RETRY_RESTART_MS = 8_000;

/**
 * One RTCPeerConnection to the other participant, implementing the W3C
 * "perfect negotiation" pattern: either side may (re)negotiate at any time
 * (tracks, screen share, ICE restarts) without glare.
 *
 * Transport security: DTLS-SRTP end-to-end between the two browsers. A TURN
 * relay only forwards encrypted packets and cannot decrypt them.
 */
export class PeerSession extends Emitter<PeerSessionEvents> {
  readonly pc: RTCPeerConnection;
  readonly control: RTCDataChannel;
  readonly files: RTCDataChannel;
  readonly peerId: string;
  state: PeerState = 'connecting';
  safetyCode: string | null = null;

  private makingOffer = false;
  private ignoreOffer = false;
  private settingRemoteAnswerPending = false;
  private signalChain: Promise<void> = Promise.resolve();
  private readonly transceivers = new Map<TrackSlot, RTCRtpTransceiver>();
  private readonly configuredCodecs = new Set<TrackSlot>();
  private readonly streamIds = new Map<TrackSlot, string>();
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;

  constructor(private readonly opts: PeerSessionOptions) {
    super();
    this.peerId = opts.peerId;
    this.pc = new RTCPeerConnection({
      ...opts.rtcConfig,
      bundlePolicy: 'max-bundle',
      rtcpMuxPolicy: 'require',
    });

    // Negotiated channels: both sides declare the same ids, no "who creates it" race.
    this.control = this.pc.createDataChannel('control', { negotiated: true, id: 0, ordered: true });
    this.files = this.pc.createDataChannel('files', { negotiated: true, id: 1, ordered: true });
    this.files.binaryType = 'arraybuffer';
    this.files.bufferedAmountLowThreshold = 256 * 1024;

    // Both peers reserve identical bidirectional slots. Two sendonly offers can
    // otherwise negotiate inactive audio or leave tracks on rolled-back m-lines.
    for (const [slot, kind, profile] of [
      ['mic', 'audio', PROFILES.micVoice],
      ['camera', 'video', PROFILES.camera],
      ['screen', 'video', PROFILES.screenDetail],
      ['screenAudio', 'audio', PROFILES.screenAudio],
    ] as const) {
      const stream =
        slot === 'screen' || slot === 'screenAudio' ? opts.streams?.screen : opts.streams?.camera;
      this.transceivers.set(
        slot,
        this.pc.addTransceiver(kind, {
          direction: 'sendrecv',
          streams: stream ? [stream] : [],
          sendEncodings: [toEncoding(profile)],
        }),
      );
      if (stream) this.streamIds.set(slot, stream.id);
    }

    this.wire();
  }

  /* ---------------------------------------------------------------- */
  /* Media                                                              */
  /* ---------------------------------------------------------------- */

  /**
   * Fill the bidirectional slots reserved before the first offer. Replacements
   * preserve the receiver's identity, including microphone recovery and screen sharing.
   */
  async setSlot(slot: TrackSlot, spec: SlotSpec): Promise<void> {
    if (this.closed) return;
    const existing = this.transceivers.get(slot);
    if (existing) {
      if (spec.track && this.streamIds.get(slot) !== spec.stream.id) {
        existing.sender.setStreams(spec.stream);
        this.streamIds.set(slot, spec.stream.id);
      }
      if (spec.codecs && !this.configuredCodecs.has(slot) && spec.track) {
        preferCodecs(existing, spec.track.kind === 'audio' ? 'audio' : 'video', spec.codecs);
        this.configuredCodecs.add(slot);
      }
      if (existing.sender.track !== spec.track) await existing.sender.replaceTrack(spec.track);
      if (spec.track) await applySenderProfile(existing.sender, spec.profile);
      return;
    }
    throw new Error(`Unknown media slot: ${slot}`);
  }

  async updateProfile(slot: TrackSlot, profile: SenderProfile): Promise<void> {
    const t = this.transceivers.get(slot);
    if (t?.sender.track) await applySenderProfile(t.sender, profile);
  }

  /* ---------------------------------------------------------------- */
  /* Signaling (perfect negotiation)                                    */
  /* ---------------------------------------------------------------- */

  handleSignal(data: SignalData): Promise<void> {
    // Serialize: interleaved setRemoteDescription/addIceCandidate calls are a classic source of bugs.
    this.signalChain = this.signalChain
      .then(() => this.processSignal(data))
      .catch((err) => {
        this.opts.log.warn('signal processing failed', err);
      });
    return this.signalChain;
  }

  private async processSignal(data: SignalData): Promise<void> {
    if (this.closed) return;
    const pc = this.pc;
    if (data.kind === 'candidate') {
      if (!data.candidate) return;
      try {
        await pc.addIceCandidate(data.candidate);
      } catch (err) {
        if (!this.ignoreOffer) throw err;
      }
      return;
    }

    const description: RTCSessionDescriptionInit = {
      type: data.description.type,
      sdp: tuneOpus(data.description.sdp, { ...DEFAULT_OPUS_TUNING, stereoMids: this.stereoMids() }),
    };
    const readyForOffer =
      !this.makingOffer && (pc.signalingState === 'stable' || this.settingRemoteAnswerPending);
    const offerCollision = description.type === 'offer' && !readyForOffer;
    this.ignoreOffer = !this.opts.polite && offerCollision;
    if (this.ignoreOffer) {
      this.opts.log.debug('ignoring colliding offer (impolite)');
      return;
    }
    this.settingRemoteAnswerPending = description.type === 'answer';
    await pc.setRemoteDescription(description);
    this.settingRemoteAnswerPending = false;
    if (description.type === 'offer') {
      await pc.setLocalDescription();
      this.sendDescription();
    }
    void this.refreshSafetyCode();
  }

  /** Mids of our outgoing screen-audio m-sections (encoded in stereo). */
  private stereoMids(): Set<string> {
    const mid = this.transceivers.get('screenAudio')?.mid;
    return new Set(mid ? [mid] : []);
  }

  private sendDescription(): void {
    const local = this.pc.localDescription;
    if (!local?.sdp) return;
    this.opts.sendSignal({
      kind: 'description',
      description: { type: local.type as 'offer' | 'answer' | 'pranswer' | 'rollback', sdp: local.sdp },
    });
  }

  /* ---------------------------------------------------------------- */
  /* Connectivity                                                       */
  /* ---------------------------------------------------------------- */

  restartIce(): void {
    if (this.closed) return;
    this.opts.log.info('ICE restart');
    this.pc.restartIce();
  }

  /** Called after signaling reconnects: repair a broken transport right away. */
  nudge(): void {
    const s = this.pc.connectionState;
    if (s === 'failed' || s === 'disconnected') this.restartIce();
  }

  async getStats(): Promise<RTCStatsReport | null> {
    if (this.closed) return null;
    return this.pc.getStats();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.clearRestart();
    try {
      this.control.close();
      this.files.close();
      this.pc.close();
    } finally {
      this.setState('closed');
      this.removeAllListeners();
    }
  }

  /* ---------------------------------------------------------------- */
  /* Internals                                                          */
  /* ---------------------------------------------------------------- */

  private wire(): void {
    const pc = this.pc;

    pc.onnegotiationneeded = async () => {
      // The teacher starts the first negotiation; the student answers with its
      // reserved sendrecv slots and can initiate subsequent renegotiations.
      if (this.opts.polite && !pc.remoteDescription) return;
      try {
        this.makingOffer = true;
        await pc.setLocalDescription();
        this.sendDescription();
      } catch (err) {
        this.opts.log.warn('negotiation failed', err);
      } finally {
        this.makingOffer = false;
      }
    };

    pc.onicecandidate = ({ candidate }) => {
      if (!candidate) return;
      const c = candidate.toJSON();
      this.opts.sendSignal({
        kind: 'candidate',
        candidate: {
          candidate: c.candidate ?? '',
          sdpMid: c.sdpMid ?? null,
          sdpMLineIndex: c.sdpMLineIndex ?? null,
          usernameFragment: c.usernameFragment ?? null,
        },
      });
    };

    pc.ontrack = (event) => this.emit('remoteTrack', { track: event.track, streams: event.streams });

    pc.onconnectionstatechange = () => {
      switch (pc.connectionState) {
        case 'connected':
          this.clearRestart();
          this.setState('connected');
          void this.refreshSafetyCode();
          break;
        case 'disconnected':
          this.setState('reconnecting');
          this.scheduleRestart(
            this.opts.polite ? DISCONNECTED_RESTART_MS.polite : DISCONNECTED_RESTART_MS.impolite,
          );
          break;
        case 'failed':
          this.setState('reconnecting');
          this.restartIce();
          this.scheduleRestart(RETRY_RESTART_MS);
          break;
        case 'closed':
          this.setState('closed');
          break;
        default:
          break;
      }
    };

    this.control.onopen = () => this.emit('controlOpen', undefined);
    this.control.onclose = () => this.emit('controlClose', undefined);
    this.control.onmessage = (e) => {
      if (typeof e.data === 'string') this.emit('controlMessage', e.data);
    };
    this.files.onmessage = (e) => {
      if (e.data instanceof ArrayBuffer) this.emit('fileData', e.data);
    };
  }

  private scheduleRestart(ms: number): void {
    this.clearRestart();
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (this.closed || this.pc.connectionState === 'connected') return;
      this.restartIce();
      this.scheduleRestart(RETRY_RESTART_MS);
    }, ms);
  }

  private clearRestart(): void {
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
  }

  private async refreshSafetyCode(): Promise<void> {
    const local = this.pc.localDescription?.sdp;
    const remote = this.pc.remoteDescription?.sdp;
    if (!local || !remote) return;
    const code = await computeSafetyCode(local, remote);
    if (code && code !== this.safetyCode) {
      this.safetyCode = code;
      this.emit('safetyCode', code);
    }
  }

  private setState(state: PeerState): void {
    if (this.state === state) return;
    this.state = state;
    this.emit('state', state);
  }
}
