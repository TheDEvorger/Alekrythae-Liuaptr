import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { z } from 'zod';
import type { SharingStatus } from './sharing';

const bool = z
  .enum(['true', 'false', '1', '0', 'yes', 'no'])
  .transform((v) => v === 'true' || v === '1' || v === 'yes');

const csv = z.string().transform((v) =>
  v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(0).max(65535).default(8080),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** Public origin(s) the browser app is served from, e.g. https://ders.example.com */
  PUBLIC_ORIGIN: csv.optional(),
  TRUST_PROXY: bool.default(false),
  /**
   * Trust exactly N reverse-proxy hops (e.g. 1 behind a single tunnel/proxy on the same host).
   * Safer than TRUST_PROXY=true when the proxy appends to a client-supplied X-Forwarded-For.
   */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(1).max(10).optional(),

  /** >= 32 chars. Signs sessions, invites and resume tokens. */
  TOKEN_SECRET: z.string().min(32).optional(),
  /** scrypt hash created by `npm run hash-password`. */
  TEACHER_PASSWORD_HASH: z.string().startsWith('scrypt$').optional(),
  /** Dev convenience only; refused in production. */
  TEACHER_PASSWORD: z.string().min(8).optional(),
  LOCAL_TEACHER_MODE: bool.default(false),
  TEACHER_NAME: z.string().min(1).max(40).default('Öğretmen'),
  TEACHER_SESSION_HOURS: z.coerce
    .number()
    .min(1)
    .max(24 * 30)
    .default(12),

  INVITE_TTL_HOURS: z.coerce
    .number()
    .min(0.1)
    .max(24 * 30)
    .default(24),
  RECONNECT_GRACE_SECONDS: z.coerce.number().min(5).max(600).default(45),
  ROOM_IDLE_TTL_MINUTES: z.coerce
    .number()
    .min(5)
    .max(24 * 60 * 7)
    .default(180),

  /** Free public STUN servers (address discovery only; no media passes through them). */
  STUN_URLS: csv.default(['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302']),
  TURN_URLS: csv.optional(),
  TURN_SECRET: z.string().min(16).optional(),
  TURN_TTL_SECONDS: z.coerce
    .number()
    .int()
    .min(300)
    .max(7 * 24 * 3600)
    .default(12 * 3600),
  /** Cloudflare Realtime TURN (managed, free monthly allowance): key id + API token from the dashboard. */
  CLOUDFLARE_TURN_KEY_ID: z
    .string()
    .regex(/^[A-Za-z0-9_-]{8,128}$/)
    .optional(),
  CLOUDFLARE_TURN_API_TOKEN: z.string().min(16).max(512).optional(),
  /** Relay all media through TURN: hides participants' IP addresses from each other. */
  FORCE_RELAY: bool.default(false),

  WEB_DIST: z.string().optional(),
  LIVEKIT_URL: z.string().url().optional(),
  LIVEKIT_API_KEY: z.string().min(3).optional(),
  LIVEKIT_API_SECRET: z.string().min(32).optional(),
  LIVEKIT_INTERNAL_URL: z.string().url().optional(),
});

export interface AppConfig {
  env: 'development' | 'production' | 'test';
  isProduction: boolean;
  host: string;
  port: number;
  logLevel: string;
  allowedOrigins: string[];
  secureCookies: boolean;
  trustProxy: boolean | number;
  tokenSecret: string;
  teacher: {
    passwordHash?: string;
    plainPassword?: string;
    localLaunch: boolean;
    name: string;
    sessionTtlSeconds: number;
  };
  inviteTtlSeconds: number;
  reconnectGraceMs: number;
  roomIdleTtlMs: number;
  ice: {
    stunUrls: string[];
    turnUrls: string[];
    turnSecret?: string;
    turnTtlSeconds: number;
    forceRelay: boolean;
    cloudflare?: { keyId: string; apiToken: string };
  };
  webDist: string;
  warnings: string[];
  sharing?: SharingStatus;
  media?: { url: string; apiKey: string; apiSecret: string; internalUrl: string };
}

