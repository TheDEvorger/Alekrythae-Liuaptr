import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { idSchema, roomTitleSchema, tokenSchema } from '@derslink/protocol';
import type { AppConfig } from '../config';
import type { Room } from '../rooms/room';
import type { RoomRegistry } from '../rooms/room-registry';
import type { SignalingHub } from '../signaling/hub';
import type { TeacherClaims, TokenService } from '../security/tokens';
import { requireTeacher } from './auth';

const createBody = z.object({ title: roomTitleSchema });
const roomParams = z.object({ id: idSchema });
const inspectBody = z.object({ roomId: idSchema, invite: tokenSchema });

/** Invite token travels in the URL fragment: browsers never send it to any server or log. */
const invitePath = (room: Room, token: string) => `/j/${room.id}#${token}`;

function describe(room: Room) {
  return {
    id: room.id,
    title: room.title,
    createdAt: room.createdAt,
    members: [...room.members.values()].map((s) => ({
      ...s.participant,
      connected: s.conn !== null,
    })),
    waiting: room.lobby.size,
  };
}

export function registerRoomRoutes(
  app: FastifyInstance,
  deps: {
    config: AppConfig;
    rooms: RoomRegistry;
    hub: SignalingHub;
    tokens: TokenService;
    readTeacher: (req: FastifyRequest) => TeacherClaims | null;
  },
): void {
  const { config, rooms, hub, tokens } = deps;
  const teacherOnly = requireTeacher(deps.readTeacher);
  const invitation = (room: Room, token: string) => {
    if (!config.sharing) return invitePath(room, token);
    return config.sharing.state === 'ready'
      ? `${config.sharing.origin}${invitePath(room, token)}`
      : undefined;
  };

  app.get('/api/rooms', { preHandler: teacherOnly }, async () => ({
    ...(config.sharing ? { sharing: config.sharing } : {}),
    rooms: rooms.list().map((room) => ({
      ...describe(room),
      invitePath: invitation(room, hub.issueInvite(room, config.inviteTtlSeconds)),
    })),
  }));

  app.post('/api/rooms', { preHandler: teacherOnly }, async (req, reply) => {
    const body = createBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: 'bad-request' });
    const room = rooms.create(body.data.title);
    req.log.info({ roomId: room.id }, 'room created');
    return reply.code(201).send({
      room: describe(room),
      invitePath: invitation(room, hub.issueInvite(room, config.inviteTtlSeconds)),
    });
  });

  app.post('/api/rooms/:id/invite', { preHandler: teacherOnly }, async (req, reply) => {
    const params = roomParams.safeParse(req.params);
    const room = params.success ? rooms.get(params.data.id) : undefined;
    if (!room) return reply.code(404).send({ error: 'not-found' });
    return { invitePath: invitation(room, hub.rotateInvite(room, config.inviteTtlSeconds)) };
  });

  app.delete('/api/rooms/:id', { preHandler: teacherOnly }, async (req, reply) => {
    const params = roomParams.safeParse(req.params);
    if (!params.success || !hub.endRoom(params.data.id)) return reply.code(404).send({ error: 'not-found' });
    return { ok: true };
  });

  /** Lets the student page validate a link (and show the lesson title) before asking for camera/mic. */
  app.post(
    '/api/invites/inspect',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const body = inspectBody.safeParse(req.body);
      if (!body.success) return reply.code(400).send({ error: 'bad-request' });
      const room = rooms.get(body.data.roomId);
      const claims = tokens.verify(body.data.invite, 'invite');
      if (!room || !claims || claims.rid !== room.id) return reply.code(404).send({ error: 'not-found' });
      if (claims.ver !== room.inviteVersion) return reply.code(410).send({ error: 'invite-expired' });
      return { title: room.title, expiresAt: claims.exp * 1000 };
    },
  );
}
