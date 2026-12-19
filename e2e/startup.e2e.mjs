/** Exercise the actual launcher with a broken tunnel, reopening and forced parent exit. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { chromium } from 'playwright';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'e2e/artifacts/startup');
const STATE = path.join(ROOT, '.cache/launcher.json');
const SHORTCUT = path.join(ROOT, 'Alekrythae-Liuaptr-Ogretmen.html');
const originalShortcut = existsSync(SHORTCUT) ? readFileSync(SHORTCUT) : undefined;
mkdirSync(OUT, { recursive: true });
const reservation = createServer();
await new Promise((resolve) => reservation.listen(0, '127.0.0.1', resolve));
const port = reservation.address().port;
await new Promise((resolve) => reservation.close(resolve));
const base = `http://127.0.0.1:${port}`;
// Node passes the binary version check, then rejects cloudflared's arguments immediately.
// This tests unavailable internet sharing without depending on any external service.
const environment = { ...process.env, CLOUDFLARED_BIN: process.execPath };
const start = () =>
  spawn(process.execPath, ['--import', 'tsx', 'scripts/share.ts', '--no-open', '--port', String(port)], {
    cwd: ROOT,
    env: environment,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
const launcher = start();
let logs = '',
  browser;
launcher.stdout.on('data', (data) => {
  logs += data;
});
launcher.stderr.on('data', (data) => {
  logs += data;
});
const results = [];
async function until(check, timeout = 15_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Condition timed out. Launcher output:\n${logs}`);
}
async function step(name, run) {
  await run();
  results.push(name);
  console.log(`PASS ${name}`);
}
try {
  await until(async () => {
    if (launcher.exitCode !== null) throw new Error(`Launcher exited: ${logs}`);
    return existsSync(STATE) && JSON.parse(readFileSync(STATE, 'utf8')).port === port;
  });
  const state = JSON.parse(readFileSync(STATE, 'utf8'));
  assert.equal(state.launcherPid, launcher.pid);
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
  const context = await browser.newContext();
  const teacher = await context.newPage();
  const errors = [];
  teacher.on('pageerror', (error) => errors.push(error.message));
  await step('launcher waits for Cloudflare instead of opening a localhost teacher dashboard', async () => {
    await teacher.goto(`${base}/host`);
    await teacher.waitForSelector('h1:has-text("Cloudflare bağlantısı hazırlanıyor")');
    assert.equal(teacher.url(), `${base}/host`);
    assert.equal(await teacher.locator('input[type=password]').count(), 0);
    await teacher.waitForSelector('text=Cloudflare bağlantısı henüz kurulamadı.');
    assert.equal(launcher.exitCode, null);
    assert(readFileSync(SHORTCUT, 'utf8').includes(`${base}/host`));
  });
  await step('no localhost lesson or invitation is offered during an outage', async () => {
    assert.equal(await teacher.locator('input[aria-label="Ders başlığı"]').count(), 0);
    assert.equal(await teacher.locator('a:has-text("WhatsApp ile gönder")').count(), 0);
    const status = await teacher.evaluate(() => fetch('/host/status').then((response) => response.json()));
    assert.equal(status.sharing.state, 'unavailable');
    assert.equal(await teacher.evaluate(() => fetch('/api/rooms').then((response) => response.status)), 401);
    await teacher.screenshot({ path: path.join(OUT, 'local-panel.png') });
  });
  await step('reopening reuses the same server and Cloudflare wait screen', async () => {
    const duplicate = start();
    let duplicateOutput = '';
    duplicate.stdout.on('data', (data) => {
      duplicateOutput += data;
    });
    duplicate.stderr.on('data', (data) => {
      duplicateOutput += data;
    });
    const timer = setTimeout(() => duplicate.kill(), 15_000);
    const code = await new Promise((resolve, reject) => {
      duplicate.once('exit', resolve);
      duplicate.once('error', reject);
    }).finally(() => clearTimeout(timer));
    assert.equal(code, 0, duplicateOutput);
    assert.equal(JSON.parse(readFileSync(STATE, 'utf8')).serverPid, state.serverPid);
    await teacher.goto(`${base}/host`);
    await teacher.waitForSelector('h1:has-text("Cloudflare bağlantısı hazırlanıyor")');
    assert.deepEqual(errors, []);
  });
  await step('closing the launcher closes its server and releases the port', async () => {
    launcher.kill();
    await until(async () => {
      try {
        await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(500) });
        return false;
      } catch {
        return true;
      }
    });
  });
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  launcher.kill();
  await browser?.close();
  if (originalShortcut) writeFileSync(SHORTCUT, originalShortcut);
  if (existsSync(STATE) && JSON.parse(readFileSync(STATE, 'utf8')).launcherPid === launcher.pid)
    unlinkSync(STATE);
  writeFileSync(
    path.join(OUT, 'report.json'),
    JSON.stringify({ passed: !process.exitCode, results }, null, 2),
  );
}
