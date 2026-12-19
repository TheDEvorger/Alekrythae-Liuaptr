import { mkdtempSync, existsSync, readFileSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  claimLauncher,
  releaseLauncher,
  restartLauncher,
  saveLauncher,
  teacherPanelUrl,
  teacherShortcut,
} from '../lib/launcher';

afterEach(() => vi.unstubAllGlobals());
async function temporary(run: (file: string) => Promise<void>) {
  const directory = mkdtempSync(path.join(tmpdir(), 'liuaptr-launch-'));
  const file = path.join(directory, 'launcher.json');
  try {
    await run(file);
  } finally {
    if (existsSync(file)) unlinkSync(file);
    rmdirSync(directory);
  }
}
describe('double-click launcher', () => {
  it('allows only one owner when two launchers start simultaneously', async () => {
    await temporary(async (file) => {
      try {
        const results = await Promise.all([claimLauncher(file), claimLauncher(file)]);
        expect(results.filter((result) => result.kind === 'owned')).toHaveLength(1);
        expect(results.filter((result) => result.kind === 'starting')).toHaveLength(1);
      } finally {
        releaseLauncher(file);
      }
    });
  });
  it('claims a startup once and does not launch a duplicate while it is starting', async () => {
    await temporary(async (file) => {
      expect((await claimLauncher(file)).kind).toBe('owned');
      expect((await claimLauncher(file)).kind).toBe('starting');
      releaseLauncher(file);
      expect(existsSync(file)).toBe(false);
    });
  });
  it('reopens only a fixed loopback URL after checking the running server identity', async () => {
    await temporary(async (file) => {
      await claimLauncher(file);
      saveLauncher(file, 8080, process.pid);
      const state = JSON.parse(readFileSync(file, 'utf8'));
      writeFileSync(file, JSON.stringify({ ...state, url: 'https://evil.example/' }));
      const fetchMock = vi
        .fn()
        .mockResolvedValue({ ok: true, json: async () => ({ app: 'alekrythae-liuaptr', pid: process.pid }) });
      vi.stubGlobal('fetch', fetchMock);
      expect(await claimLauncher(file)).toEqual({
        kind: 'running',
        port: 8080,
        launcherPid: process.pid,
        serverPid: process.pid,
      });
      expect(fetchMock.mock.calls[0]?.[0]).toBe('http://127.0.0.1:8080/host/status');
    });
  });
  it('does not delete launcher state owned by another process', async () => {
    await temporary(async (file) => {
      writeFileSync(file, JSON.stringify({ launcherPid: process.pid + 1 }));
      releaseLauncher(file);
      expect(existsSync(file)).toBe(true);
    });
  });
  it.each([
    { rooms: 0, state: 'ready', result: 'stopped', stops: true },
    { rooms: 1, state: 'ready', result: 'busy', stops: false },
    { rooms: 0, state: 'preparing', result: 'starting', stops: false },
    { rooms: 0, state: 'unavailable', result: 'stopped', stops: true },
  ])('new address: $state with $rooms rooms returns $result', async ({ rooms, state, result, stops }) => {
    await temporary(async (file) => {
      await claimLauncher(file);
      saveLauncher(file, 8080, process.pid);
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => ({
          ok: true,
          json: async () =>
            url.endsWith('/status')
              ? { app: 'alekrythae-liuaptr', pid: process.pid, sharing: { state } }
              : { ok: true, rooms },
        })),
      );
      const terminate = vi.fn();
      try {
        expect(
          await restartLauncher(
            file,
            {
              kind: 'running',
              port: 8080,
              launcherPid: process.pid,
              serverPid: process.pid,
            },
            terminate,
          ),
        ).toBe(result);
        if (stops) expect(terminate).toHaveBeenCalledWith(process.pid);
        else expect(terminate).not.toHaveBeenCalled();
      } finally {
        releaseLauncher(file);
      }
    });
  });
  it('does not stop a process whose server identity changed', async () => {
    await temporary(async (file) => {
      await claimLauncher(file);
      saveLauncher(file, 8080, process.pid);
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({
          ok: true,
          json: async () => ({ app: 'alekrythae-liuaptr', pid: process.pid + 1 }),
        })),
      );
      const terminate = vi.fn();
      try {
        expect(
          await restartLauncher(
            file,
            {
              kind: 'running',
              port: 8080,
              launcherPid: process.pid,
              serverPid: process.pid,
            },
            terminate,
          ),
        ).toBe('starting');
        expect(terminate).not.toHaveBeenCalled();
      } finally {
        releaseLauncher(file);
      }
    });
  });
  it('keeps the local shortcut free of credentials', () => {
    expect(teacherPanelUrl(8080)).toBe('http://127.0.0.1:8080/host');
    expect(teacherShortcut(8080)).not.toMatch(/ticket|password|token|#/i);
    expect(() => teacherPanelUrl(99999)).toThrow();
  });
});
