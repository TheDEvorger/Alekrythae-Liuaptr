import { mkdtempSync, mkdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ScreenMonitor } from '@derslink/protocol';
import {
  applicationCaptureState,
  classifyTools,
  formatScreenMonitor,
  readApplicationMonitor,
  parseProcessEvidence,
} from '../lib/screen-monitor';

afterEach(() => vi.unstubAllGlobals());
function snapshot(states: Array<'active' | 'inactive' | 'unknown'>): ScreenMonitor {
  return {
    app: 'alekrythae-liuaptr',
    version: 1,
    pid: 123,
    checkedAt: Date.now(),
    rooms: states.map((screen, index) => ({
      id: `room000${index}`,
      title: 'Ders',
      screen,
      lastReportedActive: screen === 'active',
      reportAgeMs: 1,
      teacherConnected: true,
      participants: [],
      waiting: 0,
    })),
  };
}
describe('read-only screen monitor', () => {
  it('distinguishes no lesson, inactive evidence, missing evidence and active capture', () => {
    expect(applicationCaptureState(snapshot([]))).toBe('no-active-lesson');
    expect(applicationCaptureState(snapshot(['inactive']))).toBe('inactive');
    expect(applicationCaptureState(snapshot(['inactive', 'unknown']))).toBe('unknown');
    expect(applicationCaptureState(snapshot(['unknown', 'active']))).toBe('active');
  });
  it('labels programs as tool evidence without deciding that they are watching', () => {
    const results = classifyTools([
      { Id: 10, ProcessName: 'AnyDesk', SessionId: 1 },
      { Id: 11, ProcessName: 'obs64', SessionId: 1 },
      { Id: 12, ProcessName: 'Zoom', SessionId: 1 },
      { Id: 13, ProcessName: 'chrome', SessionId: 1 },
      { Id: 14, ProcessName: 'not-anydesk', SessionId: 1 },
    ]);
    expect(results.map((item) => item.category)).toEqual(['remote-access', 'capture', 'conference']);
  });
  it('accepts the Windows Idle process with PID zero while checking the whole process list', () => {
    expect(
      parseProcessEvidence(
        JSON.stringify([
          { Id: 0, ProcessName: 'Idle', SessionId: 0 },
          { Id: 23, ProcessName: 'AnyDesk', SessionId: 1 },
        ]),
      ),
    ).toEqual([{ Id: 23, ProcessName: 'AnyDesk', SessionId: 1, category: 'remote-access' }]);
  });
  it('shows unavailable application and Windows checks as unknown', () => {
    const text = formatScreenMonitor(
      { state: 'unknown', reason: 'Sunucu yok.' },
      {
        checkedAt: Date.now(),
        processes: { state: 'unknown', reason: 'Erişim yok.' },
        sessions: { state: 'unknown', reason: 'Komut yok.' },
      },
    );
    expect(text).toContain('UYGULAMA: DOGRULANAMADI');
    expect(text).not.toContain('UYGULAMA: KAPALI');
    expect(text).toContain('garantisi vermez');
  });
  it.each(['valid', 'wrong-identity', 'html', 'stale', 'failure'] as const)(
    'verifies launcher identity and current JSON data: %s',
    async (mode) => {
      const root = mkdtempSync(path.join(tmpdir(), 'liuaptr-monitor-'));
      mkdirSync(path.join(root, '.cache'));
      writeFileSync(path.join(root, '.cache/launcher.json'), JSON.stringify({ serverPid: 123, port: 8080 }));
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
          if (mode === 'failure') throw new Error('offline');
          if (url.endsWith('/status'))
            return new Response(
              JSON.stringify({ app: 'alekrythae-liuaptr', pid: mode === 'wrong-identity' ? 999 : 123 }),
            );
          if (mode === 'html') return new Response('<html>old server</html>');
          return new Response(
            JSON.stringify({
              ...snapshot(['inactive']),
              checkedAt: Date.now() - (mode === 'stale' ? 30_000 : 0),
            }),
          );
        }),
      );
      try {
        expect((await readApplicationMonitor(root)).state).toBe(mode === 'valid' ? 'available' : 'unknown');
      } finally {
        unlinkSync(path.join(root, '.cache/launcher.json'));
        rmdirSync(path.join(root, '.cache'));
        rmdirSync(root);
      }
    },
  );
});
