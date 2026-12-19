/**
 * Detects a microphone that delivers pure digital silence: every sample exactly zero.
 *
 * Real microphones always pick up some room noise, even in a quiet room. An all-zero stream
 * means a virtual or idle device, e.g. the microphone of a phone-as-webcam app while the phone
 * sends no audio. Such a track looks perfectly healthy (live, enabled, packets flowing), so the
 * other side silently hears nothing unless someone notices the flat level meter.
 */
import { audioContext } from './audioGraph';

/** How long a fresh microphone may stay digitally silent before it is reported. */
export const MIC_SILENCE_REPORT_MS = 4_000;
const MIC_SILENCE_POLL_MS = 250;
/** A peak below this is digital zero (the smallest 16-bit step is about 3e-5). */
const DIGITAL_ZERO = 1e-6;

export class DigitalSilenceDetector {
  silent = false;
  private silentMs = 0;
  private heard = false;
  private last: number | null = null;

  /** True once the device has produced sound: nothing more to watch. */
  get settled(): boolean {
    return this.heard;
  }

  /**
   * Feeds one observation: the peak absolute sample of the latest block. `measuring` is false
   * while the block says nothing about the device (track muted in the app, audio engine not
   * running yet); that time is not counted. Once any sound arrives the device is trusted for good.
   * Returns true when the verdict changed.
   */
  update(peak: number, now: number, measuring: boolean): boolean {
    const elapsed = this.last === null ? 0 : now - this.last;
    this.last = now;
    if (this.heard || !measuring) return false;
    if (peak > DIGITAL_ZERO) {
      this.heard = true;
      const changed = this.silent;
      this.silent = false;
      return changed;
    }
    this.silentMs += elapsed;
    if (!this.silent && this.silentMs >= MIC_SILENCE_REPORT_MS) {
      this.silent = true;
      return true;
    }
    return false;
  }
}

/** Watches a microphone track and reports when it turns out to be digitally silent (or recovers). */
export function watchMicSilence(track: MediaStreamTrack, onChange: (silent: boolean) => void): () => void {
  const ctx = audioContext();
  const source = ctx.createMediaStreamSource(new MediaStream([track]));
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  source.connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  const detector = new DigitalSilenceDetector();
  let stopped = false;
  const timer = setInterval(() => {
    if (track.readyState === 'ended') return stop();
    const measuring = track.enabled && ctx.state === 'running';
    let peak = 0;
    if (measuring) {
      analyser.getFloatTimeDomainData(buf);
      for (const v of buf) peak = Math.max(peak, Math.abs(v));
    }
    if (detector.update(peak, performance.now(), measuring)) onChange(detector.silent);
    if (detector.settled) stop();
  }, MIC_SILENCE_POLL_MS);
  function stop() {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    source.disconnect();
    analyser.disconnect();
  }
  return stop;
}
