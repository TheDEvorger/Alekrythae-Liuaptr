import { LASER_FADE_MS, type LiveStroke } from './BoardModel';

/** Renders strokes with midpoint quadratic smoothing. Pure: canvas in, pixels out. */
export function drawStrokes(
  ctx: CanvasRenderingContext2D,
  strokes: readonly LiveStroke[],
  width: number,
  height: number,
  now: number,
): void {
  ctx.clearRect(0, 0, width, height);
  for (const s of strokes) {
    let alpha = 1;
    if (s.tool === 'laser' && s.done && s.endedAt !== null) {
      alpha = 1 - (now - s.endedAt) / LASER_FADE_MS;
      if (alpha <= 0) continue;
    }
    const pts = s.points;
    if (!pts.length) continue;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = s.color;
    ctx.fillStyle = s.color;
    const lw = Math.max(1, (s.width / 1000) * width);
    ctx.lineWidth = lw;
    if (s.tool === 'highlighter') {
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = lw * 3;
    } else if (s.tool === 'laser') {
      ctx.globalAlpha = alpha;
      ctx.shadowColor = s.color;
      ctx.shadowBlur = 14;
    }

    const x = (p: readonly [number, number]) => p[0] * width;
    const y = (p: readonly [number, number]) => p[1] * height;
    const first = pts[0]!;
    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(x(first), y(first), ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(x(first), y(first));
      for (let i = 1; i < pts.length - 1; i++) {
        const a = pts[i]!;
        const b = pts[i + 1]!;
        ctx.quadraticCurveTo(x(a), y(a), (x(a) + x(b)) / 2, (y(a) + y(b)) / 2);
      }
      const last = pts[pts.length - 1]!;
      ctx.lineTo(x(last), y(last));
      ctx.stroke();
    }
    ctx.restore();
  }
}

/** Rectangle actually covered by a video drawn with object-fit: contain. */
export function containRect(
  boxW: number,
  boxH: number,
  contentW: number,
  contentH: number,
): { x: number; y: number; width: number; height: number } {
  if (!contentW || !contentH || !boxW || !boxH) return { x: 0, y: 0, width: boxW, height: boxH };
  const scale = Math.min(boxW / contentW, boxH / contentH);
  const width = contentW * scale;
  const height = contentH * scale;
  return { x: (boxW - width) / 2, y: (boxH - height) / 2, width, height };
}
