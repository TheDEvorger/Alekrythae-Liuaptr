/**
 * Free sharing mode: run Alekrythae-Liuaptr on this computer and publish it through a free Cloudflare
 * quick tunnel (https://<random>.trycloudflare.com). No server, domain, account or card needed.
 *
 *   npm run ucretsiz                     (alias: npm run share)
 *   npm run ucretsiz -- --sifre-yenile   new teacher password
 *   npm run ucretsiz -- --no-open        do not open the browser
 *
 * Only the small signaling traffic goes through the tunnel; audio/video/screen/chat/files flow
 * directly between the two browsers (end-to-end encrypted), so tunnel bandwidth is negligible.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import {
  closeSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import type { SharingStatus } from '../apps/server/src/sharing';
import { authoritativeLookup } from './lib/authoritative-dns';
import { ensureCloudflared } from './lib/cloudflared';
import { ENV_PATH, ROOT, generatePassword, writeNewEnvFile } from './lib/env-file';
import {
  claimLauncher,
  releaseLauncher,
  restartLauncher,
  saveLauncher,
  teacherPanelUrl,
  teacherShortcut,
} from './lib/launcher';
import {
  QUICK_TUNNEL_RETRY_DELAYS_MS,
  parseQuickTunnelUrl,
  quickTunnelFailure,
  quickTunnelProblem,
  waitUntilPublished,
  type QuickTunnelProblem,
} from './lib/tunnel';

const { values: args } = parseArgs({
  options: {
    'sifre-yenile': { type: 'boolean', default: false },
    'new-password': { type: 'boolean', default: false },
    'no-open': { type: 'boolean', default: false },
    'new-address': { type: 'boolean', default: false },
    port: { type: 'string', default: '8080' },
  },
});

const CACHE = path.join(ROOT, '.cache');
const SERVER_LOG = path.join(CACHE, 'derslink-sunucu.log');
const TUNNEL_LOG = path.join(CACHE, 'derslink-tunel.log');
const LAUNCHER_STATE = path.join(CACHE, 'launcher.json');
const TEACHER_SHORTCUT = path.join(ROOT, 'Alekrythae-Liuaptr-Ogretmen.html');
const children: ChildProcess[] = [];
const TUNNEL_TIMEOUT_MS = 60_000;
/**
 * How long a new quick tunnel hostname may take to appear in DNS. Usually seconds, but at busy
 * times Cloudflare needs many minutes (cloudflare/cloudflared#1835: 2-22 min). Restarting only
 * gets a new hostname and starts the wait over, so the launcher keeps waiting instead.
 */
const DNS_PUBLISH_TIMEOUT_MS = 30 * 60_000;
const DNS_PUBLISH_POLL_MS = 2_000;
/** How often a "still waiting" line is printed while the address is not ready. */
const WAIT_PROGRESS_EVERY_MS = 60_000;
const PUBLIC_CHECK_TIMEOUT_MS = 90_000;
/** Extra time for a slow public address before showing a sharing error in the local panel. */
const PUBLIC_CHECK_EXTRA_MS = 150_000;

const say = (msg = '') => console.info(msg);
const fail = (msg: string): never => {
  console.error(`\n✘ ${msg}\n`);
  process.exit(1);
};
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const isWin = process.platform === 'win32';

async function ensureEnv() {
  if (!existsSync(ENV_PATH)) {
    let name = 'Öğretmen';
    if (process.stdin.isTTY) {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      const answer = (await rl.question('Öğrencinin göreceği adınız (ör. Ayşe Hoca): ')).trim();
      rl.close();
      if (answer) name = answer.slice(0, 40);
    }
    const password = generatePassword();
    await writeNewEnvFile({ password, origin: 'http://localhost:8080', name });
    say('✔ Ayarlar oluşturuldu (.env).');
    say('Öğretmen paneliniz şifre istemeden açılacak.');
  } else if (args['sifre-yenile'] || args['new-password']) {
    say('Bu başlatıcıda şifre gerekmiyor. Öğretmen paneliniz otomatik açılacak.');
  }
}

function newestMtime(dir: string): number {
  let newest = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    newest = Math.max(newest, entry.isDirectory() ? newestMtime(p) : statSync(p).mtimeMs);
  }
  return newest;
}

