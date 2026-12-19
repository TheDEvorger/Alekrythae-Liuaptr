import { createHmac } from 'node:crypto';
import { describe, expect, it, vi, afterEach } from 'vitest';
import { loadConfig } from '../src/config';
import { createGroupMedia, signMediaToken } from '../src/security/group-media';

const config = {
  url: 'ws://127.0.0.1:7880',
  internalUrl: 'http://127.0.0.1:7880',
  apiKey: 'test-key',
  apiSecret: 's'.repeat(40),
};
afterEach(() => vi.unstubAllGlobals());

describe('group media credentials', () => {
  it('rejects incomplete or insecure group configuration', () => {
    expect(() => loadConfig({ LIVEKIT_URL: config.url })).toThrow(/must be set together/);
    expect(() =>
      loadConfig({
        LIVEKIT_URL: 'https://media.example.com',
        LIVEKIT_API_KEY: config.apiKey,
        LIVEKIT_API_SECRET: config.apiSecret,
      }),
    ).toThrow(/must use/);
  });
  it('issues a short-lived token scoped to one admitted participant and one room', () => {
    const token = createGroupMedia(config).welcome('room123456', {
      id: 'p12345678',
      name: 'Student',
      role: 'student',
    }).token;
    const [header, payload, signature] = token.split('.') as [string, string, string];
    expect(createHmac('sha256', config.apiSecret).update(`${header}.${payload}`).digest('base64url')).toBe(
      signature,
    );
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
    expect(claims.sub).toBe('p12345678');
    expect(claims.video).toMatchObject({ roomJoin: true, room: 'room123456', canPublish: true });
    expect(claims.video.roomAdmin).toBeUndefined();
    expect(claims.exp - claims.iat).toBe(600);
    expect(claims).not.toHaveProperty('apiSecret');
  });
  it('sends an authenticated removal to the media server on moderation', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    await createGroupMedia(config).remove('room123456', 'p12345678');
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `${config.internalUrl}/twirp/livekit.RoomService/RemoveParticipant`,
    );
    const init = fetchMock.mock.calls[0]?.[1];
    expect(JSON.parse(init.body)).toMatchObject({
      room: 'room123456',
      identity: 'p12345678',
      revoke_token_ts: expect.any(Number),
    });
    const claims = JSON.parse(
      Buffer.from(init.headers.authorization.split(' ')[1].split('.')[1], 'base64url').toString(),
    );
    expect(claims.video).toEqual({ roomAdmin: true, room: 'room123456' });
  });
  it('revokes every member token before deleting a room with the correct grant', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    await createGroupMedia(config).end('room123456', ['student-one', 'student-two']);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls.slice(0, 2).map((call) => JSON.parse(call[1].body).identity)).toEqual([
      'student-one',
      'student-two',
    ]);
    const [url, init] = fetchMock.mock.calls[2]!;
    expect(url).toContain('/DeleteRoom');
    const claims = JSON.parse(
      Buffer.from(init.headers.authorization.split(' ')[1].split('.')[1], 'base64url').toString(),
    );
    expect(claims.video.roomCreate).toBe(true);
  });
  it('uses the supplied clock for expiration', () => {
    const token = signMediaToken(config, 'person', '', { roomJoin: true }, 100_000);
    const claims = JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString());
    expect(claims.exp).toBe(700);
  });
  it('retries a disappearing participant handler before revoking a token', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    await createGroupMedia(config).remove('room123456', 'departing-student');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
