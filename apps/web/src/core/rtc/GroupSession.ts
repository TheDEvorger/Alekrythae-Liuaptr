import {
  ExternalE2EEKeyProvider,
  LocalAudioTrack,
  LocalVideoTrack,
  Room,
  RoomEvent,
  Track,
  type LocalTrack,
  type RemoteTrack,
  type RemoteParticipant,
} from 'livekit-client';
import EncryptionWorker from 'livekit-client/e2ee-worker?worker';
import { LIMITS, type GroupMedia, type SignalData } from '@derslink/protocol';
import { Emitter } from '../util/emitter';
import type { ChannelLike } from '../channels/PeerMessenger';
import type { BinaryChannelLike } from '../channels/FileTransfer';
import type { PeerSessionEvents, PeerTransport, SlotSpec, TrackSlot } from './PeerSession';
import { applySenderProfile, type SenderProfile } from './senderProfiles';

const CHUNK = 12 * 1024;
const SOURCES: Record<TrackSlot, Track.Source> = {
  mic: Track.Source.Microphone,
  camera: Track.Source.Camera,
  screen: Track.Source.ScreenShare,
  screenAudio: Track.Source.ScreenShareAudio,
};

/** A single SFU connection uploads each local track once, irrespective of class size. */
export class GroupSession {
  readonly room: Room;
  private readonly worker = new EncryptionWorker();
  private readonly provider = new ExternalE2EEKeyProvider();
  private readonly peers = new Map<string, GroupPeer>();
  private readonly slots = new Map<TrackSlot, LocalTrack>();
  private publishChain: Promise<void> = Promise.resolve();
  private controlChain: Promise<void> = Promise.resolve();
  private messageId = 0;
  private closed = false;
  private focusedId: string | null = null;
  private connection: Promise<void> | null = null;
  private assemblies = new Map<string, { time: number; parts: Uint8Array[]; size: number; count: number }>();