function ensureBuild() {
  const webOut = path.join(ROOT, 'apps/web/dist/index.html');
  const serverOut = path.join(ROOT, 'apps/server/dist/index.js');
  const built = existsSync(webOut) && existsSync(serverOut);
  const stale =
    built &&
    Math.max(
      newestMtime(path.join(ROOT, 'apps/web/src')),
      newestMtime(path.join(ROOT, 'apps/server/src')),
      newestMtime(path.join(ROOT, 'packages/protocol/src')),
    ) > Math.min(statSync(webOut).mtimeMs, statSync(serverOut).mtimeMs);
  if (built && !stale) return;
  say('Uygulama hazırlanıyor (ilk açılışta veya güncellemeden sonra ~30 sn)…');
  const npmCli = process.env.npm_execpath;
  if (!npmCli) fail('Başlatma dosyasına çift tıklayarak tekrar açın.');
  const buildLog = path.join(CACHE, 'derleme.log');
  const output = openSync(buildLog, 'w');
  try {
    const result = spawnSync(process.execPath, [npmCli!, 'run', 'build'], {
      cwd: ROOT,
      stdio: ['ignore', output, output],
      windowsHide: true,
    });
    if (result.status !== 0) fail(`Uygulama hazırlanamadı. Ayrıntılar: ${buildLog}`);
  } finally {
    closeSync(output);
  }
}

function freePort(preferred: number): Promise<number> {
  const tryListen = (port: number) =>
    new Promise<number>((resolve, reject) => {
      const srv = net.createServer();
      srv.once('error', reject);
      srv.listen({ host: '127.0.0.1', port }, () => {
        const actual = (srv.address() as net.AddressInfo).port;
        srv.close(() => resolve(actual));
      });
    });
  return tryListen(preferred).catch(() => tryListen(0));
}

/** A failed tunnel attempt, with cloudflared's output so the cause can be classified. */
class TunnelStartError extends Error {
  constructor(
    message: string,
    readonly output: string,
  ) {
    super(message);
  }
}

