import { describe, expect, it, vi } from 'vitest';
import Fastify from 'fastify';
import { trustProxyOption } from '../src/app';
import { ConfigError, loadConfig } from '../src/config';
import {
  createCloudflareTurnSource,
  createIceConfigProvider,
  usableCloudflareServers,
} from '../src/security/ice';

const prodEnv = {
  NODE_ENV: 'production',
  PUBLIC_ORIGIN: 'https://ders.example.com',
  TOKEN_SECRET: 'x'.repeat(40),
  TEACHER_PASSWORD_HASH: 'scrypt$14$8$1$salt$hash',
};

const CF_RESPONSE = {
  iceServers: [
    { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.cloudflare.com:53'] },
    {
      urls: [
        'turn:turn.cloudflare.com:3478?transport=udp',
        'turn:turn.cloudflare.com:53?transport=udp',
        'turn:turn.cloudflare.com:3478?transport=tcp',
        'turns:turn.cloudflare.com:5349?transport=tcp',
        'turns:turn.cloudflare.com:443?transport=tcp',
      ],
      username: 'generated-user',
      credential: 'generated-credential',
    },
  ],
};

describe('config: proxies and TURN providers', () => {
  it('uses free public STUN servers by default', () => {
    expect(loadConfig(prodEnv).ice.stunUrls).toEqual([
      'stun:stun.cloudflare.com:3478',
      'stun:stun.l.google.com:19302',
    ]);
  });

  it('TRUST_PROXY_HOPS takes precedence over TRUST_PROXY', () => {
    expect(loadConfig({ ...prodEnv, TRUST_PROXY_HOPS: '1' }).trustProxy).toBe(1);
    expect(loadConfig({ ...prodEnv, TRUST_PROXY: 'true' }).trustProxy).toBe(true);
    expect(loadConfig(prodEnv).trustProxy).toBe(false);
  });

  it('requires both Cloudflare TURN settings together', () => {
    expect(() => loadConfig({ ...prodEnv, CLOUDFLARE_TURN_KEY_ID: 'abcdef123456' })).toThrow(ConfigError);
    const cfg = loadConfig({
      ...prodEnv,
      CLOUDFLARE_TURN_KEY_ID: 'abcdef123456',
      CLOUDFLARE_TURN_API_TOKEN: 't'.repeat(32),
    });
    expect(cfg.ice.cloudflare).toEqual({ keyId: 'abcdef123456', apiToken: 't'.repeat(32) });
    expect(cfg.warnings.some((w) => w.includes('TURN is not configured'))).toBe(false);
  });

  it('accepts FORCE_RELAY with Cloudflare TURN only', () => {
    expect(() =>
      loadConfig({
        ...prodEnv,
        FORCE_RELAY: 'true',
        CLOUDFLARE_TURN_KEY_ID: 'abcdef123456',
        CLOUDFLARE_TURN_API_TOKEN: 't'.repeat(32),
      }),
    ).not.toThrow();
    expect(() => loadConfig({ ...prodEnv, FORCE_RELAY: 'true' })).toThrow(ConfigError);
  });
});

describe('trust proxy hop count', () => {
  it('uses the address appended by the nearest proxy, ignoring spoofed X-Forwarded-For entries', async () => {
    const app = Fastify({ trustProxy: trustProxyOption(1) });
    app.get('/ip', async (req) => ({ ip: req.ip }));
    const res = await app.inject({
      url: '/ip',
      remoteAddress: '127.0.0.1',
      headers: { 'x-forwarded-for': '6.6.6.6, 203.0.113.9' },
    });
    expect(res.json()).toEqual({ ip: '203.0.113.9' });
    await app.close();
  });
});

describe('Cloudflare TURN', () => {
  it('keeps only browser-usable TURN URLs with credentials', () => {
    expect(usableCloudflareServers(CF_RESPONSE)).toEqual([
      {
        urls: [
          'turn:turn.cloudflare.com:3478?transport=udp',
          'turn:turn.cloudflare.com:3478?transport=tcp',
          'turns:turn.cloudflare.com:5349?transport=tcp',
          'turns:turn.cloudflare.com:443?transport=tcp',
        ],
        username: 'generated-user',
        credential: 'generated-credential',
      },
    ]);
  });

  it('also accepts the single-object response shape and rejects garbage', () => {
    const single = { iceServers: { urls: 'turn:turn.cloudflare.com:3478', username: 'u', credential: 'c' } };
    expect(usableCloudflareServers(single)).toHaveLength(1);
    expect(usableCloudflareServers({ iceServers: 'nope' })).toEqual([]);
    expect(usableCloudflareServers(null)).toEqual([]);
  });

  const log = { info: vi.fn(), warn: vi.fn() };

  it('fetches credentials with the API token and serves them until shortly before expiry', async () => {
    let t = 1_000_000;
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(CF_RESPONSE), { status: 201 }));
    const source = createCloudflareTurnSource({
      keyId: 'key123456',
      apiToken: 'secret-token-value',
      ttlSeconds: 3600,
      log,
      fetchImpl,
      now: () => t,
    });
    expect(source.servers()).toEqual([]);
    await source.start();
    source.stop();

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      'https://rtc.live.cloudflare.com/v1/turn/keys/key123456/credentials/generate-ice-servers',
    );
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer secret-token-value');
    expect(JSON.parse(String(init.body))).toEqual({ ttl: 3600 });

    expect(source.servers()[0]?.username).toBe('generated-user');
    t += 3600 * 1000 - 60_000; // within the expiry safety margin
    expect(source.servers()).toEqual([]);
  });

  it('degrades to STUN-only when the API fails (never throws into the signaling path)', async () => {
    const fetchImpl = vi.fn(async () => new Response('denied', { status: 401 }));
    const source = createCloudflareTurnSource({
      keyId: 'key123456',
      apiToken: 'secret-token-value',
      ttlSeconds: 3600,
      log,
      fetchImpl,
    });
    await source.start();
    source.stop();
    expect(source.servers()).toEqual([]);
    expect(log.warn).toHaveBeenCalled();

    const provider = createIceConfigProvider(loadConfig(prodEnv).ice, Date.now, source.servers);
    expect(provider('p1').iceServers).toEqual([
      { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] },
    ]);
  });
});
