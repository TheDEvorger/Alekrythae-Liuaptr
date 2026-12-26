import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIMITS, peerMessageSchema, type PeerMessage } from '@derslink/protocol';
import {
  IDLE_STOPWATCH,
  Stopwatch,
  isStopwatchIdle,
  stopwatchReading,
  type StopwatchState,
} from '../src/core/lesson/Stopwatch';

function make() {
  let state: StopwatchState = IDLE_STOPWATCH;
  const sent: PeerMessage[] = [];
  const stopwatch = new Stopwatch({
    send: (m) => sent.push(peerMessageSchema.parse(m)),
    onChange: (s) => (state = s),
  });
  return { stopwatch, sent, state: () => state, reads: () => stopwatchReading(state, Date.now()) };
}

describe('Stopwatch', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('starts, stops, resumes and resets to zero', () => {
    const t = make();
    expect(isStopwatchIdle(t.state())).toBe(true);
    t.stopwatch.start();
    vi.advanceTimersByTime(5_000);
    t.stopwatch.stop();
    vi.advanceTimersByTime(60_000);
    expect(t.reads()).toBe(5_000);
    t.stopwatch.start();
    vi.advanceTimersByTime(2_000);
    expect(t.reads()).toBe(7_000);
    t.stopwatch.reset();
    vi.advanceTimersByTime(3_000);
    expect(t.reads()).toBe(0);
    expect(isStopwatchIdle(t.state())).toBe(true);
    t.stopwatch.start();
    vi.advanceTimersByTime(1_000);
    expect(t.reads()).toBe(1_000);
  });

  it('sends only real changes', () => {
    const t = make();
    t.stopwatch.stop();
    t.stopwatch.reset();
    expect(t.sent).toEqual([]);
    t.stopwatch.start();
    t.stopwatch.start();
    vi.advanceTimersByTime(4_000);
    t.stopwatch.stop();
    t.stopwatch.stop();
    t.stopwatch.reset();
    t.stopwatch.reset();
    expect(t.sent).toEqual([
      { t: 'stopwatch', running: true, elapsedMs: 0 },
      { t: 'stopwatch', running: false, elapsedMs: 4_000 },
      { t: 'stopwatch', running: false, elapsedMs: 0 },
    ]);
  });

  it('keeps a student in step, including one that joins late, without echoing back', () => {
    const teacher = make();
    const student = make();
    teacher.stopwatch.start();
    vi.advanceTimersByTime(20_000);
    student.stopwatch.apply(teacher.stopwatch.snapshot());
    expect(student.reads()).toBe(20_000);
    vi.advanceTimersByTime(10_000);
    expect(student.reads()).toBe(30_000);
    teacher.stopwatch.stop();
    student.stopwatch.apply(teacher.stopwatch.snapshot());
    vi.advanceTimersByTime(10_000);
    expect(student.reads()).toBe(30_000);
    teacher.stopwatch.reset();
    student.stopwatch.apply(teacher.stopwatch.snapshot());
    expect(isStopwatchIdle(student.state())).toBe(true);
    expect(student.sent).toEqual([]);
  });

  it('stops counting at the protocol limit', () => {
    const t = make();
    t.stopwatch.apply({ t: 'stopwatch', running: true, elapsedMs: LIMITS.STOPWATCH_MAX_MS - 1_000 });
    vi.advanceTimersByTime(5_000);
    expect(t.reads()).toBe(LIMITS.STOPWATCH_MAX_MS);
    expect(peerMessageSchema.safeParse(t.stopwatch.snapshot()).success).toBe(true);
  });
});
