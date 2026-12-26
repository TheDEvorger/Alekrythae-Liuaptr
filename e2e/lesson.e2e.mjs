/**
 * End-to-end lesson test in two real Chromium browsers (fake camera/mic):
 * teacher login -> create lesson -> student knocks -> admit -> P2P media ->
 * safety code match -> chat -> stopwatch -> whiteboard sync -> screen share -> file transfer
 * -> student page reload (session resume) -> end lesson.
 *
 *   npm run build && npm run e2e
 *
 * Requires Playwright (`npm i -D playwright && npx playwright install chromium`).
 */
import { spawn } from 'node:child_process';
import { randomBytes, scryptSync } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'e2e', 'artifacts');
const PORT = 8090;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const PASSWORD = 'e2e-teacher-password';
mkdirSync(OUT, { recursive: true });

// A non-silent input lets the test distinguish a live track from actual received audio.
const wav = Buffer.alloc(44 + 48_000 * 2);
wav.write('RIFF', 0);
wav.writeUInt32LE(wav.length - 8, 4);
wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(48_000, 24);
wav.writeUInt32LE(96_000, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write('data', 36);
wav.writeUInt32LE(wav.length - 44, 40);
for (let i = 0; i < 48_000; i++)
  wav.writeInt16LE(Math.round(7000 * Math.sin((2 * Math.PI * 440 * i) / 48_000)), 44 + i * 2);
const microphoneFile = path.join(OUT, 'microphone.wav');
writeFileSync(microphoneFile, wav);

function hash(password) {
  const salt = randomBytes(16);
  const key = scryptSync(password, salt, 32, { N: 2 ** 14, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return ['scrypt', 14, 8, 1, salt.toString('base64url'), key.toString('base64url')].join('$');
}

const results = [];
const step = async (name, fn) => {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t0 });
    console.log(`  ✔ ${name} (${Date.now() - t0} ms)`);
  } catch (err) {
    results.push({ name, ok: false, error: String(err?.message ?? err) });
    console.log(`  ✘ ${name}\n    ${String(err?.message ?? err).split('\n')[0]}`);
    throw err;
  }
};

async function startServer() {
  const server = spawn(process.execPath, ['apps/server/dist/index.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: String(PORT),
      PUBLIC_ORIGIN: ORIGIN,
      TOKEN_SECRET: randomBytes(32).toString('base64url'),
      TEACHER_PASSWORD_HASH: hash(PASSWORD),
      TEACHER_NAME: 'Ayşe Hoca',
      STUN_URLS: '',
      LOG_LEVEL: 'warn',
      RECONNECT_GRACE_SECONDS: '30',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stdout.on('data', (d) => (log += d));
  server.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(`${ORIGIN}/api/health`);
      if (r.ok) return { server, log: () => log };
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`server did not start:\n${log}`);
}

const { server, log: serverLog } = await startServer();
const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
  args: [
    '--use-fake-ui-for-media-stream',
    '--use-fake-device-for-media-stream',
    `--use-file-for-fake-audio-capture=${microphoneFile}`,
    '--auto-select-desktop-capture-source=Entire screen',
    '--autoplay-policy=no-user-gesture-required',
  ],
});

const consoleErrors = [];
async function newPage(label) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    permissions: ['camera', 'microphone', 'clipboard-read', 'clipboard-write'],
  });
  await context.addInitScript(() => {
    const Original = window.RTCPeerConnection;
    window.__rtc = [];
    window.RTCPeerConnection = class extends Original {
      constructor(...args) {
        super(...args);
        window.__rtc.push(this);
      }
    };
  });
  if (label === 'student')
    await context.addInitScript(() => {
      const play = HTMLMediaElement.prototype.play;
      window.__audioUnlocked = false;
      document.addEventListener('pointerdown', (event) => {
        if (event.target.closest?.('.audio-unlock button')) window.__audioUnlocked = true;
      });
      HTMLMediaElement.prototype.play = function () {
        if (this.tagName === 'AUDIO' && !window.__audioUnlocked) {
          this.autoplay = false;
          this.pause();
          return Promise.reject(new DOMException('Test autoplay restriction', 'NotAllowedError'));
        }
        return play.call(this);
      };
    });
  const page = await context.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(`[${label}] ${m.text()}`);
  });
  page.on('pageerror', (e) => consoleErrors.push(`[${label}] pageerror: ${e.message}`));
  return page;
}

