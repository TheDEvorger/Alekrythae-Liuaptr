import { LIMITS, type BoardLayer, type BoardTool, type PeerMessage, type Point } from '@derslink/protocol';
import { randomId } from '../util/ids';
import type { BoardModel } from './BoardModel';

export interface PenSettings {
  tool: BoardTool;
  color: string;
  width: number;
}

const FLUSH_MS = 30;

/**
 * Bridges local drawing gestures to the model + the peer, and applies the
 * peer's strokes. Points are batched (~33 msgs/s max) to keep the control
 * channel light while drawing stays fluid on both sides.
 */
export class BoardSync {
  private buffers = new Map<string, { layer: BoardLayer; pts: Point[] }>();
  private flushTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    readonly model: BoardModel,
    private readonly send: (msg: PeerMessage) => boolean,
  ) {}

  begin(layer: BoardLayer, pen: PenSettings, p: Point): string {
    const id = randomId('s', 9);
    const style = { id, layer, tool: pen.tool, color: pen.color, width: pen.width };
    this.model.begin(style, p, 'local');
    this.send({ t: 'board-begin', style, p });
    return id;
  }

  extend(layer: BoardLayer, id: string, p: Point): void {
    this.model.append(layer, id, [p]);
    let buf = this.buffers.get(id);
    if (!buf) {
      buf = { layer, pts: [] };
      this.buffers.set(id, buf);
    }
    buf.pts.push(p);
    if (buf.pts.length >= LIMITS.BOARD_POINTS_PER_MESSAGE) this.flush();
    else this.flushTimer ??= setTimeout(() => this.flush(), FLUSH_MS);
  }

  end(layer: BoardLayer, id: string): void {
    this.flush();
    this.model.end(layer, id);
    this.send({ t: 'board-end', id, layer });
  }

  undo(layer: BoardLayer): void {
    const id = this.model.lastLocalStroke(layer);
    if (!id) return;
    this.model.remove(layer, id);
    this.send({ t: 'board-undo', id, layer });
  }

  clear(layer: BoardLayer): void {
    this.model.clear(layer);
    this.send({ t: 'board-clear', layer });
  }

  /** Authoritative replay (teacher -> student) after a (re)connection. */
  sendSnapshot(send: (msg: PeerMessage) => boolean = this.send): void {
    for (const layer of ['board', 'screen'] as const) {
      send({ t: 'board-clear', layer });
      for (const stroke of this.model.snapshot(layer)) send({ t: 'board-stroke', stroke });
    }
  }

  handle(msg: PeerMessage): boolean {
    switch (msg.t) {
      case 'board-begin':
        this.model.begin(msg.style, msg.p, 'remote');
        return true;
      case 'board-points':
        this.model.append(msg.layer, msg.id, msg.pts);
        return true;
      case 'board-end':
        this.model.end(msg.layer, msg.id);
        return true;
      case 'board-stroke':
        this.model.upsert(msg.stroke, 'remote');
        return true;
      case 'board-undo':
        this.model.remove(msg.layer, msg.id);
        return true;
      case 'board-clear':
        this.model.clear(msg.layer);
        return true;
      default:
        return false;
    }
  }

  dispose(): void {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    this.buffers.clear();
  }

  private flush(): void {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    for (const [id, { layer, pts }] of this.buffers) {
      for (let i = 0; i < pts.length; i += LIMITS.BOARD_POINTS_PER_MESSAGE) {
        this.send({ t: 'board-points', id, layer, pts: pts.slice(i, i + LIMITS.BOARD_POINTS_PER_MESSAGE) });
      }
    }
    this.buffers.clear();
  }
}