function startTunnel(bin: string, port: number): Promise<{ proc: ChildProcess; url: string }> {
  const log = createWriteStream(TUNNEL_LOG, { flags: 'a' });
  log.write(`\n--- ${new Date().toISOString()} ---\n`);
  const proc = spawn(bin, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${port}`], {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  children.push(proc);
  proc.once('close', () => {
    const index = children.indexOf(proc);
    if (index !== -1) children.splice(index, 1);
  });
  proc.stdout?.pipe(log, { end: false });
  proc.stderr?.pipe(log, { end: false });
  proc.once('close', () => log.end());
  return new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => {
      proc.kill();
      reject(
        new TunnelStartError(
          `Tünel ${TUNNEL_TIMEOUT_MS / 1000} sn içinde açılamadı.\n${output.slice(-1500)}`,
          output,
        ),
      );
    }, TUNNEL_TIMEOUT_MS);
    const onData = (chunk: Buffer) => {
      output += chunk.toString();
      const url = parseQuickTunnelUrl(output);
      if (url) {
        clearTimeout(timer);
        resolve({ proc, url });
        return;
      }
      // Only complete lines, so the reason (e.g. the HTTP status) is never cut in half.
      const failure = quickTunnelFailure(output.slice(0, output.lastIndexOf('\n') + 1));
      if (failure) {
        clearTimeout(timer);
        proc.kill();
        reject(new TunnelStartError(failure, output));
      }
    };
    proc.stdout?.on('data', onData);
    proc.stderr?.on('data', onData);
    proc.once('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.once('exit', (code) => {
      clearTimeout(timer);
      const failure = quickTunnelFailure(output);
      reject(
        new TunnelStartError(`cloudflared kapandı (kod ${code}).\n${failure ?? output.slice(-1500)}`, output),
      );
    });
  });
}

function tunnelFailureMessage(err: Error, problem: QuickTunnelProblem | null): string {
  const reply = err instanceof TunnelStartError ? quickTunnelFailure(err.output) : null;
  const detail = reply ? `\n  (Cloudflare yanıtı: ${reply})` : '';
  if (problem === 'rate-limited') {
    return (
      "Tünel açılamadı: Cloudflare'in ücretsiz tünel hizmeti şu an yeni adres vermiyor\n" +
      '  (kısa sürede çok fazla istek geldi, kod 429).\n\n' +
      '  Bu sizin internetinizden veya bilgisayarınızdan kaynaklanmıyor; sınır kendiliğinden kalkar.\n' +
      '  15-20 dakika bekleyip başlatıcıyı yeniden açın. Bu sürede art arda açıp kapatmayın:\n' +
      '  sınır sürerken her yeni deneme de reddedilir.' +
      detail
    );
  }
  if (problem === 'service') {
    return (
      "Tünel açılamadı: Cloudflare'in ücretsiz tünel hizmetinde geçici bir sorun var.\n\n" +
      '  Bu sizin internetinizden kaynaklanmıyor. Birkaç dakika sonra başlatıcıyı yeniden açın.\n' +
      '  Cloudflare durum sayfası: https://www.cloudflarestatus.com' +
      detail
    );
  }
  return (
    `Tünel açılamadı: ${err.message}\n\n` +
    '  İnternet bağlantınızı kontrol edin. Kurum/okul ağları Cloudflare tünelini engelleyebilir;\n' +
    '  başka bir ağda (ör. ev Wi-Fi veya telefondan internet paylaşımı) tekrar deneyin.'
  );
}

/** Opens the quick tunnel, waiting and retrying while Cloudflare refuses only temporarily. */
async function openTunnel(bin: string, port: number): Promise<{ proc: ChildProcess; url: string }> {
  const attempts = QUICK_TUNNEL_RETRY_DELAYS_MS.length + 1;
  for (let attempt = 1; ; attempt++) {
    try {
      return await startTunnel(bin, port);
    } catch (e) {
      const err = e instanceof Error ? e : new Error(String(e));
      const problem = err instanceof TunnelStartError ? quickTunnelProblem(err.output) : null;
      const delay = QUICK_TUNNEL_RETRY_DELAYS_MS[attempt - 1];
      const temporary = problem === 'rate-limited' || problem === 'service';
      if (!temporary || delay === undefined)
        throw new Error(tunnelFailureMessage(err, problem), { cause: e });
      say(
        problem === 'rate-limited'
          ? '! Cloudflare şu an yeni tünel vermiyor (çok fazla istek, kod 429). Sizin internetinizle ilgili değil.'
          : "! Cloudflare'in tünel hizmetinde geçici bir sorun var. Sizin internetinizle ilgili değil.",
      );
      say(
        `  ${delay / 1000} sn sonra otomatik olarak yeniden denenecek (deneme ${attempt + 1}/${attempts})…`,
      );
      await sleep(delay);
      say('Ücretsiz Cloudflare tüneli yeniden deneniyor…');
    }
  }
}

function startServer(port: number): ChildProcess {
  const log = createWriteStream(SERVER_LOG, { flags: 'a' });
  const proc = spawn(process.execPath, ['--env-file-if-exists=.env', 'apps/server/dist/index.js'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    windowsHide: true,
    env: {
      ...process.env,
      // Process environment wins over .env, so these always apply in sharing mode.
      NODE_ENV: 'production',
      HOST: '127.0.0.1', // reachable only through the tunnel, not from the local network
      LOCAL_TEACHER_MODE: 'true',
      PORT: String(port),
      PUBLIC_ORIGIN: `http://127.0.0.1:${port}`,
      TRUST_PROXY: 'false',
      TRUST_PROXY_HOPS: '1', // trust only cloudflared's X-Forwarded-For entry (rate limits per real IP)
    },
  });
  proc.stdout?.pipe(log, { end: false });
  proc.stderr?.pipe(log, { end: false });
  proc.once('close', () => log.end());
  return proc;
}

async function waitFor(
  url: string,
  timeoutMs: number,
  onProgress?: (elapsedMs: number) => void,
  signal?: AbortSignal,
): Promise<boolean> {
  const start = Date.now();
  const deadline = start + timeoutMs;
  let nextProgress = start + WAIT_PROGRESS_EVERY_MS;
  while (Date.now() < deadline) {
    if (signal?.aborted) return false;
    try {
      const timeout = AbortSignal.timeout(5_000);
      const res = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
      if (res.ok) return true;
    } catch {
      /* not reachable yet */
    }
    if (onProgress && Date.now() >= nextProgress) {
      onProgress(Date.now() - start);
      nextProgress += WAIT_PROGRESS_EVERY_MS;
    }
    await sleep(1_000);
  }
  return false;
}

/** "Still waiting" lines for a slow address; the first one explains why and asks not to restart. */
function publishProgress(since: number): (elapsedMs: number) => void {
  let explained = false;
  return () => {
    const minutes = Math.max(1, Math.round((Date.now() - since) / 60_000));
    if (!explained) {
      explained = true;
      say(
        "! İnternet adresi henüz hazır değil. Cloudflare'in ücretsiz tünel hizmeti yeni adresleri bazen\n" +
          '  birkaç dakika, yoğun saatlerde 15-20 dakika geç açıyor; sizin internetinizle ilgili değil.\n' +
          '  Bu pencereyi KAPATMAYIN: yeniden başlatınca yeni adres alınır ve bekleme baştan başlar.\n' +
          '  Adres hazır olunca öğretmen paneliniz Cloudflare üzerinden otomatik açılacak.',
      );
    }
    say(`  … hâlâ bekleniyor (${minutes} dk)`);
  };
}

