/**
 * Regenerates the README images in docs/images (banner + screenshots) with real Chromium browsers.
 * Cameras and the shared screen are replaced by illustrated canvas streams, so no real person,
 * device name or desktop ever ends up in a picture.
 *
 *   npm run build && npm run shots
 *   LIVEKIT_SERVER_BIN=/path/to/livekit-server npm run shots   # also renders the group lesson
 *   npm run shots -- social                                    # only parts: banner lesson group social
 */
import { spawn } from 'node:child_process';
import { randomBytes, scryptSync } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'docs', 'images');
const WORK = path.join(ROOT, 'e2e', 'artifacts', 'shots');
const PASSWORD = 'readme-shots-password';
const TEACHER = 'Ayşe Hoca';
mkdirSync(OUT, { recursive: true });
mkdirSync(WORK, { recursive: true });

const children = [];
const logs = [];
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

function passwordHash() {
  const salt = randomBytes(16);
  const key = scryptSync(PASSWORD, salt, 32, { N: 16384, r: 8, p: 1 });
  return ['scrypt', 14, 8, 1, salt.toString('base64url'), key.toString('base64url')].join('$');
}

async function startApp(port, extraEnv = {}) {
  const origin = `http://127.0.0.1:${port}`;
  const server = start(process.execPath, ['apps/server/dist/index.js'], {
    NODE_ENV: 'production',
    HOST: '127.0.0.1',
    PORT: String(port),
    PUBLIC_ORIGIN: origin,
    TOKEN_SECRET: randomBytes(32).toString('base64url'),
    TEACHER_PASSWORD_HASH: passwordHash(),
    TEACHER_NAME: TEACHER,
    STUN_URLS: '',
    LOG_LEVEL: 'warn',
    ...extraEnv,
  });
  await ready(`${origin}/api/health`, server);
  return origin;
}

/* ------------------------------------------------------------------ */
/* Illustrated media: runs inside every page before the app loads       */
/* ------------------------------------------------------------------ */

