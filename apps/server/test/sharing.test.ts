import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createServer } from 'node:net';
import { request } from 'node:http';
import { z } from 'zod';
import { buildApp, type BuiltApp } from '../src/app';
import { loadConfig } from '../src/config';
import { sharingStatusSchema } from '../src/sharing';

let built: BuiltApp | undefined;
const listingSchema = z.object({
  rooms: z.array(z.object({ id: z.string(), invitePath: z.string().optional() })),
  sharing: sharingStatusSchema,
});
afterEach(async () => built?.app.close());

describe('Cloudflare teacher panel and remote invitations', () => {
  it('waits for publication, signs in on HTTPS and creates remote invitations without local teacher access', async () => {
    const reservation = createServer();
    await new Promise<void>((resolve) => reservation.listen(0, '127.0.0.1', resolve));
    const address = reservation.address();
    if (!address || typeof address === 'string') throw new Error('No listener');
    const base = `http://127.0.0.1:${address.port}`;
    const publicOrigin = 'https://ready-lesson.trycloudflare.com';
    await new Promise<void>((resolve) => reservation.close(() => resolve()));
    const config = loadConfig({
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: String(address.port),
      PUBLIC_ORIGIN: base,
      LOCAL_TEACHER_MODE: 'true',
      TRUST_PROXY_HOPS: '1',
      TOKEN_SECRET: 's'.repeat(40),
      WEB_DIST: '/nonexistent',
      LOG_LEVEL: 'silent',
    });
    config.sharing = { state: 'preparing' };
    built = await buildApp(config, { logger: false });
    await built.app.listen({ host: '127.0.0.1', port: address.port });
    // Model Cloudflare's loopback proxy, retaining the public Host and HTTPS protocol.
    const publicRequest = (route: string, body?: string, headers: Record<string, string> = {}) =>
      new Promise<Response>((resolve, reject) => {
        const req = request(
          `${base}${route}`,
          {
            method: body === undefined ? 'GET' : 'POST',
            headers: {
              host: new URL(publicOrigin).host,
              'x-forwarded-proto': 'https',
              'x-forwarded-for': '203.0.113.1',
              origin: publicOrigin,
              ...(body === undefined ? {} : { 'content-type': 'application/json' }),
              ...headers,
            },
          },
          (response) => {
            const chunks: Buffer[] = [];
            response.on('data', (chunk: Buffer) => chunks.push(chunk));
            response.on('end', () => {
              const responseHeaders = new Headers();
              for (const [name, value] of Object.entries(response.headers)) {
                if (value !== undefined)
                  responseHeaders.set(name, Array.isArray(value) ? value.join(', ') : value);
              }
              resolve(
                new Response(Buffer.concat(chunks), {
                  status: response.statusCode,
                  headers: responseHeaders,
                }),
              );
            });
          },
        );
        req.once('error', reject);
        req.end(body);
      });
    const waiting = await (await fetch(`${base}/host`)).text();
    expect(waiting).toContain('Cloudflare bağlantısı hazırlanıyor');
    expect(waiting).not.toContain('name="ticket"');
    expect((await fetch(`${base}/api/rooms`)).status).toBe(401);
    config.sharing = { state: 'ready', origin: publicOrigin };
    const panel = await fetch(`${base}/host`);
    expect(panel.headers.get('content-security-policy')).toContain(`form-action ${publicOrigin}`);
    const html = await panel.text();
    expect(html).toContain(`action="${publicOrigin}/api/auth/launch"`);
    const ticket = /name="ticket" value="([A-Za-z0-9_-]{43})"/.exec(html)?.[1];
    expect(ticket).toBeTruthy();
    const body = new URLSearchParams({ ticket: ticket! }).toString();
    const headers = { origin: base, 'content-type': 'application/x-www-form-urlencoded' };
    // The ticket is bound to the Cloudflare destination and cannot create a local session.
    expect((await fetch(`${base}/api/auth/launch`, { method: 'POST', headers, body })).status).toBe(401);
    expect((await publicRequest('/api/auth/launch', body, { ...headers, host: 'evil.test' })).status).toBe(
      403,
    );
    expect(
      (await publicRequest('/api/auth/launch', body, { ...headers, 'x-forwarded-proto': 'http' })).status,
    ).toBe(403);
    expect((await publicRequest('/api/auth/launch', body, { ...headers, origin: publicOrigin })).status).toBe(
      401,
    );
    const login = await publicRequest('/api/auth/launch', body, headers);
    expect(login.status).toBe(303);
    const setCookie = login.headers.get('set-cookie') ?? '';
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/SameSite=Strict/);
    expect(setCookie).toMatch(/; Secure/);
    const cookie = setCookie.split(';')[0]!;
    expect((await publicRequest('/api/auth/launch', body, headers)).status).toBe(401);
    expect((await publicRequest('/host')).status).toBe(403);
    expect((await publicRequest('/api/rooms')).status).toBe(401);
    const created = await publicRequest('/api/rooms', JSON.stringify({ title: 'Uzaktan ders' }), { cookie });
    expect(created.status).toBe(201);
    const lesson = z
      .object({ room: z.object({ id: z.string() }), invitePath: z.string() })
      .parse(await created.json());
    expect(lesson.invitePath).toMatch(/^https:\/\/ready-lesson\.trycloudflare\.com\/j\/.+#/);
    const join = () =>
      publicRequest(
        '/api/invites/inspect',
        JSON.stringify({
          roomId: lesson.room.id,
          invite: new URL(lesson.invitePath).hash.slice(1),
        }),
      );
    expect((await join()).status).toBe(200);
    const socket = new WebSocket(`${base.replace('http:', 'ws:')}/ws`, { origin: publicOrigin });
    await new Promise<void>((resolve, reject) => {
      socket.once('open', () => {
        socket.close();
        resolve();
      });
      socket.once('error', reject);
    });
    config.sharing = { state: 'unavailable', message: 'Yeniden deneniyor.' };
    const offline = listingSchema.parse(
      await (await publicRequest('/api/rooms', undefined, { cookie })).json(),
    );
    expect(offline.rooms[0]!.id).toBe(lesson.room.id);
    expect(offline.rooms[0]!.invitePath).toBeUndefined();
    expect((await join()).status).toBe(403);
    expect(await (await fetch(`${base}/host`)).text()).toContain('Cloudflare bağlantısı hazırlanıyor');
  });

  it('rejects invalid or non-HTTPS publication messages', () => {
    for (const origin of [
      'http://lesson.trycloudflare.com',
      'https://evil.test',
      'https://lesson.trycloudflare.com/',
    ])
      expect(sharingStatusSchema.safeParse({ state: 'ready', origin }).success).toBe(false);
    expect(
      sharingStatusSchema.safeParse({ state: 'ready', origin: 'https://lesson.trycloudflare.com' }).success,
    ).toBe(true);
  });
});
