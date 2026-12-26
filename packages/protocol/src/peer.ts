import { z } from 'zod';
import { LIMITS } from './constants';
import { idSchema, sanitizeText } from './primitives';

/**
 * Messages exchanged directly between the two browsers over the
 * DTLS-encrypted RTCDataChannel. The signaling server never sees them.
 * Peers still validate every inbound message: the other side is not trusted.
 */

const coord = z.number().finite().min(-0.5).max(1.5);
export const pointSchema = z.tuple([coord, coord]);
export type Point = z.infer<typeof pointSchema>;

export const BOARD_LAYERS = ['board', 'screen'] as const;
export const boardLayerSchema = z.enum(BOARD_LAYERS);
export type BoardLayer = z.infer<typeof boardLayerSchema>;

export const BOARD_TOOLS = ['pen', 'highlighter', 'laser'] as const;
export const boardToolSchema = z.enum(BOARD_TOOLS);
export type BoardTool = z.infer<typeof boardToolSchema>;

export const strokeStyleSchema = z.object({
  id: idSchema,
  layer: boardLayerSchema,
  tool: boardToolSchema,
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  /** Line width in thousandths of the canvas width (resolution independent). */
  width: z.number().min(0.5).max(60),
});
export type StrokeStyle = z.infer<typeof strokeStyleSchema>;

export const strokeSchema = strokeStyleSchema.extend({
  points: z.array(pointSchema).max(LIMITS.BOARD_POINTS_PER_STROKE),
});
export type Stroke = z.infer<typeof strokeSchema>;

export const screenModeSchema = z.enum(['detail', 'motion']);
export type ScreenMode = z.infer<typeof screenModeSchema>;

export const mediaStateSchema = z.object({
  micMuted: z.boolean(),
  camera: z.object({ streamId: z.string().max(128).nullable(), on: z.boolean() }),
  screen: z.object({
    streamId: z.string().max(128).nullable(),
    active: z.boolean(),
    mode: screenModeSchema,
    hasAudio: z.boolean(),
  }),
});
export type MediaState = z.infer<typeof mediaStateSchema>;

const chatTextSchema = z
  .string()
  .transform((s) => sanitizeText(s.replace(/\r\n?/g, '\n')).trim())
  .pipe(z.string().min(1).max(LIMITS.CHAT_MAX_LENGTH));

export const fileOfferSchema = z.object({
  t: z.literal('file-offer'),
  id: idSchema,
  /** Numeric handle prefixed to every binary chunk (lets us drop stale chunks after a cancel). */
  seq: z.number().int().min(1).max(0xffffffff),
  name: z
    .string()
    .transform((s) => sanitizeText(s).replace(/[\\/]/g, '_').trim())
    .pipe(z.string().min(1).max(LIMITS.FILE_NAME_MAX)),
  size: z.number().int().min(0).max(LIMITS.FILE_MAX_BYTES),
  mime: z.string().max(200),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

export const peerMessageSchema = z.discriminatedUnion('t', [
  z.object({ t: z.literal('media-state'), state: mediaStateSchema }),
  z.object({ t: z.literal('chat'), id: idSchema, text: chatTextSchema, ts: z.number().int().nonnegative() }),
  z.object({ t: z.literal('recording'), active: z.boolean() }),
  z.object({
    t: z.literal('stopwatch'),
    running: z.boolean(),
    /** Time already counted when the message was sent (the two clocks are never compared). */
    elapsedMs: z.number().int().min(0).max(LIMITS.STOPWATCH_MAX_MS),
  }),
  z.object({ t: z.literal('board-begin'), style: strokeStyleSchema, p: pointSchema }),
  z.object({
    t: z.literal('board-points'),
    id: idSchema,
    layer: boardLayerSchema,
    pts: z.array(pointSchema).min(1).max(LIMITS.BOARD_POINTS_PER_MESSAGE),
  }),
  z.object({ t: z.literal('board-end'), id: idSchema, layer: boardLayerSchema }),
  z.object({ t: z.literal('board-stroke'), stroke: strokeSchema }),
  z.object({ t: z.literal('board-undo'), id: idSchema, layer: boardLayerSchema }),
  z.object({ t: z.literal('board-clear'), layer: boardLayerSchema }),
  fileOfferSchema,
  z.object({ t: z.literal('file-answer'), id: idSchema, accept: z.boolean() }),
  z.object({ t: z.literal('file-cancel'), id: idSchema }),
]);
export type PeerMessage = z.infer<typeof peerMessageSchema>;
export type PeerMessageOf<T extends PeerMessage['t']> = Extract<PeerMessage, { t: T }>;
export type FileOffer = z.infer<typeof fileOfferSchema>;