function installIllustratedMedia(look) {
  const W = 1280;
  const H = 720;
  const stream = (paint, width, height, fps) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const g = canvas.getContext('2d');
    const started = performance.now();
    const tick = () => paint(g, (performance.now() - started) / 1000);
    tick();
    setInterval(tick, 1000 / fps);
    return canvas.captureStream(fps).getVideoTracks()[0];
  };
  const ellipse = (g, x, y, rx, ry, color, from = 0, to = Math.PI * 2) => {
    g.fillStyle = color;
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, from, to);
    g.fill();
  };

  const person = (g, t) => {
    const wall = g.createLinearGradient(0, 0, W, H);
    wall.addColorStop(0, look.wall[0]);
    wall.addColorStop(1, look.wall[1]);
    g.fillStyle = wall;
    g.fillRect(0, 0, W, H);
    const glow = g.createRadialGradient(W * 0.84, H * 0.18, 20, W * 0.84, H * 0.18, W * 0.55);
    glow.addColorStop(0, look.light);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, W, H);
    // Bookshelf on the wall.
    g.fillStyle = 'rgba(0,0,0,0.22)';
    g.fillRect(70, 300, 360, 12);
    let x = 86;
    for (const [w, h, c] of look.books) {
      g.fillStyle = c;
      g.fillRect(x, 300 - h, w, h);
      x += w + 5;
    }
    // Plant.
    for (const [dx, dy, r] of [
      [-40, -70, 0.5],
      [30, -90, -0.4],
      [0, -120, 0],
      [-60, -20, 0.9],
      [55, -30, -0.9],
    ]) {
      g.save();
      g.translate(1080 + dx, 560 + dy);
      g.rotate(r);
      ellipse(g, 0, 0, 24, 62, '#3f8f5a');
      g.restore();
    }
    g.fillStyle = '#c0794f';
    g.fillRect(1030, 560, 100, 110);

    const cx = W / 2 + Math.sin(t * 0.8) * 8;
    const cy = 330 + Math.sin(t * 1.3) * 3;
    if (look.longHair) ellipse(g, cx, cy + 60, 140, 200, look.hair);
    ellipse(g, cx, H + 80, 320, 270, look.shirt);
    g.fillStyle = look.skinShade;
    g.fillRect(cx - 46, cy + 90, 92, 120);
    ellipse(g, cx - 108, cy + 12, 18, 28, look.skinShade);
    ellipse(g, cx + 108, cy + 12, 18, 28, look.skinShade);
    ellipse(g, cx, cy, 110, 135, look.skin);
    ellipse(g, cx, cy - 66, 124, 88, look.hair, Math.PI, Math.PI * 2);
    g.fillStyle = look.hair;
    g.beginPath();
    g.moveTo(cx - 124, cy - 66);
    g.quadraticCurveTo(cx - 30, cy - 20, cx + 70, cy - 70);
    g.lineTo(cx + 124, cy - 66);
    g.closePath();
    g.fill();
    // Face: blinking eyes, smile, cheeks.
    const blink = t % 4.2 < 0.14;
    for (const side of [-1, 1]) {
      if (blink) {
        g.fillStyle = '#1f2430';
        g.fillRect(cx + side * 38 - 12, cy + 6, 24, 4);
      } else ellipse(g, cx + side * 38, cy + 8, 9, 10, '#1f2430');
      ellipse(g, cx + side * 62, cy + 46, 16, 10, 'rgba(255,110,110,0.22)');
    }
    g.strokeStyle = '#7a3b2e';
    g.lineWidth = 6;
    g.lineCap = 'round';
    g.beginPath();
    g.arc(cx, cy + 40, 32, 0.18 * Math.PI, 0.82 * Math.PI);
    g.stroke();
    if (look.glasses) {
      g.strokeStyle = '#263041';
      g.lineWidth = 5;
      for (const side of [-1, 1]) {
        g.beginPath();
        g.arc(cx + side * 38, cy + 8, 25, 0, Math.PI * 2);
        g.stroke();
      }
      g.beginPath();
      g.moveTo(cx - 13, cy + 8);
      g.lineTo(cx + 13, cy + 8);
      g.stroke();
    }
  };

  const slide = (g) => {
    const SW = 1920;
    const SH = 1080;
    const sans = '"Segoe UI", system-ui, sans-serif';
    const math = '"Cambria Math", "Times New Roman", serif';
    g.fillStyle = '#f7f9fc';
    g.fillRect(0, 0, SW, SH);
    const bar = g.createLinearGradient(0, 0, SW, 0);
    bar.addColorStop(0, '#0b74b0');
    bar.addColorStop(1, '#4fcdec');
    g.fillStyle = bar;
    g.fillRect(0, 0, SW, 14);
    g.fillStyle = '#0b3b5c';
    g.font = `700 66px ${sans}`;
    g.fillText('Türev — Zincir Kuralı', 110, 150);
    g.fillStyle = '#5b6b7c';
    g.font = `400 32px ${sans}`;
    g.fillText('11. Sınıf Matematik · Ünite 4 · Bileşke fonksiyonların türevi', 112, 208);
    g.fillStyle = '#e6f3fb';
    g.strokeStyle = '#b9dff2';
    g.lineWidth = 3;
    g.beginPath();
    g.roundRect(110, 262, 830, 190, 24);
    g.fill();
    g.stroke();
    g.fillStyle = '#0b3b5c';
    g.font = `italic 600 58px ${math}`;
    g.fillText('(f ∘ g)′(x) = f′(g(x)) · g′(x)', 150, 380);
    g.fillStyle = '#1f2937';
    g.font = `600 36px ${sans}`;
    g.fillText('Örnek', 112, 560);
    g.font = `italic 50px ${math}`;
    g.fillText('y = sin(x²)', 150, 640);
    g.fillText('y′ = cos(x²) · 2x', 150, 720);
    g.fillStyle = '#374151';
    g.font = `400 32px ${sans}`;
    g.fillText('•  Dıştaki fonksiyonun türevini al, içini olduğu gibi bırak.', 150, 830);
    g.fillText('•  Sonra içteki fonksiyonun türeviyle çarp.', 150, 885);
    // Graph of y = sin(x²) with a tangent line.
    const gx = 1060;
    const gy = 262;
    const gw = 740;
    const gh = 640;
    const px = (v) => gx + ((v + 3) / 6) * gw;
    const py = (v) => gy + gh / 2 - v * (gh / 2.6);
    g.fillStyle = '#ffffff';
    g.strokeStyle = '#dbe5ef';
    g.lineWidth = 2;
    g.beginPath();
    g.roundRect(gx - 20, gy - 20, gw + 40, gh + 40, 24);
    g.fill();
    g.stroke();
    g.strokeStyle = '#eef2f7';
    for (let v = -3; v <= 3; v += 0.5) {
      g.beginPath();
      g.moveTo(px(v), gy);
      g.lineTo(px(v), gy + gh);
      g.stroke();
    }
    for (let v = -1; v <= 1; v += 0.5) {
      g.beginPath();
      g.moveTo(gx, py(v));
      g.lineTo(gx + gw, py(v));
      g.stroke();
    }
    g.strokeStyle = '#94a3b8';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(gx, py(0));
    g.lineTo(gx + gw, py(0));
    g.moveTo(px(0), gy);
    g.lineTo(px(0), gy + gh);
    g.stroke();
    g.strokeStyle = '#0b74b0';
    g.lineWidth = 6;
    g.beginPath();
    for (let v = -3; v <= 3.001; v += 0.01) {
      const y = Math.sin(v * v);
      if (v === -3) g.moveTo(px(v), py(y));
      else g.lineTo(px(v), py(y));
    }
    g.stroke();
    const x0 = 1.1;
    const y0 = Math.sin(x0 * x0);
    const slope = Math.cos(x0 * x0) * 2 * x0;
    g.strokeStyle = '#ff6a3d';
    g.lineWidth = 5;
    g.setLineDash([18, 12]);
    g.beginPath();
    g.moveTo(px(x0 - 0.7), py(y0 - 0.7 * slope));
    g.lineTo(px(x0 + 0.7), py(y0 + 0.7 * slope));
    g.stroke();
    g.setLineDash([]);
    ellipse(g, px(x0), py(y0), 12, 12, '#ff6a3d');
    g.font = `italic 600 34px ${math}`;
    g.fillStyle = '#0b74b0';
    g.fillText('y = sin(x²)', gx + 30, gy + 50);
    g.fillStyle = '#e4572e';
    g.fillText('teğet', px(x0) + 34, py(y0) - 30);
    g.fillStyle = '#94a3b8';
    g.font = `400 26px ${sans}`;
    g.fillText('3 / 12', SW - 170, SH - 50);
  };

  const devices = navigator.mediaDevices;
  const getUserMedia = devices.getUserMedia.bind(devices);
  devices.getUserMedia = async (constraints) => {
    const media = await getUserMedia(constraints);
    for (const fake of media.getVideoTracks()) {
      media.removeTrack(fake);
      fake.stop();
      media.addTrack(stream(person, W, H, 15));
    }
    return media;
  };
  devices.getDisplayMedia = async () => new MediaStream([stream(slide, 1920, 1080, 5)]);
}

