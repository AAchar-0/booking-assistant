// The API, described as DATA: a list of routes. Each handler is a plain async function that receives a small
// context object and returns the JSON to send. Express (server.js) only connects this list to real HTTP.
// Keeping handlers free of Express makes them easy to read and test.
//
// auth: 'none' = anyone, 'user' = logged in, 'admin' = logged in with the ADMIN role.
import { hashPassword, verifyPassword, dummyHashPromise } from './auth/passwords.js';
import { signToken } from './auth/tokens.js';
import { createRateLimiter } from './auth/rateLimit.js';
import { parse, v } from './http/validate.js';
import { conflict, unauthenticated, tooManyRequests, HttpError } from './http/errors.js';
import { RepoError } from './repo/RepoError.js';
import { addDays, todayIn } from './time/zones.js';
import { createHmac, randomInt } from 'node:crypto';
import { ICONS, isStaffRole } from './domain/studio.js';

export function buildRoutes({ repo, svc, studio, assistant, config, clock = () => Date.now(), captcha, mailer, log = (m) => console.error(m) }) {
  const tz = config.business.timezone;
  // Brute-force protection: attempts per IP+email for logins, per IP for sign-ups, per user for the assistant.
  const loginLimiter = createRateLimiter({ windowMs: 15 * 60_000, max: 10, now: clock });
  const registerLimiter = createRateLimiter({ windowMs: 60 * 60_000, max: 10, now: clock });
  const assistantLimiter = createRateLimiter({ windowMs: 60 * 60_000, max: config.ai.userHourlyLimit, now: clock });

  const limit = (limiter, key) => {
    const r = limiter.hit(key);
    if (!r.allowed) throw tooManyRequests(r.retryAfterSeconds);
  };
  const chatLimiter = createRateLimiter({ windowMs: 60_000, max: 30, now: clock });
  const codeSendLimiter = createRateLimiter({ windowMs: 60 * 60_000, max: 8, now: clock });
  const captchaLimiter = createRateLimiter({ windowMs: 10 * 60_000, max: 60, now: clock });
  const publicUser = (u) => ({ id: u.id, email: u.email, fullName: u.fullName, role: u.role, canManageServices: u.role === 'OWNER' || u.canManageServices !== false });

  // ---- sign-in checks: a picture puzzle first, then (when email is set up) a six-digit code.
  // Every check is written as one JSON line ({"type":"captcha","action":...,"ok":...,"ip":...}) so a log analyzer or firewall can read it.
  const requireCaptcha = (body, action = 'unknown', ip = '') => {
    if (!config.signIn.captcha) return;
    const ok = captcha.check(body?.captchaId, body?.captchaAnswer);
    console.log(JSON.stringify({ type: 'captcha', action, ok, ip, at: new Date(clock()).toISOString() }));
    if (!ok) throw new HttpError(400, 'CAPTCHA', 'The letters in the picture did not match. Please try the new picture.');
  };
  const codeHash = (userId, code) => createHmac('sha256', config.jwtSecret).update(`code|${userId}|${code}`).digest('base64url');
  const challengeId = (codeId, userId) => `${codeId}.${createHmac('sha256', config.jwtSecret).update(`challenge|${codeId}|${userId}`).digest('base64url')}`;
  const maskEmail = (email) => email.replace(/^(.).*(@.*)$/, '$1***$2');
  async function sendCode(user) {
    limit(codeSendLimiter, `user:${user.id}`);
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const saved = await repo.saveLoginCode({ userId: user.id, codeHash: codeHash(user.id, code), expiresAtMs: clock() + config.signIn.codeMinutes * 60_000 });
    if (mailer.enabled) {
      try {
        await mailer.send({ to: user.email, subject: `${config.business.name}: your sign-in code`,
          text: `Your sign-in code is ${code}. It works for ${config.signIn.codeMinutes} minutes. If you did not try to sign in, ignore this email and nobody gets in.` });
      } catch (e) {
        await repo.deleteLoginCode(saved.id);
        log(`Could not send a sign-in code: ${e.message}`);
        throw new HttpError(503, 'EMAIL_FAILED', 'We could not send the code by email. Please try again in a minute.');
      }
    } else if (!config.production) {
      log(`[development only] sign-in code for ${user.email}: ${code}`);
    }
    return { challenge: { id: challengeId(saved.id, user.id), email: maskEmail(user.email), resendAfterSeconds: 60, minutes: config.signIn.codeMinutes } };
  }
  const issueToken = (user) => signToken({ sub: user.id, role: user.role }, config.jwtSecret, config.tokenTtlSeconds, clock());

  return [
    { method: 'get', path: '/health', auth: 'none', async handler() {
      let database = 'down';
      try { await repo.ping(); database = repo.kind; } catch { /* reported as "down" */ }
      return { status: database === 'down' ? 'degraded' : 'ok', database, assistant: assistant.enabled ? 'on' : 'off' };
    } },

    { method: 'get', path: '/config', auth: 'none', async handler() {
      return {
        businessName: config.business.name, timezone: tz, assistantEnabled: assistant.enabled,
        demoNotice: config.demoNotice, captcha: config.signIn.captcha, signInCodes: config.signIn.codes,
        minNoticeMinutes: config.booking.minNoticeMinutes, maxDaysAhead: config.booking.maxDaysAhead,
        cancelMinHours: config.booking.cancelMinHours, today: todayIn(tz, clock()), demoMode: repo.kind === 'memory',
      };
    } },

    // ---------------------------------------------------------------- accounts
    { method: 'get', path: '/auth/captcha', auth: 'none', async handler({ ip }) {
      limit(captchaLimiter, ip);
      return captcha.create();
    } },

    { method: 'post', path: '/auth/register', auth: 'none', async handler({ body, ip }) {
      limit(registerLimiter, ip);
      requireCaptcha(body, 'register', ip);
      const input = parse({
        email: v.email(), fullName: v.string({ min: 1, max: 100 }), password: v.string({ min: 10, max: 128, trim: false }),
      }, body);
      if (input.password.toLowerCase().includes(input.email.split('@')[0]) && input.email.split('@')[0].length >= 4) {
        throw new HttpError(400, 'VALIDATION', 'Some fields are not valid.', { password: 'must not contain your email name' });
      }
      try {
        const passwordHash = await hashPassword(input.password);
        // Someone who never confirmed an address cannot lock it for everybody else: signing up again replaces that unconfirmed account.
        const existing = await repo.findUserByEmail(input.email);
        let user;
        if (existing && !existing.emailVerifiedAt && existing.role === 'CUSTOMER') user = await repo.resetUnverifiedUser(existing.id, { fullName: input.fullName, passwordHash });
        else user = await repo.createUser({ email: input.email, fullName: input.fullName, passwordHash, verified: !config.signIn.codes });
        if (config.signIn.codes) return { status: 202, body: await sendCode(user) };
        return { status: 201, body: { token: issueToken(user), user: publicUser(user) } };
      } catch (e) {
        if (e instanceof RepoError && e.code === 'EMAIL_TAKEN') throw conflict('EMAIL_TAKEN', 'An account with this email already exists.');
        throw e;
      }
    } },

    { method: 'post', path: '/auth/login', auth: 'none', async handler({ body, ip }) {
      const input = parse({ email: v.email(), password: v.string({ min: 1, max: 128, trim: false }) }, body);
      limit(loginLimiter, `${ip}|${input.email}`);
      requireCaptcha(body, 'login', ip);
      const user = await repo.findUserByEmail(input.email);
      // Always do one password check, even for unknown emails, so timing does not reveal which emails exist.
      const ok = await verifyPassword(input.password, user ? user.passwordHash : await dummyHashPromise);
      if (!user || !ok) throw unauthenticated('Wrong email or password.');
      if (config.signIn.codes) return { status: 202, body: await sendCode(user) };
      return { token: issueToken(user), user: publicUser(user) };
    } },

    // Step two of signing in: the six-digit code from the email.
    { method: 'post', path: '/auth/verify', auth: 'none', async handler({ body, ip }) {
      limit(loginLimiter, `verify|${ip}`);
      const input = parse({ challengeId: v.string({ min: 3, max: 200 }), code: v.string({ min: 6, max: 6 }) }, body);
      const [rawId] = input.challengeId.split('.');
      const saved = /^\d+$/.test(rawId) ? await repo.getLoginCode(Number(rawId)) : null;
      const bad = () => new HttpError(400, 'BAD_CODE', 'That code is not right or has run out. Check the email, or ask for a new code.');
      if (!saved || input.challengeId !== challengeId(saved.id, saved.userId)) throw bad();
      if (saved.expiresAtMs <= clock() || saved.attempts >= config.signIn.maxCodeTries) { await repo.deleteLoginCode(saved.id); throw bad(); }
      if (codeHash(saved.userId, input.code) !== saved.codeHash) {
        await repo.bumpLoginCodeAttempts(saved.id);
        throw bad();
      }
      await repo.deleteLoginCode(saved.id);
      const user = await repo.markEmailVerified(saved.userId);
      return { token: issueToken(user), user: publicUser(user) };
    } },

    // "Send a new code": allowed once a minute, and only for a code that was really asked for.
    { method: 'post', path: '/auth/resend', auth: 'none', async handler({ body, ip }) {
      limit(loginLimiter, `resend|${ip}`);
      const input = parse({ challengeId: v.string({ min: 3, max: 200 }) }, body);
      const [rawId] = input.challengeId.split('.');
      const saved = /^\d+$/.test(rawId) ? await repo.getLoginCode(Number(rawId)) : null;
      if (!saved || input.challengeId !== challengeId(saved.id, saved.userId)) throw new HttpError(400, 'BAD_CODE', 'Please sign in again to get a code.');
      const user = await repo.findUserById(saved.userId);
      return { status: 202, body: await sendCode(user) };
    } },

    // A fresh token on every visit keeps a returning person signed in (the 30 days start again each time).
    { method: 'get', path: '/me', auth: 'user', async handler({ user }) { return { user: publicUser(user), token: issueToken(user) }; } },

    // ---------------------------------------------------------------- public catalogue
    { method: 'get', path: '/services', auth: 'none', async handler() {
      return { services: await studio.catalog(), categories: await studio.listCategories() };
    } },

    { method: 'get', path: '/categories', auth: 'none', async handler() {
      return { categories: await studio.listCategories() };
    } },

    { method: 'get', path: '/availability', auth: 'none', async handler({ query }) {
      const input = parse({ serviceId: v.int({ min: 1 }), date: v.date() }, query);
      return svc.getAvailability(input);
    } },

    // ---------------------------------------------------------------- bookings
    { method: 'post', path: '/bookings', auth: 'user', async handler({ user, body, ip }) {
      requireCaptcha(body, 'booking', ip);
      const input = parse({
        serviceId: v.int({ min: 1 }), startsAt: v.instant(), staffId: v.int({ min: 1, optional: true }),
        notes: v.string({ max: 500, optional: true }), via: v.oneOf(['WEB', 'ASSISTANT'], { optional: true }),
      }, body);
      const booking = await svc.createBooking({ user, ...input });
      return { status: 201, body: { booking } };
    } },

    { method: 'get', path: '/bookings/mine', auth: 'user', async handler({ user }) {
      return { bookings: await svc.listMyBookings(user) };
    } },

    { method: 'post', path: '/bookings/:id/cancel', auth: 'user', async handler({ user, params }) {
      const { id } = parse({ id: v.int({ min: 1 }) }, params);
      return { booking: await svc.cancelBooking({ user, bookingId: id }) };
    } },

    // ---------------------------------------------------------------- assistant
    { method: 'post', path: '/assistant/chat', auth: 'user', async handler({ user, body }) {
      limit(assistantLimiter, String(user.id));
      return assistant.chat({ user, messages: body?.messages });
    } },

    // ---------------------------------------------------------------- admin
    // An admin sees only the bookings on their own calendar. The owner sees every calendar.
    { method: 'get', path: '/admin/bookings', auth: 'admin', async handler({ user, query }) {
      const today = todayIn(tz, clock());
      const input = parse({
        from: v.date({}), to: v.date({}),
        status: v.oneOf(['CONFIRMED', 'CANCELLED', 'COMPLETED', 'NO_SHOW'], { optional: true }),
      }, { from: today, to: addDays(today, 14), ...query });
      return { bookings: await svc.adminListBookings({ ...input, staffIds: await studio.calendarScope(user) }) };
    } },

    { method: 'patch', path: '/admin/bookings/:id', auth: 'admin', async handler({ user, params, body }) {
      const { id } = parse({ id: v.int({ min: 1 }) }, params);
      const { status } = parse({ status: v.oneOf(['CONFIRMED', 'CANCELLED', 'COMPLETED', 'NO_SHOW']) }, body);
      return { booking: await svc.adminSetStatus({ bookingId: id, status, staffIds: await studio.calendarScope(user) }) };
    } },

    { method: 'get', path: '/admin/services', auth: 'admin', async handler({ user }) {
      return { services: await studio.catalog({ includeInactive: true, onlyCreatedBy: user.role === 'OWNER' ? undefined : user.id }), categories: await studio.listCategories() };
    } },

    { method: 'post', path: '/admin/services', auth: 'admin', async handler({ user, body, ip }) {
      requireCaptcha(body, 'save-service', ip);
      const input = parse({
        name: v.string({ min: 1, max: 100 }), description: v.string({ max: 500, optional: true }),
        durationMinutes: v.int({ min: 5, max: 480, optional: true }), priceCents: v.int({ min: 0, max: 100_000_000 }),
        currency: v.string({ min: 3, max: 3, optional: true }), categoryId: v.int({ min: 1, optional: true }),
        keywords: v.string({ max: 200, optional: true }), linkText: v.string({ max: 40, optional: true }), linkUrl: v.link({ optional: true }),
        showMinutes: v.boolean({ optional: true }),
      }, body);
      // The length is optional. Left empty it counts as 60 minutes and is not shown to customers.
      if (input.durationMinutes === undefined) { input.durationMinutes = 60; input.showMinutes = false; }
      if (input.durationMinutes % 5 !== 0) throw new HttpError(400, 'VALIDATION', 'Some fields are not valid.', { durationMinutes: 'must be a multiple of 5' });
      if (input.linkUrl && !input.linkText) input.linkText = 'Open link';
      studio.assertCanManage(user);
      const service = await svc.adminCreateService({ ...input, createdBy: user.id });
      if (user.role === 'OWNER') await studio.shareWithAdmins(service.id);           // the owner is not given bookings
      else await repo.linkStaffService((await studio.ensureStaff(user)).id, service.id);
      return { status: 201, body: { service } };
    } },

    { method: 'patch', path: '/admin/services/:id', auth: 'admin', async handler({ user, params, body, ip }) {
      const { id } = parse({ id: v.int({ min: 1 }) }, params);
      // Hide and Show only flip one switch; a real edit needs the picture check like the other save buttons.
      if (!(body && Object.keys(body).every((k) => k === 'active'))) requireCaptcha(body, 'save-service', ip);
      await studio.mayEditService(user, id);
      const changes = parse({
        name: v.string({ min: 1, max: 100, optional: true }), description: v.string({ max: 500, optional: true }),
        durationMinutes: v.int({ min: 5, max: 480, optional: true }), priceCents: v.int({ min: 0, max: 100_000_000, optional: true }),
        active: v.boolean({ optional: true }), categoryId: v.int({ min: 1, optional: true }), keywords: v.string({ max: 200, optional: true }),
        linkText: v.string({ max: 40, optional: true }), linkUrl: v.link({ optional: true }), showMinutes: v.boolean({ optional: true }),
      }, body);
      if (body && body.categoryId === null) changes.categoryId = null;        // null means "no category"
      if (changes.linkUrl && changes.linkText === undefined && !(await repo.getService(id)).linkText) changes.linkText = 'Open link';
      if (changes.durationMinutes !== undefined && changes.durationMinutes % 5 !== 0) {
        throw new HttpError(400, 'VALIDATION', 'Some fields are not valid.', { durationMinutes: 'must be a multiple of 5' });
      }
      return { service: await svc.adminUpdateService(id, changes) };
    } },

    { method: 'get', path: '/admin/stats', auth: 'admin', async handler() { return svc.adminStats(); } },

    { method: 'post', path: '/admin/services/:id/video-link', auth: 'admin', async handler({ user, params, body }) {
      const { id } = parse({ id: v.int({ min: 1 }) }, params);
      const { url } = parse({ url: v.link({ schemes: ['https:'] }) }, body);
      if (!url) throw new HttpError(400, 'VALIDATION', 'Some fields are not valid.', { url: 'is required' });
      return { status: 201, body: { media: await studio.addVideoLink({ user, serviceId: id, url }) } };
    } },
    { method: 'post', path: '/admin/media/:id/poster', auth: 'admin', async handler({ user, params }) {
      const { id } = parse({ id: v.int({ min: 1 }) }, params);
      await studio.makePoster({ user, mediaId: id });
      return { ok: true };
    } },
    { method: 'delete', path: '/admin/media/:id', auth: 'admin', async handler({ user, params }) {
      const { id } = parse({ id: v.int({ min: 1 }) }, params);
      await studio.removeMedia({ user, mediaId: id });
      return { ok: true };
    } },

    // ---------------------------------------------------------------- owner only
    { method: 'post', path: '/owner/categories', auth: 'owner', async handler({ body, ip }) {
      requireCaptcha(body, 'add-category', ip);
      const input = parse({ name: v.string({ min: 1, max: 60 }), icon: v.oneOf(ICONS) }, body);
      return { status: 201, body: { category: await studio.createCategory(input) } };
    } },
    { method: 'delete', path: '/owner/categories/:id', auth: 'owner', async handler({ params }) {
      const { id } = parse({ id: v.int({ min: 1 }) }, params);
      await studio.deleteCategory(id);
      return { ok: true };
    } },
    { method: 'get', path: '/owner/admins', auth: 'owner', async handler() { return { admins: await studio.listAdmins() }; } },
    { method: 'post', path: '/owner/admins', auth: 'owner', async handler({ body, ip }) {
      requireCaptcha(body, 'add-staff', ip);
      const { email } = parse({ email: v.email() }, body);
      return { status: 201, body: { admin: await studio.makeAdmin({ email }) } };
    } },
    { method: 'patch', path: '/owner/admins/:id', auth: 'owner', async handler({ params, body }) {
      const { id } = parse({ id: v.int({ min: 1 }) }, params);
      const input = parse({ canManageServices: v.boolean() }, body);
      await studio.setAdminPermissions({ id, ...input });
      return { ok: true };
    } },
    { method: 'delete', path: '/owner/admins/:id', auth: 'owner', async handler({ params }) {
      const { id } = parse({ id: v.int({ min: 1 }) }, params);
      await studio.removeAdmin({ id });
      return { ok: true };
    } },

    // ---------------------------------------------------------------- notifications
    { method: 'get', path: '/notifications', auth: 'user', async handler({ user }) {
      await svc.sendDueReminders(user);
      return { notifications: await repo.listNotifications(user.id, 50), unread: await repo.countUnread(user.id) };
    } },
    { method: 'get', path: '/notifications/unread', auth: 'user', async handler({ user }) { await svc.sendDueReminders(user); return { unread: await repo.countUnread(user.id) }; } },
    { method: 'post', path: '/notifications/read', auth: 'user', async handler({ user, body }) {
      const ids = Array.isArray(body?.ids) ? body.ids.filter((n) => Number.isInteger(n)).slice(0, 200) : null;
      await repo.markNotificationsRead(user.id, ids);
      return { unread: await repo.countUnread(user.id) };
    } },

    // ---------------------------------------------------------------- chat
    { method: 'get', path: '/chat/threads', auth: 'user', async handler({ user }) { return { threads: await studio.listThreads(user) }; } },
    { method: 'post', path: '/chat/threads', auth: 'user', async handler({ user, body }) {
      const { serviceId } = parse({ serviceId: v.int({ min: 1, optional: true }) }, body);
      return { status: 201, body: { thread: await studio.startThread({ user, serviceId }) } };
    } },
    { method: 'get', path: '/chat/threads/:id/messages', auth: 'user', async handler({ user, params, query }) {
      const { id } = parse({ id: v.int({ min: 1 }) }, params);
      const { after } = parse({ after: v.int({ min: 0, optional: true }) }, query);
      return studio.readThread({ user, threadId: id, afterId: after ?? 0 });
    } },
    { method: 'post', path: '/chat/threads/:id/messages', auth: 'user', async handler({ user, params, body }) {
      const { id } = parse({ id: v.int({ min: 1 }) }, params);
      const input = parse({ body: v.string({ min: 1, max: 1000 }) }, body);
      limit(chatLimiter, String(user.id));
      return { status: 201, body: { message: await studio.sendMessage({ user, threadId: id, body: input.body }) } };
    } },
  ];
}

