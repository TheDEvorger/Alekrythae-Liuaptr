import { createHash, randomBytes } from 'node:crypto';
import { LIMITS } from '@derslink/protocol';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export function localOrigin(host: string | undefined, port: number | undefined): string | null {
  if (!host || !port || !/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i.test(host)) return null;
  try {
    const url = new URL(`http://${host}`);
    return Number(url.port || 80) === port ? url.origin : null;
  } catch {
    return null;
  }
}

export function isLocalLaunchOrigin(origin: string | undefined, port: number | undefined): boolean {
  if (!origin) return false;
  try {
    const url = new URL(origin);
    return url.protocol === 'http:' && url.origin === origin && localOrigin(url.host, port) === origin;
  } catch {
    return false;
  }
}

/** Check the actual TCP peer and Host, never the proxy-derived request IP. */
export function isLocalLaunchRequest(request: {
  remoteAddress?: string;
  localPort?: number;
  host?: string;
  headers: Record<string, unknown>;
}): boolean {
  if (!LOOPBACK.has(request.remoteAddress ?? '') || !localOrigin(request.host, request.localPort))
    return false;
  return !Object.keys(request.headers).some((name) => {
    const key = name.toLowerCase();
    return (
      key === 'forwarded' || key.startsWith('x-forwarded-') || key.startsWith('cf-') || key === 'x-real-ip'
    );
  });
}

/** One-use credentials are kept hashed in memory and never written into a URL or a file. */
export class LocalLaunchTickets {
  private readonly tickets = new Map<string, { origin: string; destination: string; expires: number }>();
  constructor(private readonly now: () => number = Date.now) {}

  issue(origin: string, destination = origin): string {
    this.prune();
    while (this.tickets.size >= LIMITS.LOCAL_LAUNCH_MAX_TICKETS) {
      const oldest = this.tickets.keys().next().value;
      if (oldest) this.tickets.delete(oldest);
    }
    const ticket = randomBytes(32).toString('base64url');
    this.tickets.set(this.hash(ticket), {
      origin,
      destination,
      expires: this.now() + LIMITS.LOCAL_LAUNCH_TTL_MS,
    });
    return ticket;
  }

  consume(ticket: string, origin: string | undefined, destination = origin): boolean {
    this.prune();
    const key = this.hash(ticket),
      entry = this.tickets.get(key);
    if (!entry || entry.origin !== origin || entry.destination !== destination) return false;
    this.tickets.delete(key);
    return true;
  }

  private hash(ticket: string): string {
    return createHash('sha256').update(ticket).digest('hex');
  }
  private prune(): void {
    for (const [key, entry] of this.tickets) if (entry.expires <= this.now()) this.tickets.delete(key);
  }
}
