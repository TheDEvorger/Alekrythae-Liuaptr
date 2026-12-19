import type { ScreenMode } from '@derslink/protocol';
import type { AudioMode } from '../rtc/senderProfiles';
import { Emitter } from '../util/emitter';
import { createLogger } from '../util/logger';
import { watchMicSilence } from './micSilence';

const log = createLogger('media');

export interface DeviceInfo {
  deviceId: string;
  label: string;
  kind: MediaDeviceKind;
}

export interface DevicePrefs {
  micId?: string;
  cameraId?: string;
  speakerId?: string;
  audioMode: AudioMode;
}

export interface MediaManagerEvents {
  devices: DeviceInfo[];
  /** Local capture changed (track replaced, stopped, ended). */
  change: undefined;
}

export class MediaError extends Error {
  constructor(
    readonly kind: 'denied' | 'not-found' | 'busy' | 'unsupported' | 'cancelled' | 'unknown',
    message: string,
  ) {
    super(message);
  }
}

const PREFS_KEY = 'derslink:devices';

function classify(err: unknown): MediaError {
  const name = err instanceof DOMException ? err.name : '';
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return new MediaError('denied', 'İzin verilmedi.');
    case 'NotFoundError':
    case 'OverconstrainedError':
      return new MediaError('not-found', 'Cihaz bulunamadı.');
    case 'NotReadableError':
    case 'AbortError':
      return new MediaError('busy', 'Cihaz başka bir uygulama tarafından kullanılıyor.');
    default:
      return new MediaError('unknown', err instanceof Error ? err.message : String(err));
  }
}

/**
 * Owns every local capture (microphone, camera, screen) and device
 * preferences. Constraint choices are tuned for teaching:
 *  - voice mode: echo cancellation + noise suppression + AGC (+ voice isolation where supported)
 *  - music mode: raw, unprocessed audio for instruments / singing
 *  - screen: high resolution, "detail" content hint for crisp text & code
 */
export class MediaManager extends Emitter<MediaManagerEvents> {
  micTrack: MediaStreamTrack | null = null;
  /** The current microphone delivers pure digital silence (see micSilence.ts). */
  micSilent = false;
  private unwatchMic: (() => void) | null = null;
  cameraTrack: MediaStreamTrack | null = null;
  screenVideo: MediaStreamTrack | null = null;
  screenAudio: MediaStreamTrack | null = null;

  /** Stable stream identities: the remote side maps stream ids to "camera" vs "screen". */
  readonly cameraOutbound = new MediaStream();
  readonly screenOutbound = new MediaStream();

  prefs: DevicePrefs;

  constructor() {
    super();
    this.prefs = { audioMode: 'voice', ...this.loadPrefs() };
    navigator.mediaDevices?.addEventListener?.('devicechange', this.onDeviceChange);
  }

  static isSupported(): boolean {
    return (
      typeof navigator.mediaDevices?.getUserMedia === 'function' &&
      typeof window.RTCPeerConnection === 'function'
    );
  }

  static canShareScreen(): boolean {
    return Boolean(navigator.mediaDevices && 'getDisplayMedia' in navigator.mediaDevices);
  }

  /* ------------------------------ capture ------------------------------ */

  async startMic(
    deviceId = this.prefs.micId,
    mode: AudioMode = this.prefs.audioMode,
  ): Promise<MediaStreamTrack> {
    const supported = navigator.mediaDevices.getSupportedConstraints() as Record<string, boolean>;
    const processing = mode === 'voice';
    const audio: MediaTrackConstraints & Record<string, unknown> = {
      echoCancellation: processing,
      noiseSuppression: processing,
      autoGainControl: processing,
      channelCount: { ideal: mode === 'music' ? 2 : 1 },
      sampleRate: { ideal: 48_000 },
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
    };
    if (supported.voiceIsolation) audio.voiceIsolation = processing;
    const track = await this.capture({ audio }, 'audio', deviceId);
    track.contentHint = mode === 'music' ? 'music' : 'speech';
    const enabled = this.micTrack ? this.micTrack.enabled : true;
    this.micTrack?.stop();
    track.enabled = enabled;
    this.micTrack = track;
    track.addEventListener('ended', () => {
      if (this.micTrack === track) {
        this.micTrack = null;
        this.watchMic(null);
        this.emit('change', undefined);
      }
    });
    this.watchMic(track);
    this.prefs = { ...this.prefs, audioMode: mode, micId: track.getSettings().deviceId ?? deviceId };
    this.savePrefs();
    this.emit('change', undefined);
    return track;
  }

