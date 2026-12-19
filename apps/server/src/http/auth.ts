import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { LIMITS } from '@derslink/protocol';
import type { AppConfig } from '../config';
import { safeEqualString, verifyPassword } from '../security/password';
import type { TeacherClaims, TokenService } from '../security/tokens';
import { isLocalLaunchRequest, localOrigin, LocalLaunchTickets } from '../security/local-launch';
import { tr } from '../../../web/src/ui/i18n/tr';

export const SESSION_COOKIE = 'dl_session';

export function createTeacherSessionReader(tokens: TokenService) {
  return (req: FastifyRequest): TeacherClaims | null => {
    const raw = req.cookies?.[SESSION_COOKIE];
    return raw ? tokens.verify(raw, 'teacher') : null;
  };
}

export function requireTeacher(read: (req: FastifyRequest) => TeacherClaims | null) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    if (!read(req)) return reply.code(401).send({ error: 'unauthorized' });
  };
}

const loginBody = z.object({ password: z.string().min(1).max(256) });

export function registerAuthRoutes(
  app: FastifyInstance,
  deps: {
    config: AppConfig;
    tokens: TokenService;
    readTeacher: (req: FastifyRequest) => TeacherClaims | null;
  },
): void {
  const { config, tokens } = deps;
  const launchTickets = new LocalLaunchTickets();
  const launchBody = z.object({ ticket: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
  const localRequest = (req: FastifyRequest) =>
    config.teacher.localLaunch &&
    isLocalLaunchRequest({
      remoteAddress: req.socket.remoteAddress,
      localPort: req.socket.localPort,
      host: req.headers.host,
      headers: req.headers,
    });

  function setTeacherCookie(reply: FastifyReply, secure = config.secureCookies): void {
    const token = tokens.sign(
      { typ: 'teacher', name: config.teacher.name },
      config.teacher.sessionTtlSeconds,
    );
    reply.setCookie(SESSION_COOKIE, token, {
      httpOnly: true,
      secure,
      sameSite: 'strict',
      path: '/',
      maxAge: config.teacher.sessionTtlSeconds,
    });
  }

  app.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'string', bodyLimit: 1024 },
    (_req, body, done) => done(null, { ticket: new URLSearchParams(body as string).get('ticket') }),
  );

  app.get('/host', async (req, reply) => {
    if (
      !localRequest(req) ||
      (req.headers['sec-fetch-dest'] && req.headers['sec-fetch-dest'] !== 'document')
    ) {
      return reply.code(403).send({ error: 'forbidden' });
    }
    reply.header('Cache-Control', 'no-store');
    if (config.sharing && config.sharing.state !== 'ready') {
      reply.header(
        'Content-Security-Policy',
        "default-src 'none'; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'",
      );
      return reply.type('text/html; charset=utf-8').send(`<!doctype html><html lang="tr"><head>
        <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
        <title>${tr.appName} — Cloudflare</title></head><body>
        <h1>Cloudflare bağlantısı hazırlanıyor</h1>
        <p id="launch-status" role="status">Öğretmen paneliniz Cloudflare adresinde otomatik açılacak. Başlatıcı penceresini açık bırakın.</p>
        <script src="/host/start.js" defer></script></body></html>`);
    }
    const origin =
      config.sharing?.state === 'ready' ? config.sharing.origin : new URL(config.allowedOrigins[0]!).origin;
    const ticket = launchTickets.issue(localOrigin(req.headers.host, req.socket.localPort)!, origin);
    // no-referrer would replace Origin with null for this cross-site form POST.
    // This URL contains no credential; send its origin only, without a path.
    reply.header('Referrer-Policy', 'origin');
    reply.header(
      'Content-Security-Policy',
      `default-src 'none'; script-src 'self'; form-action ${origin}; base-uri 'none'; frame-ancestors 'none'`,
    );
    return reply.type('text/html; charset=utf-8').send(`<!doctype html><html lang="tr"><head>
      <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
      <title>${tr.appName}</title></head><body><p>${tr.login.opening}</p>
      <form method="post" action="${origin}/api/auth/launch">
        <input type="hidden" name="ticket" value="${ticket}">
        <button type="submit">${tr.login.openPanel}</button>
      </form><script src="/host/start.js" defer></script></body></html>`);
  });

  app.get('/host/start.js', async (req, reply) => {
    if (!localRequest(req)) return reply.code(403).send({ error: 'forbidden' });
    return reply.header('Cache-Control', 'no-store').type('application/javascript')
      .send(`const form = document.querySelector('form');
        if (form) form.requestSubmit();
        else {
          const check = async () => {
            try {
              const response = await fetch('/host/status', { cache: 'no-store' });
              if (!response.ok) throw new Error('unavailable');
              const { sharing } = await response.json();
              if (sharing?.state === 'ready') { location.replace('/host'); return; }
              document.getElementById('launch-status').textContent = sharing?.state === 'unavailable'
                ? 'Cloudflare bağlantısı henüz kurulamadı. Otomatik yeniden deneniyor; başlatıcı penceresini açık bırakın.'
                : 'Öğretmen paneliniz Cloudflare adresinde otomatik açılacak. Başlatıcı penceresini açık bırakın.';
            } catch {
              document.getElementById('launch-status').textContent = 'Başlatıcıya ulaşılamıyor. Başlatma dosyasını yeniden açın.';
            }
            setTimeout(check, 2000);
          };
          void check();
        }`);
  });

  app.get('/host/status', async (req, reply) => {
    if (!localRequest(req)) return reply.code(403).send({ error: 'forbidden' });
    return reply.header('Cache-Control', 'no-store').send({
      app: 'alekrythae-liuaptr',
      pid: process.pid,
      ...(config.sharing ? { sharing: config.sharing } : {}),
    });
  });

  app.post(
    '/api/auth/launch',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (req, reply) => {
      if (!config.teacher.localLaunch) return reply.code(404).send({ error: 'not-found' });
      let destination = new URL(config.allowedOrigins[0]!).origin;
      if (config.sharing) {
        if (config.sharing.state !== 'ready') return reply.code(403).send({ error: 'forbidden' });
        const publicOrigin = config.sharing.origin;
        if (localRequest(req)) destination = localOrigin(req.headers.host, req.socket.localPort)!;
        else if (req.protocol === 'https' && req.headers.host === new URL(publicOrigin).host)
          destination = publicOrigin;
        else return reply.code(403).send({ error: 'forbidden' });
      }
      const body = launchBody.safeParse(req.body);
      if (!body.success || !launchTickets.consume(body.data.ticket, req.headers.origin, destination)) {
        return reply
          .header('Cache-Control', 'no-store')
          .code(401)
          .type('text/html; charset=utf-8')
          .send(
            `<!doctype html><html lang="tr"><meta charset="utf-8"><title>${tr.appName}</title><p>${tr.login.retry}</p></html>`,
          );
      }
      setTeacherCookie(reply, destination.startsWith('https:'));
      return reply.header('Cache-Control', 'no-store').code(303).redirect('/');
    },
  );

  async function checkPassword(password: string): Promise<boolean> {
    if (config.teacher.passwordHash) return verifyPassword(password, config.teacher.passwordHash);
    if (config.teacher.plainPassword) return safeEqualString(password, config.teacher.plainPassword);
    return false;
  }

  app.post(
    '/api/auth/login',
    { config: { rateLimit: { max: 8, timeWindow: '5 minutes' } } },
    async (req, reply) => {
      if (config.teacher.localLaunch) return reply.code(404).send({ error: 'not-found' });
      const body = loginBody.safeParse(req.body);
      if (!body.success) return reply.code(400).send({ error: 'bad-request' });
      const ok = await checkPassword(body.data.password);
      if (!ok) {
        // Flatten timing + slow down guessing on top of the rate limit.
        await new Promise((r) => setTimeout(r, 400 + Math.random() * 200));
        req.log.warn('teacher login failed');
        return reply.code(401).send({ error: 'invalid-credentials' });
      }
      setTeacherCookie(reply);
      return { ok: true, name: config.teacher.name };
    },
  );

  app.post('/api/auth/logout', async (_req, reply) => {
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', async (req) => {
    const claims = deps.readTeacher(req);
    return {
      ...(claims ? { authenticated: true, name: claims.name } : { authenticated: false }),
      roomCapacity: config.media ? LIMITS.ROOM_CAPACITY : LIMITS.P2P_ROOM_CAPACITY,
      group: Boolean(config.media),
      loginMode: config.teacher.localLaunch ? 'local' : 'password',
    };
  });
}
