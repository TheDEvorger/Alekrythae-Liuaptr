/**
 * Shared Web Audio graph: one AudioContext for meters, chimes and the
 * recorder mix (browsers cap the number of contexts).
 */
let context: AudioContext | null = null;

export function audioContext(): AudioContext {
  if (!context || context.state === 'closed') context = new AudioContext({ latencyHint: 'interactive' });
  if (context.state === 'suspended') void context.resume().catch(() => {});
  return context;
}

export interface LevelMeter {
  /** 0..1, perceptually scaled. */
  level(): number;
  dispose(): void;
}

export function createLevelMeter(track: MediaStreamTrack): LevelMeter {
  const ctx = audioContext();
  const source = ctx.createMediaStreamSource(new MediaStream([track]));
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.6;
  source.connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  let smoothed = 0;
  return {
    level() {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      const rms = Math.sqrt(sum / buf.length);
      const db = 20 * Math.log10(rms || 1e-8);
      const norm = Math.min(1, Math.max(0, (db + 60) / 50)); // -60 dB .. -10 dB
      smoothed = norm > smoothed ? norm : smoothed * 0.85 + norm * 0.15;
      return smoothed;
    },
    dispose() {
      source.disconnect();
      analyser.disconnect();
    },
  };
}

/** Gentle two-tone chime (e.g. a student knocking). */
export function playChime(volume = 0.15): void {
  try {
    const ctx = audioContext();
    const t0 = ctx.currentTime;
    for (const [i, freq] of [660, 880].entries()) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = t0 + i * 0.16;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(volume, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.5);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.55);
    }
  } catch {
    /* audio not available */
  }
}

/** Speaker test tone routed to a specific output device. */
export async function playTestTone(sinkId?: string): Promise<void> {
  const ctx = new AudioContext();
  try {
    const sinkCtx = ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
    if (sinkId && sinkCtx.setSinkId) await sinkCtx.setSinkId(sinkId);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 523.25;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.9);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 1);
    await new Promise((r) => setTimeout(r, 1_100));
  } finally {
    await ctx.close();
  }
}