  constructor(
    private readonly secret: string,
    private readonly failed: (error: unknown) => void,
  ) {
    // A worker can acknowledge a cryptor after that participant has left.
    // The SDK throws for that stale status; discard only those status notices,
    // while still forwarding encryption/decryption results and errors.
    this.worker.addEventListener('message', (event: MessageEvent) => {
      const message = event.data as {
        kind?: string;
        data?: { local?: boolean; participantIdentity?: string };
      };
      const identity = message.data?.participantIdentity;
      if (
        message.kind === 'enable' &&
        !message.data?.local &&
        identity &&
        !this.room?.getParticipantByIdentity(identity)
      )
        event.stopImmediatePropagation();
    });
    this.room = new Room({
      encryption: { keyProvider: this.provider, worker: this.worker },
      dynacast: true,
      publishDefaults: { simulcast: true, videoCodec: 'vp8', audioPreset: { maxBitrate: 64_000 } },
      disconnectOnPageLeave: true,
    });
    this.room.on(RoomEvent.ParticipantConnected, (participant) => {
      this.peers.get(participant.identity)?.opened();
      this.subscribe();
    });
    this.room.on(RoomEvent.TrackPublished, () => this.subscribe());
    this.room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
      this.peers.get(participant.identity)?.track(track, publication.source);
    });
    this.room.on(RoomEvent.TrackUnsubscribed, (track, _publication, participant) => {
      this.peers.get(participant.identity)?.untrack(track);
    });
    this.room.on(RoomEvent.Reconnecting, () => {
      for (const peer of this.peers.values()) peer.emit('state', 'reconnecting');
    });
    this.room.on(RoomEvent.Reconnected, () => {
      for (const peer of this.peers.values()) peer.opened(true);
      this.subscribe();
    });
    this.room.on(RoomEvent.Disconnected, () => {
      if (!this.closed) this.failed(new Error('Grup medya bağlantısı kesildi.'));
    });
    this.room.on(RoomEvent.EncryptionError, (error) => this.failed(error));
    this.room.on(RoomEvent.TrackSubscriptionFailed, (_sid, _participant, reason) =>
      this.failed(new Error(String(reason))),
    );
    this.room.on(RoomEvent.DataReceived, (payload, participant, _kind, topic) => {
      if (!participant) return;
      const peer = this.peers.get(participant.identity);
      if (!peer) return;
      if (topic === 'file' && payload.byteLength <= CHUNK + 4) {
        peer.emit('fileData', payload.slice().buffer as ArrayBuffer);
      } else if (topic === 'control') {
        this.receiveControl(peer, payload);
      }
    });
  }

  get connected(): boolean {
    return this.room.state === 'connected' && !this.closed;
  }

  connect(media: GroupMedia): Promise<void> {
    return (this.connection ??= (async () => {
      await this.provider.setKey(this.secret);
      await this.room.setE2EEEnabled(true);
      await this.room.connect(media.url, media.token, { autoSubscribe: false });
      if (this.closed) return;
      for (const peer of this.peers.values()) peer.opened();
      this.subscribe();
    })());
  }

  peer(identity: string): PeerTransport {
    const peer = new GroupPeer(this, identity);
    this.peers.set(identity, peer);
    queueMicrotask(() => peer.opened());
    this.subscribe();
    return peer;
  }

  remove(identity: string): void {
    this.peers.delete(identity);
    this.subscribe();
  }

  focus(identity: string): void {
    this.focusedId = identity;
    this.subscribe();
  }

  private subscribe(): void {
    const visible = new Set([...this.peers.keys()].slice(0, 6));
    if (this.focusedId) visible.add(this.focusedId);
    for (const participant of this.room.remoteParticipants.values()) {
      const admitted = this.peers.has(participant.identity);
      for (const publication of participant.trackPublications.values()) {
        const wanted =
          admitted &&
          (publication.kind === Track.Kind.Audio ||
            publication.source === Track.Source.ScreenShare ||
            visible.has(participant.identity));
        publication.setSubscribed(wanted);
      }
    }
  }

  setSlot(slot: TrackSlot, spec: SlotSpec): Promise<void> {
    const operation = this.publishChain.then(async () => {
      await this.connection;
      if (this.closed) return;
      const previous = this.slots.get(slot);
      if (previous && spec.track === previous.mediaStreamTrack) return;
      if (previous && spec.track) {
        await previous.replaceTrack(spec.track, true);
        return;
      }
      if (previous) {
        await this.room.localParticipant.unpublishTrack(previous, false);
        this.slots.delete(slot);
      }
      if (!spec.track) return;
      const track =
        spec.track.kind === 'audio'
          ? new LocalAudioTrack(spec.track, undefined, true)
          : new LocalVideoTrack(spec.track, undefined, true);
      await this.room.localParticipant.publishTrack(track, {
        source: SOURCES[slot],
        name: slot,
        simulcast: spec.track.kind === 'video',
        audioPreset: { maxBitrate: spec.profile.maxBitrate },
        dtx: false,
        red: true,
        forceStereo: slot === 'screenAudio',
        videoEncoding: { maxBitrate: spec.profile.maxBitrate, maxFramerate: spec.profile.maxFramerate ?? 30 },
      });
      this.slots.set(slot, track);
    });
    this.publishChain = operation.catch(() => {});
    return operation;
  }

  sendControl(identity: string, raw: string): void {
    const data = new TextEncoder().encode(raw);
    if (data.byteLength > LIMITS.PEER_MESSAGE_MAX_BYTES) throw new Error('Control packet exceeds limit');
    const id = ++this.messageId;
    this.controlChain = this.controlChain
      .then(async () => {
        const count = Math.max(1, Math.ceil(data.byteLength / CHUNK));
        for (let i = 0; i < count; i++) {
          const chunk = data.subarray(i * CHUNK, (i + 1) * CHUNK);
          const frame = new Uint8Array(chunk.length + 6);
          new DataView(frame.buffer).setUint32(0, id);
          frame[4] = i;
          frame[5] = count;
          frame.set(chunk, 6);
          await this.room.localParticipant.publishData(frame, {
            reliable: true,
            topic: 'control',
            destinationIdentities: [identity],
          });
        }
      })
      .catch(this.failed);
  }

  async updateProfile(slot: TrackSlot, profile: SenderProfile): Promise<void> {
    const sender = this.slots.get(slot)?.sender;
    if (sender) await applySenderProfile(sender, profile);
  }

  private receiveControl(peer: GroupPeer, payload: Uint8Array): void {
    if (payload.length < 6 || payload.length > CHUNK + 6) return;
    const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
    const id = view.getUint32(0),
      index = payload[4]!,
      count = payload[5]!;
    if (!count || count > Math.ceil(LIMITS.PEER_MESSAGE_MAX_BYTES / CHUNK) || index >= count) return;
    for (const [key, item] of this.assemblies)
      if (Date.now() - item.time > 10_000) this.assemblies.delete(key);
    const key = `${peer.peerId}:${id}`;
    let entry = this.assemblies.get(key);
    if (!entry) {
      if (this.assemblies.size >= LIMITS.ROOM_CAPACITY * 4 || index !== 0) return;
      entry = { time: Date.now(), parts: [], size: 0, count };
      this.assemblies.set(key, entry);
    }
    if (entry.count !== count || index !== entry.parts.length) {
      this.assemblies.delete(key);
      return;
    }
    entry.parts.push(payload.slice(6));
    entry.size += payload.length - 6;
    if (entry.size > LIMITS.PEER_MESSAGE_MAX_BYTES) {
      this.assemblies.delete(key);
      return;
    }
    if (entry.parts.length === count) {
      const data = new Uint8Array(entry.size);
      let offset = 0;
      for (const part of entry.parts) {
        data.set(part, offset);
        offset += part.length;
      }
      this.assemblies.delete(key);
      peer.emit('controlMessage', new TextDecoder().decode(data));
    }
  }

  async sendFile(identity: string, data: ArrayBuffer): Promise<void> {
    await this.room.localParticipant.publishData(new Uint8Array(data), {
      reliable: true,
      topic: 'file',
      destinationIdentities: [identity],
    });
  }

  async stats(identity: string): Promise<RTCStatsReport | null> {
    const participant = this.room.remoteParticipants.get(identity);
    const tracks = [
      ...(participant?.trackPublications.values() ?? []),
      ...this.room.localParticipant.trackPublications.values(),
    ];
    for (const publication of tracks) {
      const report = await publication.track?.getRTCStatsReport();
      if (report) return report;
    }
    return null;
  }

  close(): void {
    this.closed = true;
    for (const peer of [...this.peers.values()]) peer.close();
    void this.room.disconnect(false).finally(() => this.worker.terminate());
    this.assemblies.clear();
  }
}

