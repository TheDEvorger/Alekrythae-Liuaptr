import { useEffect, useState } from 'react';
import type { MediaManager } from '../../core/media/MediaManager';

/** Re-render whenever local capture changes (track started/stopped/replaced). */
export function useMediaVersion(media: MediaManager): number {
  const [version, setVersion] = useState(0);
  useEffect(() => media.on('change', () => setVersion((v) => v + 1)), [media]);
  return version;
}