const LOOKS = {
  teacher: {
    wall: ['#dfe9f3', '#b8cde0'],
    light: 'rgba(255,244,214,0.75)',
    shirt: '#0b74b0',
    skin: '#f2c7a5',
    skinShade: '#dcac88',
    hair: '#4a2f22',
    longHair: true,
    glasses: true,
    books: [
      [26, 96, '#e4572e'],
      [20, 80, '#2563eb'],
      [30, 104, '#16a34a'],
      [22, 88, '#f59e0b'],
      [26, 70, '#7c3aed'],
    ],
  },
  students: [
    {
      wall: ['#f6e7d8', '#e5c9b0'],
      light: 'rgba(255,255,255,0.65)',
      shirt: '#e4572e',
      skin: '#e8b48f',
      skinShade: '#cf9671',
      hair: '#20170f',
      longHair: false,
      glasses: false,
      books: [
        [24, 90, '#0b74b0'],
        [28, 76, '#f59e0b'],
        [22, 100, '#334155'],
      ],
    },
    {
      wall: ['#e3f1e6', '#bfd9c6'],
      light: 'rgba(255,250,230,0.7)',
      shirt: '#7c3aed',
      skin: '#c98d68',
      skinShade: '#ad7352',
      hair: '#141010',
      longHair: true,
      glasses: false,
      books: [
        [30, 84, '#e4572e'],
        [24, 98, '#0ea5e9'],
      ],
    },
    {
      wall: ['#ece6f6', '#cfc2e6'],
      light: 'rgba(255,255,255,0.6)',
      shirt: '#16a34a',
      skin: '#f5d0b5',
      skinShade: '#dfb18f',
      hair: '#b7782f',
      longHair: false,
      glasses: true,
      books: [
        [22, 76, '#a855f7'],
        [28, 92, '#f97316'],
        [24, 84, '#0b74b0'],
      ],
    },
    {
      wall: ['#fbeccd', '#ecd29c'],
      light: 'rgba(255,255,255,0.55)',
      shirt: '#0f766e',
      skin: '#8d5a3b',
      skinShade: '#744628',
      hair: '#0d0a08',
      longHair: false,
      glasses: false,
      books: [
        [26, 100, '#2563eb'],
        [24, 80, '#dc2626'],
      ],
    },
  ],
};