export class ConfigError extends Error {}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new ConfigError(`Invalid environment configuration:\n${details}`);
  }
  const e = parsed.data;
  const isProduction = e.NODE_ENV === 'production';
  const warnings: string[] = [];
  if (e.LOCAL_TEACHER_MODE && !['127.0.0.1', '::1', 'localhost'].includes(e.HOST)) {
    throw new ConfigError('LOCAL_TEACHER_MODE requires a loopback HOST.');
  }
  if (
    e.LOCAL_TEACHER_MODE &&
    e.PUBLIC_ORIGIN?.some((origin) => {
      try {
        const url = new URL(origin);
        return (
          !/^https?:$/.test(url.protocol) ||
          url.origin !== origin ||
          (isProduction &&
            url.protocol !== 'https:' &&
            !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
        );
      } catch {
        return true;
      }
    })
  )
    throw new ConfigError('Local launch requires canonical HTTP(S) public origins.');
  const mediaFields = [e.LIVEKIT_URL, e.LIVEKIT_API_KEY, e.LIVEKIT_API_SECRET];
  if (mediaFields.some(Boolean) && !mediaFields.every(Boolean)) {
    throw new ConfigError('LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET must be set together.');
  }
  if (e.LIVEKIT_URL && !/^wss?:\/\//.test(e.LIVEKIT_URL)) {
    throw new ConfigError('LIVEKIT_URL must use ws:// or wss://.');
  }
  if (
    isProduction &&
    e.LIVEKIT_URL?.startsWith('ws:') &&
    !/^ws:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(e.LIVEKIT_URL)
  ) {
    throw new ConfigError('Public group media requires a secure wss:// URL.');
  }

  if (isProduction) {
    const missing: string[] = [];
    if (!e.TOKEN_SECRET) missing.push('TOKEN_SECRET');
    if (!e.TEACHER_PASSWORD_HASH && !e.LOCAL_TEACHER_MODE) missing.push('TEACHER_PASSWORD_HASH');
    if (!e.PUBLIC_ORIGIN?.length) missing.push('PUBLIC_ORIGIN');
    if (missing.length) throw new ConfigError(`Missing required production settings: ${missing.join(', ')}`);
    if (e.TEACHER_PASSWORD)
      throw new ConfigError('TEACHER_PASSWORD (plain text) is not allowed in production.');
  }
  if (Boolean(e.CLOUDFLARE_TURN_KEY_ID) !== Boolean(e.CLOUDFLARE_TURN_API_TOKEN)) {
    throw new ConfigError('CLOUDFLARE_TURN_KEY_ID and CLOUDFLARE_TURN_API_TOKEN must be set together.');
  }
  const hasCoturn = Boolean(e.TURN_URLS?.length && e.TURN_SECRET);
  const cloudflareTurn =
    e.CLOUDFLARE_TURN_KEY_ID && e.CLOUDFLARE_TURN_API_TOKEN
      ? { keyId: e.CLOUDFLARE_TURN_KEY_ID, apiToken: e.CLOUDFLARE_TURN_API_TOKEN }
      : undefined;
  const hasCloudflareTurn = cloudflareTurn !== undefined;
  if (e.FORCE_RELAY && !hasCoturn && !hasCloudflareTurn) {
    throw new ConfigError(
      'FORCE_RELAY=true requires a TURN server (TURN_URLS + TURN_SECRET or Cloudflare TURN).',
    );
  }
  if (e.TURN_URLS?.length && !e.TURN_SECRET) {
    throw new ConfigError('TURN_URLS is set but TURN_SECRET is missing.');
  }

  let tokenSecret = e.TOKEN_SECRET;
  if (!tokenSecret) {
    tokenSecret = randomBytes(32).toString('base64url');
    warnings.push('TOKEN_SECRET not set: generated an ephemeral secret (sessions reset on restart).');
  }
  if (!e.TEACHER_PASSWORD_HASH && !e.TEACHER_PASSWORD && !e.LOCAL_TEACHER_MODE) {
    warnings.push('No teacher password configured. Run `npm run setup` to create one.');
  }
  if (!hasCoturn && !hasCloudflareTurn) {
    warnings.push(
      'TURN is not configured: some restrictive networks (corporate/school/4G CGNAT) may fail to connect.',
    );
  }

  const devOrigins = isProduction
    ? []
    : [
        'http://localhost:5173',
        'http://127.0.0.1:5173',
        `http://localhost:${e.PORT}`,
        `http://127.0.0.1:${e.PORT}`,
      ];
  const allowedOrigins = [...new Set([...(e.PUBLIC_ORIGIN ?? []), ...devOrigins])];

  return {
    env: e.NODE_ENV,
    isProduction,
    host: e.HOST,
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    allowedOrigins,
    secureCookies: (e.PUBLIC_ORIGIN ?? []).some((o) => o.startsWith('https://')),
    trustProxy: e.TRUST_PROXY_HOPS ?? e.TRUST_PROXY,
    tokenSecret,
    teacher: {
      passwordHash: e.TEACHER_PASSWORD_HASH,
      plainPassword: e.TEACHER_PASSWORD,
      localLaunch: e.LOCAL_TEACHER_MODE,
      name: e.TEACHER_NAME,
      sessionTtlSeconds: Math.round(e.TEACHER_SESSION_HOURS * 3600),
    },
    inviteTtlSeconds: Math.round(e.INVITE_TTL_HOURS * 3600),
    reconnectGraceMs: e.RECONNECT_GRACE_SECONDS * 1000,
    roomIdleTtlMs: e.ROOM_IDLE_TTL_MINUTES * 60_000,
    ice: {
      stunUrls: e.STUN_URLS,
      turnUrls: e.TURN_URLS ?? [],
      turnSecret: e.TURN_SECRET,
      turnTtlSeconds: e.TURN_TTL_SECONDS,
      forceRelay: e.FORCE_RELAY,
      cloudflare: cloudflareTurn,
    },
    webDist: e.WEB_DIST ?? path.resolve(import.meta.dirname, '../../web/dist'),
    warnings,
    media:
      e.LIVEKIT_URL && e.LIVEKIT_API_KEY && e.LIVEKIT_API_SECRET
        ? {
            url: e.LIVEKIT_URL,
            apiKey: e.LIVEKIT_API_KEY,
            apiSecret: e.LIVEKIT_API_SECRET,
            internalUrl: e.LIVEKIT_INTERNAL_URL ?? e.LIVEKIT_URL.replace(/^ws/, 'http'),
          }
        : undefined,
  };
}
