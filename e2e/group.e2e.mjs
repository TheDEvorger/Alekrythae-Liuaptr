/** Real SFU regression: admission, encrypted group media, audio energy, data, reload and moderation. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, scryptSync } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'e2e/artifacts/group');
const ORIGIN = 'http://127.0.0.1:8092';
const COUNT = Number(process.env.GROUP_STUDENTS ?? 3);
assert(Number.isInteger(COUNT) && COUNT >= 2 && COUNT <= 50);
mkdirSync(OUT, { recursive: true });
const key = randomBytes(32).toString('base64url');
const salt = randomBytes(16);
const password = 'group-e2e-test-password';
const hash = [
  'scrypt',
  14,
  8,
  1,
  salt.toString('base64url'),
  scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 }).toString('base64url'),
].join('$');
const children = [];
const logs = [];
const results = [];
let browser;

function start(command, args, env = {}) {
  const child = spawn(command, args, {
    cwd: ROOT,
    windowsHide: true,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.on('error', (error) => logs.push(String(error)));
  child.stdout.on('data', (data) => logs.push(String(data)));
  child.stderr.on('data', (data) => logs.push(String(data)));
  children.push(child);
  return child;
}
async function ready(url, child) {
  for (let i = 0; i < 150; i++) {
    if (child.exitCode !== null) throw new Error(`Service exited: ${logs.slice(-10).join('')}`);
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* starting */
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Service not ready: ${logs.slice(-10).join('')}`);
}
async function step(name, run) {
  const started = Date.now();
  await run();
  results.push({ name, ms: Date.now() - started });
  console.log(`PASS ${name}`);
}
async function audioReceived(page, minimum) {
  await page.waitForFunction(
    async (min) => {
      let count = 0;
      for (const pc of window.__rtc)
        for (const stat of (await pc.getStats()).values()) {
          if (
            stat.type === 'inbound-rtp' &&
            stat.kind === 'audio' &&
            stat.bytesReceived > 1000 &&
            stat.totalAudioEnergy > 0.00001
          )
            count++;
        }
      return count >= min;
    },
    minimum,
    { timeout: 30000 },
  );
  await page.waitForFunction(
    (min) =>
      [...document.querySelectorAll('audio')].filter((audio) => !audio.paused && audio.currentTime > 0)
        .length >= min,
    minimum,
  );
}

try {
  const config = path.join(OUT, 'livekit.yaml');
  writeFileSync(
    config,
    `port: 7890\nbind_addresses: [127.0.0.1]\nrtc:\n  node_ip: 127.0.0.1\n  tcp_port: 7891\n  udp_port: 7892\n  use_external_ip: false\nkeys:\n  group-test: ${key}\nroom:\n  max_participants: 51\ntoken_revocation:\n  enabled: true\n  ttl: 11m10s\nlogging:\n  level: error\n`,
  );
  const media = start(process.env.LIVEKIT_SERVER_BIN || 'livekit-server', ['--config', config]);
  await ready('http://127.0.0.1:7890', media);
  const server = start(process.execPath, ['apps/server/dist/index.js'], {
    NODE_ENV: 'production',
    HOST: '127.0.0.1',
    PORT: '8092',
    PUBLIC_ORIGIN: ORIGIN,
    TOKEN_SECRET: randomBytes(32).toString('base64url'),
    TEACHER_PASSWORD_HASH: hash,
    TEACHER_NAME: 'Group Teacher',
    STUN_URLS: '',
    LOG_LEVEL: 'warn',
    LIVEKIT_URL: 'ws://127.0.0.1:7890',
    LIVEKIT_API_KEY: 'group-test',
    LIVEKIT_API_SECRET: key,
    LIVEKIT_INTERNAL_URL: 'http://127.0.0.1:7890',
  });
  await ready(`${ORIGIN}/api/health`, server);
  const wav = Buffer.alloc(44 + 48000 * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(48000, 24);
  wav.writeUInt32LE(96000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  for (let i = 0; i < 48000; i++)
    wav.writeInt16LE(Math.round(7000 * Math.sin((2 * Math.PI * 440 * i) / 48000)), 44 + i * 2);
  const microphone = path.join(OUT, 'microphone.wav');
  writeFileSync(microphone, wav);
  browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${microphone}`,
      '--autoplay-policy=no-user-gesture-required',
      '--auto-select-desktop-capture-source=Entire screen',
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
    ],
  });

  async function page(student = false, listenOnly = false) {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      permissions: ['camera', 'microphone', 'clipboard-read', 'clipboard-write'],
    });
    await context.addInitScript(
      ({ large, listenOnly }) => {
        const Original = window.RTCPeerConnection;
        const OriginalWorker = window.Worker;
        window.__workers = [];
        window.Worker = class extends OriginalWorker {
          constructor(...args) {
            super(...args);
            window.__workers.push(this);
          }
        };
        window.__rtc = [];
        window.RTCPeerConnection = class extends Original {
          constructor(...args) {
            super(...args);
            window.__rtc.push(this);
          }
        };
        const OriginalSocket = window.WebSocket;
        window.WebSocket = class extends OriginalSocket {
          constructor(...args) {
            super(...args);
            if (String(args[0]).endsWith('/ws'))
              this.addEventListener('message', (event) => {
                if (typeof event.data !== 'string') return;
                const message = JSON.parse(event.data);
                if (message.type === 'welcome') window.__mediaToken = message.media?.token;
              });
          }
        };
        if (large) {
          const capture = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
          navigator.mediaDevices.getUserMedia = (constraints) =>
            constraints.video || (listenOnly && constraints.audio)
              ? Promise.reject(
                  new DOMException('Capacity run: camera off, extra students listen', 'NotFoundError'),
                )
              : capture(constraints);
        }
      },
      { student, large: COUNT > 4, listenOnly },
    );
    const view = await context.newPage();
    view.on('pageerror', (error) => logs.push(`BROWSER ${error}`));
    return view;
  }
  const teacher = await page();
  let invite, roomId;
  await step('teacher creates an encrypted group lesson', async () => {
    await teacher.goto(ORIGIN);
    await teacher.fill('input[type=password]', password);
    await teacher.click('form button.btn--primary');
    await teacher.waitForSelector('input[aria-label="Ders başlığı"]');
    await teacher.fill('input[aria-label="Ders başlığı"]', 'Group regression');
    await teacher.click('button:has-text("Oluştur")');
    await teacher.waitForSelector('h3:has-text("Group regression")');
    const { rooms } = await teacher.evaluate(() => fetch('/api/rooms').then((response) => response.json()));
    roomId = rooms[0].id;
    const secret = await teacher.evaluate((id) => localStorage.getItem(`liuaptr:encryption:${id}`), roomId);
    assert(secret?.length === 43);
    invite = `${rooms[0].invitePath}~${secret}`;
    await teacher.click('button:has-text("Derse gir")');
    await teacher.waitForSelector('form.prejoin button.btn--primary:enabled');
    await teacher.click('form.prejoin button.btn--primary');
    await teacher.waitForSelector('.room-header');
  });
  const students = [];
  await step(`${COUNT} students are admitted without replacing existing connections`, async () => {
    for (let i = 0; i < COUNT; i++) {
      const student = await page(true, COUNT > 4 && i >= 2 && process.env.GROUP_ALL_MICROPHONES !== '1');
      students.push(student);
      await student.goto(`${ORIGIN}${invite}`);
      await student.fill('input[autocomplete=name]', `Student ${i + 1}`);
      await student.waitForSelector('form.prejoin button.btn--primary:enabled');
      await student.click('form.prejoin button.btn--primary');
      await teacher.waitForSelector('.knock');
      await teacher.click('.knock button:has-text("Kabul et")');
      await student.waitForSelector('.room-header');
      await teacher.waitForFunction(
        (count) => document.querySelectorAll('.participant-card').length === count,
        i + 1,
      );
      console.log(`Admitted student ${i + 1}/${COUNT}`);
    }
    await teacher.screenshot({ path: path.join(OUT, 'class.png') });
  });
  await step('multiple microphone streams carry audible audio in both directions', async () => {
    await audioReceived(teacher, Math.min(2, COUNT));
    await audioReceived(students[0], Math.min(2, COUNT));
    await audioReceived(students[1], Math.min(2, COUNT));
    const codes = await Promise.all(
      [teacher, ...students.slice(0, 2)].map((view) => view.locator('.sas').first().innerText()),
    );
    assert(codes.every((code) => code === codes[0]));
  });
  if (COUNT <= 4) {
    await step('student chat reaches the teacher and another student', async () => {
      for (const view of [teacher, ...students.slice(0, 2)])
        await view.click('button[title="Sohbet ve dosyalar (C)"]');
      await students[0].fill('.chat__composer textarea', 'Group message');
      await students[0].press('.chat__composer textarea', 'Enter');
      await teacher.waitForSelector('text=Group message');
      await students[1].waitForSelector('text=Group message');
    });
    await step('accepted file reaches its intended receiver', async () => {
      await students[0].setInputFiles('input[type=file]', {
        name: 'group.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('group-file-content'),
      });
      await teacher.waitForSelector('.transfer--incoming');
      await teacher.click('.transfer--incoming button:has-text("Kabul et")');
      await teacher.waitForSelector('.transfer--done a');
    });
    await step('teacher screen share reaches multiple students', async () => {
      await teacher.click('button[title="Ekran paylaş (S)"]');
      for (const view of students.slice(0, 2))
        await view.waitForFunction(() => document.querySelector('.screen-view video')?.videoWidth > 0, null, {
          timeout: 20000,
        });
    });
    await step('student reload restores group media', async () => {
      await students[1].reload();
      await students[1].waitForSelector('form.prejoin button.btn--primary:enabled');
      await students[1].click('form.prejoin button.btn--primary');
      await students[1].waitForSelector('.room-header');
      await audioReceived(students[1], 1);
      assert.equal(await teacher.locator('.knock').count(), 0);
    });
    await step('teacher removes one student while everyone else stays', async () => {
      const oldToken = await students[0].evaluate(() => window.__mediaToken);
      assert(oldToken);
      const removedIdentity = await teacher
        .locator('.participant-card')
        .first()
        .getAttribute('data-participant-id');
      teacher.once('dialog', (dialog) => dialog.accept());
      await teacher.click('.participant-card__remove');
      await students[0].waitForSelector('text=Öğretmen sizi dersten çıkardı');
      await teacher.waitForFunction(
        (count) => document.querySelectorAll('.participant-card').length === count,
        COUNT - 1,
      );
      await audioReceived(students[1], 1);
      await revoked(oldToken);
      await teacher.evaluate((identity) => {
        for (const worker of window.__workers)
          worker.dispatchEvent(
            new MessageEvent('message', {
              data: { kind: 'enable', data: { local: false, participantIdentity: identity, enabled: true } },
            }),
          );
      }, removedIdentity);
    });
  }
  await step('ending the lesson closes every remaining student', async () => {
    const oldToken = await students[1].evaluate(() => window.__mediaToken);
    await teacher.click('.ctrl--danger');
    await teacher.click('button:has-text("Dersi herkes için bitir")');
    for (const student of COUNT <= 4 ? students.slice(1) : students)
      await student.waitForSelector('text=Ders sona erdi');
    await revoked(oldToken);
    // The key is useless once the room is gone: no copy stays in the teacher's or a student's browser.
    const key = `liuaptr:encryption:${roomId}`;
    await teacher.waitForFunction((name) => localStorage.getItem(name) === null, key);
    await students[1].waitForFunction((name) => sessionStorage.getItem(name) === null, key);
  });
  await step('teacher dashboard drops keys of rooms the server no longer has', async () => {
    const stale = 'liuaptr:encryption:stale_room_1';
    await teacher.evaluate((name) => localStorage.setItem(name, 'k'.repeat(43)), stale);
    await teacher.goto(ORIGIN);
    await teacher.waitForSelector('input[aria-label="Ders başlığı"]');
    await teacher.waitForFunction((name) => localStorage.getItem(name) === null, stale);
  });
  assert(
    !logs.some((line) => line.startsWith('BROWSER ')),
    logs.filter((line) => line.startsWith('BROWSER ')).join('\n'),
  );
} catch (error) {
  console.error(error);
  console.error(logs.slice(-25).join(''));
  process.exitCode = 1;
} finally {
  await browser?.close();
  for (const child of children) child.kill('SIGTERM');
  writeFileSync(
    path.join(OUT, 'report.json'),
    JSON.stringify({ students: COUNT, results, passed: !process.exitCode }, null, 2),
  );
}

async function revoked(token) {
  for (let i = 0; i < 50; i++) {
    const response = await fetch(
      `http://127.0.0.1:7890/rtc/validate?access_token=${encodeURIComponent(token)}&protocol=15`,
    );
    if (response.status === 401 || response.status === 403) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('An old media token remained usable after removal/end');
}
