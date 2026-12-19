import { describe, expect, it, vi } from 'vitest';
import { LIMITS, type PeerMessage } from '@derslink/protocol';
import { BoardModel, LASER_FADE_MS } from '../src/core/board/BoardModel';
import { BoardSync } from '../src/core/board/BoardSync';
import { containRect } from '../src/core/board/render';

const pen = { tool: 'pen' as const, color: '#ef4444', width: 4 };

function pair() {
  let now = 0;
  const clock = () => now;
  const a = new BoardModel(clock);
  const b = new BoardModel(clock);
  const wire: PeerMessage[] = [];
  const syncB = new BoardSync(b, () => true);
  const syncA = new BoardSync(a, (m) => {
    wire.push(m);
    syncB.handle(JSON.parse(JSON.stringify(m)) as PeerMessage);
    return true;
  });
  return { a, b, syncA, syncB, wire, tick: (ms: number) => (now += ms) };
}

describe('BoardSync', () => {
  it('mirrors a stroke to the peer with batched points', () => {
    vi.useFakeTimers();
    const { a, b, syncA, wire } = pair();
    const id = syncA.begin('board', pen, [0.1, 0.1]);
    for (let i = 1; i <= 10; i++) syncA.extend('board', id, [0.1 + i / 100, 0.1]);
    syncA.end('board', id);
    expect(wire.filter((m) => m.t === 'board-points')).toHaveLength(1);
    expect(b.strokes('board')[0]?.points).toEqual(a.strokes('board')[0]?.points);
    expect(b.strokes('board')[0]?.author).toBe('remote');
    vi.useRealTimers();
  });

  it('undo only removes my own last stroke, on both sides', () => {
    const { a, b, syncA, syncB } = pair();
    const mine = syncA.begin('board', pen, [0.2, 0.2]);
    syncA.end('board', mine);
    b.begin({ id: 'theirs01', layer: 'board', ...pen }, [0.5, 0.5], 'local');
    syncA.undo('board');
    expect(a.has('board', mine)).toBe(false);
    expect(b.has('board', mine)).toBe(false);
    expect(b.has('board', 'theirs01')).toBe(true);
    syncB.dispose();
  });

  it('replays a snapshot (clear + strokes) without lasers', () => {
    const { a, b, syncA } = pair();
    const s1 = syncA.begin('screen', pen, [0.3, 0.3]);
    syncA.end('screen', s1);
    const laser = syncA.begin('screen', { ...pen, tool: 'laser' }, [0.4, 0.4]);
    syncA.end('screen', laser);
    b.clear('screen');
    syncA.sendSnapshot();
    expect(b.strokes('screen').map((s) => s.id)).toEqual([s1]);
    expect(a.strokes('screen')).toHaveLength(2);
  });
});

describe('BoardModel', () => {
  it('fades lasers out', () => {
    const { a, syncA, tick } = pair();
    const id = syncA.begin('board', { ...pen, tool: 'laser' }, [0.5, 0.5]);
    syncA.end('board', id);
    expect(a.pruneLasers()).toBe(true);
    tick(LASER_FADE_MS + 1);
    expect(a.pruneLasers()).toBe(false);
    expect(a.strokes('board')).toHaveLength(0);
  });

  it('caps points per stroke and strokes per layer', () => {
    const m = new BoardModel(() => 0);
    m.begin({ id: 'stroke01', layer: 'board', ...pen }, [0, 0], 'local');
    m.append(
      'board',
      'stroke01',
      Array.from({ length: LIMITS.BOARD_POINTS_PER_STROKE + 50 }, () => [0.5, 0.5] as [number, number]),
    );
    expect(m.strokes('board')[0]!.points.length).toBe(LIMITS.BOARD_POINTS_PER_STROKE);
    for (let i = 0; i < LIMITS.BOARD_MAX_STROKES_PER_LAYER + 5; i++) {
      m.begin({ id: `s${String(i).padStart(7, '0')}`, layer: 'board', ...pen }, [0, 0], 'remote');
    }
    expect(m.strokes('board')).toHaveLength(LIMITS.BOARD_MAX_STROKES_PER_LAYER);
  });
});

describe('containRect', () => {
  it('letterboxes like object-fit: contain', () => {
    const a = containRect(1000, 1000, 1920, 1080);
    expect(a.x).toBeCloseTo(0);
    expect(a.y).toBeCloseTo(218.75);
    expect(a.width).toBeCloseTo(1000);
    expect(a.height).toBeCloseTo(562.5);
    const b = containRect(1600, 900, 1000, 1000);
    expect([b.x, b.y, b.width, b.height]).toEqual([350, 0, 900, 900]);
  });
});
