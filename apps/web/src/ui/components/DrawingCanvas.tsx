import { useEffect, useRef, type Ref } from 'react';
import type { BoardLayer, Point } from '@derslink/protocol';
import type { BoardModel } from '../../core/board/BoardModel';
import type { BoardSync, PenSettings } from '../../core/board/BoardSync';
import { drawStrokes } from '../../core/board/render';

interface DrawingCanvasProps {
  model: BoardModel;
  sync: BoardSync;
  layer: BoardLayer;
  pen: PenSettings;
  interactive: boolean;
  /** Painted under the strokes (so recordings of the board are not transparent). */
  background?: string;
  canvasRef?: Ref<HTMLCanvasElement>;
  className?: string;
  label?: string;
}

const MIN_STEP = 0.0015;
const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** Shared drawing surface: renders a board layer and turns pointer input into synced strokes. */
export function DrawingCanvas({
  model,
  sync,
  layer,
  pen,
  interactive,
  background,
  canvasRef,
  className,
  label,
}: DrawingCanvasProps) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const active = useRef<{ id: string; pointerId: number; last: Point } | null>(null);
  const penRef = useRef(pen);
  penRef.current = pen;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    const render = () => {
      raf = 0;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!w || !h) return;
      const pw = Math.round(w * dpr);
      const ph = Math.round(h * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawStrokes(ctx, model.strokes(layer), w, h, performance.now());
      if (background) {
        ctx.save();
        ctx.globalCompositeOperation = 'destination-over';
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
      if (model.pruneLasers()) schedule();
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(render);
    };
    const off = model.on('change', (l) => {
      if (l === layer) schedule();
    });
    const ro = new ResizeObserver(schedule);
    ro.observe(canvas);
    schedule();
    return () => {
      off();
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [model, layer, background]);

  const toPoint = (e: { clientX: number; clientY: number }, rect: DOMRect): Point => [
    clamp((e.clientX - rect.left) / rect.width),
    clamp((e.clientY - rect.top) / rect.height),
  ];

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!interactive || e.button !== 0 || active.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = toPoint(e, e.currentTarget.getBoundingClientRect());
    active.current = { id: sync.begin(layer, penRef.current, p), pointerId: e.pointerId, last: p };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const a = active.current;
    if (!a || a.pointerId !== e.pointerId) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
    for (const ev of events.length ? events : [e.nativeEvent]) {
      const p = toPoint(ev, rect);
      if (Math.hypot(p[0] - a.last[0], p[1] - a.last[1]) < MIN_STEP) continue;
      a.last = p;
      sync.extend(layer, a.id, p);
    }
  };

  const finish = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const a = active.current;
    if (!a || a.pointerId !== e.pointerId) return;
    active.current = null;
    sync.end(layer, a.id);
  };

  const setRef = (el: HTMLCanvasElement | null) => {
    ref.current = el;
    if (typeof canvasRef === 'function') canvasRef(el);
    else if (canvasRef) (canvasRef as { current: HTMLCanvasElement | null }).current = el;
  };

  return (
    <canvas
      ref={setRef}
      className={`draw ${interactive ? `draw--active draw--${pen.tool}` : ''} ${className ?? ''}`}
      aria-label={label}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
      onLostPointerCapture={finish}
    />
  );
}
