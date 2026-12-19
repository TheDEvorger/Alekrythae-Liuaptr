import type { FastifyInstance } from 'fastify';
import { CAPTURE_REPORT_MAX_AGE_MS, type ScreenMonitor } from '@derslink/protocol';
import type { RoomRegistry } from '../rooms/room-registry';
import { isLocalLaunchRequest } from '../security/local-launch';

/** Browser reports are evidence about this app, not a machine-wide surveillance detector. */
export function screenMonitorSnapshot(rooms: RoomRegistry, now = performance.now()): ScreenMonitor {
  return {
    app: 'alekrythae-liuaptr',
    version: 1,
    pid: process.pid,
    checkedAt: Date.now(),
    rooms: rooms.list().map((room) => {
      const teacher = room.teacher();
      const report = teacher?.captureReport;
      const age = report ? Math.max(0, now - report.receivedAt) : null;
      const fresh = teacher?.conn && report && age !== null && age <= CAPTURE_REPORT_MAX_AGE_MS;
      return {
        id: room.id,
        title: room.title,
        screen: fresh ? (report.active ? 'active' : 'inactive') : 'unknown',
        lastReportedActive: report?.active ?? null,
        reportAgeMs: age,
        teacherConnected: Boolean(teacher?.conn),
        participants: [...room.members.values()].map((session) => ({
          name: session.participant.name,
          role: session.participant.role,
          connected: Boolean(session.conn),
        })),
        waiting: room.lobby.size,
      };
    }),
  };
}

export function registerMonitorRoutes(app: FastifyInstance, rooms: RoomRegistry): void {
  app.get('/host/monitor', async (req, reply) => {
    if (
      !isLocalLaunchRequest({
        remoteAddress: req.socket.remoteAddress,
        localPort: req.socket.localPort,
        host: req.headers.host,
        headers: req.headers,
      })
    )
      return reply.code(403).send({ error: 'forbidden' });
    return reply.header('Cache-Control', 'no-store').send(screenMonitorSnapshot(rooms));
  });
}