function openBrowser(url: string) {
  // Only validated tunnel hosts or numeric loopback ports are passed here.
  const [cmd, cmdArgs]: [string, string[]] = isWin
    ? ['cmd', ['/c', 'start', '""', url]]
    : process.platform === 'darwin'
      ? ['open', [url]]
      : ['xdg-open', [url]];
  try {
    const child = spawn(cmd, cmdArgs, {
      stdio: 'ignore',
      detached: true,
      windowsVerbatimArguments: isWin,
      windowsHide: true,
    });
    child.on('error', () => {});
    child.unref();
  } catch {
    /* no browser available: the URL is printed anyway */
  }
}

/* ------------------------------------------------------------------ */

say('\nAlekrythae-Liuaptr — ücretsiz yayın modu\n');
mkdirSync(CACHE, { recursive: true });
process.on('exit', () => releaseLauncher(LAUNCHER_STATE));
let existing = await claimLauncher(LAUNCHER_STATE);
if (existing.kind === 'running' && args['new-address']) {
  say('Önceki oturum kontrol ediliyor; yeni bir Cloudflare adresi hazırlanacak…');
  const restart = await restartLauncher(LAUNCHER_STATE, existing).catch((error: unknown) =>
    fail(error instanceof Error ? error.message : String(error)),
  );
  if (restart === 'busy') {
    say(
      'Açık ders bulundu. Dersi kesmemek için mevcut adres korunuyor. Yeni adres için açık dersleri bitirin.',
    );
    if (!args['no-open']) openBrowser(teacherPanelUrl(existing.port));
    process.exit(0);
  }
  if (restart === 'starting') {
    say('Cloudflare adresi zaten hazırlanıyor. Hazır olunca paneliniz otomatik açılacak.');
    if (!args['no-open']) openBrowser(teacherPanelUrl(existing.port));
    process.exit(0);
  }
  const deadline = Date.now() + 10_000;
  do {
    existing = await claimLauncher(LAUNCHER_STATE);
    if (existing.kind === 'owned' || restart === 'changed') break;
    await sleep(100);
  } while (Date.now() < deadline);
  if (restart === 'stopped' && existing.kind !== 'owned')
    fail('Önceki başlatıcı kapanmadı. Başlatıcı penceresini kapatıp tekrar deneyin.');
  if (existing.kind === 'owned') say('✔ Önceki tünel kapatıldı. Yeni Cloudflare adresi alınıyor.');
}
if (existing.kind === 'running') {
  say('✔ Uygulama zaten açık. Öğretmen paneliniz açılıyor…');
  if (!args['no-open']) openBrowser(teacherPanelUrl(existing.port));
  process.exit(0);
}
if (existing.kind === 'starting') {
  say('Uygulama diğer pencerede hazırlanıyor. Hazır olunca paneliniz otomatik açılacak.');
  process.exit(0);
}
await ensureEnv();
ensureBuild();

const requestedPort = Number(args.port);
if (!Number.isInteger(requestedPort) || requestedPort < 1 || requestedPort > 65535)
  fail('Port 1 ile 65535 arasında bir tam sayı olmalı.');
const port = await freePort(requestedPort);
let shuttingDown = false;
const shutdown = (code: number) => {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const c of children) c.kill();
  say('\nAlekrythae-Liuaptr kapatıldı.');
  process.exit(code);
};
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
process.on('exit', () => {
  for (const child of children) child.kill();
});

const server = startServer(port);
children.push(server);
server.once('error', (error) => {
  console.error(`✘ Sunucu başlatılamadı: ${error.message}`);
  shutdown(1);
});
server.once('exit', (code, signal) => {
  if (shuttingDown) return;
  console.error(`\n✘ Sunucu kapandı (${code ?? signal}). Ayrıntı: ${SERVER_LOG}`);
  shutdown(1);
});

if (!(await waitFor(`http://127.0.0.1:${port}/api/health`, 20_000))) {
  console.error(`✘ Sunucu başlamadı. Ayrıntı: ${SERVER_LOG}`);
  shutdown(1);
}
// The local entry waits for Cloudflare and signs the teacher into the public HTTPS panel.
saveLauncher(LAUNCHER_STATE, port, server.pid!);
writeFileSync(TEACHER_SHORTCUT, teacherShortcut(port));
say('Cloudflare bağlantısı hazırlanıyor. Öğretmen paneliniz internet adresinde otomatik açılacak.');
say('Bu pencereyi ders boyunca açık bırakın. Durdurmak için Ctrl+C.\n');
if (!args['no-open']) openBrowser(teacherPanelUrl(port));

