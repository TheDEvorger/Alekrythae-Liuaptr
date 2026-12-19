import { z } from 'zod';
import { LIMITS, ROLES } from './constants';

/** URL-safe random identifiers (room ids, participant ids, message ids). */
export const idSchema = z.string().regex(/^[A-Za-z0-9_-]{6,64}$/, 'invalid id');

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g;

/** Strips control & bidi-override characters (prevents spoofed names like "‮admin"). */
export const sanitizeText = (value: string): string => value.replace(CONTROL_CHARS, '');

export const displayNameSchema = z
  .string()
  .transform((s) => sanitizeText(s).trim().replace(/\s+/g, ' '))
  .pipe(z.string().min(1).max(LIMITS.DISPLAY_NAME_MAX));

export const roomTitleSchema = z
  .string()
  .transform((s) => sanitizeText(s).trim().replace(/\s+/g, ' '))
  .pipe(z.string().min(1).max(LIMITS.ROOM_TITLE_MAX));

export const tokenSchema = z
  .string()
  .min(16)
  .max(LIMITS.TOKEN_MAX_LENGTH)
  .regex(/^[A-Za-z0-9_.-]+$/);

export const roleSchema = z.enum(ROLES);

export const participantSchema = z.object({
  id: idSchema,
  name: displayNameSchema,
  role: roleSchema,
});
export type Participant = z.infer<typeof participantSchema>;

export const iceServerSchema = z.object({
  urls: z.union([z.string().max(512), z.array(z.string().max(512)).max(10)]),
  username: z.string().max(512).optional(),
  credential: z.string().max(512).optional(),
});
export type IceServer = z.infer<typeof iceServerSchema>;
