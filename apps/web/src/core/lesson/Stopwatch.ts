import { LIMITS, type PeerMessage, type PeerMessageOf } from '@derslink/protocol';

export interface StopwatchState {
  /** This device's clock when counting last began; null while stopped. */
  startedAt: number | null;
  /** Time counted before `startedAt`. */
  elapsedMs: number;
}

export const IDLE_STOPWATCH: StopwatchState = { startedAt: null, elapsedMs: 0 };

/** Milliseconds counted so far; it stops at `LIMITS.STOPWATCH_MAX_MS`. */
export function stopwatchReading(s: StopwatchState, now: number): number {
  const running = s.startedAt === null ? 0 : Math.max(0, now - s.startedAt);
  return Math.min(LIMITS.STOPWATCH_MAX_MS, s.elapsedMs + running);
}

export const isStopwatchIdle = (s: StopwatchState): boolean => s.startedAt === null && !s.elapsedMs;

interface StopwatchOptions {
  send: (message: PeerMessage) => void;
  onChange: (state: StopwatchState) => void;
}

/**
 * Lesson stopwatch. The teacher's commands are broadcast; students `apply` them and then count
 * on their own clock, so nothing is sent while it runs and clock differences do not matter.
 */
export class Stopwatch {
  private state = IDLE_STOPWATCH;

  constructor(private readonly opts: StopwatchOptions) {}

  /** Starts, or resumes from where it was stopped. */
  start(): void {
    if (this.state.startedAt !== null) return;
    this.command({ startedAt: Date.now(), elapsedMs: this.state.elapsedMs });
  }

  stop(): void {
    if (this.state.startedAt === null) return;
    this.command({ startedAt: null, elapsedMs: stopwatchReading(this.state, Date.now()) });
  }

  /** Stops and returns to zero. */
  reset(): void {
    if (!isStopwatchIdle(this.state)) this.command(IDLE_STOPWATCH);
  }

  snapshot(): PeerMessageOf<'stopwatch'> {
    return {
      t: 'stopwatch',
      running: this.state.startedAt !== null,
      elapsedMs: stopwatchReading(this.state, Date.now()),
    };
  }

  apply(msg: PeerMessageOf<'stopwatch'>): void {
    this.update({ startedAt: msg.running ? Date.now() : null, elapsedMs: msg.elapsedMs });
  }

  private command(next: StopwatchState): void {
    this.update(next);
    this.opts.send(this.snapshot());
  }

  private update(next: StopwatchState): void {
    this.state = next;
    this.opts.onChange(next);
  }
}
