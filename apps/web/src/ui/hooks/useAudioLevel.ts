import { useEffect, type RefObject } from 'react';
import { createLevelMeter } from '../../core/media/audioGraph';

/**
 * Drives a CSS custom property (--level: 0..1) on an element from a live audio
 * track at ~20 fps, without re-rendering React.
 */
export function useAudioLevel(
  track: MediaStreamTrack | null | undefined,
  ref: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    const el = ref.current;
    if (!track || !el || track.readyState !== 'live') {
      el?.style.setProperty('--level', '0');
      return;
    }
    let meter: ReturnType<typeof createLevelMeter> | null = null;
    try {
      meter = createLevelMeter(track);
    } catch {
      return;
    }
    let raf = 0;
    let last = 0;
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      if (t - last < 50) return;
      last = t;
      const level = track.enabled ? meter!.level() : 0;
      el.style.setProperty('--level', level.toFixed(3));
      el.dataset.speaking = level > 0.18 ? 'true' : 'false';
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      meter?.dispose();
    };
  }, [track, ref]);
}
