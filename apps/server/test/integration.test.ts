import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import type { ServerMessage } from '@derslink/protocol';
import { buildApp, type BuiltApp } from '../src/app';
import { loadConfig } from '../src/config';

/** End-to-end over real HTTP + WebSocket: login -> create lesson -> knock -> admit -> relay. */
let built: BuiltApp;
let base: string;
let origin: string;

beforeAll(async () => {
  const config = loadConfig({
    NODE_ENV: 'test',
    PORT: '0',
    TOKEN_SECRET: 'integration-secret-0123456789-abcdef',
    TEACHER_PASSWORD: 'teacher-pass-123',
    PUBLIC_ORIGIN: 'http://app.test',
    WEB_DIST: '/nonexistent',
    LOG_LEVEL: 'silent',
  });
  built = await buildApp(config, { logger: false });
  await built.app.listen({ host: '127.0.0.1', port: 0 });
  const addr = built.app.server.address();
  if (!addr || typeof addr === 'string') throw new Error('no address');
  base = `127.0.0.1:${addr.port}`;
  origin = 'http://app.test';
});

afterAll(async () => {
  await built.app.close();
});

async function api(path: string, init: RequestInit & { cookie?: string } = {}) {
  const headers = new Headers(init.headers);
  headers.set('origin', origin);
  if (init.body) headers.set('content-type', 'application/json');
  if (init.cookie) headers.set('cookie', init.cookie);
  return fetch(`http://${base}${path}`, { ...init, headers });
}

class Client {
  readonly ws: WebSocket;
  readonly inbox: ServerMessage[] = [];
  private waiters: Array<() => void> = [];
  closeCode: number | null = null;

  constructor(headers: Record<string, string> = {}) {
    this.ws = new WebSocket(`ws://${base}/ws`, { headers: { origin, ...headers } });
    this.ws.on('message', (d) => {
      this.inbox.push(JSON.parse(d.toString()) as ServerMessage);
      this.waiters.forEach((w) => w());
    });
    this.ws.on('close', (code) => {
      this.closeCode = code;
      this.waiters.forEach((w) => w());
    });
  }
  open() {
    return new Promise<void>((res, rej) => {
      this.ws.once('open', () => res());
      this.ws.once('error', rej);
    });
  }
  send(m: unknown) {
    this.ws.send(JSON.stringify(m));
  }
  async next<T extends ServerMessage['type']>(
    type: T,
    timeout = 3000,
  ): Promise<Extract<ServerMessage, { type: T }>> {
    const deadline = Date.now() + timeout;
    for (;;) {
      const idx = this.inbox.findIndex((m) => m.type === type);
      if (idx >= 0) return this.inbox.splice(idx, 1)[0] as Extract<ServerMessage, { type: T }>;
      if (Date.now() > deadline)
        throw new Error(`timeout waiting for ${type}; got ${JSON.stringify(this.inbox)}`);
      await new Promise<void>((r) => {
        this.waiters.push(r);
        setTimeout(r, 50);
      });
    }
  }
}

describe('HTTP + WebSocket integration', () => {
  let cookie = '';

  it('rejects wrong passwords and cross-origin logins', async () => {
    expect(
      (await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ password: 'nope' }) })).status,
    ).toBe(401);
    const evil = await fetch(`http://${base}/api/auth/login`, {
      method: 'POST',
      headers: { origin: 'https://evil.test', 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'teacher-pass-123' }),
    });
    expect(evil.status).toBe(403);
  });

  it('logs the teacher in with an HttpOnly SameSite=Strict cookie', async () => {
    const res = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password: 'teacher-pass-123' }),
    });
    expect(res.status).toBe(200);
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Strict/i);
    cookie = setCookie.split(';')[0]!;
    expect(await (await api('/api/auth/me', { cookie })).json()).toMatchObject({ authenticated: true });
  });

  it('protects room management', async () => {
    expect((await api('/api/rooms')).status).toBe(401);
  });

  it('runs a full lesson handshake', async () => {
    const created = await api('/api/rooms', {
      method: 'POST',
      cookie,
      body: JSON.stringify({ title: 'Fizik 101' }),
    });
    expect(created.status).toBe(201);
    const { room, invitePath } = (await created.json()) as { room: { id: string }; invitePath: string };
    const invite = invitePath.split('#')[1]!;
    expect(invitePath.startsWith(`/j/${room.id}#`)).toBe(true);

    const inspect = await api('/api/invites/inspect', {
      method: 'POST',
      body: JSON.stringify({ roomId: room.id, invite }),
    });
    expect(await inspect.json()).toMatchObject({ title: 'Fizik 101' });

    const teacher = new Client({ cookie });
    await teacher.open();
    teacher.send({ type: 'hello', v: 1, auth: { kind: 'teacher', roomId: room.id } });
    const tw = await teacher.next('welcome');
    expect(tw.self.role).toBe('teacher');

    const student = new Client();
    await student.open();
    student.send({ type: 'hello', v: 1, auth: { kind: 'invite', roomId: room.id, invite, name: 'Deniz' } });
    await student.next('lobby-waiting');
    const lobby = await teacher.next('lobby');
    const knocking = lobby.waiting.length ? lobby : await teacher.next('lobby');
    expect(knocking.waiting[0]?.name).toBe('Deniz');

    teacher.send({ type: 'admit', participantId: knocking.waiting[0]!.id });
    const sw = await student.next('welcome');
    expect(sw.peers[0]?.id).toBe(tw.self.id);
    await teacher.next('peer-joined');

    student.send({
      type: 'signal',
      to: tw.self.id,
      data: { kind: 'description', description: { type: 'offer', sdp: 'v=0\r\n' } },
    });
    const relayed = await teacher.next('signal');
    expect(relayed.from).toBe(sw.self.id);

    teacher.send({ type: 'end-room' });
    await student.next('room-ended');
    expect((await api(`/api/rooms/${room.id}`, { method: 'DELETE', cookie })).status).toBe(404);
  });

  it('refuses WebSocket upgrades from foreign origins (CSWSH)', async () => {
    const ws = new WebSocket(`ws://${base}/ws`, { headers: { origin: 'https://evil.test', cookie } });
    const status = await new Promise<number>((resolve) => {
      ws.on('unexpected-response', (_req, res) => resolve(res.statusCode ?? 0));
      ws.on('open', () => resolve(101));
    });
    expect(status).toBe(403);
  });

  it('validates every frame', async () => {
    const c = new Client();
    await c.open();
    c.send({ type: 'hello', v: 1, auth: { kind: 'teacher', roomId: '../../etc' } });
    expect((await c.next('error')).code).toBe('bad-request');
    c.ws.send('not json');
    expect((await c.next('error')).code).toBe('bad-request');
    c.ws.close();
  });

  it('sets security headers', async () => {
    const res = await api('/api/health');
    expect(res.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(res.headers.get('x-frame-options')).toBeTruthy();
    expect(res.headers.get('permissions-policy')).toContain('display-capture=(self)');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  });
});
