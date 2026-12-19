import { get as httpGet } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { CAPTURE_REPORT_MAX_AGE_MS } from '@derslink/protocol';
import { buildApp, type BuiltApp } from '../src/app';
import { loadConfig } from '../src/config';
import { screenMonitorSnapshot } from '../src/http/monitor';
import { RoomRegistry } from '../src/rooms/room-registry';
import type { Session } from '../src/rooms/room';

let built: BuiltApp | undefined;
afterEach(async () => built?.app.close());
function lesson(active?: boolean, connected = true) {
  const rooms = new RoomRegistry((prefix = '') => `${prefix}monitor01`);
  const room = rooms.create('Denetim dersi');
  const teacher: Session = {
    roomId: room.id,
    status: 'member',
    graceTimer: null,
    participant: { id: 'teacher01', name: 'Öğretmen', role: 'teacher' },
    conn: connected ? { id: 'conn01', remoteAddress: '127.0.0.1', send: () => {}, close: () => {} } : null,
    ...(active === undefined ? {} : { captureReport: { active, receivedAt: 1000 } }),
  };
  room.members.set(teacher.participant.id, teacher);
  return { rooms, room, teacher };
}
describe('screen-monitor evidence', () => {
  it('never labels a missing capture report as inactive', () => {
    const { rooms } = lesson();
    expect(screenMonitorSnapshot(rooms, 1000).rooms[0]).toMatchObject({
      screen: 'unknown',
      lastReportedActive: null,
      reportAgeMs: null,
    });
  });
  it.each([true, false])('reports fresh browser capture state %s', (active) => {
    const { rooms } = lesson(active);
    expect(screenMonitorSnapshot(rooms, 1001).rooms[0]?.screen).toBe(active ? 'active' : 'inactive');
  });
  it.each([true, false])('makes stale state %s unknown instead of trusting old evidence', (active) => {
    const { rooms } = lesson(active);
    expect(screenMonitorSnapshot(rooms, 1000 + CAPTURE_REPORT_MAX_AGE_MS + 1).rooms[0]).toMatchObject({
      screen: 'unknown',
      lastReportedActive: active,
    });
  });
  it('invalidates a fresh report as soon as its signaling connection is lost', () => {
    const { rooms } = lesson(false, false);
    expect(screenMonitorSnapshot(rooms, 1001).rooms[0]?.screen).toBe('unknown');
  });
  it('does not count waiting students as connected classroom participants', () => {
    const { rooms, room, teacher } = lesson(true);
    room.lobby.set('student01', {
      ...teacher,
      status: 'lobby',
      participant: { id: 'student01', role: 'student', name: 'Bekleyen' },
    });
    expect(screenMonitorSnapshot(rooms, 1001).rooms[0]).toMatchObject({
      waiting: 1,
      participants: [{ name: 'Öğretmen' }],
    });
  });
  it('keeps diagnostic data on loopback and rejects public Hosts and forwarded requests', async () => {
    built = await buildApp(
      loadConfig({
        NODE_ENV: 'test',
        HOST: '127.0.0.1',
        PORT: '0',
        LOG_LEVEL: 'silent',
        WEB_DIST: '/nonexistent',
      }),
      { logger: false },
    );
    await built.app.listen({ host: '127.0.0.1', port: 0 });
    const address = built.app.server.address();
    if (!address || typeof address === 'string') throw new Error('No listener');
    const url = `http://127.0.0.1:${address.port}/host/monitor`;
    const response = await fetch(url);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toMatchObject({
      app: 'alekrythae-liuaptr',
      version: 1,
      pid: process.pid,
      rooms: [],
    });
    for (const headers of [
      { Host: 'remote.trycloudflare.com' },
      { 'x-forwarded-for': '127.0.0.1' },
      { 'cf-ray': 'test' },
    ]) {
      const status = await new Promise<number>((resolve, reject) => {
        httpGet(url, { headers }, (reply) => {
          reply.resume();
          resolve(reply.statusCode ?? 0);
        }).on('error', reject);
      });
      expect(status).toBe(403);
    }
  });
});