/* ------------------------------------------------------------------ */
/* Browser helpers                                                     */
/* ------------------------------------------------------------------ */

async function newPage(look, view = {}) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    permissions: ['camera', 'microphone', 'clipboard-read', 'clipboard-write'],
    ...view,
  });
  await context.addInitScript(installIllustratedMedia, look);
  const page = await context.newPage();
  page.on('pageerror', (error) => logs.push(`BROWSER ${error}`));
  return page;
}

let converter;
async function save(page, name, settle = 600) {
  await page.waitForTimeout(settle);
  await page.evaluate(() => getSelection()?.removeAllRanges());
  for (const close of await page.locator('.toast button').all()) await close.click().catch(() => {});
  await page.waitForTimeout(400);
  const png = await page.screenshot();
  const webp = await converter.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext('2d').drawImage(image, 0, 0);
    return canvas.toDataURL('image/webp', 0.9);
  }, png.toString('base64'));
  writeFileSync(path.join(OUT, `${name}.webp`), Buffer.from(webp.split(',')[1], 'base64'));
  console.log(`saved docs/images/${name}.webp`);
}

async function login(teacher, origin) {
  await teacher.goto(origin);
  await teacher.fill('input[type=password]', PASSWORD);
  await teacher.click('button:has-text("Giriş yap")');
  await teacher.waitForSelector('input[aria-label="Ders başlığı"]');
}

async function createLesson(teacher, title) {
  await teacher.fill('input[aria-label="Ders başlığı"]', title);
  await teacher.click('button:has-text("Oluştur")');
  await teacher.waitForSelector(`h3:has-text("${title}")`);
}

const LESSONS = ['Kimya — Mol Kavramı', 'Fizik — Newton Yasaları', 'Matematik — Zincir Kuralı'];

async function enterLesson(teacher, title) {
  await teacher.click(`.room-card:has(h3:has-text("${title}")) button:has-text("Derse gir")`);
  await teacher.waitForSelector('form.prejoin button.btn--primary:enabled');
  await teacher.click('form.prejoin button.btn--primary');
  await teacher.waitForSelector('.room-header');
}

async function knock(student, url, name) {
  await student.goto(url);
  await student.fill('input[autocomplete=name]', name);
  await student.waitForSelector('form.prejoin button.btn--primary:enabled');
  await student.click('form.prejoin button.btn--primary');
}

async function draw(page, selector, points) {
  const box = await page.locator(selector).first().boundingBox();
  const at = ([x, y]) => [box.x + box.width * x, box.y + box.height * y];
  await page.mouse.move(...at(points[0]));
  await page.mouse.down();
  for (const point of points.slice(1)) await page.mouse.move(...at(point), { steps: 2 });
  await page.mouse.up();
}

const curve = (fn, from, to, steps = 40) =>
  Array.from({ length: steps + 1 }, (_, i) => fn(from + ((to - from) * i) / steps));
const oval = (cx, cy, rx, ry) =>
  curve((a) => [cx + rx * Math.cos(a), cy + ry * Math.sin(a)], -0.4, Math.PI * 2 + 0.2, 48);

