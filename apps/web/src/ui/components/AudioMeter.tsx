import { useRef } from 'react';
import { useAudioLevel } from '../hooks/useAudioLevel';

export function AudioMeter({
  track,
  bars = 5,
}: {
  track: MediaStreamTrack | null | undefined;
  bars?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useAudioLevel(track, ref);
  return (
    <div ref={ref} className="meter" aria-hidden="true">
      {Array.from({ length: bars }, (_, i) => (
        <span key={i} style={{ ['--i' as string]: (i + 1) / bars }} />
      ))}
    </div>
  );
}
