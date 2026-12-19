export interface BackoffOptions {
  baseMs: number;
  maxMs: number;
  jitter: number;
}

export const DEFAULT_BACKOFF: BackoffOptions = { baseMs: 400, maxMs: 8_000, jitter: 0.3 };

/** Exponential backoff with symmetric jitter (avoids reconnect stampedes after a server restart). */
export function backoffDelay(
  attempt: number,
  opts: BackoffOptions = DEFAULT_BACKOFF,
  rand = Math.random,
): number {
  const exp = Math.min(opts.maxMs, opts.baseMs * 2 ** Math.max(0, attempt));
  const spread = exp * opts.jitter;
  return Math.max(0, Math.round(exp - spread + rand() * spread * 2));
}
