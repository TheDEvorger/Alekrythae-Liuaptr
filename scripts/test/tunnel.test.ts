import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { verifyPassword } from '../../apps/server/src/security/password';
import { resetTeacherPassword, setEnvValue, writeNewEnvFile } from '../lib/env-file';
import {
  QUICK_TUNNEL_RETRY_DELAYS_MS,
  cloudflaredAsset,
  parseQuickTunnelUrl,
  quickTunnelFailure,
  quickTunnelProblem,
  waitUntilPublished,
  type DnsAnswer,
} from '../lib/tunnel';

// Real cloudflared 2026.12 output lines.
const BANNER = `2026-12-11T07:25:40Z INF Thank you for trying Cloudflare Tunnel. ... subject to the Cloudflare Online Services Terms of Use (https://www.cloudflare.com/website-terms/), ... following: https://developers.cloudflare.com/cloudflare-one/connections/connect-apps
2026-12-11T07:25:40Z INF Requesting new quick Tunnel on trycloudflare.com...`;
const SUCCESS = `${BANNER}
2026-12-11T07:25:42Z INF +--------------------------------------------------------------------------------------------+
2026-12-11T07:25:42Z INF |  Your quick Tunnel has been created! Visit it at (it may take some time to be reachable):  |
2026-12-11T07:25:42Z INF |  https://brave-otter-lesson-plans.trycloudflare.com                                       |
2026-12-11T07:25:42Z INF +--------------------------------------------------------------------------------------------+`;
const FAILURE = `${BANNER}
failed to request quick Tunnel: Post "https://api.trycloudflare.com/tunnel": dial tcp: lookup api.trycloudflare.com: no such host`;

describe('quick tunnel output parsing', () => {
  it('extracts the public URL from the success banner', () => {
    expect(parseQuickTunnelUrl(SUCCESS)).toBe('https://brave-otter-lesson-plans.trycloudflare.com');
  });

  it('never mistakes the control API or documentation links for the tunnel URL', () => {
    expect(parseQuickTunnelUrl(BANNER)).toBeNull();
    expect(parseQuickTunnelUrl(FAILURE)).toBeNull();
  });

  it('detects a fatal creation failure', () => {
    expect(quickTunnelFailure(FAILURE)).toMatch(/^failed to request quick Tunnel/);
    expect(quickTunnelFailure(SUCCESS)).toBeNull();
  });
});

describe('quick tunnel failure classification', () => {
  // Real cloudflared 2026.12 output when trycloudflare.com rate-limits the caller.
  const RATE_LIMITED = `${BANNER}
quick tunnel provisioning failed with status 429: [10000] Tunnelstore request failed`;
  // Older cloudflared releases reported the same refusal as an unparseable HTML/text body.
  const RATE_LIMITED_OLD = `${BANNER}
2026-12-11T07:25:41Z ERR Error unmarshaling QuickTunnel response: error code: 1015 error="invalid character 'e' looking for beginning of value" status_code="429 Too Many Requests"
failed to unmarshal quick Tunnel: invalid character 'e' looking for beginning of value`;
  const OUTAGE = `${BANNER}
quick tunnel provisioning failed with status 503: Service Unavailable`;

  it('recognises the rate-limit refusal in both output formats', () => {
    expect(quickTunnelFailure(RATE_LIMITED)).toBe(
      'quick tunnel provisioning failed with status 429: [10000] Tunnelstore request failed',
    );
    expect(quickTunnelProblem(RATE_LIMITED)).toBe('rate-limited');
    expect(quickTunnelProblem(RATE_LIMITED_OLD)).toBe('rate-limited');
  });

  it('separates Cloudflare outages from local network problems', () => {
    expect(quickTunnelProblem(OUTAGE)).toBe('service');
    expect(quickTunnelProblem(FAILURE)).toBe('network');
  });

  it('does not read a problem into normal output', () => {
    expect(quickTunnelProblem(BANNER)).toBeNull();
    expect(quickTunnelProblem(SUCCESS)).toBeNull();
  });

  it('retries a few times with growing pauses, never in a tight loop', () => {
    expect(QUICK_TUNNEL_RETRY_DELAYS_MS.length).toBeGreaterThan(0);
    expect(QUICK_TUNNEL_RETRY_DELAYS_MS.every((ms, i, all) => ms >= 10_000 && ms >= (all[i - 1] ?? 0))).toBe(
      true,
    );
  });
});

