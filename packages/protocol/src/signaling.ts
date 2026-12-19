import { z } from 'zod';
import { LIMITS, PROTOCOL_VERSION } from './constants';
import {
  displayNameSchema,
  iceServerSchema,
  idSchema,
  participantSchema,
  roomTitleSchema,
  tokenSchema,
} from './primitives';

/* ------------------------------------------------------------------ */
/* WebRTC signal payloads (relayed verbatim between the two peers)     */
/* ------------------------------------------------------------------ */

export const sessionDescriptionSchema = z.object({
  type: z.enum(['offer', 'answer', 'pranswer', 'rollback']),
  sdp: z.string().max(LIMITS.SDP_MAX_LENGTH),
});

export const iceCandidateSchema = z.object({
  candidate: z.string().max(LIMITS.ICE_CANDIDATE_MAX_LENGTH),
  sdpMid: z.string().max(64).nullable().optional(),
  sdpMLineIndex: z.number().int().min(0).max(256).nullable().optional(),
  usernameFragment: z.string().max(256).nullable().optional(),
});

export const signalDataSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('description'), description: sessionDescriptionSchema }),
  z.object({ kind: z.literal('candidate'), candidate: iceCandidateSchema.nullable() }),
]);
export type SignalData = z.infer<typeof signalDataSchema>;

/* ------------------------------------------------------------------ */
/* Client -> Server                                                     */
/* ------------------------------------------------------------------ */

export const helloAuthSchema = z.discriminatedUnion('kind', [
  /** Teacher: authenticated by the HttpOnly session cookie sent with the upgrade request. */
  z.object({ kind: z.literal('teacher'), roomId: idSchema }),
  /** Student: signed, expiring invite token (delivered in the URL fragment, never logged). */
  z.object({ kind: z.literal('invite'), roomId: idSchema, invite: tokenSchema, name: displayNameSchema }),
  /**
   * Resume an existing participant after a network blip / page reload.
   * `restore: 'live'` = our RTCPeerConnection survived; `'fresh'` = it did not (reload).
   */
  z.object({ kind: z.literal('resume'), resumeToken: tokenSchema, restore: z.enum(['live', 'fresh']) }),
]);
export type HelloAuth = z.infer<typeof helloAuthSchema>;

export const clientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), v: z.literal(PROTOCOL_VERSION), auth: helloAuthSchema }),
  z.object({ type: z.literal('signal'), to: idSchema, data: signalDataSchema }),
  z.object({ type: z.literal('admit'), participantId: idSchema }),
  z.object({ type: z.literal('deny'), participantId: idSchema }),
  z.object({ type: z.literal('kick'), participantId: idSchema }),
  z.object({ type: z.literal('leave') }),
  z.object({ type: z.literal('end-room') }),
  z.object({ type: z.literal('capture-status'), active: z.boolean() }),
]);
export type ClientMessage = z.infer<typeof clientMessageSchema>;
export type HelloMessage = Extract<ClientMessage, { type: 'hello' }>;

/* ------------------------------------------------------------------ */
/* Server -> Client                                                     */
/* ------------------------------------------------------------------ */

export const ERROR_CODES = [
  'bad-request',
  'unauthorized',
  'forbidden',
  'not-found',
  'room-full',
  'lobby-full',
  'rate-limited',
  'protocol-version',
  'session-expired',
  'invite-expired',
  'internal',
] as const;
export const errorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

export const roomInfoSchema = z.object({ id: idSchema, title: roomTitleSchema });
export type RoomInfo = z.infer<typeof roomInfoSchema>;

export const groupMediaSchema = z.object({
  url: z.string().url().max(2048),
  token: z.string().min(16).max(8192),
});
export type GroupMedia = z.infer<typeof groupMediaSchema>;

export const welcomeSchema = z.object({
  type: z.literal('welcome'),
  self: participantSchema,
  room: roomInfoSchema,
  peers: z.array(participantSchema).max(LIMITS.ROOM_CAPACITY),
  iceServers: z.array(iceServerSchema).max(10),
  iceTransportPolicy: z.enum(['all', 'relay']),
  resumeToken: tokenSchema,
  resumed: z.boolean(),
  media: groupMediaSchema.optional(),
  captureReports: z.boolean().optional(),
});
export type WelcomeMessage = z.infer<typeof welcomeSchema>;

export const serverMessageSchema = z.discriminatedUnion('type', [
  welcomeSchema,
  z.object({ type: z.literal('lobby-waiting'), room: roomInfoSchema }),
  z.object({ type: z.literal('lobby'), waiting: z.array(participantSchema).max(LIMITS.LOBBY_CAPACITY) }),
  z.object({ type: z.literal('denied') }),
  z.object({ type: z.literal('peer-joined'), participant: participantSchema }),
  z.object({
    type: z.literal('peer-left'),
    participantId: idSchema,
    reason: z.enum(['left', 'timeout', 'kicked', 'replaced']),
  }),
  z.object({ type: z.literal('signal'), from: idSchema, data: signalDataSchema }),
  z.object({ type: z.literal('kicked'), reason: z.enum(['teacher', 'replaced']) }),
  z.object({ type: z.literal('room-ended') }),
  z.object({ type: z.literal('error'), code: errorCodeSchema, message: z.string().max(500) }),
]);
export type ServerMessage = z.infer<typeof serverMessageSchema>;
export type ServerMessageOf<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;
