/** Pure helpers for Cloudflare quick tunnels (unit-tested in scripts/test). */

/** The public URL cloudflared prints once a quick tunnel exists (never the api.* control endpoint). */
const QUICK_TUNNEL_URL = /https:\/\/(?!api\.)([a-z0-9]+(?:-[a-z0-9]+)*)\.trycloudflare\.com(?![\w./-])/i;

export function parseQuickTunnelUrl(text: string): string | null {
  const m = QUICK_TUNNEL_URL.exec(text);
  return m ? `https://${m[1]!.toLowerCase()}.trycloudflare.com` : null;
}

/** Lines that mean the quick tunnel cannot be created at all (no point waiting). */
export function quickTunnelFailure(text: string): string | null {
  const m = /(?:failed to (?:request|unmarshal) quick Tunnel|quick tunnel provisioning failed)[^\n]*/i.exec(
    text,
  );
  return m ? m[0] : null;
}

/**
 * Why quick tunnel creation failed, from cloudflared's whole output:
 * - `rate-limited`: trycloudflare.com refused with HTTP 429 (too many requests from this address);
 * - `service`: trycloudflare.com answered with a 5xx error (an outage on Cloudflare's side);
 * - `network`: the request never reached Cloudflare (DNS, firewall, no internet);
 * - `null`: nothing recognisable.
 * The first two are temporary and worth retrying after a pause; the network case is not.
 */
export type QuickTunnelProblem = 'rate-limited' | 'service' | 'network';

export function quickTunnelProblem(text: string): QuickTunnelProblem | null {
  // Newer cloudflared: "quick tunnel provisioning failed with status 429: ...";
  // older: `status_code="429 Too Many Requests"` and Cloudflare's "error code: 1015" body.
  if (/status(?:_code)?[=:"\s]*429\b|error code: 1015\b/i.test(text)) return 'rate-limited';
  if (/status(?:_code)?[=:"\s]*5\d\d\b/i.test(text)) return 'service';
  if (
    /no such host|dial tcp|i\/o timeout|connection (?:refused|reset)|network is unreachable|tls handshake/i.test(
      text,
    )
  ) {
    return 'network';
  }
  return null;
}

/** Pauses before each automatic retry of a temporary quick tunnel failure (~3 min in total). */
export const QUICK_TUNNEL_RETRY_DELAYS_MS: readonly number[] = [30_000, 60_000, 90_000];

/** What the zone's own nameservers say about a hostname right now. */
export type DnsAnswer = 'found' | 'missing' | 'error';

/**
 * A new quick tunnel hostname is published in DNS some time after cloudflared prints it and
 * registers: usually seconds, but often many minutes at busy times (cloudflare/cloudflared#1835,
 * December 2026: 2-22 min observed while the tunnel itself was connected). Restarting does not
 * help: a new tunnel gets a new hostname and the wait starts over.
 * Asking the system resolver before publication caches "no such name" for the zone's negative TTL
 * (60 s for trycloudflare.com), and the address then stays unreachable for a minute or more on
 * this computer. So callers wait here, asking the authoritative nameservers (which never cache
 * a negative answer), before anything resolves the hostname the normal way.
 *
 * Returns `unavailable` after `maxErrors` consecutive errors (e.g. a network that only allows
 * its own DNS server), so the caller falls back to plain HTTP checks instead of waiting it out.
 * `onProgress` is called about every `progressEveryMs` while the name is still missing.
 */
export async function waitUntilPublished(
  lookup: () => Promise<DnsAnswer>,
  opts: {
    timeoutMs: number;
    intervalMs: number;
    maxErrors: number;
    sleep: (ms: number) => Promise<void>;
    now: () => number;
    progressEveryMs?: number;
    onProgress?: (elapsedMs: number) => void;
    signal?: AbortSignal;
  },
): Promise<'published' | 'timeout' | 'unavailable'> {
  const start = opts.now();
  const deadline = start + opts.timeoutMs;
  const every = opts.onProgress && opts.progressEveryMs ? opts.progressEveryMs : null;
  let nextProgress = every === null ? Infinity : start + every;
  let errors = 0;
  while (opts.now() < deadline) {
    if (opts.signal?.aborted) return 'unavailable';
    const answer = await lookup();
    if (answer === 'found') return 'published';
    errors = answer === 'error' ? errors + 1 : 0;
    if (errors >= opts.maxErrors) return 'unavailable';
    const now = opts.now();
    if (every !== null && now >= nextProgress) {
      opts.onProgress?.(now - start);
      while (nextProgress <= now) nextProgress += every;
    }
    await opts.sleep(opts.intervalMs);
  }
  return 'timeout';
}

export interface CloudflaredAsset {
  /** Release asset name under github.com/cloudflare/cloudflared/releases. */
  file: string;
  /** macOS builds ship as .tgz containing a `cloudflared` binary. */
  archive: boolean;
  /** Local executable file name. */
  exe: string;
}

export function cloudflaredAsset(platform: NodeJS.Platform, arch: string): CloudflaredAsset | null {
  if (platform === 'win32') {
    // No native arm64 build: Windows on ARM runs the x64 binary under emulation.
    const file = arch === 'ia32' ? 'cloudflared-windows-386.exe' : 'cloudflared-windows-amd64.exe';
    return { file, archive: false, exe: 'cloudflared.exe' };
  }
  if (platform === 'darwin') {
    const a = arch === 'arm64' ? 'arm64' : 'amd64';
    return { file: `cloudflared-darwin-${a}.tgz`, archive: true, exe: 'cloudflared' };
  }
  if (platform === 'linux') {
    const map: Record<string, string> = { x64: 'amd64', arm64: 'arm64', arm: 'arm', ia32: '386' };
    const a = map[arch];
    return a ? { file: `cloudflared-linux-${a}`, archive: false, exe: 'cloudflared' } : null;
  }
  return null;
}

export const cloudflaredDownloadUrl = (asset: CloudflaredAsset): string =>
  `https://github.com/cloudflare/cloudflared/releases/latest/download/${asset.file}`;