describe('waiting for a new tunnel hostname to be published', () => {
  /** Answers in order (the last one repeats) on a fake clock that sleep() advances. */
  function scripted(answers: DnsAnswer[]) {
    let clock = 0;
    let calls = 0;
    const lookup = async (): Promise<DnsAnswer> => answers[Math.min(calls++, answers.length - 1)]!;
    const opts = {
      timeoutMs: 10_000,
      intervalMs: 1_000,
      maxErrors: 3,
      sleep: async (ms: number) => {
        clock += ms;
      },
      now: () => clock,
    };
    return { lookup, opts, calls: () => calls };
  }

  it('keeps asking while the name is missing and stops as soon as it is found', async () => {
    const s = scripted(['missing', 'missing', 'missing', 'found']);
    expect(await waitUntilPublished(s.lookup, s.opts)).toBe('published');
    expect(s.calls()).toBe(4);
  });

  it('gives up at the deadline when the name never appears', async () => {
    const s = scripted(['missing']);
    expect(await waitUntilPublished(s.lookup, s.opts)).toBe('timeout');
    expect(s.calls()).toBe(10);
  });

  it('stops early when the nameservers cannot be reached, but tolerates a single error', async () => {
    const blocked = scripted(['error']);
    expect(await waitUntilPublished(blocked.lookup, blocked.opts)).toBe('unavailable');
    expect(blocked.calls()).toBe(3);
    const flaky = scripted(['error', 'missing', 'error', 'found']);
    expect(await waitUntilPublished(flaky.lookup, flaky.opts)).toBe('published');
  });

  it('reports progress at a steady pace during a long publication delay, and none after success', async () => {
    // Cloudflare can take many minutes to publish a quick tunnel name (cloudflared#1835).
    const s = scripted([...Array<DnsAnswer>(7).fill('missing'), 'found']);
    const ticks: number[] = [];
    const result = await waitUntilPublished(s.lookup, {
      ...s.opts,
      progressEveryMs: 3_000,
      onProgress: (ms) => ticks.push(ms),
    });
    expect(result).toBe('published');
    expect(ticks).toEqual([3_000, 6_000]);
  });

  it('does not report progress without an interval', async () => {
    const s = scripted(['missing']);
    const ticks: number[] = [];
    const result = await waitUntilPublished(s.lookup, { ...s.opts, onProgress: (ms) => ticks.push(ms) });
    expect(result).toBe('timeout');
    expect(ticks).toEqual([]);
  });

  it('stops publication checks when its tunnel exits', async () => {
    const s = scripted(['missing']);
    const stopped = new AbortController();
    stopped.abort();
    expect(await waitUntilPublished(s.lookup, { ...s.opts, signal: stopped.signal })).toBe('unavailable');
    expect(s.calls()).toBe(0);
  });
});

describe('cloudflared release asset selection', () => {
  it.each([
    ['win32', 'x64', 'cloudflared-windows-amd64.exe', false],
    ['win32', 'arm64', 'cloudflared-windows-amd64.exe', false],
    ['win32', 'ia32', 'cloudflared-windows-386.exe', false],
    ['darwin', 'arm64', 'cloudflared-darwin-arm64.tgz', true],
    ['darwin', 'x64', 'cloudflared-darwin-amd64.tgz', true],
    ['linux', 'x64', 'cloudflared-linux-amd64', false],
    ['linux', 'arm64', 'cloudflared-linux-arm64', false],
  ] as const)('%s/%s -> %s', (platform, arch, file, archive) => {
    expect(cloudflaredAsset(platform, arch)).toMatchObject({ file, archive });
  });

  it('returns null for unsupported platforms', () => {
    expect(cloudflaredAsset('aix', 'ppc64')).toBeNull();
    expect(cloudflaredAsset('linux', 'mips')).toBeNull();
  });
});

describe('.env editing', () => {
  it('replaces one key and keeps everything else', () => {
    const before = "# comment\nA=1\nTEACHER_PASSWORD_HASH='old'\nB=2\n";
    expect(setEnvValue(before, 'TEACHER_PASSWORD_HASH', 'scrypt$x$y')).toBe(
      "# comment\nA=1\nTEACHER_PASSWORD_HASH='scrypt$x$y'\nB=2\n",
    );
    expect(setEnvValue('A=1', 'C', '3')).toBe('A=1\nC=3\n');
  });

  it('writes a new .env and resets only the password hash', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'derslink-env-'));
    const file = path.join(dir, '.env');
    try {
      await writeNewEnvFile({
        password: 'first-password',
        origin: 'http://localhost:8080',
        name: 'Ayşe',
        target: file,
      });
      const before = readFileSync(file, 'utf8');
      await resetTeacherPassword('second-password', file);
      const after = readFileSync(file, 'utf8');
      const hashOf = (s: string) => /^TEACHER_PASSWORD_HASH='(.+)'$/m.exec(s)?.[1] ?? '';
      expect(await verifyPassword('second-password', hashOf(after))).toBe(true);
      expect(await verifyPassword('first-password', hashOf(after))).toBe(false);
      const strip = (s: string) => s.replace(/^TEACHER_PASSWORD_HASH=.*$/m, '');
      expect(strip(after)).toBe(strip(before));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
