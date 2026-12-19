import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createIceConfigProvider, createTurnCredentials } from '../src/security/ice';
import { createOriginGuard } from '../src/security/origin';
import { hashPassword, safeEqualString, verifyPassword } from '../src/security/password';
import { TokenBucket } from '../src/security/rate-limiter';
import { TokenService } from '../src/security/tokens';

const SECRET = 'x'.repeat(40);

describe('TokenService', () => {
  it('round-trips claims', () => {
    const t = new TokenService(SECRET);
    const token = t.sign({ typ: 'invite', rid: 'room1', ver: 2 }, 60);
    expect(t.verify(token, 'invite')).toMatchObject({ typ: 'invite', rid: 'room1', ver: 2 });
  });

  it('enforces token type (domain separation)', () => {
    const t = new TokenService(SECRET);
    const invite = t.sign({ typ: 'invite', rid: 'room1', ver: 1 }, 60);
    expect(t.verify(invite, 'teacher')).toBeNull();
    expect(t.verify(invite, 'resume')).toBeNull();
  });

  it('rejects tampered payloads and foreign secrets', () => {
    const t = new TokenService(SECRET);
    const token = t.sign({ typ: 'teacher', name: 'Ayşe' }, 60);
    const [payload, mac] = token.split('.') as [string, string];
    const forged = Buffer.from(
      JSON.stringify({ typ: 'teacher', name: 'Mallory', iat: 0, exp: 9e12 }),
    ).toString('base64url');
    expect(t.verify(`${forged}.${mac}`, 'teacher')).toBeNull();
    expect(new TokenService('y'.repeat(40)).verify(token, 'teacher')).toBeNull();
    expect(t.verify(`${payload}.`, 'teacher')).toBeNull();
    expect(t.verify('garbage', 'teacher')).toBeNull();
  });

  it('expires tokens', () => {
    let now = 1_000_000;
    const t = new TokenService(SECRET, () => now);
    const token = t.sign({ typ: 'resume', rid: 'r', pid: 'p' }, 10);
    expect(t.verify(token, 'resume')).not.toBeNull();
    now += 11_000;
    expect(t.verify(token, 'resume')).toBeNull();
  });

  it('refuses weak secrets', () => {
    expect(() => new TokenService('short')).toThrow();
  });
});

describe('password hashing', () => {
  it('verifies correct passwords only', async () => {
    const hash = await hashPassword('correct horse battery', 10);
    expect(hash.startsWith('scrypt$10$8$1$')).toBe(true);
    expect(await verifyPassword('correct horse battery', hash)).toBe(true);
    expect(await verifyPassword('wrong', hash)).toBe(false);
  });

  it('rejects malformed or abusive parameters', async () => {
    expect(await verifyPassword('x', 'scrypt$30$8$1$aaaa$bbbb')).toBe(false);
    expect(await verifyPassword('x', 'bcrypt$xyz')).toBe(false);
  });

  it('compares plain strings safely', () => {
    expect(safeEqualString('abc', 'abc')).toBe(true);
    expect(safeEqualString('abc', 'abd')).toBe(false);
    expect(safeEqualString('abc', 'abcd')).toBe(false);
  });
});

describe('TURN credentials', () => {
  it('follows the coturn REST API scheme', () => {
    const { username, credential } = createTurnCredentials('turn-secret-123456', 'p1', 3600, 1_000_000);
    expect(username).toBe('4600:p1');
    expect(credential).toBe(createHmac('sha1', 'turn-secret-123456').update('4600:p1').digest('base64'));
  });

  it('builds ICE config with relay policy when forced', () => {
    const provider = createIceConfigProvider({
      stunUrls: ['stun:turn.example.com:3478'],
      turnUrls: ['turn:turn.example.com:3478?transport=udp'],
      turnSecret: 'turn-secret-123456',
      turnTtlSeconds: 600,
      forceRelay: true,
    });
    const cfg = provider('p9');
    expect(cfg.iceTransportPolicy).toBe('relay');
    expect(cfg.iceServers).toHaveLength(2);
    expect(cfg.iceServers[1]?.username).toMatch(/^\d+:p9$/);
  });
});

describe('origin guard', () => {
  it('matches exact normalized origins only', () => {
    const allowed = createOriginGuard(['https://ders.example.com/']);
    expect(allowed('https://ders.example.com')).toBe(true);
    expect(allowed('HTTPS://DERS.EXAMPLE.COM')).toBe(true);
    expect(allowed('https://evil.example.com')).toBe(false);
    expect(allowed('https://ders.example.com.evil.com')).toBe(false);
    expect(allowed(undefined)).toBe(false);
  });
});

describe('TokenBucket', () => {
  it('limits bursts and refills over time', () => {
    let now = 0;
    const b = new TokenBucket(3, 1, () => now);
    expect([b.tryRemove(), b.tryRemove(), b.tryRemove(), b.tryRemove()]).toEqual([true, true, true, false]);
    now = 1000;
    expect(b.tryRemove()).toBe(true);
    expect(b.tryRemove()).toBe(false);
  });
});
