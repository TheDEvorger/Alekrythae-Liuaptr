import { z } from 'zod';

/** Runtime status supplied only by the parent launcher over Node's private IPC channel. */
export const sharingStatusSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('preparing') }),
  z.object({ state: z.literal('unavailable'), message: z.string().max(4000) }),
  z.object({
    state: z.literal('ready'),
    origin: z.string().regex(/^https:\/\/[a-z0-9]+(?:-[a-z0-9]+)*\.trycloudflare\.com$/),
  }),
]);

export type SharingStatus = z.infer<typeof sharingStatusSchema>;
