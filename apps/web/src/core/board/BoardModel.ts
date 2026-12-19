import { LIMITS, type BoardLayer, type Point, type Stroke, type StrokeStyle } from '@derslink/protocol';
import { Emitter } from '../util/emitter';

export interface LiveStroke extends Stroke {
  author: 'local' | 'remote';
  done: boolean;
  endedAt: number | null;
}

export const LASER_FADE_MS = 1_400;

/**
 * Vector whiteboard state. Two layers: the free "board" and the "screen"
 * annotation layer drawn over a shared screen. Coordinates are normalized
 * (0..1) so drawings line up on any screen size or resolution.
 */
export class BoardModel extends Emitter<{ change: BoardLayer }> {
  private readonly layers: Record<BoardLayer, Map<string, LiveStroke>> = {
    board: new Map(),
    screen: new Map(),
  };
  private readonly versions: Record<BoardLayer, number> = { board: 0, screen: 0 };

  constructor(private readonly now: () => number = () => performance.now()) {
    super();
  }

  version(layer: BoardLayer): number {
    return this.versions[layer];
  }

  strokes(layer: BoardLayer): LiveStroke[] {
    return [...this.layers[layer].values()];
  }

  has(layer: BoardLayer, id: string): boolean {
    return this.layers[layer].has(id);
  }

  begin(style: StrokeStyle, p: Point, author: LiveStroke['author']): void {
    const layer = this.layers[style.layer];
    if (layer.has(style.id)) return;
    if (layer.size >= LIMITS.BOARD_MAX_STROKES_PER_LAYER) {
      const oldest = layer.keys().next().value;
      if (oldest !== undefined) layer.delete(oldest);
    }
    layer.set(style.id, { ...style, points: [p], author, done: false, endedAt: null });
    this.bump(style.layer);
  }

  append(layerName: BoardLayer, id: string, pts: readonly Point[]): void {
    const s = this.layers[layerName].get(id);
    if (!s || s.done) return;
    const room = LIMITS.BOARD_POINTS_PER_STROKE - s.points.length;
    if (room <= 0) return;
    s.points.push(...pts.slice(0, room));
    this.bump(layerName);
  }

  end(layerName: BoardLayer, id: string): void {
    const s = this.layers[layerName].get(id);
    if (!s || s.done) return;
    s.done = true;
    s.endedAt = this.now();
    this.bump(layerName);
  }

  upsert(stroke: Stroke, author: LiveStroke['author']): void {
    if (stroke.tool === 'laser') return; // ephemeral: never replayed
    this.layers[stroke.layer].set(stroke.id, { ...stroke, author, done: true, endedAt: this.now() });
    this.bump(stroke.layer);
  }

  remove(layerName: BoardLayer, id: string): void {
    if (this.layers[layerName].delete(id)) this.bump(layerName);
  }

  clear(layerName: BoardLayer): void {
    this.layers[layerName].clear();
    this.bump(layerName);
  }

  lastLocalStroke(layerName: BoardLayer): string | null {
    const strokes = [...this.layers[layerName].values()].reverse();
    return strokes.find((s) => s.author === 'local' && s.tool !== 'laser')?.id ?? null;
  }

  /** Removes laser strokes that have fully faded. Returns true while lasers are still visible. */
  pruneLasers(): boolean {
    const t = this.now();
    let visible = false;
    for (const layerName of ['board', 'screen'] as const) {
      let removed = false;
      for (const [id, s] of this.layers[layerName]) {
        if (s.tool !== 'laser') continue;
        if (s.done && s.endedAt !== null && t - s.endedAt > LASER_FADE_MS) {
          this.layers[layerName].delete(id);
          removed = true;
        } else {
          visible = true;
        }
      }
      if (removed) this.bump(layerName);
    }
    return visible;
  }

  /** Persistent strokes (for snapshots sent to a reconnecting peer). */
  snapshot(layerName: BoardLayer): Stroke[] {
    return this.strokes(layerName)
      .filter((s) => s.tool !== 'laser' && s.done)
      .map(({ id, layer, tool, color, width, points }) => ({ id, layer, tool, color, width, points }));
  }

  private bump(layer: BoardLayer): void {
    this.versions[layer] += 1;
    this.emit('change', layer);
  }
}
