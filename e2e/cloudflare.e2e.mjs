/** BAT entry -> public HTTPS teacher dashboard -> remote invitation -> admit student. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import WebSocket from 'ws';
import { chromium } from 'playwright';

const ROOT = path.resolve(import.meta.dirname, '..');
const live = process.env.E2E_LIVE_CLOUDFLARE === '1';
const OUT = path.join(ROOT, 'e2e/artifacts', live ? 'cloudflare-live' : 'cloudflare');
mkdirSync(OUT, { recursive: true });
let server,
  browser,
  local,
  origin,
  logs = '',
  roomId;
const results = [];
const trace = [];
async function step(name, run) {
  await run();
  results.push(name);
  console.log(`PASS ${name}`);
}
try {
  if (live) {
    const { port } = JSON.parse(readFileSync(path.join(ROOT, '.cache/launcher.json'), 'utf8'));
    local = `http://127.0.0.1:${port}`;
    const status = await (await fetch(`${local}/host/status`)).json();
    assert.equal(status.sharing?.state, 'ready', 'Cloudflare address is not ready');
    origin = status.sharing.origin;
    assert.match(origin, /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/);
  } else {
    const reservation = createServer();
    await new Promise((resolve) => reservation.listen(0, '127.0.0.1', resolve));
    const port = reservation.address().port;
    await new Promise((resolve) => reservation.close(resolve));
    local = `http://127.0.0.1:${port}`;
    origin = 'https://classroom-launch.trycloudflare.com';
    server = spawn(process.execPath, ['apps/server/dist/index.js'], {
      cwd: ROOT,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      env: {
        ...process.env,
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: String(port),
        PUBLIC_ORIGIN: local,
        LOCAL_TEACHER_MODE: 'true',
        TRUST_PROXY_HOPS: '1',
        TOKEN_SECRET: randomBytes(32).toString('base64url'),
        STUN_URLS: '',
        LOG_LEVEL: 'silent',
      },
    });
    server.stdout.on('data', (value) => {
      logs += value;
    });
    server.stderr.on('data', (value) => {
      logs += value;
    });
    let ready = false;
    for (let i = 0; i < 100; i++) {
      if (server.exitCode !== null) throw new Error(`Server exited: ${logs}`);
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
    assert(ready, 'Server did not start');
  }
  browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
  async function context() {
    const owner = await browser.newContext({
      permissions: ['camera', 'microphone'],
      viewport: { width: 1440, height: 900 },
    });
    if (!live) {
      // HTTPS is simulated at the browser boundary; the real app receives Cloudflare proxy headers.
      await owner.route(`${origin}/**`, async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        trace.push(`${request.method()} ${url.pathname} start`);
        const response = await owner.request.fetch(`${local}${url.pathname}${url.search}`, {
          method: request.method(),
          data: request.postDataBuffer() || undefined,
          maxRedirects: 0,
          headers: {
            ...request.headers(),
            host: new URL(origin).host,
            'x-forwarded-proto': 'https',
            'x-forwarded-for': '203.0.113.2',
          },
        });
        trace.push(`${request.method()} ${url.pathname} ${response.status()}`);
        const headers = response.headers();
        if (headers.location) {
          // Playwright does not route the next request in a redirect chain. Start a new
          // navigation in this offline proxy; the live mode verifies the real 303 redirect.
          const destination = new URL(headers.location, origin).href;
          await route.fulfill({
            status: 200,
            headers: {
              'content-type': 'text/html; charset=utf-8',
              ...(headers['set-cookie'] ? { 'set-cookie': headers['set-cookie'] } : {}),
            },
            body: `<meta http-equiv="refresh" content="0;url=${destination}">`,
          });
          return;
        }
        await route.fulfill({ response, headers });
      });
      await owner.routeWebSocket(`${origin.replace('https:', 'wss:')}/ws`, async (route) => {
        const cookie = (await owner.cookies(origin))
          .map((value) => `${value.name}=${value.value}`)
          .join('; ');
        const socket = new WebSocket(`${local.replace('http:', 'ws:')}/ws`, { headers: { origin, cookie } });
        const pending = [];
        route.onMessage((message) =>
          socket.readyState === WebSocket.OPEN ? socket.send(message) : pending.push(message),
        );
        socket.on('open', () => pending.splice(0).forEach((message) => socket.send(message)));
        socket.on('message', (message) => route.send(message.toString()));
        socket.on('close', () => {
          void route.close();
        });
        socket.on('error', () => {
          void route.close();
        });
        route.onClose(() => socket.close());
      });
    }
    return owner;
  }
  const teacherContext = await context();
  const teacher = await teacherContext.newPage();
  const errors = [],
    requested = [];
  teacher.on('pageerror', (error) => errors.push(error.message));
  teacher.on('request', (request) => requested.push(request.url()));
  if (!live)
    await step('startup waits for Cloudflare and does not show a localhost dashboard', async () => {
      await teacher.goto(`${local}/host`);
      await teacher.waitForSelector('h1:has-text("Cloudflare bağlantısı hazırlanıyor")');
      assert.equal(await teacher.locator('input[aria-label="Ders başlığı"]').count(), 0);
      server.send({ state: 'ready', origin });
    });
  await step('BAT entry signs the teacher into the Cloudflare HTTPS dashboard', async () => {
    if (live) await teacher.goto(`${local}/host`);
    await teacher.waitForSelector('input[aria-label="Ders başlığı"]');
    assert.equal(teacher.url(), `${origin}/`);
    const cookie = (await teacherContext.cookies(origin)).find((value) => value.name === 'dl_session');
    assert(cookie?.httpOnly && cookie.secure);
    assert.equal(cookie.sameSite, 'Strict');
    assert(requested.every((url) => !/ticket=|password=/.test(url)));
  });
  let invitation;
  await step('a lesson shares an HTTPS Cloudflare invitation with its encryption fragment', async () => {
    const title = `Cloudflare davet testi ${Date.now()}`;
    await teacher.fill('input[aria-label="Ders başlığı"]', title);
    await teacher.locator('form button').click();
    const card = teacher.locator('.room-card').filter({ hasText: title });
    await card.waitFor();
    const share = new URL(await card.locator('a:has-text("WhatsApp ile gönder")').getAttribute('href'));
    invitation = share.searchParams.get('text').split('\n').at(-1);
    const url = new URL(invitation);
    assert.equal(url.origin, origin);
    assert.match(url.hash, /~[A-Za-z0-9_-]{43}$/);
    roomId = url.pathname.split('/').at(-1);
    await teacher.screenshot({ path: path.join(OUT, 'teacher-cloudflare.png') });
    await card.locator('button:has-text("Derse gir")').click();
    await teacher.waitForSelector('form.prejoin');
    await teacher.locator('form.prejoin button.btn--primary').click();
    await teacher.waitForSelector('text=Öğrenci bekleniyor');
  });
  const studentContext = await context();
  const student = await studentContext.newPage();
  await step('a separate student opens the remote invitation and knocks', async () => {
    await student.goto(invitation);
    await student.waitForSelector('input[autocomplete=name]');
    assert.equal(await student.evaluate(() => fetch('/api/rooms').then((r) => r.status)), 401);
    await student.fill('input[autocomplete=name]', 'Uzaktaki öğrenci');
    await student.locator('form.prejoin button.btn--primary').click();
    await student.waitForSelector('text=Öğretmeniniz sizi birazdan içeri alacak');
    await teacher.waitForSelector('text=Uzaktaki öğrenci katılmak istiyor');
  });
  await step('the teacher admits the student and both receive media', async () => {
    await teacher.locator('.knock button:has-text("Kabul et")').click();
    for (const page of [teacher, student]) {
      await page.waitForFunction(
        () => {
          const video = document.querySelector('.stage__camera video');
          return video && video.videoWidth > 0 && !video.paused;
        },
        null,
        { timeout: 30_000 },
      );
    }
    assert.deepEqual(errors, []);
    await student.screenshot({ path: path.join(OUT, 'student-cloudflare.png') });
  });
  await teacher.evaluate((id) => fetch(`/api/rooms/${id}`, { method: 'DELETE' }), roomId);
  roomId = undefined;
  await step('reopening the BAT entry returns to the Cloudflare teacher dashboard', async () => {
    await teacher.goto(`${local}/host`);
    await teacher.waitForSelector('input[aria-label="Ders başlığı"]');
    assert.equal(teacher.url(), `${origin}/`);
  });
} catch (error) {
  console.error(error);
  console.error(trace.slice(-25).join('\n'));
  console.error('Teacher page:', browser?.contexts()[0]?.pages()[0]?.url());
  process.exitCode = 1;
} finally {
  if (roomId && browser) {
    const page = browser.contexts()[0]?.pages()[0];
    await page?.evaluate((id) => fetch(`/api/rooms/${id}`, { method: 'DELETE' }), roomId).catch(() => {});
  }
  server?.kill();
  await browser?.close();
  writeFileSync(
    path.join(OUT, 'report.json'),
    JSON.stringify({ passed: !process.exitCode, results }, null, 2),
  );
}
