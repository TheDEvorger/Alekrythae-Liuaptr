import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import websocket from '@fastify/websocket';
import { LIMITS } from '@derslink/protocol';
import type { AppConfig } from './config';
import { registerAuthRoutes, createTeacherSessionReader } from './http/auth';
import { registerRoomRoutes } from './http/rooms';
import { registerMonitorRoutes } from './http/monitor';
import { registerNotFound, registerStatic } from './http/static';
import { RoomRegistry } from './rooms/room-registry';
import { createCloudflareTurnSource, createIceConfigProvider } from './security/ice';
import { createOriginGuard } from './security/origin';
import { TokenService } from './security/tokens';
import { createGroupMedia } from './security/group-media';
import { isLocalLaunchOrigin } from './security/local-launch';
import { registerSignalingGateway } from './signaling/gateway';
import { SignalingHub } from './signaling/hub';
import { defaultIds } from './util/ids';

export interface BuiltApp {
  app: FastifyInstance;
  hub: SignalingHub;
  rooms: RoomRegistry;
  tokens: TokenService;
}

/** `true`/`false`, or a hop count: trust exactly the N closest proxies (proxy-addr semantics). */
export function trustProxyOption(
  value: boolean | number,
): boolean | ((address: string, hop: number) => boolean) {
  if (typeof value === 'boolean') return value;
  return (_address, hop) => hop < value;
}

export async function buildApp(
  config: AppConfig,
  opts: { logger?: boolean | object } = {},
): Promise<BuiltApp> {
  const app = Fastify({
    logger: opts.logger ?? {
      level: config.logLevel,
      redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
      ...(config.isProduction ? {} : { transport: { target: 'pino-pretty', options: { singleLine: true } } }),
    },
    trustProxy: trustProxyOption(config.trustProxy),
    bodyLimit: 16 * 1024,
  });

  const tokens = new TokenService(config.tokenSecret);
  const rooms = new RoomRegistry(defaultIds);
  const group = config.media ? createGroupMedia(config.media) : null;
  const cloudflareTurn = config.ice.cloudflare
    ? createCloudflareTurnSource({
        ...config.ice.cloudflare,
        // Cloudflare's documented example uses 24 h; keep within that.
        ttlSeconds: Math.min(config.ice.turnTtlSeconds, 24 * 3600),
        log: app.log,
      })
    : null;
  await cloudflareTurn?.start();
  const hub = new SignalingHub({
    rooms,
    tokens,
    ice: createIceConfigProvider(config.ice, Date.now, cloudflareTurn?.servers),
    ids: defaultIds,
    log: app.log,
    reconnectGraceMs: config.reconnectGraceMs,
    media: group?.welcome,
    onMemberRemoved: (roomId, identity) => {
      void group
        ?.remove(roomId, identity)
        .catch((err: unknown) => app.log.error({ err }, 'media removal failed'));
    },
    onRoomEnded: (roomId, identities) => {
      void group
        ?.end(roomId, identities)
        .catch((err: unknown) => app.log.error({ err }, 'media room removal failed'));
    },
  });
  const configuredOrigin = createOriginGuard(config.allowedOrigins);
  const isOriginAllowed = (origin: string | undefined) =>
    configuredOrigin(origin) || (config.sharing?.state === 'ready' && origin === config.sharing.origin);
  const readTeacher = createTeacherSessionReader(tokens);

  await app.register(cookie);
  await app.register(rateLimit, { global: false });
  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        mediaSrc: ["'self'", 'blob:'],
        connectSrc: [
          "'self'",
          ...(config.media
            ? [new URL(config.media.url).origin, new URL(config.media.url.replace(/^ws/, 'http')).origin]
            : []),
        ],
        workerSrc: ["'self'", 'blob:'],
        fontSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'no-referrer' },
    hsts: config.secureCookies ? { maxAge: 31536000, includeSubDomains: true } : false,
  });
  app.addHook('onSend', async (_req, reply) => {
    reply.header(
      'Permissions-Policy',
      'camera=(self), microphone=(self), display-capture=(self), speaker-selection=(self), fullscreen=(self), geolocation=(), payment=(), usb=()',
    );
  });

  // CSRF: every state-changing API call must come from an allowed browser origin.
  app.addHook('onRequest', async (req, reply) => {
    const unsafe = req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS';
    if (unsafe && req.url.startsWith('/api/') && !isOriginAllowed(req.headers.origin)) {
      if (
        config.teacher.localLaunch &&
        req.url === '/api/auth/launch' &&
        isLocalLaunchOrigin(req.headers.origin, req.socket.localPort)
      )
        return;
      return reply.code(403).send({ error: 'origin not allowed' });
    }
  });

  await app.register(websocket, { options: { maxPayload: LIMITS.WS_MAX_PAYLOAD_BYTES } });

  app.get('/api/health', async () => ({ ok: true, uptime: Math.round(process.uptime()), rooms: rooms.size }));
  registerAuthRoutes(app, { config, tokens, readTeacher });
  registerRoomRoutes(app, { config, rooms, hub, tokens, readTeacher });
  registerMonitorRoutes(app, rooms);
  registerSignalingGateway(app, { hub, isOriginAllowed, readTeacher });

  const spa = await registerStatic(app, config.webDist);
  registerNotFound(app, spa);

  const sweeper = setInterval(() => {
    for (const room of rooms.collectIdle(config.roomIdleTtlMs)) {
      app.log.info({ roomId: room.id }, 'collecting idle room');
      hub.endRoom(room.id);
    }
  }, 60_000);
  sweeper.unref();

  app.addHook('onClose', async () => {
    clearInterval(sweeper);
    cloudflareTurn?.stop();
    hub.shutdown();
  });

  return { app, hub, rooms, tokens };
}
