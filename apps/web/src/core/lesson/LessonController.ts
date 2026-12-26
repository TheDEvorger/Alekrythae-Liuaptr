import {
  CLOSE_CODES,
  LIMITS,
  CAPTURE_REPORT_INTERVAL_MS,
  type ErrorCode,
  type HelloMessage,
  type MediaState,
  type Participant,
  type PeerMessage,
  type ScreenMode,
  type ServerMessage,
  type WelcomeMessage,
} from '@derslink/protocol';
import { BoardModel } from '../board/BoardModel';
import { BoardSync } from '../board/BoardSync';
import { FileTransferManager, sha256Hex } from '../channels/FileTransfer';
import { PeerMessenger } from '../channels/PeerMessenger';
import { playChime } from '../media/audioGraph';
import type { MediaManager } from '../media/MediaManager';
import { LessonRecorder, type RecordingScene } from '../recording/LessonRecorder';
import { SCREEN_CODECS, VOICE_CODECS } from '../rtc/codecs';
import { PeerSession, type PeerTransport, type TrackSlot } from '../rtc/PeerSession';
import { GroupSession } from '../rtc/GroupSession';
import { ensureRoomSecret, forgetRoomSecret, getRoomSecret } from '../rtc/roomSecret';
import { computeGroupSafetyCode } from '../rtc/safetyCode';
import { tr } from '../../ui/i18n/tr';
import { PROFILES, micProfile, screenProfile, type AudioMode } from '../rtc/senderProfiles';
import { StatsSampler } from '../rtc/stats';
import { SignalingClient } from '../signaling/SignalingClient';
import { randomId } from '../util/ids';
import { createLogger } from '../util/logger';
import { Store } from '../util/store';
import { IDLE_STOPWATCH, Stopwatch } from './Stopwatch';
import {
  TERMINAL_PHASES,
  type ChatEntry,
  type JoinMode,
  type LessonPhase,
  type LessonState,
  type Notice,
  type PeerView,
} from './types';

export interface LessonControllerOptions {
  roomId: string;
  join: JoinMode;
  media: MediaManager;
  signalingUrl?: string;
}

const STATS_INTERVAL_MS = 2_000;
const resumeKey = (roomId: string) => `derslink:resume:${roomId}`;

const ERROR_TEXT: Partial<Record<ErrorCode, string>> = {
  unauthorized: 'Yetkiniz yok veya oturumunuzun süresi doldu.',
  'invite-expired': 'Bu davet bağlantısı iptal edilmiş. Öğretmeninizden yeni bağlantı isteyin.',
  'not-found': 'Ders bulunamadı ya da sona erdi.',
  'room-full': tr.group.roomFull,
  'lobby-full': 'Bekleme salonu dolu, biraz sonra tekrar deneyin.',
  'rate-limited': 'Çok fazla istek gönderildi.',
  forbidden: 'Bu işlem için yetkiniz yok.',
};

function defaultSignalingUrl(): string {
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
}

/**
 * Application service for one lesson. Composes signaling, the peer
 * connection, local media, data channels (chat / board / files) and the
 * recorder, and exposes a single immutable state + intent methods to the UI.
 * The UI never touches WebRTC objects directly.
 */
interface PeerLink {
  transport: PeerTransport;
  messenger: PeerMessenger;
  files: FileTransferManager;
  participant: Participant;
  remoteStreams: Map<string, MediaStream>;
  sources: Map<TrackSlot, MediaStream>;
  remoteMedia: MediaState | null;
  sampler: StatsSampler;
}
export class LessonController {
  readonly store: Store<LessonState>;
  readonly board = new BoardModel();
  readonly boardSync: BoardSync;
  /** Run by the teacher; students mirror it. */
  readonly stopwatch: Stopwatch;
  readonly files = {
    answer: (id: string, accept: boolean) => this.forFiles((files) => files.answer(id, accept)),
    cancel: (id: string) => this.forFiles((files) => files.cancel(id)),
    dismiss: (id: string) => this.forFiles((files) => files.dismiss(id)),
  };