const updateSharing = (status: SharingStatus) => {
  if (server.connected)
    server.send(status, (error) => {
      if (error && !shuttingDown) console.error(`Paylaşım durumu güncellenemedi: ${error.message}`);
    });
};

for (;;) {
  let activeTunnel: ChildProcess | undefined;
  let retryMs = 60_000;
  try {
    const bin = await ensureCloudflared(path.join(CACHE, 'cloudflared'), say);
    say('Ücretsiz Cloudflare tüneli açılıyor…');
    const tunnel = await openTunnel(bin, port);
    activeTunnel = tunnel.proc;
    const stopped = new AbortController();
    let tunnelClosed = tunnel.proc.exitCode !== null || tunnel.proc.signalCode !== null;
    if (tunnelClosed) stopped.abort();
    tunnel.proc.once('exit', (code, signal) => {
      tunnelClosed = true;
      stopped.abort();
      if (shuttingDown) return;
      const message = `İnternet tüneli kapandı (${code ?? signal}). Bağlantı otomatik yeniden denenecek.`;
      say(`! ${message}`);
      updateSharing({ state: 'unavailable', message });
    });

    say('İnternet adresi hazırlanıyor; hazır olduğunda Cloudflare öğretmen paneliniz açılacak…');
    const publicHealth = `${tunnel.url}/api/health`;
    const waitStart = Date.now();
    const progress = publishProgress(waitStart);
    const lookup = await authoritativeLookup(new URL(tunnel.url).hostname);
    const published = lookup
      ? await waitUntilPublished(lookup, {
          timeoutMs: DNS_PUBLISH_TIMEOUT_MS,
          intervalMs: DNS_PUBLISH_POLL_MS,
          maxErrors: 3,
          sleep,
          now: Date.now,
          progressEveryMs: WAIT_PROGRESS_EVERY_MS,
          onProgress: progress,
          signal: stopped.signal,
        })
      : 'unavailable';
    if (tunnelClosed) throw new Error('İnternet tüneli kapandı.');
    say('İnternetten erişim kontrol ediliyor…');
    let reachable = await waitFor(publicHealth, PUBLIC_CHECK_TIMEOUT_MS, progress, stopped.signal);
    if (!reachable) {
      const extra = published === 'unavailable' ? DNS_PUBLISH_TIMEOUT_MS : PUBLIC_CHECK_EXTRA_MS;
      reachable = await waitFor(publicHealth, extra, progress, stopped.signal);
    }
    if (!reachable && !tunnelClosed) {
      const message =
        'İnternet adresi henüz erişilebilir değil. Erişim otomatik kontrol ediliyor; pencereyi açık bırakın.';
      say(`! ${message}`);
      updateSharing({ state: 'unavailable', message });
      // Keep the same hostname rather than discarding a tunnel whose DNS is still publishing.
      while (!reachable && !tunnelClosed) {
        await sleep(30_000);
        reachable = await waitFor(publicHealth, 5_000, undefined, stopped.signal);
      }
    }
    if (tunnelClosed) throw new Error('İnternet tüneli kapandı.');
    updateSharing({ state: 'ready', origin: tunnel.url });
    say(`
  ✔ Öğrenci bağlantısı hazır: ${tunnel.url}

  "Yeni ders" oluşturun → "WhatsApp ile gönder" → öğrenciye "Kabul et" deyin.
  • Bu pencereyi ders boyunca AÇIK bırakın.
  • Davetleri o gün oluşturup gönderin; adres her başlatmada değişir.
  • Öğretmen paneli: ${tunnel.url}
  • Paneli tekrar açmak için başlatma dosyasına çift tıklayın.
`);
    await new Promise<void>((resolve) => tunnel.proc.once('exit', () => resolve()));
    throw new Error('İnternet tüneli kapandı.');
  } catch (error) {
    activeTunnel?.kill();
    const message = error instanceof Error ? error.message : String(error);
    if (/429|1015/.test(message)) retryMs = 5 * 60_000;
    const statusMessage = `${message}\n${retryMs / 1000} sn sonra otomatik yeniden denenecek.`;
    say(`! ${statusMessage}`);
    updateSharing({
      state: 'unavailable',
      message: `Bağlantı ${retryMs / 1000} sn sonra otomatik yeniden denenecek; pencereyi açık bırakın.`,
    });
  }
  await sleep(retryMs);
  updateSharing({ state: 'preparing' });
}
