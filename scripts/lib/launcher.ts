import { readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createConnection, createServer, type Server } from 'node:net';
import path from 'node:path';
import { z } from 'zod';

const stateSchema = z.object({
  launcherPid: z.number().int().positive(),
  serverPid: z.number().int().positive().optional(),
  port: z.number().int().min(1).max(65535).optional(),
});
export type LauncherState = z.infer<typeof stateSchema>;
export type RunningLauncher = {
  kind: 'running';
  port: number;
  launcherPid: number;
  serverPid: number;
};
const guards = new Map<string, Server>();

function readState(file: string): LauncherState | null {
  try {
    return stateSchema.safeParse(JSON.parse(readFileSync(file, 'utf8'))).data ?? null;
  } catch {
    return null;
  }
}
export function teacherPanelUrl(port: number): string {
  return `http://127.0.0.1:${z.number().int().min(1).max(65535).parse(port)}/host`;
}

/** An OS-owned loopback socket prevents simultaneous launchers, even after a crash. */
export async function claimLauncher(file: string): Promise<{ kind: 'owned' | 'starting' } | RunningLauncher> {
  let identity = path.join(realpathSync(path.dirname(file)), path.basename(file));
  if (process.platform === 'win32') identity = identity.toLowerCase();
  const key = createHash('sha256').update(identity).digest('hex');
  const port = 20000 + (parseInt(key.slice(0, 8), 16) % 15000);
  const guard = createServer((socket) => socket.end(JSON.stringify({ key, pid: process.pid })));
  try {
    await new Promise<void>((resolve, reject) => {
      guard.once('error', reject);
      guard.listen(port, '127.0.0.1', () => {
        guard.removeListener('error', reject);
        resolve();
      });
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
    const owner = await new Promise<{ key: string; pid: number } | null>((resolve) => {
      const socket = createConnection({ host: '127.0.0.1', port });
      let body = '';
      socket.setTimeout(1000, () => {
        socket.destroy();
        resolve(null);
      });
      socket.on('data', (chunk) => {
        body += String(chunk);
        if (body.length > 1024) socket.destroy();
      });
      socket.on('error', () => resolve(null));
      socket.on('close', () => {
        try {
          resolve(z.object({ key: z.string(), pid: z.number().int() }).parse(JSON.parse(body)));
        } catch {
          resolve(null);
        }
      });
    });
    if (!owner || owner.key !== key)
      throw new Error('Launcher connection is occupied by another program.', { cause: error });
    const previous = readState(file);
    if (previous?.launcherPid === owner.pid && previous.port && previous.serverPid) {
      try {
        const response = await fetch(`${teacherPanelUrl(previous.port)}/status`, {
          redirect: 'error',
          signal: AbortSignal.timeout(1500),
        });
        const status = z
          .object({ app: z.literal('alekrythae-liuaptr'), pid: z.number().int() })
          .safeParse(await response.json());
        if (response.ok && status.success && status.data.pid === previous.serverPid) {
          return {
            kind: 'running',
            port: previous.port,
            launcherPid: previous.launcherPid,
            serverPid: previous.serverPid,
          };
        }
      } catch {
        /* the first launcher may still be starting */
      }
    }
    return { kind: 'starting' };
  }
  // The kernel releases this guard on process exit; stale JSON is just metadata.
  guard.unref();
  guards.set(file, guard);
  try {
    writeFileSync(file, JSON.stringify({ launcherPid: process.pid }), { mode: 0o600 });
    return { kind: 'owned' };
  } catch (error) {
    guards.delete(file);
    guard.close();
    throw error;
  }
}

/** Stop only the verified workspace launcher and its children, never unrelated Node processes. */
export async function restartLauncher(
  file: string,
  expected: RunningLauncher,
  terminate: (pid: number) => void = (pid) => {
    if (process.platform === 'win32') {
      const result = spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
      if (result.error || result.status !== 0)
        throw new Error('Eski başlatıcı kapatılamadı. Açık başlatıcı penceresini kapatıp tekrar deneyin.', {
          cause: result.error,
        });
    } else process.kill(pid, 'SIGTERM');
  },
): Promise<'stopped' | 'busy' | 'starting' | 'changed'> {
  const current = await claimLauncher(file);
  if (current.kind === 'owned') {
    releaseLauncher(file);
    return 'stopped'; // the previous process already exited
  }
  if (current.kind !== 'running') return 'starting';
  if (
    current.launcherPid !== expected.launcherPid ||
    current.serverPid !== expected.serverPid ||
    current.port !== expected.port
  )
    return 'changed';
  const status = await fetch(`${teacherPanelUrl(current.port)}/status`, {
    redirect: 'error',
    signal: AbortSignal.timeout(1500),
  });
  const identity = z
    .object({
      app: z.literal('alekrythae-liuaptr'),
      pid: z.literal(current.serverPid),
      sharing: z.object({ state: z.string() }).optional(),
    })
    .safeParse(await status.json());
  if (!status.ok || !identity.success) return 'changed';
  if (identity.data.sharing?.state === 'preparing') return 'starting';
  const response = await fetch(`http://127.0.0.1:${current.port}/api/health`, {
    redirect: 'error',
    signal: AbortSignal.timeout(1500),
  });
  const health = z
    .object({ ok: z.literal(true), rooms: z.number().int().nonnegative() })
    .safeParse(await response.json());
  if (!response.ok || !health.success) return 'changed';
  if (health.data.rooms > 0) return 'busy';
  const state = readState(file);
  if (state?.launcherPid !== current.launcherPid || state.serverPid !== current.serverPid) return 'changed';
  terminate(current.launcherPid);
  return 'stopped';
}
export function saveLauncher(file: string, port: number, serverPid: number): void {
  const state = stateSchema.parse({ launcherPid: process.pid, port, serverPid });
  if (!guards.has(file) || readState(file)?.launcherPid !== process.pid)
    throw new Error('Launcher ownership changed');
  writeFileSync(file, JSON.stringify(state), { mode: 0o600 });
}
export function releaseLauncher(file: string): void {
  const guard = guards.get(file);
  if (!guard) return;
  try {
    if (readState(file)?.launcherPid === process.pid) unlinkSync(file);
  } catch {
    /* already removed */
  } finally {
    guards.delete(file);
    guard.close();
  }
}
export function teacherShortcut(port: number): string {
  const url = teacherPanelUrl(port);
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8">
    <meta http-equiv="refresh" content="0;url=${url}"><title>Alekrythae-Liuaptr</title></head>
    <body><p>Panel açılıyor…</p><a href="${url}">Öğretmen panelini aç</a></body></html>`;
}