  private readonly log = createLogger('lesson');
  private readonly signaling: SignalingClient;
  private readonly links = new Map<string, PeerLink>();
  private readonly transferLinks = new Set<Pick<PeerLink, 'files' | 'participant'>>();
  private group: GroupSession | null = null;
  private groupCode: string | null = null;
  private rtcConfig: RTCConfiguration = {};
  private resumeToken: string | null;
  private lastError: { code: ErrorCode; message: string } | null = null;
  private statsTimer: ReturnType<typeof setInterval> | null = null;
  private captureTimer: ReturnType<typeof setInterval> | null = null;
  private captureReports = false;
  private recorder: LessonRecorder | null = null;
  private sceneProvider: (() => RecordingScene) | null = null;
  private wakeLock: WakeLockSentinel | null = null;
  private previewCache = new Map<string, MediaStream>();
  private screenMode: ScreenMode = 'detail';
  private chatVisible = false;
  private noticeSeq = 0;
  private readonly unsubscribers: Array<() => void> = [];

  constructor(private readonly opts: LessonControllerOptions) {
    this.resumeToken = sessionStorage.getItem(resumeKey(opts.roomId));
    this.store = new Store<LessonState>({
      phase: 'connecting',
      errorText: null,
      signaling: 'idle',
      room: null,
      self: null,
      peer: null,
      peers: [],
      remoteAudioStreams: [],
      group: false,
      lobby: [],
      local: this.localView(opts.media.micTrack ? !opts.media.micTrack.enabled : true),
      chat: [],
      unreadChat: 0,
      transfers: [],
      recording: { local: false, peer: false, startedAt: null },
      stopwatch: IDLE_STOPWATCH,
      stats: null,
      notices: [],
      startedAt: null,
    });

    this.boardSync = new BoardSync(this.board, (message) => this.send(message));
    this.stopwatch = new Stopwatch({
      send: (message) => this.send(message),
      onChange: (stopwatch) => this.store.set({ stopwatch }),
    });
    this.signaling = new SignalingClient({
      url: opts.signalingUrl ?? defaultSignalingUrl(),
      hello: () => this.buildHello(),
    });

    this.unsubscribers.push(
      this.signaling.on('status', (signaling) => this.store.set({ signaling })),
      this.signaling.on('message', (m) => this.onServerMessage(m)),
      this.signaling.on('closed', (c) => this.onSignalingClosed(c.code)),
      opts.media.on('change', () => {
        const wasSilent = this.store.get().local.micSilent;
        this.store.set({ local: this.localView(false) });
        if (opts.media.micSilent && !wasSilent)
          this.notify('warn', tr.audio.micSilentNotice(opts.media.micTrack?.label ?? ''));
        void this.publishLocalTracks();
        this.sendMediaState();
        this.reportCapture();
      }),
    );
  }

  get role(): Participant['role'] {
    return this.opts.join.kind === 'teacher' ? 'teacher' : 'student';
  }

  /* ================================================================== */
  /* Lifecycle                                                            */
  /* ================================================================== */

  start(): void {
    this.signaling.connect();
    if (this.role === 'teacher')
      this.captureTimer = setInterval(() => this.reportCapture(), CAPTURE_REPORT_INTERVAL_MS);
    document.addEventListener('visibilitychange', this.onVisibility);
    void this.acquireWakeLock();
  }

  async leave(): Promise<void> {
    this.signaling.send({ type: 'leave' });
    await this.finish('left');
  }

  async endLesson(): Promise<void> {
    if (this.role !== 'teacher') return;
    await this.stopRecording();
    this.signaling.send({ type: 'end-room' });
    await this.finish('ended');
  }

  dispose(): void {
    void this.finish('left');
    for (const off of this.unsubscribers.splice(0)) off();
    this.forFiles((files) => files.dispose());
    this.transferLinks.clear();
    this.boardSync.dispose();
    this.board.removeAllListeners();
  }

  /* ================================================================== */
  /* Teacher moderation                                                   */
  /* ================================================================== */

  admit(participantId: string): void {
    this.signaling.send({ type: 'admit', participantId });
  }

  deny(participantId: string): void {
    this.signaling.send({ type: 'deny', participantId });
  }

  removeStudent(participantId = this.store.get().peer?.participant.id): void {
    if (participantId && this.role === 'teacher') this.signaling.send({ type: 'kick', participantId });
  }
  selectPeer(participantId: string): void {
    const peer = this.store.get().peers.find((item) => item.participant.id === participantId);
    if (peer) {
      this.store.set({ peer, stats: null });
      this.group?.focus(participantId);
    }
  }
  private get mediaTarget(): Pick<PeerTransport, 'setSlot' | 'updateProfile'> | null {
    return this.group ?? this.links.values().next().value?.transport ?? null;
  }
  private forFiles(action: (files: FileTransferManager) => void): void {
    for (const link of this.transferLinks) action(link.files);
  }
  private updateTransfers(): void {
    this.store.set({
      transfers: [...this.transferLinks].flatMap((link) =>
        link.files.list().map((transfer) => ({ ...transfer, participantName: link.participant.name })),
      ),
    });
  }
  private send(message: PeerMessage): boolean {
    let sent = false;
    for (const link of this.links.values()) sent = link.messenger.send(message) || sent;
    return sent;
  }
  private get connected(): boolean {
    return [...this.links.values()].some((link) => link.messenger.isOpen);
  }