  async startCamera(deviceId = this.prefs.cameraId): Promise<MediaStreamTrack> {
    const video: MediaTrackConstraints = {
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 30, max: 30 },
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
    };
    const track = await this.capture({ video }, 'video', deviceId);
    track.contentHint = 'motion';
    this.cameraTrack?.stop();
    this.cameraTrack = track;
    track.addEventListener('ended', () => {
      if (this.cameraTrack === track) {
        this.cameraTrack = null;
        this.emit('change', undefined);
      }
    });
    this.prefs = { ...this.prefs, cameraId: track.getSettings().deviceId ?? deviceId };
    this.savePrefs();
    this.emit('change', undefined);
    return track;
  }

  /** Turning the camera off releases the hardware (privacy: the camera LED goes off). */
  stopCamera(): void {
    this.cameraTrack?.stop();
    this.cameraTrack = null;
    this.emit('change', undefined);
  }

  setMicEnabled(enabled: boolean): void {
    if (this.micTrack) this.micTrack.enabled = enabled;
    this.emit('change', undefined);
  }

  async startScreen(mode: ScreenMode): Promise<{ video: MediaStreamTrack; audio: MediaStreamTrack | null }> {
    if (!MediaManager.canShareScreen())
      throw new MediaError('unsupported', 'Bu tarayıcı ekran paylaşımını desteklemiyor.');
    const options = {
      video: {
        width: { max: 2560 },
        height: { max: 1440 },
        frameRate: { ideal: mode === 'motion' ? 30 : 15, max: 30 },
      },
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      selfBrowserSurface: 'exclude',
      surfaceSwitching: 'include',
      systemAudio: 'include',
      monitorTypeSurfaces: 'include',
    } as DisplayMediaStreamOptions;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia(options);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        throw new MediaError('cancelled', 'Ekran paylaşımı iptal edildi.');
      }
      throw classify(err);
    }
    this.stopScreen(false);
    const video = stream.getVideoTracks()[0];
    if (!video) throw new MediaError('unknown', 'Ekran görüntüsü alınamadı.');
    const audio = stream.getAudioTracks()[0] ?? null;
    this.applyScreenMode(video, mode);
    if (audio) audio.contentHint = 'music';
    this.screenVideo = video;
    this.screenAudio = audio;
    this.emit('change', undefined);
    return { video, audio };
  }

  applyScreenMode(track: MediaStreamTrack, mode: ScreenMode): void {
    track.contentHint = mode === 'motion' ? 'motion' : 'detail';
    void track
      .applyConstraints({ frameRate: { ideal: mode === 'motion' ? 30 : 15, max: 30 } })
      .catch(() => {});
  }

  stopScreen(notify = true): void {
    this.screenVideo?.stop();
    this.screenAudio?.stop();
    this.screenVideo = null;
    this.screenAudio = null;
    if (notify) this.emit('change', undefined);
  }

  stopAll(): void {
    this.micTrack?.stop();
    this.micTrack = null;
    this.watchMic(null);
    this.stopCamera();
    this.stopScreen();
  }

  dispose(): void {
    this.stopAll();
    navigator.mediaDevices?.removeEventListener?.('devicechange', this.onDeviceChange);
    this.removeAllListeners();
  }

  /** (Re)starts the digital-silence check for the current microphone; null just stops it. */
  private watchMic(track: MediaStreamTrack | null): void {
    this.unwatchMic?.();
    this.unwatchMic = null;
    this.micSilent = false;
    if (!track) return;
    try {
      this.unwatchMic = watchMicSilence(track, (silent) => {
        if (this.micTrack !== track) return;
        this.micSilent = silent;
        if (silent) log.warn('microphone delivers digital silence:', track.label);
        this.emit('change', undefined);
      });
    } catch (err) {
      // Best effort: without Web Audio the lesson works, only this warning is unavailable.
      log.warn('microphone silence check unavailable', err);
    }
  }

  /* ------------------------------ devices ------------------------------ */

  async listDevices(): Promise<DeviceInfo[]> {
    const all = await navigator.mediaDevices.enumerateDevices();
    const counters: Partial<Record<MediaDeviceKind, number>> = {};
    return all
      .filter((d) => d.deviceId)
      .map((d) => {
        counters[d.kind] = (counters[d.kind] ?? 0) + 1;
        const fallback = { audioinput: 'Mikrofon', videoinput: 'Kamera', audiooutput: 'Hoparlör' }[d.kind];
        return { deviceId: d.deviceId, kind: d.kind, label: d.label || `${fallback} ${counters[d.kind]}` };
      });
  }

  setSpeaker(deviceId: string | undefined): void {
    this.prefs = { ...this.prefs, speakerId: deviceId };
    this.savePrefs();
    this.emit('change', undefined);
  }

  /* ------------------------------ internals ---------------------------- */

  private async capture(
    constraints: MediaStreamConstraints,
    kind: 'audio' | 'video',
    deviceId: string | undefined,
  ): Promise<MediaStreamTrack> {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      const track = kind === 'audio' ? stream.getAudioTracks()[0] : stream.getVideoTracks()[0];
      if (!track) throw new MediaError('not-found', 'Cihaz bulunamadı.');
      return track;
    } catch (err) {
      // A remembered device may have been unplugged: retry with the system default.
      if (deviceId && err instanceof DOMException && err.name === 'OverconstrainedError') {
        const base = constraints[kind];
        const retry = typeof base === 'object' ? { ...base, deviceId: undefined } : true;
        return this.capture({ [kind]: retry }, kind, undefined);
      }
      throw err instanceof MediaError ? err : classify(err);
    }
  }

  private readonly onDeviceChange = async (): Promise<void> => {
    try {
      this.emit('devices', await this.listDevices());
    } catch {
      /* ignore */
    }
  };

  private loadPrefs(): Partial<DevicePrefs> {
    try {
      return JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<DevicePrefs>;
    } catch {
      return {};
    }
  }

  private savePrefs(): void {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(this.prefs));
    } catch {
      /* private mode */
    }
  }
}
