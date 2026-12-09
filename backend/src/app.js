// Builds the Express application: security headers, CORS, JSON parsing, access log, routes, error handling.
// Everything the app needs is passed in, so tests can build an app with a fake clock, an in-memory database
// and a scripted AI client.
import express from 'express';
import { accessLog } from './http/accessLog.js';
import { HttpError, forbidden, unauthenticated, notFound, badRequest } from './http/errors.js';
import { createCaptcha } from './auth/captcha.js';
import { createMailer } from './mail/mailer.js';
import { createStudioService, isStaffRole } from './domain/studio.js';
import { verifyToken } from './auth/tokens.js';
import { buildRoutes } from './routes.js';

export function createApp({ repo, svc, studio, assistant, config, clock = () => Date.now(), logWrite, captcha, mailer }) {
  studio = studio ?? createStudioService({ repo, config });
  captcha = captcha ?? createCaptcha({ secret: config.jwtSecret, now: clock });
  mailer = mailer ?? createMailer({ apiKey: config.mail.apiKey, from: config.mail.from, fromName: config.mail.fromName });
  const app = express();
  app.disable('x-powered-by');                       // do not advertise the framework
  app.set('trust proxy', config.trustProxy);         // so req.ip is the visitor behind Render's proxy

  app.use(accessLog({ logClientIp: config.logClientIp, ...(logWrite ? { write: logWrite } : {}) }));

  // Security headers on every response. This is an API, so the strictest content policy is fine.
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      'Cache-Control': 'no-store',
      'Strict-Transport-Security': 'max-age=15552000; includeSubDomains',
    });
    next();
  });

  // CORS: only the configured website may read responses from a browser.
  app.use((req, res, next) => {
    const origin = req.get('origin');
    if (origin && config.allowedOrigin && origin === config.allowedOrigin) {
      res.set({
        'Access-Control-Allow-Origin': origin, 'Vary': 'Origin',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Max-Age': '600',
      });
    }
    if (req.method === 'OPTIONS') return res.status(204).end();
    next();
  });

  app.use(express.json({ limit: '20kb' }));          // bodies larger than this are refused (413)

  // Turns "Authorization: Bearer <token>" into req.user (looked up fresh, so role changes apply immediately).
  async function authenticate(req) {
    const header = req.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    const claims = token ? verifyToken(token, config.jwtSecret, clock()) : null;
    if (!claims) throw unauthenticated();
    const user = await repo.findUserById(claims.sub);
    if (!user) throw unauthenticated();
    return user;
  }

  // Pictures and videos. Anyone may view a file of a visible service; only the admin who owns the service (or the owner) may upload.
  app.get('/api/media/:id', async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id < 1) throw notFound('File not found.');
      const file = await studio.getFile(id);
      const data = file.data;
      res.set({ 'Content-Type': file.contentType, 'Cache-Control': 'public, max-age=86400', 'Accept-Ranges': 'bytes',
        'Cross-Origin-Resource-Policy': 'cross-origin', 'Content-Disposition': 'inline' });
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.get('range') || '');
      if (range && (range[1] || range[2])) {                       // browsers ask for parts of a video, so it can start playing early
        let start = range[1] === '' ? Math.max(0, data.length - Number(range[2])) : Number(range[1]);
        let end = range[1] === '' || range[2] === '' ? data.length - 1 : Math.min(Number(range[2]), data.length - 1);
        if (start > end || start >= data.length) return res.status(416).set('Content-Range', `bytes */${data.length}`).end();
        res.status(206).set('Content-Range', `bytes ${start}-${end}/${data.length}`);
        return res.send(data.subarray(start, end + 1));
      }
      return res.send(data);
    } catch (e) { next(e); }
  });
  app.post('/api/admin/services/:id/media', express.raw({ type: () => true, limit: '26mb' }), async (req, res, next) => {
    try {
      const user = await authenticate(req);
      if (!isStaffRole(user)) throw forbidden('Admins only.');
      const serviceId = Number(req.params.id);
      if (!Number.isInteger(serviceId) || serviceId < 1) throw badRequest('Some fields are not valid.', { id: 'must be a whole number' });
      const media = await studio.addUpload({ user, serviceId, data: Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), description: typeof req.query.description === 'string' ? req.query.description : '', poster: req.query.poster === '1' });
      res.status(201).json({ media: { id: media.id, kind: media.kind, url: '', description: media.description ?? '', poster: !!media.poster } });
    } catch (e) { next(e); }
  });

  for (const route of buildRoutes({ repo, svc, studio, assistant, config, clock, captcha, mailer })) {
    app[route.method](`/api${route.path}`, async (req, res, next) => {
      try {
        if (route.auth !== 'none') {
          req.user = await authenticate(req);
          if (route.auth === 'admin' && !isStaffRole(req.user)) throw forbidden('Admins only.');
          if (route.auth === 'owner' && req.user.role !== 'OWNER') throw forbidden('Only the main admin can do that.');
        }
        const result = await route.handler({ params: req.params, query: req.query, body: req.body, user: req.user, ip: req.ip });
        // A handler may return { status: 201, body } to choose the HTTP status; otherwise the result is the body (200).
        const custom = result && typeof result.status === 'number' && 'body' in result;
        res.status(custom ? result.status : 200).json(custom ? result.body : result);
      } catch (e) {
        next(e);
      }
    });
  }

  app.use('/api', (req, res, next) => next(notFound('No such endpoint.')));

  // Central error handler: known errors become clean JSON; unknown errors become a generic 500 (details only in the log).
  app.use((err, req, res, _next) => {
    if (err instanceof HttpError) {
      if (err.retryAfterSeconds) res.set('Retry-After', String(err.retryAfterSeconds));
      return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    }
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'VALIDATION', message: 'The request body is not valid JSON.' } });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: { code: 'TOO_LARGE', message: 'The request body is too large.' } });
    console.error('Unhandled error:', err);
    return res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong on the server.' } });
  });

  return app;
}