  /* ================================================================== */
  /* Local media                                                          */
  /* ================================================================== */

  async toggleMic(): Promise<void> {
    const media = this.opts.media;
    if (!media.micTrack || media.micTrack.readyState === 'ended') {
      try {
        await media.startMic();
        media.setMicEnabled(true);
        await this.publishLocalTracks();
        this.sendMediaState();
      } catch (error) {
        this.notify('error', tr.audio.microphoneFailed((error as Error).message));
      }
      return;
    }
    const muted = !this.store.get().local.micMuted;
    media.setMicEnabled(!muted);
    this.store.set({ local: this.localView(muted) });
    this.sendMediaState();
  }

  async toggleCamera(): Promise<void> {
    const media = this.opts.media;
    try {
      if (media.cameraTrack) {
        media.stopCamera();
        await this.mediaTarget?.setSlot('camera', this.cameraSpec());
      } else {
        await media.startCamera();
        await this.mediaTarget?.setSlot('camera', this.cameraSpec());
      }
    } catch (err) {
      this.notify('error', `Kamera açılamadı: ${(err as Error).message}`);
    }
    this.sendMediaState();
  }

  async startScreenShare(mode: ScreenMode = 'detail'): Promise<void> {
    const media = this.opts.media;
    let video: MediaStreamTrack;
    try {
      ({ video } = await media.startScreen(mode));
    } catch (err) {
      const e = err as Error & { kind?: string };
      if (e.kind !== 'cancelled') this.notify('error', e.message);
      return;
    }
    video.addEventListener('ended', () => {
      if (media.screenVideo === video) void this.stopScreenShare();
    });
    this.screenMode = mode;
    this.store.set((s) => ({ local: this.localView(s.local.micMuted) }));
    await this.publishScreen();
    this.sendMediaState();
  }

  async stopScreenShare(): Promise<void> {
    this.opts.media.stopScreen();
    await this.mediaTarget?.setSlot('screen', this.screenSpec());
    await this.mediaTarget?.setSlot('screenAudio', this.screenAudioSpec());
    await this.mediaTarget?.updateProfile('camera', PROFILES.camera);
    this.boardSync.clear('screen');
    this.sendMediaState();
  }

  async setScreenMode(mode: ScreenMode): Promise<void> {
    this.screenMode = mode;
    const track = this.opts.media.screenVideo;
    if (track) this.opts.media.applyScreenMode(track, mode);
    await this.mediaTarget?.updateProfile('screen', screenProfile(mode));
    this.store.set((s) => ({ local: this.localView(s.local.micMuted) }));
    this.sendMediaState();
  }

  async setAudioMode(mode: AudioMode): Promise<void> {
    await this.replaceMic(undefined, mode);
    this.notify(
      'info',
      mode === 'music'
        ? 'Müzik modu: yankı/gürültü engelleme kapalı, yüksek kalite stereo ses.'
        : 'Konuşma modu: yankı ve gürültü engelleme açık.',
    );
  }

  async switchMic(deviceId: string): Promise<void> {
    await this.replaceMic(deviceId, this.opts.media.prefs.audioMode);
  }

  async switchCamera(deviceId: string): Promise<void> {
    try {
      await this.opts.media.startCamera(deviceId);
      await this.mediaTarget?.setSlot('camera', this.cameraSpec());
      this.sendMediaState();
    } catch (err) {
      this.notify('error', `Kamera değiştirilemedi: ${(err as Error).message}`);
    }
  }

  setSpeaker(deviceId: string | undefined): void {
    this.opts.media.setSpeaker(deviceId);
  }

  /* ================================================================== */
  /* Chat & files                                                         */
  /* ================================================================== */

  sendChat(text: string): boolean {
    const clean = text.trim();
    if (!clean || clean.length > LIMITS.CHAT_MAX_LENGTH) return false;
    const msg: PeerMessage = { t: 'chat', id: randomId('m'), text: clean, ts: Date.now() };
    if (!this.connected) {
      this.notify('warn', 'Mesaj gönderilemedi: karşı taraf bağlı değil.');
      return false;
    }
    this.send(msg);
    this.pushChat({
      id: msg.id,
      from: 'self',
      author: this.store.get().self?.name ?? '',
      text: clean,
      ts: msg.ts,
    });
    return true;
  }