async function pick(page, label) {
  await page.click(`.drawbar button[aria-label="${label}"]`);
}

/* ------------------------------------------------------------------ */
/* Shots                                                               */
/* ------------------------------------------------------------------ */

async function oneToOne() {
  const origin = await startApp(8094);
  const teacher = await newPage(LOOKS.teacher);
  await login(teacher, origin);
  for (const title of LESSONS) await createLesson(teacher, title);
  await save(teacher, 'dashboard');
  const { rooms } = await teacher.evaluate(() => fetch('/api/rooms').then((response) => response.json()));
  const room = rooms.find((item) => item.title === LESSONS[2]);
  await enterLesson(teacher, LESSONS[2]);

  const student = await newPage(LOOKS.students[0], {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  await knock(student, `${origin}${room.invitePath}`, 'Deniz Yılmaz');
  await student.waitForSelector('text=Öğretmeniniz sizi birazdan içeri alacak');
  await teacher.waitForSelector('.knock');
  await save(teacher, 'waiting-room', 1500);
  await teacher.click('.knock button:has-text("Kabul et")');
  for (const view of [teacher, student])
    await view.waitForFunction(
      () => {
        const video = document.querySelector('.stage__camera video');
        return video && video.videoWidth > 0 && !video.paused;
      },
      null,
      { timeout: 20_000 },
    );

  await student.keyboard.press('c');
  await student.fill('.chat__composer textarea', 'Hocam içteki fonksiyonun türevini neden çarpıyoruz?');
  await student.keyboard.press('Enter');
  await teacher.keyboard.press('c');
  await teacher.waitForSelector('.msg--peer');
  await teacher.fill('.chat__composer textarea', 'Çok güzel soru! Ekranımda adım adım gösteriyorum 👇');
  await teacher.keyboard.press('Enter');
  await student.waitForSelector('text=adım adım');
  await student.click('.panel-close');

  await teacher.click('button[title="Ekran paylaş (S)"]');
  await teacher.waitForSelector('.screen-view video');
  await student.waitForFunction(() => document.querySelector('.screen-view video')?.videoWidth > 0, null, {
    timeout: 20_000,
  });
  await teacher.click('button[title="Ekran üzerine çiz (A)"]');
  await pick(teacher, 'Renk #ef4444');
  await pick(teacher, 'Kalınlık 4');
  await draw(teacher, '.screen-view__overlay', oval(0.27, 0.335, 0.25, 0.11));
  await pick(teacher, 'Vurgulayıcı');
  await pick(teacher, 'Renk #f59e0b');
  await pick(teacher, 'Kalınlık 8');
  await draw(teacher, '.screen-view__overlay', [
    [0.08, 0.652],
    [0.27, 0.652],
  ]);
  await save(teacher, 'lesson-screen', 2500);
  await save(student, 'mobile', 1500);

  await teacher.click('button[title="Paylaşımı durdur (S)"]');
  await teacher.click('button[title="Tahta (B)"]');
  await teacher.waitForSelector('.board-canvas');
  await teacher.click('.panel-close');
  await teacher.click('button[title="Bağlantı kalitesi"]');
  await pick(teacher, 'Kalem');
  await pick(teacher, 'Renk #111827');
  await pick(teacher, 'Kalınlık 4');
  await draw(teacher, '.board-canvas', [
    [0.08, 0.55],
    [0.9, 0.55],
  ]);
  await draw(teacher, '.board-canvas', [
    [0.45, 0.06],
    [0.45, 0.94],
  ]);
  await pick(teacher, 'Renk #2563eb');
  await pick(teacher, 'Kalınlık 8');
  // Parabola y = -x² (affine-mapped) and its tangent at x = 1.5.
  const X = (x) => 0.45 + x * 0.13;
  const Y = (x) => 0.55 - x * x * 0.05;
  await draw(
    teacher,
    '.board-canvas',
    curve((x) => [X(x), Y(x)], -3, 3, 60),
  );
  const slope = (-0.1 * 1.5) / 0.13;
  await pick(teacher, 'Renk #ef4444');
  await pick(teacher, 'Kalınlık 4');
  await draw(teacher, '.board-canvas', [
    [X(1.5) - 0.15, Y(1.5) - 0.15 * slope],
    [X(1.5) + 0.15, Y(1.5) + 0.15 * slope],
  ]);
  await pick(teacher, 'Vurgulayıcı');
  await pick(teacher, 'Renk #16a34a');
  await pick(teacher, 'Kalınlık 8');
  await draw(teacher, '.board-canvas', oval(X(1.5), Y(1.5), 0.03, 0.053));
  await save(teacher, 'lesson-board', 2500);

  await teacher.click('button[title="Dersi bitir"]');
  await teacher.click('button:has-text("Dersi herkes için bitir")');
  await student.waitForSelector('text=Ders sona erdi');
}

async function group(bin) {
  const key = randomBytes(32).toString('base64url');
  const config = path.join(WORK, 'livekit.yaml');
  writeFileSync(
    config,
    `port: 7890\nbind_addresses: [127.0.0.1]\nrtc:\n  node_ip: 127.0.0.1\n  tcp_port: 7891\n  udp_port: 7892\n  use_external_ip: false\nkeys:\n  readme-shots: ${key}\nroom:\n  max_participants: 51\ntoken_revocation:\n  enabled: true\n  ttl: 11m10s\nlogging:\n  level: error\n`,
  );
  const media = start(bin, ['--config', config]);
  await ready('http://127.0.0.1:7890', media);
  const origin = await startApp(8095, {
    LIVEKIT_URL: 'ws://127.0.0.1:7890',
    LIVEKIT_API_KEY: 'readme-shots',
    LIVEKIT_API_SECRET: key,
    LIVEKIT_INTERNAL_URL: 'http://127.0.0.1:7890',
  });
  const teacher = await newPage(LOOKS.teacher);
  await login(teacher, origin);
  for (const title of LESSONS) await createLesson(teacher, title);
  await save(teacher, 'dashboard'); // group mode: the panel shows the 50-student capacity
  const { rooms } = await teacher.evaluate(() => fetch('/api/rooms').then((response) => response.json()));
  const room = rooms.find((item) => item.title === LESSONS[2]);
  const secret = await teacher.evaluate((id) => localStorage.getItem(`liuaptr:encryption:${id}`), room.id);
  const invite = `${origin}${room.invitePath}~${secret}`;
  await enterLesson(teacher, LESSONS[2]);

  const names = ['Ece Kaya', 'Mert Demir', 'Zeynep Aydın', 'Can Öztürk', 'Elif Şahin'];
  const students = [];
  for (const [i, name] of names.entries()) {
    const student = await newPage(LOOKS.students[i % LOOKS.students.length], {
      viewport: { width: 800, height: 600 },
    });
    students.push(student);
    await knock(student, invite, name);
    await teacher.waitForSelector('.knock');
    await teacher.click('.knock button:has-text("Kabul et")');
    await student.waitForSelector('.room-header');
    await teacher.waitForFunction(
      (count) => document.querySelectorAll('.participant-card').length === count,
      i + 1,
    );
    console.log(`admitted ${name}`);
  }
  await students[4].click('button[title="Kamerayı kapat (V)"]');
  await teacher.click('button[title="Ekran paylaş (S)"]');
  await teacher.waitForSelector('.screen-view video');
  await teacher.waitForFunction(
    () =>
      [...document.querySelectorAll('.participant-card video')].filter((video) => video.videoWidth > 0)
        .length >= 4,
    null,
    { timeout: 30_000 },
  );
  await save(teacher, 'group', 3000);
  await teacher.click('button[title="Dersi bitir"]');
  await teacher.click('button:has-text("Dersi herkes için bitir")');
  await students[0].waitForSelector('text=Ders sona erdi');
}

async function banner() {
  const moon = readFileSync(path.join(ROOT, 'apps/web/src/ui/assets/bluemoon-960.webp')).toString('base64');
  const page = await browser.newPage({ viewport: { width: 1280, height: 420 }, deviceScaleFactor: 2 });
  const stars = Array.from({ length: 140 }, () => {
    const size = Math.random() < 0.85 ? 1 : 2;
    return `${Math.round(Math.random() * 1280)}px ${Math.round(Math.random() * 420)}px 0 ${size - 1}px rgba(255,255,255,${(0.25 + Math.random() * 0.6).toFixed(2)})`;
  }).join(',');
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;width:1280px;height:420px;overflow:hidden;font-family:"Segoe UI",system-ui,sans-serif}
    body{background:radial-gradient(520px 420px at 22% 50%,rgba(79,205,236,.22),transparent 70%),
      radial-gradient(900px 500px at 85% -30%,#072a44,transparent 70%),
      radial-gradient(600px 300px at 100% 110%,rgba(255,106,61,.12),transparent 70%),#020b16;color:#e6f6ff}
    .stars{position:absolute;width:1px;height:1px;box-shadow:${stars}}
    .wrap{position:relative;display:flex;align-items:center;gap:56px;height:100%;padding:0 80px}
    img{width:290px;height:290px;border-radius:50%;filter:drop-shadow(0 0 46px rgba(79,205,236,.55))}
    h1{margin:0;font-size:66px;font-weight:800;letter-spacing:-1px;
      background:linear-gradient(90deg,#ffffff,#9fe6f8 55%,#4fcdec);-webkit-background-clip:text;color:transparent}
    p{margin:10px 0 26px;font-size:25px;color:#b9d6e6}
    .chips{display:flex;flex-wrap:wrap;gap:10px;max-width:820px}
    .chip{padding:8px 16px;border-radius:999px;font-size:17px;font-weight:600;color:#dff6ff;
      background:linear-gradient(180deg,rgba(12,44,72,.85),rgba(4,18,32,.9));border:1px solid rgba(79,205,236,.35)}
    .chip.ember{border-color:rgba(255,106,61,.55)}
  </style></head><body><div class="stars"></div><div class="wrap">
    <img src="data:image/webp;base64,${moon}" alt="">
    <div><h1>Alekrythae-Liuaptr</h1>
      <p>Güvenli, süresiz, uçtan uca şifreli canlı ders platformu</p>
      <div class="chips"><span class="chip">🔒 Uçtan uca şifreli</span><span class="chip">⏱️ Süre sınırı yok</span>
      <span class="chip">👥 50 öğrenciye kadar</span><span class="chip">🖥️ Sınırsız ekran paylaşımı</span>
      <span class="chip">✏️ Ortak tahta</span><span class="chip ember">🎬 Yerel ders kaydı</span></div>
    </div></div></body></html>`);
  await page.evaluate(() => document.fonts.ready);
  await page.locator('img').evaluate((img) => img.decode());
  await save(page, 'banner', 300);
}

/** GitHub social preview card (Settings → Social preview): 1280×640 PNG, kept under 1 MB. */
async function socialPreview() {
  const image = (file) => readFileSync(file).toString('base64');
  const moon = image(path.join(ROOT, 'apps/web/src/ui/assets/bluemoon-960.webp'));
  const lesson = image(path.join(OUT, 'lesson-screen.webp'));
  const page = await browser.newPage({ viewport: { width: 1280, height: 640 }, deviceScaleFactor: 1 });
  const stars = Array.from({ length: 190 }, () => {
    const size = Math.random() < 0.85 ? 1 : 2;
    return `${Math.round(Math.random() * 1280)}px ${Math.round(Math.random() * 640)}px 0 ${size - 1}px rgba(255,255,255,${(0.2 + Math.random() * 0.6).toFixed(2)})`;
  }).join(',');
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;width:1280px;height:640px;overflow:hidden;font-family:"Segoe UI",system-ui,sans-serif}
    body{position:relative;color:#e6f6ff;background:radial-gradient(560px 460px at 82% 18%,rgba(79,205,236,.2),transparent 70%),
      radial-gradient(900px 600px at 10% -20%,#072a44,transparent 70%),
      radial-gradient(700px 360px at 100% 115%,rgba(255,106,61,.14),transparent 70%),#020b16}
    .stars{position:absolute;width:1px;height:1px;box-shadow:${stars}}
    .moon{position:absolute;right:-40px;top:-60px;width:400px;height:400px;border-radius:50%;
      filter:drop-shadow(0 0 60px rgba(79,205,236,.55))}
    .text{position:absolute;left:72px;top:78px;width:520px}
    .eyebrow{font-size:21px;font-weight:700;letter-spacing:.34em;color:#4fcdec}
    h1{margin:2px 0 0;font-size:112px;line-height:1.02;font-weight:800;letter-spacing:-2px;
      background:linear-gradient(90deg,#ffffff,#9fe6f8 55%,#4fcdec);-webkit-background-clip:text;color:transparent}
    p{margin:14px 0 28px;font-size:27px;line-height:1.3;color:#b9d6e6}
    .chips{display:flex;flex-wrap:wrap;gap:10px}
    .chip{padding:8px 15px;border-radius:999px;font-size:17px;font-weight:600;color:#dff6ff;
      background:linear-gradient(180deg,rgba(12,44,72,.88),rgba(4,18,32,.92));border:1px solid rgba(79,205,236,.35)}
    .chip.ember{border-color:rgba(255,106,61,.55)}
    .shot{position:absolute;right:58px;bottom:70px;width:600px;border-radius:14px;
      border:1px solid rgba(79,205,236,.45);box-shadow:0 0 0 6px rgba(2,11,22,.65),0 24px 70px rgba(0,0,0,.6),0 0 60px rgba(79,205,236,.25);
      transform:perspective(1600px) rotateY(-13deg) rotateX(3deg);transform-origin:right center}
    .footer{position:absolute;left:72px;bottom:44px;font-size:18px;color:#7fa6bd;letter-spacing:.02em}
  </style></head><body><div class="stars"></div>
    <img class="moon" src="data:image/webp;base64,${moon}" alt="">
    <img class="shot" src="data:image/webp;base64,${lesson}" alt="">
    <div class="text"><div class="eyebrow">ALEKRYTHAE</div><h1>Liuaptr</h1>
      <p>Güvenli, süresiz, uçtan uca şifreli<br>canlı ders platformu</p>
      <div class="chips"><span class="chip">🔒 Uçtan uca şifreli</span><span class="chip">⏱️ Süre sınırı yok</span>
      <span class="chip">👥 50 öğrenciye kadar</span><span class="chip">✏️ Ekran üzerine çizim</span>
      <span class="chip ember">📱 Öğrenciye kurulum yok</span></div>
    </div>
    <div class="footer">github.com/TheDEvorger/Alekrythae-Liuaptr</div></body></html>`);
  await page.evaluate(() => document.fonts.ready);
  for (const img of await page.locator('img').all()) await img.evaluate((el) => el.decode());
  await page.waitForTimeout(300);
  const png = await page.screenshot();
  if (png.length >= 1024 * 1024)
    throw new Error(`social preview is ${png.length} bytes; GitHub needs < 1 MB`);
  writeFileSync(path.join(OUT, 'social-preview.png'), png);
  console.log(`saved docs/images/social-preview.png (${Math.round(png.length / 1024)} KB)`);
  await page.close();
}

/** `npm run shots` renders everything; `npm run shots -- social banner` renders only the named parts. */
const only = new Set(process.argv.slice(2));
const wanted = (part) => only.size === 0 || only.has(part);

try {
  browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--autoplay-policy=no-user-gesture-required',
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
    ],
  });
  converter = await browser.newPage();
  if (wanted('banner')) await banner();
  if (wanted('lesson')) await oneToOne();
  if (wanted('group')) {
    if (process.env.LIVEKIT_SERVER_BIN) await group(process.env.LIVEKIT_SERVER_BIN);
    else console.log('LIVEKIT_SERVER_BIN not set: group shots skipped');
  }
  // After the lesson shots, so the card shows the freshly rendered lesson screen.
  if (wanted('social')) await socialPreview();
  const errors = logs.filter((line) => line.startsWith('BROWSER '));
  if (errors.length) throw new Error(errors.join('\n'));
} catch (error) {
  console.error(error);
  console.error(logs.slice(-25).join(''));
  process.exitCode = 1;
} finally {
  await browser?.close();
  for (const child of children) child.kill('SIGTERM');
}
