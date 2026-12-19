import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { iceServerSchema, type IceServer } from '@derslink/protocol';
import type { AppConfig } from '../config';

/**
 * Ephemeral TURN credentials (coturn `use-auth-secret` / TURN REST API):
 *   username   = "<unix expiry>:<participant id>"
 *   credential = base64(HMAC-SHA1(static-auth-secret, username))
 * Credentials are scoped to one participant and expire on their own;
 * no long-lived TURN password ever reaches a browser.
 */
export function createTurnCredentials(
  secret: string,
  userId: string,
  ttlSeconds: number,
  nowMs: number = Date.now(),
): { username: string; credential: string } {
  const expiry = Math.floor(nowMs / 1000) + ttlSeconds;
  const username = `${expiry}:${userId}`;
  const credential = createHmac('sha1', secret).update(username).digest('base64');
  return { username, credential };
}

export interface IceConfig {
  iceServers: IceServer[];
  iceTransportPolicy: 'all' | 'relay';
}

export type IceConfigProvider = (participantId: string) => IceConfig;

/** Extra ICE servers whose credentials are fetched/rotated in the background (synchronous read). */
export type DynamicIceServers = () => IceServer[];

export function createIceConfigProvider(
  ice: AppConfig['ice'],
  now: () => number = Date.now,
  dynamic: DynamicIceServers = () => [],
): IceConfigProvider {
  return (participantId) => {
    const iceServers: IceServer[] = [];
    if (ice.stunUrls.length) iceServers.push({ urls: ice.stunUrls });
    if (ice.turnUrls.length && ice.turnSecret) {
      iceServers.push({
        urls: ice.turnUrls,
        ...createTurnCredentials(ice.turnSecret, participantId, ice.turnTtlSeconds, now()),
      });
    }
    iceServers.push(...dynamic());
    return { iceServers, iceTransportPolicy: ice.forceRelay ? 'relay' : 'all' };
  };
}

/* ------------------------------------------------------------------ */
/* Cloudflare Realtime TURN                                             */
/* ------------------------------------------------------------------ */

const CLOUDFLARE_TURN_API = 'https://rtc.live.cloudflare.com/v1/turn/keys';
const CLOUDFLARE_REQUEST_TIMEOUT_MS = 10_000;
const CLOUDFLARE_RETRY_MIN_MS = 30_000;
const CLOUDFLARE_RETRY_MAX_MS = 10 * 60_000;
/** Stop handing out credentials this long before they expire. */
const CLOUDFLARE_EXPIRY_MARGIN_MS = 5 * 60_000;

const cloudflareResponseSchema = z.object({
  iceServers: z.union([z.array(iceServerSchema).max(10), iceServerSchema]),
});

/**
 * Keep only TURN URLs browsers can use. Port 53 is blocked by Chromium and Firefox, and STUN is
 * already provided separately, so dropping those keeps ICE gathering fast.
 */
export function usableCloudflareServers(raw: unknown): IceServer[] {
  const parsed = cloudflareResponseSchema.safeParse(raw);
  if (!parsed.success) return [];
  const list = Array.isArray(parsed.data.iceServers) ? parsed.data.iceServers : [parsed.data.iceServers];
  const out: IceServer[] = [];
  for (const server of list) {
    if (!server.username || !server.credential) continue;
    const urls = (Array.isArray(server.urls) ? server.urls : [server.urls]).filter(
      (u) => /^turns?:/.test(u) && !/:53(\?|$)/.test(u),
    );
    if (urls.length) out.push({ urls, username: server.username, credential: server.credential });
  }
  return out;
}

export interface CloudflareTurnSource {
  /** Current credentials, or [] while none are valid. Never blocks. */
  servers: DynamicIceServers;
  /** First fetch (awaited at startup so early joiners get TURN), then background rotation. */
  start(): Promise<void>;
  stop(): void;
}

interface Logger {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
}

/**
 * Short-lived Cloudflare TURN credentials, rotated in the background at half their lifetime.
 * The long-term API token never leaves the server; browsers only receive the generated
 * username/credential, and only after the teacher has admitted them (welcome message).
 */
export function createCloudflareTurnSource(opts: {
  keyId: string;
  apiToken: string;
  ttlSeconds: number;
  log: Logger;
  fetchImpl?: typeof fetch;
  now?: () => number;
}): CloudflareTurnSource {
  const now = opts.now ?? Date.now;
  const doFetch = opts.fetchImpl ?? fetch;
  let current: IceServer[] = [];
  let expiresAt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let retryMs = CLOUDFLARE_RETRY_MIN_MS;
  let stopped = false;

  const schedule = (ms: number) => {
    if (stopped) return;
    timer = setTimeout(() => void refresh(), ms);
    timer.unref?.();
  };

  const refresh = async (): Promise<void> => {
    try {
      const res = await doFetch(
        `${CLOUDFLARE_TURN_API}/${encodeURIComponent(opts.keyId)}/credentials/generate-ice-servers`,
        {
          method: 'POST',
          headers: { authorization: `Bearer ${opts.apiToken}`, 'content-type': 'application/json' },
          body: JSON.stringify({ ttl: opts.ttlSeconds }),
          signal: AbortSignal.timeout(CLOUDFLARE_REQUEST_TIMEOUT_MS),
        },
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const servers = usableCloudflareServers(await res.json());
      if (!servers.length) throw new Error('response contained no usable TURN servers');
      current = servers;
      expiresAt = now() + opts.ttlSeconds * 1000;
      retryMs = CLOUDFLARE_RETRY_MIN_MS;
      opts.log.info({ servers: servers.length }, 'cloudflare turn credentials refreshed');
      schedule(Math.max(CLOUDFLARE_RETRY_MIN_MS, (opts.ttlSeconds * 1000) / 2));
    } catch (err) {
      opts.log.warn({ err: String(err), retryInMs: retryMs }, 'cloudflare turn credential refresh failed');
      schedule(retryMs);
      retryMs = Math.min(retryMs * 2, CLOUDFLARE_RETRY_MAX_MS);
    }
  };

  return {
    servers: () => (now() < expiresAt - CLOUDFLARE_EXPIRY_MARGIN_MS ? current : []),
    start: refresh,
    stop: () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}
