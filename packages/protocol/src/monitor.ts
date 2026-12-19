import { z } from 'zod';
import { idSchema } from './primitives';

export const CAPTURE_REPORT_INTERVAL_MS = 2_000;
export const CAPTURE_REPORT_MAX_AGE_MS = 8_000;
export const captureStatusSchema = z.enum(['active', 'inactive', 'unknown']);
export const screenMonitorSchema = z.object({
  app: z.literal('alekrythae-liuaptr'),
  version: z.literal(1),
  pid: z.number().int().positive(),
  checkedAt: z.number().nonnegative(),
  rooms: z.array(
    z.object({
      id: idSchema,
      title: z.string().max(80),
      screen: captureStatusSchema,
      lastReportedActive: z.boolean().nullable(),
      reportAgeMs: z.number().nonnegative().nullable(),
      teacherConnected: z.boolean(),
      participants: z.array(
        z.object({
          name: z.string().max(80),
          role: z.enum(['teacher', 'student']),
          connected: z.boolean(),
        }),
      ),
      waiting: z.number().int().nonnegative(),
    }),
  ),
});
export type ScreenMonitor = z.infer<typeof screenMonitorSchema>;
