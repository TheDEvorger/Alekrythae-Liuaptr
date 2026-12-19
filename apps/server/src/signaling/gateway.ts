import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { WebSocket } from 'ws';
import { CLOSE_CODES, LIMITS, clientMessageSchema, decodeJson, type ServerMessage } from '@derslink/protocol';
import type { Connection } from '../rooms/room';
import { TokenBucket } from '../security/rate-limiter';
import type { SignalingHub } from './hub';
import type { TeacherClaims } from '../security/tokens';
import { randomId } from '../util/ids';

export interface GatewayOptions {
  hub: SignalingHub;
  isOriginAllowed: (origin: string | undefined) => boolean;
  readTeacher: (req: FastifyRequest) => TeacherClaims | null;
  helloTimeoutMs?: number;
  heartbeatMs?: number;
}

class WsConnection implements Connection {
  readonly id = randomId('c', 9);
  constructor(
    private readonly socket: WebSocket,
    readonly remoteAddress: string,
  ) {}

  send(message: ServerMessage): void {
    if (this.socket.readyState === this.socket.OPEN) this.socket.send(JSON.stringify(message));
  }

  close(code: number, reason: string): void {
    if (this.socket.readyState === this.socket.OPEN || this.socket.readyState === this.socket.CONNECTING) {
      this.socket.close(code, reason.slice(0, 120));
    }
  }
}

/**
 * WebSocket transport adapter: origin check, hello deadline, frame-size cap,
 * per-connection rate limiting, schema validation and heartbeats.
 * All protocol semantics live in SignalingHub.
 */
export function registerSignalingGateway(app: FastifyInstance, opts: GatewayOptions): void {
  const helloTimeoutMs = opts.helloTimeoutMs ?? 10_000;
  const heartbeatMs = opts.heartbeatMs ?? 20_000;

  app.get(
    '/ws',
    {
      websocket: true,
      // Reject before the upgrade: protects the cookie-authenticated socket from CSWSH.
      preValidation: async (req, reply) => {
        if (!opts.isOriginAllowed(req.headers.origin)) {
          req.log.warn({ origin: req.headers.origin }, 'websocket origin rejected');
          return reply.code(403).send({ error: 'origin not allowed' });
        }
      },
    },
    (socket, req) => {
      const conn = new WsConnection(socket, req.ip);
      const log = req.log.child({ conn: conn.id });
      const bucket = new TokenBucket(150, 60);
      const teacher = opts.readTeacher(req);
      let violations = 0;
      let alive = true;

      const helloTimer = setTimeout(() => {
        if (!opts.hub.isAuthenticated(conn)) conn.close(CLOSE_CODES.HELLO_TIMEOUT, 'hello timeout');
      }, helloTimeoutMs);

      const heartbeat = setInterval(() => {
        if (!alive) {
          log.info('heartbeat lost, terminating');
          socket.terminate();
          return;
        }
        alive = false;
        socket.ping();
      }, heartbeatMs);

      socket.on('pong', () => {
        alive = true;
      });

      socket.on('message', (raw, isBinary) => {
        alive = true;
        if (isBinary) return conn.close(CLOSE_CODES.POLICY, 'binary frames not accepted');
        if (!bucket.tryRemove()) {
          violations += 1;
          conn.send({ type: 'error', code: 'rate-limited', message: 'Slow down.' });
          if (violations > 25) conn.close(CLOSE_CODES.RATE_LIMITED, 'rate limited');
          return;
        }
        const decoded = decodeJson(clientMessageSchema, raw.toString(), LIMITS.WS_MAX_PAYLOAD_BYTES);
        if (!decoded.ok) {
          conn.send({ type: 'error', code: 'bad-request', message: decoded.error.slice(0, 200) });
          return;
        }
        const msg = decoded.value;
        if (msg.type === 'hello') {
          opts.hub.hello(conn, msg.auth, { teacher });
          if (opts.hub.isAuthenticated(conn)) clearTimeout(helloTimer);
        } else {
          opts.hub.handle(conn, msg);
        }
      });

      socket.on('close', () => {
        clearTimeout(helloTimer);
        clearInterval(heartbeat);
        opts.hub.disconnected(conn);
      });

      socket.on('error', (err) => log.warn({ err }, 'websocket error'));
    },
  );
}
