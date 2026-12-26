import { describe, expect, it } from 'vitest';
import {
  LIMITS,
  clientMessageSchema,
  decodeJson,
  displayNameSchema,
  peerMessageSchema,
  serverMessageSchema,
} from '../src';

describe('displayNameSchema', () => {
  it('strips bidi overrides and control characters', () => {
    expect(displayNameSchema.parse('  Ay\u202Ese\u0000  Yılmaz ')).toBe('Ayse Yılmaz');
  });
  it('rejects empty and oversize names', () => {
    expect(displayNameSchema.safeParse('   ').success).toBe(false);
    expect(displayNameSchema.safeParse('x'.repeat(LIMITS.DISPLAY_NAME_MAX + 1)).success).toBe(false);
  });
});

describe('clientMessageSchema', () => {
  it('accepts a valid student hello', () => {
    const msg = {
      type: 'hello',
      v: 1,
      auth: { kind: 'invite', roomId: 'room_abcdef', invite: 'a'.repeat(40), name: 'Ali' },
    };
    expect(clientMessageSchema.safeParse(msg).success).toBe(true);
  });
  it('rejects a wrong protocol version', () => {
    const msg = { type: 'hello', v: 99, auth: { kind: 'teacher', roomId: 'room_abcdef' } };
    expect(clientMessageSchema.safeParse(msg).success).toBe(false);
  });
  it('rejects oversized SDP', () => {
    const msg = {
      type: 'signal',
      to: 'peer_abcdef',
      data: {
        kind: 'description',
        description: { type: 'offer', sdp: 'x'.repeat(LIMITS.SDP_MAX_LENGTH + 1) },
      },
    };
    expect(clientMessageSchema.safeParse(msg).success).toBe(false);
  });
  it('rejects unknown message types', () => {
    expect(clientMessageSchema.safeParse({ type: 'sudo' }).success).toBe(false);
  });
});

describe('serverMessageSchema', () => {
  it('accepts peer-left', () => {
    const r = serverMessageSchema.safeParse({ type: 'peer-left', participantId: 'abcdefgh', reason: 'left' });
    expect(r.success).toBe(true);
  });
});

describe('peerMessageSchema', () => {
  it('sanitizes file names (no path traversal)', () => {
    const r = peerMessageSchema.parse({
      t: 'file-offer',
      id: 'file_123456',
      seq: 1,
      name: '../../etc/passwd',
      size: 10,
      mime: 'text/plain',
      sha256: 'a'.repeat(64),
    });
    expect(r.t === 'file-offer' && r.name).toBe('.._.._etc_passwd');
  });
  it('rejects out-of-range board coordinates', () => {
    const r = peerMessageSchema.safeParse({
      t: 'board-points',
      id: 'stroke_1',
      layer: 'board',
      pts: [[5, 5]],
    });
    expect(r.success).toBe(false);
  });
  it('bounds stopwatch values', () => {
    const msg = { t: 'stopwatch', running: true, elapsedMs: 0 };
    expect(peerMessageSchema.safeParse(msg).success).toBe(true);
    for (const bad of [
      { elapsedMs: -1 },
      { elapsedMs: 1.5 },
      { elapsedMs: LIMITS.STOPWATCH_MAX_MS + 1 },
      { running: 'yes' },
    ])
      expect(peerMessageSchema.safeParse({ ...msg, ...bad }).success).toBe(false);
  });
  it('rejects non-hex colors (no CSS injection into canvas)', () => {
    const r = peerMessageSchema.safeParse({
      t: 'board-begin',
      style: { id: 'stroke_1', layer: 'board', tool: 'pen', color: 'url(x)', width: 3 },
      p: [0.1, 0.1],
    });
    expect(r.success).toBe(false);
  });
});

describe('decodeJson', () => {
  it('never throws on garbage', () => {
    expect(decodeJson(peerMessageSchema, '{not json', 1000)).toEqual({ ok: false, error: 'invalid json' });
    expect(decodeJson(peerMessageSchema, 'x'.repeat(2000), 1000)).toEqual({
      ok: false,
      error: 'message too large',
    });
  });
  it('returns typed values', () => {
    const r = decodeJson(peerMessageSchema, JSON.stringify({ t: 'board-clear', layer: 'screen' }), 1000);
    expect(r).toEqual({ ok: true, value: { t: 'board-clear', layer: 'screen' } });
  });
});
