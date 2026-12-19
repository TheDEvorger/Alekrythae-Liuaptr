/** A loopback entry opens the public teacher dashboard without a password or URL credential. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { chromium } from 'playwright';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'e2e/artifacts/launcher');
mkdirSync(OUT, { recursive: true });
const reservation = createServer();
await new Promise((resolve) => reservation.listen(0, '127.0.0.1', resolve));
const port = reservation.address().port;
await new Promise((resolve) => reservation.close(resolve));
const origin = `http://localhost:${port}`;
const local = `http://127.0.0.1:${port}`;
const environment = {
  ...process.env,
  NODE_ENV: 'production',
  HOST: '127.0.0.1',
  PORT: String(port),
  PUBLIC_ORIGIN: origin,
  LOCAL_TEACHER_MODE: 'true',
  TOKEN_SECRET: randomBytes(32).toString('base64url'),
  TEACHER_NAME: 'Local Teacher',
  STUN_URLS: '',
  LOG_LEVEL: 'silent',
};
delete environment.TEACHER_PASSWORD;
delete environment.TEACHER_PASSWORD_HASH;
delete environment.LIVEKIT_URL;
delete environment.LIVEKIT_API_KEY;
delete environment.LIVEKIT_API_SECRET;
const server = spawn(process.execPath, ['apps/server/dist/index.js'], {
  cwd: ROOT,
  env: environment,
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
});
let logs = '',
  browser;
server.stdout.on('data', (value) => {
  logs += value;
});
server.stderr.on('data', (value) => {
  logs += value;
});
const results = [];
async function step(name, run) {
  await run();
  results.push(name);
  console.log(`PASS ${name}`);
}

try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error(`Test server exited: ${logs}`);
    try {
      if ((await fetch(`${local}/api/health`)).ok) {
        ready = true;
        break;
      }
    } catch {
      /* starting */
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert(ready, 'Test server did not start');
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
  const owner = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const teacher = await owner.newPage();
  const requestedUrls = [],
    errors = [];
  teacher.on('request', (request) => requestedUrls.push(request.url()));
  teacher.on('pageerror', (error) => errors.push(error.message));
  await step('local entry crosses sites and reaches the teacher panel without a password', async () => {
    await teacher.goto(`${local}/host`);
    await teacher.waitForSelector('input[aria-label="Ders başlığı"]');
    assert.equal(teacher.url(), `${origin}/`);
    assert.equal(await teacher.locator('input[type=password]').count(), 0);
    const me = await teacher.evaluate(() => fetch('/api/auth/me').then((response) => response.json()));
    assert.equal(me.authenticated, true);
    assert.equal(me.loginMode, 'local');
    const cookie = (await owner.cookies()).find((value) => value.name === 'dl_session');
    assert(cookie?.httpOnly);
    assert.equal(cookie.sameSite, 'Strict');
    assert(
      requestedUrls.every((url) => !/ticket=|password=|#/.test(url)),
      'Credential appeared in a URL',
    );
    await teacher.screenshot({ path: path.join(OUT, 'teacher.png') });
  });
  const student = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await step('public visitors see no password field and have no teacher privileges', async () => {
    await student.goto(origin);
    await student.waitForSelector('text=Öğretmen paneliniz bilgisayarınızdan açılır');
    assert.equal(await student.locator('input[type=password]').count(), 0);
    assert.equal(await student.evaluate(() => fetch('/api/rooms').then((response) => response.status)), 401);
    assert(await student.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await student.screenshot({ path: path.join(OUT, 'public-mobile.png') });
  });
  await step('students use their invitation with no account or password step', async () => {
    const created = await teacher.evaluate(() =>
      fetch('/api/rooms', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'No password lesson' }),
      }).then((response) => response.json()),
    );
    await student.goto(`${origin}${created.invitePath}`);
    await student.waitForSelector('input[autocomplete=name]');
    assert.equal(await student.locator('input[type=password]').count(), 0);
  });
  await step('logout and reopening the local entry restores teacher access on the same server', async () => {
    await teacher.click('button:has-text("Çıkış")');
    await teacher.waitForSelector('text=Öğretmen paneliniz bilgisayarınızdan açılır');
    await teacher.goto(`${local}/host`);
    await teacher.waitForSelector('input[aria-label="Ders başlığı"]');
    assert.equal(teacher.url(), `${origin}/`);
  });
  assert.deepEqual(errors, []);
  await step('a temporary connection error offers retry instead of a password field', async () => {
    const offline = await (await browser.newContext()).newPage();
    await offline.route('**/api/auth/me', (route) => route.abort());
    await offline.goto(origin);
    await offline.waitForSelector('text=Sunucuya ulaşılamıyor.');
    assert.equal(await offline.locator('input[type=password]').count(), 0);
    await offline.unroute('**/api/auth/me');
    await offline.click('button:has-text("Yeniden dene")');
    await offline.waitForSelector('text=Öğretmen paneliniz bilgisayarınızdan açılır');
  });
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server.kill('SIGTERM');
  writeFileSync(
    path.join(OUT, 'report.json'),
    JSON.stringify({ passed: !process.exitCode, results }, null, 2),
  );
}
