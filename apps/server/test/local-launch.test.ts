import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { get as httpGet } from 'node:http';
import { LIMITS } from '@derslink/protocol';
import { buildApp, type BuiltApp } from '../src/app';
import { loadConfig } from '../src/config';
import { isLocalLaunchRequest, LocalLaunchTickets, localOrigin } from '../src/security/local-launch';

describe('local teacher access boundaries', () => {
  it('requires a real loopback peer and a matching canonical Host and port', () => {
    const request = { remoteAddress: '127.0.0.1', localPort: 8080, host: '127.0.0.1:8080', headers: {} };
    expect(isLocalLaunchRequest(request)).toBe(true);
    expect(isLocalLaunchRequest({ ...request, remoteAddress: '203.0.113.1' })).toBe(false);
    for (const host of [
      'public.example:8080',
      '127.0.0.1.evil.test:8080',
      'localhost:99999',
      'localhost:8081',
    ]) {
      expect(isLocalLaunchRequest({ ...request, host })).toBe(false);
    }
    expect(localOrigin('localhost:99999', 8080)).toBeNull();
    for (const header of [
      'forwarded',
      'x-forwarded-for',
      'x-forwarded-host',
      'x-forwarded-proto',
      'cf-ray',
      'cf-connecting-ip',
      'x-real-ip',
    ]) {
      expect(isLocalLaunchRequest({ ...request, headers: { [header]: '127.0.0.1' } })).toBe(false);
    }
  });
  it('binds one-use tickets to the issuer origin and expires old tickets', () => {
    let now = 0;
    const tickets = new LocalLaunchTickets(() => now);
    const origin = 'http://127.0.0.1:8080';
    const ticket = tickets.issue(origin);
    expect(tickets.consume(ticket, 'http://evil.test')).toBe(false);
    expect(tickets.consume(ticket, origin)).toBe(true);
    expect(tickets.consume(ticket, origin)).toBe(false);
    const expired = tickets.issue(origin);
    now += LIMITS.LOCAL_LAUNCH_TTL_MS;
    expect(tickets.consume(expired, origin)).toBe(false);
    const oldest = tickets.issue(origin);
    for (let i = 0; i < LIMITS.LOCAL_LAUNCH_MAX_TICKETS; i++) tickets.issue(origin);
    expect(tickets.consume(oldest, origin)).toBe(false);
  });
  it('permits production without a password only for loopback launch mode', () => {
    const settings = {
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PUBLIC_ORIGIN: 'https://public.example',
      TOKEN_SECRET: 's'.repeat(40),
      LOCAL_TEACHER_MODE: 'true',
    };
    expect(loadConfig(settings).teacher.localLaunch).toBe(true);
    expect(() => loadConfig({ ...settings, HOST: '0.0.0.0' })).toThrow(/loopback/);
    expect(() => loadConfig({ ...settings, LOCAL_TEACHER_MODE: 'false' })).toThrow(/TEACHER_PASSWORD_HASH/);
    expect(() => loadConfig({ ...settings, PUBLIC_ORIGIN: 'http://public.example' })).toThrow(
      /public origins/,
    );
  });
  it('binds a public launch ticket to its exact destination', () => {
    const tickets = new LocalLaunchTickets();
    const issuer = 'http://127.0.0.1:8080';
    const destination = 'https://lesson.trycloudflare.com';
    const ticket = tickets.issue(issuer, destination);
    expect(tickets.consume(ticket, issuer, issuer)).toBe(false);
    expect(tickets.consume(ticket, issuer, 'https://other.trycloudflare.com')).toBe(false);
    expect(tickets.consume(ticket, issuer, destination)).toBe(true);
    expect(tickets.consume(ticket, issuer, destination)).toBe(false);
  });
});

describe('passwordless launch over real HTTP', () => {
  let built: BuiltApp, base: string;
  const publicOrigin = 'https://public.example';
  beforeAll(async () => {
    built = await buildApp(
      loadConfig({
        NODE_ENV: 'test',
        HOST: '127.0.0.1',
        PORT: '0',
        LOCAL_TEACHER_MODE: 'true',
        PUBLIC_ORIGIN: publicOrigin,
        TOKEN_SECRET: 's'.repeat(40),
        WEB_DIST: '/nonexistent',
        LOG_LEVEL: 'silent',
      }),
      { logger: false },
    );
    await built.app.listen({ host: '127.0.0.1', port: 0 });
    const address = built.app.server.address();
    if (!address || typeof address === 'string') throw new Error('No test listener');
    base = `http://127.0.0.1:${address.port}`;
  });
  afterAll(async () => {
    await built?.app.close();
  });

  async function ticket() {
    const response = await fetch(`${base}/host`);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('content-security-policy')).toContain(`form-action ${publicOrigin}`);
    const html = await response.text();
    const value = /name="ticket" value="([A-Za-z0-9_-]{43})"/.exec(html)?.[1];
    expect(value).toBeTruthy();
    return value!;
  }
  const redeem = (value: string, origin = base) =>
    fetch(`${base}/api/auth/launch`, {
      method: 'POST',
      redirect: 'manual',
      headers: { origin, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ticket: value }),
    });

  it('public visitors do not gain teacher authority or a password prompt mode', async () => {
    const me = await (await fetch(`${base}/api/auth/me`)).json();
    expect(me).toMatchObject({ authenticated: false, loginMode: 'local' });
    expect((await fetch(`${base}/api/rooms`)).status).toBe(401);
    expect(
      (
        await fetch(`${base}/api/auth/login`, {
          method: 'POST',
          headers: { origin: publicOrigin, 'content-type': 'application/json' },
          body: JSON.stringify({ password: 'any-password' }),
        })
      ).status,
    ).toBe(404);
  });
  it('rejects public Host and proxy headers on every local route', async () => {
    const status = (route: string, headers: Record<string, string>) =>
      new Promise<number>((resolve, reject) => {
        httpGet(`${base}${route}`, { headers }, (response) => {
          response.resume();
          resolve(response.statusCode ?? 0);
        }).on('error', reject);
      });
    for (const path of ['/host', '/host/start.js', '/host/status']) {
      expect(await status(path, { Host: 'public.example' })).toBe(403);
      expect((await fetch(`${base}${path}`, { headers: { 'cf-connecting-ip': '127.0.0.1' } })).status).toBe(
        403,
      );
      expect((await fetch(`${base}${path}`, { headers: { 'x-forwarded-for': '127.0.0.1' } })).status).toBe(
        403,
      );
    }
  });
  it('rejects foreign Origin, replay and random tickets and creates an authorized cookie', async () => {
    const value = await ticket();
    expect((await redeem(value, 'https://evil.test')).status).toBe(403);
    expect((await redeem('a'.repeat(43))).status).toBe(401);
    const response = await redeem(value);
    expect(response.status).toBe(303);
    const cookie = response.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect((await redeem(value)).status).toBe(401);
    expect((await fetch(`${base}/api/rooms`, { headers: { cookie: cookie.split(';')[0]! } })).status).toBe(
      200,
    );
  });
  it('does not allow the local Origin exemption on other API routes', async () => {
    expect(
      (
        await fetch(`${base}/api/rooms`, {
          method: 'POST',
          headers: { origin: base, 'content-type': 'application/json' },
          body: JSON.stringify({ title: 'Unauthorized' }),
        })
      ).status,
    ).toBe(403);
  });
});
