import { useEffect, useRef, type Ref } from 'react';

interface VideoTileProps {
  stream: MediaStream | null;
  mirror?: boolean;
  fit?: 'cover' | 'contain';
  className?: string;
  label?: string;
  /** Exposes the <video> element (recording compositor, annotation sizing). */
  videoRef?: Ref<HTMLVideoElement>;
  onResize?: () => void;
}

/**
 * Always muted: remote audio is played by <RemoteAudio/> (so audio continues
 * even when the video tile is hidden, and output-device routing is central).
 */
export function VideoTile({
  stream,
  mirror,
  fit = 'cover',
  className,
  label,
  videoRef,
  onResize,
}: VideoTileProps) {
  const local = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = local.current;
    if (!el) return;
    const attach = () => {
      if (el.srcObject !== stream) el.srcObject = stream;
      if (stream) void el.play().catch(() => {});
    };
    attach();
    if (!stream) return;
    // Tracks added later (e.g. camera switched on) must be picked up.
    const reattach = () => {
      el.srcObject = null;
      attach();
    };
    stream.addEventListener('addtrack', reattach);
    return () => stream.removeEventListener('addtrack', reattach);
  }, [stream]);

  const setRef = (el: HTMLVideoElement | null) => {
    local.current = el;
    if (typeof videoRef === 'function') videoRef(el);
    else if (videoRef) (videoRef as { current: HTMLVideoElement | null }).current = el;
  };

  return (
    <video
      ref={setRef}
      className={`video ${mirror ? 'video--mirror' : ''} video--${fit} ${className ?? ''}`}
      autoPlay
      playsInline
      muted
      aria-label={label}
      onResize={onResize}
      onLoadedMetadata={onResize}
    />
  );
}
