import { useCallback, useEffect, useRef, useState } from 'react';
import { tr } from '../i18n/tr';

type SinkAudio = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };

function AudioSink({
  stream,
  sinkId,
  onBlocked,
  onFallback,
}: {
  stream: MediaStream;
  sinkId?: string;
  onBlocked: (id: string, blocked: boolean) => void;
  onFallback: () => void;
}) {
  const ref = useRef<SinkAudio | null>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let cancelled = false;
    const play = () => {
      if (!stream.getAudioTracks().some((track) => track.readyState === 'live')) return;
      element.srcObject = stream;
      element.muted = false;
      void element
        .play()
        .then(() => {
          if (!cancelled) onBlocked(stream.id, false);
        })
        .catch(() => {
          if (!cancelled) onBlocked(stream.id, true);
        });
    };
    const playing = () => onBlocked(stream.id, false);
    element.addEventListener('playing', playing);
    stream.addEventListener('addtrack', play);
    stream.addEventListener('removetrack', play);
    play();
    return () => {
      cancelled = true;
      stream.removeEventListener('addtrack', play);
      stream.removeEventListener('removetrack', play);
      element.removeEventListener('playing', playing);
      element.pause();
      element.srcObject = null;
      onBlocked(stream.id, false);
    };
  }, [stream, onBlocked]);
  useEffect(() => {
    const element = ref.current;
    if (!element?.setSinkId) return;
    void element.setSinkId(sinkId ?? '').catch(async () => {
      await element.setSinkId?.('').catch(() => {});
      onFallback();
    });
  }, [sinkId, onFallback]);
  return <audio ref={ref} autoPlay />;
}

/** Separate sinks keep every voice audible when camera tiles are hidden or replaced. */
export function RemoteAudio({ streams, sinkId }: { streams: MediaStream[]; sinkId?: string }) {
  const container = useRef<HTMLDivElement>(null);
  const [blocked, setBlocked] = useState<Set<string>>(() => new Set());
  const [fallback, setFallback] = useState(false);
  const onBlocked = useCallback((id: string, failed: boolean) => {
    setBlocked((current) => {
      if (current.has(id) === failed) return current;
      const next = new Set(current);
      if (failed) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);
  const onFallback = useCallback(() => setFallback(true), []);
  const resume = () => {
    for (const element of container.current?.querySelectorAll('audio') ?? []) {
      void element.play().catch(() => {});
    }
  };
  return (
    <>
      <div hidden ref={container}>
        {streams.map((stream) => (
          <AudioSink
            key={stream.id}
            stream={stream}
            sinkId={sinkId}
            onBlocked={onBlocked}
            onFallback={onFallback}
          />
        ))}
      </div>
      {blocked.size > 0 && (
        <div className="audio-unlock" role="status">
          <span>{tr.audio.blocked}</span>
          <button className="btn btn--primary btn--sm" onClick={resume}>
            {tr.audio.enable}
          </button>
        </div>
      )}
      {fallback && (
        <div className="audio-fallback" role="status">
          {tr.audio.fallback}
        </div>
      )}
    </>
  );
}
