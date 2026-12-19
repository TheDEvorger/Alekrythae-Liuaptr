import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Compact HMAC-SHA256 signed tokens: `<base64url(json claims)>.<base64url(mac)>`.
 *
 * - Domain separation: the MAC covers a fixed context string + the token type,
 *   so an invite token can never be replayed as a session token.
 * - Constant-time signature comparison.
 * - Every token expires.
 */
export type TokenType = 'teacher' | 'invite' | 'resume';

export interface TeacherClaims {
  typ: 'teacher';
  name: string;
}
export interface InviteClaims {
  typ: 'invite';
  rid: string;
  /** Invite generation; rotating the invite bumps the room's version and revokes old links. */
  ver: number;
}
export interface ResumeClaims {
  typ: 'resume';
  rid: string;
  pid: string;
}
type ClaimsByType = { teacher: TeacherClaims; invite: InviteClaims; resume: ResumeClaims };
type AnyClaims = TeacherClaims | InviteClaims | ResumeClaims;
type Envelope<C> = C & { iat: number; exp: number };

const CONTEXT = 'derslink.token.v1';

export class TokenService {
  private readonly key: Buffer;

  constructor(
    secret: string,
    private readonly now: () => number = Date.now,
  ) {
    if (secret.length < 32) throw new Error('Token secret must be at least 32 characters.');
    this.key = Buffer.from(secret, 'utf8');
  }

  sign<C extends AnyClaims>(claims: C, ttlSeconds: number): string {
    const iat = Math.floor(this.now() / 1000);
    const body: Envelope<C> = { ...claims, iat, exp: iat + Math.max(1, Math.floor(ttlSeconds)) };
    const payload = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
    return `${payload}.${this.mac(claims.typ, payload).toString('base64url')}`;
  }

  verify<T extends TokenType>(token: string | undefined | null, typ: T): Envelope<ClaimsByType[T]> | null {
    if (!token || token.length > 4096) return null;
    const dot = token.indexOf('.');
    if (dot <= 0 || dot !== token.lastIndexOf('.')) return null;
    const payload = token.slice(0, dot);
    const given = Buffer.from(token.slice(dot + 1), 'base64url');
    const expected = this.mac(typ, payload);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;

    let claims: unknown;
    try {
      claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    } catch {
      return null;
    }
    if (!isRecord(claims) || claims.typ !== typ) return null;
    if (typeof claims.exp !== 'number' || claims.exp * 1000 <= this.now()) return null;
    return claims as unknown as Envelope<ClaimsByType[T]>;
  }

  private mac(typ: string, payload: string): Buffer {
    return createHmac('sha256', this.key).update(`${CONTEXT}|${typ}|${payload}`).digest();
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
