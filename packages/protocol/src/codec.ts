import type { z } from 'zod';

export type DecodeResult<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * Size-checked JSON decode + schema validation. Never throws:
 * every inbound frame from the network goes through here.
 */
export function decodeJson<S extends z.ZodType>(
  schema: S,
  raw: string,
  maxBytes: number,
): DecodeResult<z.output<S>> {
  if (raw.length > maxBytes) return { ok: false, error: 'message too large' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'invalid json' };
  }
  const result = schema.safeParse(parsed);
  if (!result.success) {
    const issue = result.error.issues[0];
    return { ok: false, error: issue ? `${issue.path.join('.') || '(root)'}: ${issue.message}` : 'invalid' };
  }
  return { ok: true, value: result.data };
}