const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });

let failed = false;
try {
  console.log('\nAlekrythae-Liuaptr E2E\n');
  const teacher = await newPage('teacher');
  const student = await newPage('student');
  let invitePath = '';

  await step('teacher login is rejected with a wrong password', async () => {
    await teacher.goto(ORIGIN);
    await teacher.fill('input[type=password]', 'wrong-password');
    await teacher.click('button:has-text("Giriş yap")');
    await teacher.waitForSelector('text=Şifre hatalı.');
  });

  await step('teacher logs in and creates a lesson', async () => {
    await teacher.fill('input[type=password]', PASSWORD);
    await teacher.click('button:has-text("Giriş yap")');
    await teacher.waitForSelector('text=Yeni ders oluştur');
    await teacher.fill('input[aria-label="Ders başlığı"]', 'Matematik — Türev');
    await teacher.click('button:has-text("Oluştur")');
    await teacher.waitForSelector('h3:has-text("Matematik — Türev")');
    const { rooms } = await teacher.evaluate(() => fetch('/api/rooms').then((r) => r.json()));
    invitePath = rooms[0].invitePath;
    if (!invitePath?.includes('#')) throw new Error('invite path missing token fragment');
    await shot(teacher, '01-dashboard');
  });

  await step('teacher passes the device check and enters', async () => {
    await teacher.click('button:has-text("Derse gir")');
    await teacher.waitForSelector('text=Derse girmeden önce');
    await teacher.waitForFunction(() => document.querySelector('.prejoin video')?.videoWidth > 0);
    await shot(teacher, '02-prejoin-teacher');
    await teacher.click('form.prejoin button.btn--primary');
    await teacher.waitForSelector('text=Öğrenci bekleniyor');
  });

  await step('student opens the invite (token removed from the address bar)', async () => {
    await student.goto(`${ORIGIN}${invitePath}`);
    await student.waitForSelector('h1:has-text("Matematik — Türev")');
    if (student.url().includes('#')) throw new Error('invite token still visible in URL');
    await student.fill('input[autocomplete=name]', 'Deniz Yılmaz');
    await shot(student, '03-prejoin-student');
    await student.click('form.prejoin button.btn--primary');
    await student.waitForSelector('text=Öğretmeniniz sizi birazdan içeri alacak');
    await shot(student, '04-lobby-student');
  });

  await step('teacher sees the knock and admits', async () => {
    await teacher.waitForSelector('text=Deniz Yılmaz katılmak istiyor');
    await shot(teacher, '05-knock');
    await teacher.click('.knock button:has-text("Kabul et")');
  });

  await step('blocked browser audio offers an explicit recovery button', async () => {
    await student.waitForSelector('.audio-unlock button');
    await student.click('.audio-unlock button');
    await student.waitForSelector('.audio-unlock', { state: 'detached' });
  });

  await step('peer-to-peer media flows both ways', async () => {
    for (const page of [teacher, student]) {
      await page.waitForFunction(
        () => {
          const v = document.querySelector('.stage__camera video');
          return v && v.videoWidth > 0 && !v.paused;
        },
        null,
        { timeout: 20_000 },
      );
      await page.waitForFunction(
        () =>
          [...document.querySelectorAll('audio')].some((a) =>
            a.srcObject?.getAudioTracks().some((t) => t.readyState === 'live'),
          ),
        null,
        { timeout: 10_000 },
      );
    }
  });

  await step('microphone packets carry non-silent audio in both directions', async () => {
    for (const page of [teacher, student]) {
      await page.waitForFunction(
        async () => {
          for (const pc of window.__rtc) {
            for (const stat of (await pc.getStats()).values()) {
              if (
                stat.type === 'inbound-rtp' &&
                stat.kind === 'audio' &&
                stat.bytesReceived > 1000 &&
                stat.totalAudioEnergy > 0.00001
              )
                return true;
            }
          }
          return false;
        },
        null,
        { timeout: 20_000 },
      );
    }
  });

  await step('an ended microphone can be reacquired during the lesson', async () => {
    await teacher.evaluate(() => {
      const sender = window.__rtc
        .flatMap((pc) => pc.getSenders())
        .find((item) => item.track?.kind === 'audio');
      sender.track.stop();
      sender.track.dispatchEvent(new Event('ended'));
    });
    await teacher.click('button[title="Sesi aç (M)"]');
    await teacher.waitForSelector('button[title="Sesi kapat (M)"]');
    await student.waitForFunction(
      async () => {
        for (const pc of window.__rtc)
          for (const stat of (await pc.getStats()).values()) {
            if (stat.type === 'inbound-rtp' && stat.kind === 'audio' && stat.audioLevel > 0.01) return true;
          }
        return false;
      },
      null,
      { timeout: 15_000 },
    );
  });

  await step('safety codes (DTLS fingerprint SAS) match on both screens', async () => {
    const t = await teacher.locator('.chip--safe .sas').innerText({ timeout: 10_000 });
    const s = await student.locator('.chip--safe .sas').innerText({ timeout: 10_000 });
    if (!t || t !== s) throw new Error(`mismatch: "${t}" vs "${s}"`);
    console.log(`    safety code: ${t}`);
  });

  await step('connection quality is measured', async () => {
    await teacher.waitForSelector('.room-header .quality', { timeout: 10_000 });
    await teacher.click('button[title="Bağlantı kalitesi"]');
    await teacher.waitForSelector('.stats dd');
    await shot(teacher, '06-teacher-live-stats');
    await teacher.click('button[title="Bağlantı kalitesi"]');
  });

  await step('chat goes peer-to-peer', async () => {
    await student.keyboard.press('c');
    await student.fill('.chat__composer textarea', 'Hocam türevde zincir kuralını tekrar anlatır mısınız?');
    await student.keyboard.press('Enter');
    await teacher.waitForSelector('.ctrl .badge');
    await teacher.keyboard.press('c');
    await teacher.waitForSelector('.msg--peer >> text=zincir kuralını');
    await teacher.fill('.chat__composer textarea', 'Tabii! Tahtaya geçelim: https://example.org/turev');
    await teacher.keyboard.press('Enter');
    await student.waitForSelector('.msg--peer a[href="https://example.org/turev"]');
  });

  await step('open chat panel fits a phone-sized screen', async () => {
    await student.setViewportSize({ width: 390, height: 844 });
    await student.waitForSelector('.room__panel .chat');
    const size = await student.evaluate(() => ({
      page: document.documentElement.scrollWidth,
      screen: window.innerWidth,
    }));
    await student.setViewportSize({ width: 1440, height: 900 });
    if (size.page > size.screen) throw new Error(`page is ${size.page}px wide on a ${size.screen}px screen`);
  });

  await step('stopwatch starts, stops and resets from the header; the student mirrors it', async () => {
    const box = '.room-header .stopwatch';
    const time = `${box} .stopwatch__time`;
    const button = (label) => `${box} button[aria-label="${label}"]`;
    const text = (page) =>
      page
        .locator(time)
        .innerText()
        .then((t) => t.trim());
    const shows = (page, pattern) =>
      page.waitForFunction(
        ([selector, source]) =>
          new RegExp(source).test(document.querySelector(selector)?.textContent.trim() ?? ''),
        [time, pattern],
        { timeout: 10_000 },
      );
    if (await student.locator(box).count()) throw new Error('student sees an unused stopwatch');
    await shows(teacher, '^00:00$');
    if (!(await teacher.locator(button('Kronometreyi sıfırla')).isDisabled()))
      throw new Error('reset is enabled on an unused stopwatch');

    await teacher.click(button('Kronometreyi başlat'));
    for (const page of [teacher, student]) await shows(page, '^00:0[2-9]$');
    if (await student.locator(`${box} button`).count()) throw new Error('student can control the stopwatch');

    await teacher.click(button('Kronometreyi durdur'));
    const stopped = await text(teacher);
    await shows(student, `^${stopped}$`);
    await teacher.waitForTimeout(1_500);
    for (const page of [teacher, student])
      if ((await text(page)) !== stopped) throw new Error('stopwatch kept counting after stop');

    await teacher.click(button('Kronometreyi sıfırla'));
    await shows(teacher, '^00:00$');
    await student.waitForSelector(box, { state: 'detached' });

    // Left running for the phone-size check, then stopped so the reload step can compare exactly.
    await teacher.click(button('Kronometreyi başlat'));
    for (const page of [teacher, student]) await shows(page, '^00:0[1-9]$');
    await shot(teacher, '06b-stopwatch-teacher');
    for (const page of [teacher, student]) {
      await page.setViewportSize({ width: 390, height: 844 });
      const fits = await page.evaluate((selector) => {
        const el = document.querySelector(selector);
        const rect = el.getBoundingClientRect();
        // Every part (time and each button) must be on top, not covered by the status chips.
        const uncovered = [...el.querySelectorAll('.stopwatch__time, button')].every((part) => {
          const r = part.getBoundingClientRect();
          return part.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        });
        return (
          document.documentElement.scrollWidth <= innerWidth &&
          rect.width > 0 &&
          rect.left >= 0 &&
          rect.right <= innerWidth &&
          uncovered
        );
      }, box);
      await shot(page, `06c-stopwatch-phone-${page === teacher ? 'teacher' : 'student'}`);
      await page.setViewportSize({ width: 1440, height: 900 });
      if (!fits) throw new Error('stopwatch does not fit a phone-sized header');
    }
    await teacher.click(button('Kronometreyi durdur'));
    await shows(student, `^${await text(teacher)}$`);
  });

  await step('whiteboard strokes sync to the student', async () => {
    await teacher.click('button[title="Tahta (B)"]');
    const canvas = teacher.locator('.board-canvas');
    await canvas.waitFor();
    const box = await canvas.boundingBox();
    await teacher.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.5);
    await teacher.mouse.down();
    for (let i = 1; i <= 30; i++) {
      await teacher.mouse.move(
        box.x + box.width * (0.2 + i * 0.02),
        box.y + box.height * (0.5 - Math.sin(i / 5) * 0.2),
      );
    }
    await teacher.mouse.up();
    await student.click('.stage-tabs button:has-text("Tahta")');
    await student.waitForFunction(
      () => {
        const c = document.querySelector('.board-canvas');
        if (!c || !c.width) return false;
        const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        for (let i = 0; i < data.length; i += 16) if (data[i] > 150 && data[i + 1] < 120) return true; // red ink
        return false;
      },
      null,
      { timeout: 10_000 },
    );
    await shot(teacher, '07-board-teacher');
    await shot(student, '08-board-student');
  });

  await step('screen share reaches the student (with annotation layer)', async () => {
    await teacher.click('.stage-tabs button:has-text("Otomatik")');
    await student.click('.stage-tabs button:has-text("Otomatik")');
    await teacher.click('button[title="Ekran paylaş (S)"]');
    try {
      await student.waitForSelector('text=Ayşe Hoca ekranını paylaşıyor', { timeout: 15_000 });
    } catch (e) {
      const errs = consoleErrors
        .filter((x) => x.includes('teacher'))
        .slice(-3)
        .join('\n');
      throw new Error(`screen share not received. ${errs}`, { cause: e });
    }
    await student.waitForFunction(() => document.querySelector('.screen-view video')?.videoWidth > 0, null, {
      timeout: 15_000,
    });
    await student.click('button[title="Ekran üzerine çiz (A)"]');
    const ov = await student.locator('.screen-view__overlay canvas').boundingBox();
    await student.mouse.move(ov.x + ov.width * 0.4, ov.y + ov.height * 0.4);
    await student.mouse.down();
    await student.mouse.move(ov.x + ov.width * 0.6, ov.y + ov.height * 0.6, { steps: 15 });
    await student.mouse.up();
    await teacher.waitForFunction(
      () => {
        const c = document.querySelector('.screen-view__overlay canvas');
        if (!c || !c.width) return false;
        const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        for (let i = 3; i < data.length; i += 16) if (data[i] > 0) return true;
        return false;
      },
      null,
      { timeout: 10_000 },
    );
    await shot(student, '09-screen-student');
    await shot(teacher, '10-screen-teacher');
  });

  await step('screen monitor confirms active capture and accepted student', async () => {
    let report;
    for (let i = 0; i < 30; i++) {
      report = await (await fetch(`${ORIGIN}/host/monitor`)).json();
      if (report.rooms.some((room) => room.screen === 'active')) break;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    const lesson = report.rooms.find((room) => room.screen === 'active');
    if (!lesson) throw new Error('Monitor did not receive active capture evidence');
    if (!lesson.participants.some((person) => person.role === 'student' && person.connected))
      throw new Error('Monitor did not list the accepted student');
    await teacher.click('button[title="Paylaşımı durdur (S)"]');
    let inactive = false;
    for (let i = 0; i < 30; i++) {
      const next = await (await fetch(`${ORIGIN}/host/monitor`)).json();
      if (next.rooms.find((room) => room.id === lesson.id)?.screen === 'inactive') {
        inactive = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    if (!inactive) throw new Error('Monitor did not observe stopped capture');
  });

  await step('file transfer requires consent and verifies integrity', async () => {
    const payload = Buffer.from('Alekrythae-Liuaptr ödev dosyası\n'.repeat(5000));
    await student.setInputFiles('.chat__composer input[type=file]', {
      name: 'odev.txt',
      mimeType: 'text/plain',
      buffer: payload,
    });
    await teacher.waitForSelector('.transfer--incoming >> text=odev.txt');
    await teacher.click('.transfer--incoming button:has-text("Kabul et")');
    await teacher.waitForSelector('.transfer--done a:has-text("İndir")', { timeout: 15_000 });
    await student.waitForSelector('.transfer--done');
    await shot(teacher, '11-file-teacher');
  });

  await step('student reload resumes the session without the waiting room', async () => {
    await student.reload();
    await student.waitForSelector('form.prejoin');
    await student.click('form.prejoin button.btn--primary');
    await student.waitForFunction(() => document.querySelector('.room-header'), null, { timeout: 15_000 });
    const lobbyShown = await teacher.locator('.knock').count();
    if (lobbyShown) throw new Error('student was sent back to the waiting room');
    for (const page of [teacher, student]) {
      await page.waitForSelector('.chip--safe', { timeout: 20_000 });
    }
    const t = await teacher.locator('.chip--safe .sas').innerText();
    const s = await student.locator('.chip--safe .sas').innerText();
    if (t !== s) throw new Error('safety code mismatch after resume');
    const time = (await teacher.locator('.stopwatch__time').innerText()).trim();
    await student.waitForSelector(`.stopwatch__time:has-text("${time}")`);
  });

  await step('teacher ends the lesson for everyone', async () => {
    await teacher.click('.ctrl--danger');
    await teacher.click('button:has-text("Dersi herkes için bitir")');
    await student.waitForSelector('text=Ders sona erdi', { timeout: 10_000 });
    await teacher.waitForSelector('text=Ders sona erdi', { timeout: 10_000 });
    await shot(student, '12-ended-student');
    const { rooms } = await teacher.evaluate(() => fetch('/api/rooms').then((r) => r.json()));
    if (rooms.length) throw new Error('room still listed after ending');
  });

  await step('a used invite no longer works', async () => {
    const page = await newPage('late');
    await page.goto(`${ORIGIN}${invitePath}`);
    await page.waitForSelector('text=Bu davet bağlantısı geçersiz');
  });
} catch {
  failed = true;
} finally {
  const csp = consoleErrors.filter((e) => /Content Security Policy|Refused to/i.test(e));
  const relevant = consoleErrors.filter(
    (e) => !/favicon|Failed to load resource: the server responded with a status of 40[134]/.test(e),
  );
  writeFileSync(path.join(OUT, 'report.json'), JSON.stringify({ results, consoleErrors: relevant }, null, 2));
  console.log(`\n${results.filter((r) => r.ok).length}/${results.length} steps passed`);
  if (csp.length) {
    failed = true;
    console.log('CSP violations:\n  ' + csp.join('\n  '));
  }
  if (relevant.length)
    console.log(`console errors (${relevant.length}):\n  ` + relevant.slice(0, 10).join('\n  '));
  if (failed) console.log('\nserver log tail:\n' + serverLog().split('\n').slice(-20).join('\n'));
  await browser.close();
  server.kill('SIGTERM');
  process.exit(failed ? 1 : 0);
}
