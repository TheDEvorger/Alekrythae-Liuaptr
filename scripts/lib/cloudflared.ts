/** Locate or download the official `cloudflared` binary (used only for free sharing mode). */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { cloudflaredAsset, cloudflaredDownloadUrl } from './tunnel';

const works = (bin: string): boolean => {
  const r = spawnSync(bin, ['--version'], { stdio: 'ignore', timeout: 15_000 });
  return r.status === 0;
};

/**
 * Order: $CLOUDFLARED_BIN -> `cloudflared` on PATH (winget/brew/apt install) -> cached download ->
 * fresh download from Cloudflare's GitHub releases over HTTPS.
 */
export async function ensureCloudflared(cacheDir: string, log: (msg: string) => void): Promise<string> {
  const fromEnv = process.env.CLOUDFLARED_BIN;
  if (fromEnv) {
    if (!works(fromEnv)) throw new Error(`CLOUDFLARED_BIN çalıştırılamadı: ${fromEnv}`);
    return fromEnv;
  }
  if (works('cloudflared')) return 'cloudflared';

  const asset = cloudflaredAsset(process.platform, process.arch);
  if (!asset) {
    throw new Error(
      `Bu sistem için hazır cloudflared yok (${process.platform}/${process.arch}). ` +
        'https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/ adresinden kurun.',
    );
  }
  const bin = path.join(cacheDir, asset.exe);
  if (existsSync(bin) && works(bin)) return bin;

  mkdirSync(cacheDir, { recursive: true });
  const url = cloudflaredDownloadUrl(asset);
  log(`Cloudflare tünel programı indiriliyor (yalnızca ilk seferde, ~40 MB)…\n  ${url}`);
  const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(5 * 60_000) });
  if (!res.ok) throw new Error(`İndirme başarısız: HTTP ${res.status}`);
  const tmp = path.join(cacheDir, `${asset.file}.download`);
  writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));

  if (asset.archive) {
    const r = spawnSync('tar', ['-xzf', tmp, '-C', cacheDir], { stdio: 'inherit' });
    rmSync(tmp, { force: true });
    if (r.status !== 0) throw new Error('cloudflared arşivi açılamadı (tar).');
  } else {
    renameSync(tmp, bin);
  }
  if (process.platform !== 'win32') chmodSync(bin, 0o755);
  if (!works(bin))
    throw new Error('İndirilen cloudflared çalışmadı. Lütfen elle kurun: winget/brew install cloudflared');
  return bin;
}
