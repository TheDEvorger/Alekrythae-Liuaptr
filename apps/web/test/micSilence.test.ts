import { describe, expect, it } from 'vitest';
import { DigitalSilenceDetector, MIC_SILENCE_REPORT_MS } from '../src/core/media/micSilence';

/** Feeds `ms` of identical observations in 250 ms steps; returns every verdict change. */
function feed(d: DigitalSilenceDetector, start: number, ms: number, peak: number, measuring = true) {
  const changes: boolean[] = [];
  for (let t = start; t <= start + ms; t += 250) if (d.update(peak, t, measuring)) changes.push(d.silent);
  return changes;
}

describe('digital silence detection (a microphone that sends nothing at all)', () => {
  it('reports a device whose every sample is zero, e.g. an idle phone-as-webcam microphone', () => {
    const d = new DigitalSilenceDetector();
    expect(feed(d, 0, MIC_SILENCE_REPORT_MS - 250, 0)).toEqual([]);
    expect(d.silent).toBe(false);
    expect(feed(d, MIC_SILENCE_REPORT_MS, 1_000, 0)).toEqual([true]);
    expect(d.silent).toBe(true);
  });

  it('never reports a real microphone in a quiet room (faint noise is still sound)', () => {
    const d = new DigitalSilenceDetector();
    // About -52 dBFS of room noise, as measured on a real built-in microphone.
    expect(feed(d, 0, 10_000, 0.008)).toEqual([]);
    expect(d.silent).toBe(false);
    expect(d.settled).toBe(true);
  });

  it('tolerates a short silent start while the device warms up', () => {
    const d = new DigitalSilenceDetector();
    feed(d, 0, 1_000, 0);
    expect(feed(d, 1_250, 10_000, 0.01)).toEqual([]);
    expect(d.silent).toBe(false);
  });

  it('does not count time while muted in the app or before the audio engine runs', () => {
    const d = new DigitalSilenceDetector();
    expect(feed(d, 0, 60_000, 0, false)).toEqual([]);
    expect(d.silent).toBe(false);
    expect(feed(d, 60_250, MIC_SILENCE_REPORT_MS + 250, 0)).toEqual([true]);
  });

  it('clears the warning once the device starts producing sound, and then trusts it', () => {
    const d = new DigitalSilenceDetector();
    feed(d, 0, MIC_SILENCE_REPORT_MS + 500, 0);
    expect(d.silent).toBe(true);
    expect(feed(d, 10_000, 250, 0.2)).toEqual([false]);
    expect(feed(d, 10_500, 30_000, 0)).toEqual([]);
    expect(d.silent).toBe(false);
  });
});
