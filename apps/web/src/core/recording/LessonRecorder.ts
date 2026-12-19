import { audioContext } from '../media/audioGraph';
import { containRect } from '../board/render';
import { startTicker } from '../util/ticker';

export interface RecordingScene {
  /** Main stage: shared screen / remote camera video, or the whiteboard canvas. */
  main: HTMLVideoElement | HTMLCanvasElement | null;
  /** Annotation canvas positioned over `main` (same content rect). */
  overlay: HTMLCanvasElement | null;
  /** Small picture-in-picture (e.g. the other camera). */
  pip: HTMLVideoElement | null;
}

export interface RecorderOptions {
  scene: () => RecordingScene;
  audioTracks: () => MediaStreamTrack[];
  fileName: string;
  width?: number;
  height?: number;
  fps?: number;
}

type FileHandle = { createWritable(): Promise<{ write(d: Blob): Promise<void>; close(): Promise<void> }> };
type SavePicker = (opts: object) => Promise<FileHandle>;

const MIME_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4;codecs=avc1,mp4a',
  'video/mp4',
];

export function pickRecorderMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  return MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m));
}

/**
 * Local lesson recording: composites what is on stage (screen / camera /
 * whiteboard + annotations + PiP) and mixes both voices. Everything stays on
 * the teacher's computer; on Chromium it streams straight to disk (File System
 * Access API) so multi-hour lessons don't exhaust memory.
 */
export class LessonRecorder {
  private recorder: MediaRecorder | null = null;
  private stopTicker: (() => void) | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private mixDest: MediaStreamAudioDestinationNode | null = null;
  private sources = new Map<string, MediaStreamAudioSourceNode>();
  private chunks: Blob[] = [];
  private writable: Awaited<ReturnType<FileHandle['createWritable']>> | null = null;
  private writeChain: Promise<void> = Promise.resolve();
  startedAt: number | null = null;

  constructor(private readonly opts: RecorderOptions) {}

  static isSupported(): boolean {
    return Boolean(pickRecorderMime()) && typeof HTMLCanvasElement.prototype.captureStream === 'function';
  }

  get active(): boolean {
    return this.recorder !== null;
  }

  /** Must be called from a user gesture (the save dialog needs one). */
  async start(): Promise<void> {
    if (this.recorder) return;
    const mimeType = pickRecorderMime();
    if (!mimeType) throw new Error('Kayıt bu tarayıcıda desteklenmiyor.');
    const ext = mimeType.startsWith('video/mp4') ? 'mp4' : 'webm';

    const picker = (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
    if (picker) {
      try {
        const handle = await picker({
          suggestedName: `${this.opts.fileName}.${ext}`,
          types: [{ description: 'Ders kaydı', accept: { [mimeType.split(';')[0]!]: [`.${ext}`] } }],
        });
        this.writable = await handle.createWritable();
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') throw err;
        this.writable = null; // fall back to in-memory
      }
    }

    const width = this.opts.width ?? 1920;
    const height = this.opts.height ?? 1080;
    const fps = this.opts.fps ?? 30;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false })!;

    const audio = audioContext();
    this.mixDest = audio.createMediaStreamDestination();
    this.syncAudio();

    const stream = new MediaStream([
      ...canvas.captureStream(fps).getVideoTracks(),
      ...this.mixDest.stream.getAudioTracks(),
    ]);
    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: 3_000_000,
      audioBitsPerSecond: 160_000,
    });
    recorder.ondataavailable = (e) => {
      if (!e.data.size) return;
      if (this.writable) {
        const w = this.writable;
        this.writeChain = this.writeChain.then(() => w.write(e.data)).catch((err) => console.error(err));
      } else {
        this.chunks.push(e.data);
      }
    };
    this.recorder = recorder;
    this.chunks = [];
    recorder.start(1_000);
    this.startedAt = Date.now();

    let tick = 0;
    this.stopTicker = startTicker(Math.round(1000 / fps), () => {
      this.drawFrame(ctx, width, height);
      if (++tick % fps === 0) this.syncAudio();
    });
  }

  /** Resolves with the file (in-memory fallback) or null when already written to disk. */
  async stop(): Promise<Blob | null> {
    const recorder = this.recorder;
    if (!recorder) return null;
    this.recorder = null;
    this.stopTicker?.();
    this.stopTicker = null;
    await new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
      recorder.stop();
    });
    recorder.stream.getTracks().forEach((t) => t.stop());
    for (const node of this.sources.values()) node.disconnect();
    this.sources.clear();
    this.mixDest?.disconnect();
    this.mixDest = null;
    this.canvas = null;
    this.startedAt = null;

    if (this.writable) {
      await this.writeChain;
      await this.writable.close();
      this.writable = null;
      return null;
    }
    const blob = new Blob(this.chunks, { type: recorder.mimeType });
    this.chunks = [];
    return blob;
  }

  /** Keeps the audio mix in sync with whoever is currently speaking/sharing. */
  syncAudio(): void {
    if (!this.mixDest) return;
    const ctx = audioContext();
    const live = new Map(
      this.opts
        .audioTracks()
        .filter((t) => t.readyState === 'live')
        .map((t) => [t.id, t] as const),
    );
    for (const [id, node] of this.sources) {
      if (!live.has(id)) {
        node.disconnect();
        this.sources.delete(id);
      }
    }
    for (const [id, track] of live) {
      if (this.sources.has(id)) continue;
      const node = ctx.createMediaStreamSource(new MediaStream([track]));
      node.connect(this.mixDest);
      this.sources.set(id, node);
    }
  }

  private drawFrame(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    const scene = this.opts.scene();
    ctx.fillStyle = '#0b0f17';
    ctx.fillRect(0, 0, width, height);

    const main = scene.main;
    if (main) {
      const [cw, ch] =
        main instanceof HTMLVideoElement ? [main.videoWidth, main.videoHeight] : [main.width, main.height];
      if (cw && ch) {
        const r = containRect(width, height, cw, ch);
        ctx.drawImage(main, r.x, r.y, r.width, r.height);
        if (scene.overlay && scene.overlay.width && scene.overlay.height) {
          ctx.drawImage(scene.overlay, r.x, r.y, r.width, r.height);
        }
      }
    }
    const pip = scene.pip;
    if (pip && pip.videoWidth && pip.videoHeight) {
      const pw = Math.round(width * 0.2);
      const ph = Math.round((pw * pip.videoHeight) / pip.videoWidth);
      const x = width - pw - 24;
      const y = height - ph - 24;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = 16;
      ctx.drawImage(pip, x, y, pw, ph);
      ctx.restore();
    }
  }
}