class GroupPeer extends Emitter<PeerSessionEvents> implements PeerTransport {
  readonly control: ChannelLike;
  readonly files: BinaryChannelLike;
  private openedOnce = false;
  private closed = false;
  private readonly camera = new MediaStream();
  private readonly screen = new MediaStream();

  constructor(
    private readonly group: GroupSession,
    readonly peerId: string,
  ) {
    super();
    const readState = () => this.readyState;
    this.control = {
      get readyState() {
        return readState();
      },
      send: (raw) => group.sendControl(peerId, raw),
    };
    this.files = {
      get readyState() {
        return readState();
      },
      bufferedAmount: 0,
      bufferedAmountLowThreshold: 0,
      send: (data) => group.sendFile(peerId, data),
      addEventListener() {},
      removeEventListener() {},
    };
  }

  private get readyState(): RTCDataChannelState {
    return this.closed
      ? 'closed'
      : this.group.connected && this.group.room.remoteParticipants.has(this.peerId)
        ? 'open'
        : 'connecting';
  }

  opened(reconnected = false): void {
    if (this.readyState !== 'open') return;
    this.emit('state', 'connected');
    if (!this.openedOnce || reconnected) {
      this.openedOnce = true;
      this.emit('controlOpen', undefined);
    }
    const participant: RemoteParticipant | undefined = this.group.room.remoteParticipants.get(this.peerId);
    for (const publication of participant?.trackPublications.values() ?? []) {
      if (publication.track) this.track(publication.track, publication.source);
    }
  }

  track(track: RemoteTrack, source: Track.Source): void {
    const slot = (Object.entries(SOURCES).find(([, value]) => value === source)?.[0] ??
      'camera') as TrackSlot;
    const stream = slot === 'screen' || slot === 'screenAudio' ? this.screen : this.camera;
    if (!stream.getTrackById(track.mediaStreamTrack.id)) stream.addTrack(track.mediaStreamTrack);
    this.emit('remoteTrack', { track: track.mediaStreamTrack, streams: [stream], source: slot });
  }

  untrack(track: RemoteTrack): void {
    this.camera.removeTrack(track.mediaStreamTrack);
    this.screen.removeTrack(track.mediaStreamTrack);
  }
  setSlot(slot: TrackSlot, spec: SlotSpec): Promise<void> {
    return this.group.setSlot(slot, spec);
  }
  async updateProfile(_slot: TrackSlot, _profile: SenderProfile): Promise<void> {}
  async handleSignal(_signal: SignalData): Promise<void> {}
  nudge(): void {}
  getStats(): Promise<RTCStatsReport | null> {
    return this.group.stats(this.peerId);
  }
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.group.remove(this.peerId);
    this.emit('state', 'closed');
    this.removeAllListeners();
  }
}