  setChatVisible(visible: boolean): void {
    this.chatVisible = visible;
    if (visible) this.store.set({ unreadChat: 0 });
  }

  async sendFile(file: File): Promise<void> {
    if (!this.connected) {
      this.notify('warn', 'Dosya gönderilemedi: karşı taraf bağlı değil.');
      return;
    }
    if (file.size > LIMITS.FILE_MAX_BYTES) {
      this.notify('error', `Dosya çok büyük (en fazla ${LIMITS.FILE_MAX_BYTES / 1024 / 1024} MB).`);
      return;
    }
    try {
      // Hash once for the class instead of allocating the entire file once per student.
      const hash = await sha256Hex(await file.arrayBuffer());
      await Promise.all(
        [...this.links.values()]
          .filter((link) => link.messenger.isOpen)
          .map((link) => link.files.offer(file, hash)),
      );
    } catch (error) {
      this.notify('error', tr.chat.sendFailed(String(error)));
    }
  }

  /* ================================================================== */
  /* Recording                                                            */
  /* ================================================================== */

  setSceneProvider(provider: (() => RecordingScene) | null): void {
    this.sceneProvider = provider;
  }

  async startRecording(): Promise<void> {
    if (this.role !== 'teacher' || this.recorder) return;
    const title = this.store.get().room?.title ?? 'ders';
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    const recorder = new LessonRecorder({
      scene: () => this.sceneProvider?.() ?? { main: null, overlay: null, pip: null },
      audioTracks: () => this.recordingAudioTracks(),
      fileName: `ders-${slugify(title)}-${stamp}`,
    });
    try {
      await recorder.start();
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        this.notify('error', `Kayıt başlatılamadı: ${(err as Error).message}`);
      }
      return;
    }
    this.recorder = recorder;
    this.store.set((s) => ({ recording: { ...s.recording, local: true, startedAt: recorder.startedAt } }));
    this.send({ t: 'recording', active: true });
    this.notify('info', 'Kayıt başladı. Öğrenciye kayıt yapıldığı bildirildi.');
  }

  async stopRecording(): Promise<void> {
    const recorder = this.recorder;
    if (!recorder) return;
    this.recorder = null;
    this.store.set((s) => ({ recording: { ...s.recording, local: false, startedAt: null } }));
    this.send({ t: 'recording', active: false });
    const blob = await recorder.stop();
    if (blob) downloadBlob(blob, `ders-kaydi-${Date.now()}.${blob.type.includes('mp4') ? 'mp4' : 'webm'}`);
    this.notify('success', 'Ders kaydı bilgisayarınıza kaydedildi.');
  }

  /* ================================================================== */
  /* Notices                                                              */
  /* ================================================================== */

  dismissNotice(id: number): void {
    this.store.set((s) => ({ notices: s.notices.filter((n) => n.id !== id) }));
  }

  notify(kind: Notice['kind'], text: string): void {
    const notice: Notice = { id: ++this.noticeSeq, kind, text };
    this.store.set((s) => ({ notices: [...s.notices.slice(-4), notice] }));
  }

  /* ================================================================== */
  /* Signaling                                                            */
  /* ================================================================== */

  private buildHello(): HelloMessage {
    if (this.resumeToken) {
      return {
        type: 'hello',
        v: 1,
        auth: {
          kind: 'resume',
          resumeToken: this.resumeToken,
          restore: this.group || this.links.size ? 'live' : 'fresh',
        },
      };
    }
    const join = this.opts.join;
    return join.kind === 'teacher'
      ? { type: 'hello', v: 1, auth: { kind: 'teacher', roomId: this.opts.roomId } }
      : {
          type: 'hello',
          v: 1,
          auth: { kind: 'invite', roomId: this.opts.roomId, invite: join.invite, name: join.name },
        };
  }

  private onServerMessage(msg: ServerMessage): void {
    switch (msg.type) {
      case 'welcome':
        return this.onWelcome(msg);
      case 'lobby-waiting':
        this.store.set({ phase: 'lobby', room: msg.room });
        return;
      case 'lobby': {
        const before = this.store.get().lobby.length;
        this.store.set({ lobby: msg.waiting });
        const newest = msg.waiting.at(-1);
        if (msg.waiting.length > before && newest) {
          playChime();
          this.notify('info', `${newest.name} derse katılmak istiyor.`);
        }
        return;
      }
      case 'peer-joined':
        this.connectPeer(msg.participant);
        this.notify('success', `${msg.participant.name} derse katıldı.`);
        return;
      case 'peer-left':
        if (this.links.has(msg.participantId)) {
          const name = this.links.get(msg.participantId)!.participant.name;
          this.dropPeer(msg.participantId);
          if (msg.reason !== 'replaced') this.notify('warn', `${name} dersten ayrıldı.`);
        }
        return;
      case 'signal':
        void this.links.get(msg.from)?.transport.handleSignal(msg.data);
        return;
      case 'denied':
        void this.finish('denied');
        return;
      case 'kicked':
        void this.finish(msg.reason === 'replaced' ? 'replaced' : 'kicked');
        return;
      case 'room-ended':
        void this.finish('ended');
        return;
      case 'error':
        this.lastError = { code: msg.code, message: msg.message };
        if (msg.code === 'session-expired') {
          this.clearResume();
          return;
        }
        if (msg.code !== 'rate-limited') this.notify('error', ERROR_TEXT[msg.code] ?? msg.message);
        return;
    }
  }

  private onWelcome(msg: WelcomeMessage): void {
    this.captureReports = msg.captureReports === true;
    this.resumeToken = msg.resumeToken;
    sessionStorage.setItem(resumeKey(this.opts.roomId), msg.resumeToken);
    this.rtcConfig = {
      iceServers: msg.iceServers as RTCIceServer[],
      iceTransportPolicy: msg.iceTransportPolicy,
    };
    this.store.set((s) => ({
      phase: 'live',
      self: msg.self,
      room: msg.room,
      startedAt: s.startedAt ?? Date.now(),
    }));
    this.reportCapture();
    if (msg.media && !this.group) {
      const secret =
        this.role === 'teacher' ? ensureRoomSecret(this.opts.roomId) : getRoomSecret(this.opts.roomId);
      if (!secret) {
        void this.finish('error', tr.group.missingKey);
        return;
      }
      this.group = new GroupSession(secret, (error) =>
        this.notify('error', tr.group.mediaFailed(String(error))),
      );
      this.store.set({ group: true });
      void computeGroupSafetyCode(secret, this.opts.roomId).then((code) => {
        this.groupCode = code;
        for (const link of this.links.values()) this.patchPeer(link.participant.id, { safetyCode: code });
      });
      void this.group
        .connect(msg.media)
        .then(() => this.publishLocalTracks())
        .catch((error: unknown) => {
          void this.finish('error', tr.group.mediaFailed(String(error)));
        });
    }
    const current = new Set(msg.peers.map((peer) => peer.id));
    for (const id of this.links.keys()) if (!current.has(id)) this.dropPeer(id);
    for (const participant of msg.peers) {
      const existing = this.links.get(participant.id);
      if (msg.resumed && existing) existing.transport.nudge();
      else this.connectPeer(participant);
    }
  }

  private onSignalingClosed(code: number): void {
    const phase = this.store.get().phase;
    if (TERMINAL_PHASES.has(phase)) return;
    const map: Partial<Record<number, LessonPhase>> = {
      [CLOSE_CODES.REPLACED]: 'replaced',
      [CLOSE_CODES.KICKED]: 'kicked',
      [CLOSE_CODES.DENIED]: 'denied',
      [CLOSE_CODES.ROOM_ENDED]: 'ended',
    };
    const next = map[code] ?? 'error';
    const errorText =
      next === 'error'
        ? ((this.lastError && ERROR_TEXT[this.lastError.code]) ?? 'Bağlantı sonlandırıldı.')
        : null;
    void this.finish(next, errorText);
  }

  private async finish(phase: LessonPhase, errorText: string | null = null): Promise<void> {
    if (TERMINAL_PHASES.has(this.store.get().phase)) return;
    this.store.set({ phase, errorText });
    if (this.captureTimer) clearInterval(this.captureTimer);
    this.captureTimer = null;
    await this.stopRecording().catch(() => {});
    this.clearResume();
    // Only an ended room makes the key useless: after "left" or "replaced" the teacher (or another
    // tab sharing this storage) may still rejoin with the invites already sent.
    if (phase === 'ended') forgetRoomSecret(this.opts.roomId);
    this.dropPeer();
    this.group?.close();
    this.group = null;
    this.signaling.close();
    document.removeEventListener('visibilitychange', this.onVisibility);
    void this.wakeLock?.release().catch(() => {});
    this.wakeLock = null;
  }

  private clearResume(): void {
    this.resumeToken = null;
    sessionStorage.removeItem(resumeKey(this.opts.roomId));
  }

  /* ================================================================== */
  /* Peer connection                                                      */
  /* ================================================================== */

  private connectPeer(participant: Participant): void {
    const self = this.store.get().self;
    if (!self) return;
    this.dropPeer(participant.id);
    const transport =
      this.group?.peer(participant.id) ??
      new PeerSession({
        peerId: participant.id,
        polite: self.role === 'student',
        rtcConfig: this.rtcConfig,
        streams: { camera: this.opts.media.cameraOutbound, screen: this.opts.media.screenOutbound },
        sendSignal: (data) => this.signaling.send({ type: 'signal', to: participant.id, data }),
        log: createLogger('rtc'),
      });
    const messenger = new PeerMessenger(createLogger('peer-msg'));
    const files = new FileTransferManager({
      sendControl: (message) => messenger.send(message),
      channel: () => transport.files,
    });
    const link: PeerLink = {
      transport,
      messenger,
      files,
      participant,
      remoteStreams: new Map(),
      sources: new Map(),
      remoteMedia: null,
      sampler: new StatsSampler(),
    };
    this.links.set(participant.id, link);
    this.transferLinks.add({ files, participant });
    messenger.attach(transport.control);
    messenger.on('message', (message) => this.onPeerMessage(message, link));
    messenger.on('open', () => this.onControlOpen(link));
    files.on('change', () => this.updateTransfers());
    transport.on('state', (connection) => this.patchPeer(participant.id, { connection }));
    transport.on('remoteTrack', ({ track, streams, source }) =>
      this.onRemoteTrack(link, track, streams, source),
    );
    transport.on('controlOpen', () => messenger.opened());
    transport.on('controlMessage', (raw) => messenger.receive(raw));
    transport.on('fileData', (buffer) => files.handleChunk(buffer));
    transport.on('safetyCode', (safetyCode) => this.patchPeer(participant.id, { safetyCode }));
    this.store.set((state) => ({
      peers: [
        ...state.peers,
        {
          participant,
          connection: 'connecting',
          safetyCode: this.groupCode,
          media: null,
          cameraStream: null,
          screenStream: null,
          audioStreams: [],
        },
      ],
    }));
    this.syncPeers();
    void this.publishLocalTracks();
    this.startStats();
  }
  private dropPeer(participantId?: string): void {
    for (const id of participantId ? [participantId] : [...this.links.keys()]) {
      const link = this.links.get(id);
      if (!link) continue;
      this.links.delete(id);
      link.transport.close();
      link.messenger.detach();
      link.files.detach(tr.group.peerDisconnected);
      if (link.files.list().length === 0) {
        for (const entry of this.transferLinks)
          if (entry.files === link.files) this.transferLinks.delete(entry);
        link.files.dispose();
      }
      this.store.set((state) => ({ peers: state.peers.filter((peer) => peer.participant.id !== id) }));
    }
    this.syncPeers();
    const activeFiles = new Set([...this.links.values()].map((link) => link.files));
    const retired = [...this.transferLinks].filter((entry) => !activeFiles.has(entry.files));
    for (const entry of retired.slice(
      0,
      Math.max(0, retired.length - LIMITS.TRANSFER_HISTORY_PARTICIPANTS),
    )) {
      entry.files.dispose();
      this.transferLinks.delete(entry);
    }
    this.updateTransfers();
    if (!this.links.size) this.stopStats();
  }
  private syncPeers(): void {
    this.store.set((state) => {
      const peer =
        state.peers.find((item) => item.participant.id === state.peer?.participant.id) ??
        state.peers.find((item) => item.participant.role === 'teacher') ??
        state.peers[0] ??
        null;
      return {
        peer,
        remoteAudioStreams: state.peers.flatMap((item) => item.audioStreams),
        ...(!peer ? { stats: null, recording: { ...state.recording, peer: false } } : {}),
      };
    });
  }
  private patchPeer(participantId: string, patch: Partial<PeerView>): void {
    this.store.set((state) => ({
      peers: state.peers.map((peer) =>
        peer.participant.id === participantId ? { ...peer, ...patch } : peer,
      ),
    }));
    this.syncPeers();
  }

  private cameraSpec() {
    const media = this.opts.media;
    return {
      track: media.cameraTrack,
      stream: media.cameraOutbound,
      profile: media.screenVideo ? PROFILES.cameraWhileSharing : PROFILES.camera,
    };
  }

  private screenSpec() {
    const media = this.opts.media;
    return {
      track: media.screenVideo,
      stream: media.screenOutbound,
      profile: screenProfile(this.screenMode),
      codecs: SCREEN_CODECS,
    };
  }

  private screenAudioSpec() {
    const media = this.opts.media;
    return {
      track: media.screenAudio,
      stream: media.screenOutbound,
      profile: PROFILES.screenAudio,
      codecs: ['audio/opus'],
    };
  }

  private async publishLocalTracks(): Promise<void> {
    const peer = this.mediaTarget;
    const media = this.opts.media;
    if (!peer) return;
    try {
      await peer.setSlot('mic', {
        track: media.micTrack,
        stream: media.cameraOutbound,
        profile: micProfile(media.prefs.audioMode),
        codecs: VOICE_CODECS,
      });
      await peer.setSlot('camera', this.cameraSpec());
      if (media.screenVideo) await this.publishScreen();
    } catch (err) {
      this.log.error('publishing local tracks failed', err);
      this.notify('error', tr.audio.publishFailed);
    }
  }

  private async publishScreen(): Promise<void> {
    const peer = this.mediaTarget;
    if (!peer) return;
    await peer.setSlot('screen', this.screenSpec());
    await peer.setSlot('screenAudio', this.screenAudioSpec());
    await peer.updateProfile('camera', PROFILES.cameraWhileSharing);
  }

  private async replaceMic(deviceId: string | undefined, mode: AudioMode): Promise<void> {
    try {
      const track = await this.opts.media.startMic(deviceId, mode);
      track.enabled = !this.store.get().local.micMuted;
      await this.mediaTarget?.setSlot('mic', {
        track,
        stream: this.opts.media.cameraOutbound,
        profile: micProfile(mode),
        codecs: VOICE_CODECS,
      });
      this.store.set((s) => ({ local: this.localView(s.local.micMuted) }));
    } catch (err) {
      this.notify('error', `Mikrofon değiştirilemedi: ${(err as Error).message}`);
    }
  }

  private onRemoteTrack(
    link: PeerLink,
    track: MediaStreamTrack,
    streams: readonly MediaStream[],
    source?: TrackSlot,
  ): void {
    const stream = streams[0] ?? new MediaStream([track]);
    link.remoteStreams.set(stream.id, stream);
    if (source) link.sources.set(source, stream);
    const refresh = () => this.refreshRemote(link);
    track.addEventListener('ended', refresh);
    track.addEventListener('unmute', refresh);
    stream.addEventListener('addtrack', refresh);
    stream.addEventListener('removetrack', refresh);
    this.refreshRemote(link);
  }
  private refreshRemote(link: PeerLink): void {
    const ms = link.remoteMedia,
      all = [...link.remoteStreams.values()];
    const byId = (id: string | null) => (id ? (link.remoteStreams.get(id) ?? null) : null);
    const camera =
      link.sources.get('camera') ??
      (ms ? byId(ms.camera.streamId) : all.find((stream) => stream.getVideoTracks().length)) ??
      null;
    const screen = link.sources.get('screen') ?? (ms?.screen.active ? byId(ms.screen.streamId) : null);
    this.patchPeer(link.participant.id, {
      media: ms,
      cameraStream: (ms?.camera.on ?? true) && camera?.getVideoTracks().length ? camera : null,
      screenStream: screen?.getVideoTracks().length ? screen : null,
      audioStreams: all.filter((stream) =>
        stream.getAudioTracks().some((track) => track.readyState === 'live'),
      ),
    });
  }

  /* ================================================================== */
  /* Peer messages                                                        */
  /* ================================================================== */

  private onControlOpen(link: PeerLink): void {
    this.sendMediaState();
    if (this.role === 'teacher') {
      this.boardSync.sendSnapshot((message) => link.messenger.send(message));
      link.messenger.send(this.stopwatch.snapshot());
    }
    if (this.recorder) link.messenger.send({ t: 'recording', active: true });
  }

  private onPeerMessage(msg: PeerMessage, link: PeerLink): void {
    if (this.boardSync.handle(msg)) return;
    switch (msg.t) {
      case 'media-state':
        link.remoteMedia = msg.state;
        this.refreshRemote(link);
        return;
      case 'chat':
        this.pushChat({
          id: msg.id,
          from: 'peer',
          author: link.participant.name,
          text: msg.text,
          ts: Date.now(),
        });
        return;
      case 'recording': {
        if (link.participant.role !== 'teacher') return;
        const was = this.store.get().recording.peer;
        this.store.set((s) => ({ recording: { ...s.recording, peer: msg.active } }));
        if (msg.active && !was) this.notify('warn', 'Bu ders şu anda kaydediliyor.');
        return;
      }
      case 'stopwatch':
        if (link.participant.role === 'teacher') this.stopwatch.apply(msg);
        return;
      case 'file-offer':
        link.files.handleControl(msg);
        this.notify('info', `Dosya teklif edildi: ${msg.name}`);
        return;
      case 'file-answer':
      case 'file-cancel':
        link.files.handleControl(msg);
        return;
      default:
        return;
    }
  }

  private sendMediaState(): void {
    const media = this.opts.media;
    const local = this.store.get().local;
    this.send({
      t: 'media-state',
      state: {
        micMuted: local.micMuted || !media.micTrack,
        camera: { streamId: media.cameraOutbound.id, on: Boolean(media.cameraTrack) },
        screen: {
          streamId: media.screenVideo ? media.screenOutbound.id : null,
          active: Boolean(media.screenVideo),
          mode: this.screenMode,
          hasAudio: Boolean(media.screenAudio),
        },
      },
    });
  }

  private reportCapture(): void {
    if (
      !this.captureReports ||
      this.role !== 'teacher' ||
      this.signaling.status !== 'open' ||
      !this.store.get().self ||
      TERMINAL_PHASES.has(this.store.get().phase)
    )
      return;
    this.signaling.send({
      type: 'capture-status',
      active: this.opts.media.screenVideo?.readyState === 'live',
    });
  }

  private pushChat(entry: ChatEntry): void {
    this.store.set((s) => {
      if (s.chat.some((c) => c.id === entry.id)) return {};
      return {
        chat: [...s.chat.slice(-499), entry],
        unreadChat: entry.from === 'peer' && !this.chatVisible ? s.unreadChat + 1 : s.unreadChat,
      };
    });
  }

  /* ================================================================== */
  /* Misc                                                                 */
  /* ================================================================== */

  private localView(_micMuted: boolean): LessonState['local'] {
    const media = this.opts.media;
    const preview = (track: MediaStreamTrack | null) => {
      if (!track) return null;
      let stream = this.previewCache.get(track.id);
      if (!stream) {
        stream = new MediaStream([track]);
        this.previewCache.set(track.id, stream);
      }
      return stream;
    };
    return {
      micMuted: media.micTrack ? !media.micTrack.enabled : true,
      hasMic: Boolean(media.micTrack),
      micSilent: media.micSilent,
      cameraOn: Boolean(media.cameraTrack),
      cameraStream: preview(media.cameraTrack),
      micTrack: media.micTrack,
      screen: {
        active: Boolean(media.screenVideo),
        mode: this.screenMode,
        stream: preview(media.screenVideo),
        hasAudio: Boolean(media.screenAudio),
      },
      audioMode: media.prefs.audioMode,
      speakerId: media.prefs.speakerId,
    };
  }

  private recordingAudioTracks(): MediaStreamTrack[] {
    const media = this.opts.media;
    const tracks: MediaStreamTrack[] = [];
    if (media.micTrack) tracks.push(media.micTrack);
    if (media.screenAudio) tracks.push(media.screenAudio);
    for (const stream of this.store.get().remoteAudioStreams) tracks.push(...stream.getAudioTracks());
    return tracks;
  }

  private startStats(): void {
    this.stopStats();
    this.statsTimer = setInterval(async () => {
      const id = this.store.get().peer?.participant.id;
      const link = id ? this.links.get(id) : undefined;
      const report = await link?.transport.getStats().catch(() => null);
      if (report && link && this.store.get().peer?.participant.id === id)
        this.store.set({ stats: link.sampler.sample(report) });
    }, STATS_INTERVAL_MS);
  }

  private stopStats(): void {
    if (this.statsTimer) clearInterval(this.statsTimer);
    this.statsTimer = null;
  }

  private async acquireWakeLock(): Promise<void> {
    try {
      this.wakeLock = (await navigator.wakeLock?.request('screen')) ?? null;
    } catch {
      this.wakeLock = null;
    }
  }

  private readonly onVisibility = (): void => {
    if (document.visibilityState === 'visible' && !TERMINAL_PHASES.has(this.store.get().phase)) {
      void this.acquireWakeLock();
    }
  };
}

function slugify(s: string): string {
  return (
    s
      .toLocaleLowerCase('tr')
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/ı/g, 'i')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'ders'
  );
}

function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
