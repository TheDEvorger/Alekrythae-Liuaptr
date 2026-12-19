import { createHmac } from 'node:crypto';
import type { GroupMedia, Participant } from '@derslink/protocol';
import type { AppConfig } from '../config';

type MediaConfig = NonNullable<AppConfig['media']>;

/** LiveKit's documented HS256 access-token format. Grants are server controlled. */
export function signMediaToken(
  config: MediaConfig,
  identity: string,
  name: string,
  video: Record<string, unknown>,
  now = Date.now(),
): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const iat = Math.floor(now / 1000);
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const body = encode({ iss: config.apiKey, sub: identity, name, iat, nbf: iat - 5, exp: iat + 600, video });
  const payload = `${header}.${body}`;
  return `${payload}.${createHmac('sha256', config.apiSecret).update(payload).digest('base64url')}`;
}

export function createGroupMedia(config: MediaConfig) {
  return {
    welcome(roomId: string, participant: Participant): GroupMedia {
      return {
        url: config.url,
        token: signMediaToken(config, participant.id, participant.name, {
          roomJoin: true,
          room: roomId,
          canPublish: true,
          canSubscribe: true,
          canPublishData: true,
          canUpdateOwnMetadata: false,
        }),
      };
    },
    async remove(roomId: string, identity?: string): Promise<void> {
      const method = identity ? 'RemoveParticipant' : 'DeleteRoom';
      const token = signMediaToken(
        config,
        'moderator',
        '',
        identity ? { roomAdmin: true, room: roomId } : { roomCreate: true },
      );
      let lastError: unknown;
      const delays = [100, 250, 500, 1000];
      for (let attempt = 0; attempt <= delays.length; attempt++) {
        const response = await fetch(
          `${config.internalUrl.replace(/\/$/, '')}/twirp/livekit.RoomService/${method}`,
          {
            method: 'POST',
            headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
            body: JSON.stringify(
              identity
                ? { room: roomId, identity, revoke_token_ts: Math.floor(Date.now() / 1000) + 1 }
                : { room: roomId },
            ),
            signal: AbortSignal.timeout(5000),
          },
        ).catch((error: unknown) => {
          lastError = error;
          return null;
        });
        if (response?.ok || (!identity && response?.status === 404)) return;
        if (response) {
          lastError = new Error(`Media moderation failed: ${response.status}`);
          if (response.status < 500 && response.status !== 429) throw lastError;
        }
        // A disconnect can remove the participant RPC handler before its store
        // entry. Retry that transient 503 so the token is still explicitly revoked.
        if (attempt < delays.length) await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
      }
      throw lastError;
    },
    async end(roomId: string, identities: string[]): Promise<void> {
      // DeleteRoom alone does not revoke existing tokens on self-hosted LiveKit.
      await Promise.all(identities.map((identity) => this.remove(roomId, identity)));
      await this.remove(roomId);
    },
  };
}
