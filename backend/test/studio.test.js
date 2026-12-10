// The studio features through real HTTP: sign-in puzzle and codes, categories, pictures and videos, links, calendars that
// only their owner can see, notifications and chat.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld, TOMORROW } from '../testkit/world.js';
import { createApp } from '../src/app.js';
import { createAssistant } from '../src/ai/assistant.js';
import { hashPassword } from '../src/auth/passwords.js';
import { createCaptcha } from '../src/auth/captcha.js';

let world, server, base, sent, mailer, captchaMaker;

const png = () => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]);
const mp4 = () => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypmp42'), Buffer.alloc(40, 2)]);

before(async () => {
  world = await makeWorld({ env: { CAPTCHA: 'true', SIGNIN_CODES: 'true' } });
  sent = [];
  mailer = { enabled: true, async send(mail) { sent.push(mail); } };
  captchaMaker = createCaptcha({ secret: world.config.jwtSecret, now: world.clock });
  const assistant = createAssistant({ client: null, svc: world.svc, config: world.config, clock: world.clock });
  const app = createApp({ repo: world.repo, svc: world.svc, assistant, config: world.config, clock: world.clock, logWrite: () => {}, mailer });
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => server.close());

// The save buttons need the picture check too, so these calls get a solved one unless a test says otherwise.
const GUARDED = [['POST', /^\/bookings$/], ['POST', /^\/admin\/services$/], ['PATCH', /^\/admin\/services\/\d+$/], ['POST', /^\/owner\/categories$/], ['POST', /^\/owner\/admins$/]];
async function call(method, path, { body, token, raw, type, plain } = {}) {
  if (!plain && body && !body.captchaId && GUARDED.some(([m, re]) => m === method && re.test(path))
      && !(method === 'PATCH' && Object.keys(body).every((k) => k === 'active'))) body = { ...body, ...(await solved()) };
  const res = await fetch(base + path, {
    method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(raw ? { 'content-type': type } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  return { status: res.status, headers: res.headers, json };
}

// The puzzle: the test reads the answer by asking the same maker (same secret) to solve its own id. We cannot read the
// letters from the picture, so the app under test exposes them only through the SVG text.
const lettersOf = (svg) => [...svg.matchAll(/>([A-Z0-9])<\/text>/g)].map((m) => m[1]).join('');
async function solved() {
  const c = (await call('GET', '/auth/captcha')).json;
  return { captchaId: c.id, captchaAnswer: lettersOf(c.svg) };
}
const signUp = async (email, name = 'Rita Customer') => {
  world.state.now += 20 * 60_000;                      // sign-ups are rate limited per address; let the window pass between people
  if (!signUp.count) signUp.count = 0;
  const r = await call('POST', '/auth/register', { body: { email, fullName: name, password: 'a long enough password', ...(await solved()) } });
  assert.equal(r.status, 202, JSON.stringify(r.json));
  const code = sent.at(-1).text.match(/code is (\d{6})/)[1];
  const v = await call('POST', '/auth/verify', { body: { challengeId: r.json.challenge.id, code } });
  assert.equal(v.status, 200);
  return v.json;
};
const staffToken = async (role, email, name) => {
  const u = await world.repo.createUser({ email, passwordHash: await hashPassword('admin password 123'), fullName: name, role });
  const { signToken } = await import('../src/auth/tokens.js');
  return { id: u.id, token: signToken({ sub: u.id, role }, world.config.jwtSecret, 86400, world.clock()) };
};

test('the picture puzzle: right letters once, wrong letters, reused and forged ids all fail', async () => {
  const a = await solved();
  const bad = await call('POST', '/auth/login', { body: { email: 'x@example.com', password: 'whatever', captchaId: a.captchaId, captchaAnswer: 'ZZZZZ' } });
  assert.equal(bad.json.error.code, 'CAPTCHA');
  const reuse = await call('POST', '/auth/login', { body: { email: 'x@example.com', password: 'whatever', ...a } });
  assert.equal(reuse.json.error.code, 'CAPTCHA', 'a picture works once, even with the right letters, after a wrong try');
  const none = await call('POST', '/auth/login', { body: { email: 'x@example.com', password: 'whatever' } });
  assert.equal(none.json.error.code, 'CAPTCHA');
  const forged = await call('POST', '/auth/login', { body: { email: 'x@example.com', password: 'whatever', captchaId: 'a.b.c.d', captchaAnswer: 'ABCDE' } });
  assert.equal(forged.json.error.code, 'CAPTCHA');
  const ok = await call('POST', '/auth/login', { body: { email: 'x@example.com', password: 'whatever', ...(await solved()) } });
  assert.equal(ok.status, 401, 'right letters get as far as the password check');
  const fresh = createCaptcha({ secret: 'one secret', now: () => 0 }).create();
  assert.equal(createCaptcha({ secret: 'another secret', now: () => 0 }).check(fresh.id, lettersOf(fresh.svg)), false, 'ids made with another secret are refused');
  const old = captchaMaker.create();
  world.state.now += 4 * 60_000;
  assert.equal(captchaMaker.check(old.id, lettersOf(old.svg)), false, 'an old picture is refused');
  world.state.now -= 4 * 60_000;
});

test('sign-up and sign-in need the emailed code; wrong codes run out; a new code replaces the old', async () => {
  const email = 'dana@example.com';
  const first = await call('POST', '/auth/register', { body: { email, fullName: 'Dana', password: 'a long enough password', ...(await solved()) } });
  assert.equal(first.status, 202);
  assert.equal(first.json.token, undefined, 'no token before the code');
  assert.match(first.json.challenge.email, /^d\*\*\*@example\.com$/);
  const code = sent.at(-1).text.match(/code is (\d{6})/)[1];
  const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, '0');
  for (let i = 0; i < 5; i++) assert.equal((await call('POST', '/auth/verify', { body: { challengeId: first.json.challenge.id, code: wrong } })).json.error.code, 'BAD_CODE');
  assert.equal((await call('POST', '/auth/verify', { body: { challengeId: first.json.challenge.id, code } })).status, 400, 'after five wrong tries even the right code is refused');
  const again = await call('POST', '/auth/resend', { body: { challengeId: first.json.challenge.id } });
  assert.equal(again.status, 400, 'the used-up code cannot be used to ask for another');
  const second = await call('POST', '/auth/register', { body: { email, fullName: 'Dana', password: 'a long enough password', ...(await solved()) } });
  assert.equal(second.status, 202, 'an address that was never confirmed can be registered again');
  const code2 = sent.at(-1).text.match(/code is (\d{6})/)[1];
  const resent = await call('POST', '/auth/resend', { body: { challengeId: second.json.challenge.id } });
  assert.equal(resent.status, 202);
  const code3 = sent.at(-1).text.match(/code is (\d{6})/)[1];
  assert.equal((await call('POST', '/auth/verify', { body: { challengeId: second.json.challenge.id, code: code2 } })).status, 400, 'the old code stops working');
  const done = await call('POST', '/auth/verify', { body: { challengeId: resent.json.challenge.id, code: code3 } });
  assert.equal(done.status, 200);
  assert.equal(done.json.user.email, email);
  // From now on every sign-in asks for a code.
  const login = await call('POST', '/auth/login', { body: { email, password: 'a long enough password', ...(await solved()) } });
  assert.equal(login.status, 202);
  assert.equal((await call('POST', '/auth/register', { body: { email, fullName: 'Thief', password: 'another long password', ...(await solved()) } })).status, 409, 'a confirmed account cannot be taken over');
  assert.equal((await call('POST', '/auth/verify', { body: { challengeId: '1.forged', code: '123456' } })).status, 400);
});

test('categories belong to the owner; services carry keywords, a link, optional minutes, pictures and videos', async () => {
  const owner = await staffToken('OWNER', 'boss@example.com', 'Main Admin');
  const host = await staffToken('ADMIN', 'host@example.com', 'Hosea Host');
  const other = await staffToken('ADMIN', 'other@example.com', 'Olive Other');
  const customer = await signUp('cust1@example.com');

  assert.equal((await call('POST', '/owner/categories', { token: host.token, body: { name: 'Hair', icon: 'scissors' } })).status, 403);
  assert.equal((await call('POST', '/owner/categories', { token: customer.token, body: { name: 'Hair', icon: 'scissors' } })).status, 403);
  const cat = (await call('POST', '/owner/categories', { token: owner.token, body: { name: 'Hair', icon: 'scissors' } })).json.category;
  assert.equal((await call('POST', '/owner/categories', { token: owner.token, body: { name: 'hair', icon: 'tag' } })).status, 409);
  assert.equal((await call('POST', '/owner/categories', { token: owner.token, body: { name: 'Bad', icon: '<script>' } })).status, 400);

  // Minutes left out: sixty minutes, hidden from customers.
  const made = await call('POST', '/admin/services', { token: host.token, body: { name: 'Silk press', description: 'Smooth finish', priceCents: 250000, categoryId: cat.id,
    keywords: 'hair, straight, shine', linkText: 'Pay a deposit', linkUrl: 'https://pay.example.com/deposit' } });
  assert.equal(made.status, 201);
  const service = made.json.service;
  assert.equal(service.durationMinutes, 60);
  assert.equal(service.showMinutes, false);
  assert.equal((await call('POST', '/admin/services', { token: host.token, body: { name: 'X', priceCents: 1, linkUrl: 'javascript:alert(1)' } })).status, 400, 'only safe link kinds');
  assert.equal((await call('POST', '/admin/services', { token: host.token, body: { name: 'X', priceCents: 1, linkUrl: 'http://plain.example.com' } })).status, 400);
  assert.equal((await call('POST', '/admin/services', { token: host.token, body: { name: 'Tel', priceCents: 1, linkUrl: 'tel:+254700000000', durationMinutes: 30 } })).status, 201);

  // Only the admin who added a service (or the owner) can change it or add files to it.
  assert.equal((await call('PATCH', `/admin/services/${service.id}`, { token: other.token, body: { name: 'Hijacked' } })).status, 403);
  assert.equal((await call('POST', `/admin/services/${service.id}/media`, { token: other.token, raw: png(), type: 'image/png' })).status, 403);
  assert.equal((await call('PATCH', `/admin/services/${service.id}`, { token: owner.token, body: { showMinutes: true } })).json.service.showMinutes, true);

  const pic = await call('POST', `/admin/services/${service.id}/media`, { token: host.token, raw: png(), type: 'image/png' });
  assert.equal(pic.status, 201);
  assert.equal((await call('POST', `/admin/services/${service.id}/media`, { token: host.token, raw: Buffer.from('<html>not a picture</html>'), type: 'image/png' })).status, 400, 'content is checked, not the claimed type');
  assert.equal((await call('POST', `/admin/services/${service.id}/media`, { token: host.token, raw: Buffer.concat([png(), Buffer.alloc(1_100_000)]), type: 'image/png' })).status, 400, 'pictures over 1 MB');
  assert.equal((await call('POST', `/admin/services/${service.id}/media`, { token: customer.token, raw: png(), type: 'image/png' })).status, 403);
  const vid = await call('POST', `/admin/services/${service.id}/media`, { token: host.token, raw: mp4(), type: 'video/mp4' });
  assert.equal(vid.json.media.kind, 'VIDEO');
  const link = await call('POST', `/admin/services/${service.id}/video-link`, { token: host.token, body: { url: 'https://videos.example.com/tour' } });
  assert.equal(link.status, 201);
  assert.equal((await call('POST', `/admin/services/${service.id}/video-link`, { token: host.token, body: { url: 'http://insecure.example.com/x' } })).status, 400);

  const file = await call('GET', `/media/${pic.json.media.id}`);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('content-type'), 'image/png');
  assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
  const part = await fetch(`${base}/media/${vid.json.media.id}`, { headers: { range: 'bytes=0-9' } });
  assert.equal(part.status, 206);
  assert.equal((await part.arrayBuffer()).byteLength, 10);

  // What customers see: the files, the link and the keywords; minutes only when the admin chose to show them.
  const listed = (await call('GET', '/services')).json;
  const mine = listed.services.find((s) => s.id === service.id);
  assert.equal(mine.media.length, 3);
  assert.deepEqual(mine.media.find((m) => m.kind === 'VIDEO_LINK').url, 'https://videos.example.com/tour');
  assert.equal(mine.linkUrl, 'https://pay.example.com/deposit');
  assert.equal(mine.createdBy, undefined, 'who added it is not public');
  assert.equal(listed.categories.length >= 1, true);
  // Hiding a service hides its files too.
  await call('PATCH', `/admin/services/${service.id}`, { token: host.token, body: { active: false } });
  assert.equal((await call('GET', `/media/${pic.json.media.id}`)).status, 404);
  await call('PATCH', `/admin/services/${service.id}`, { token: host.token, body: { active: true } });
  assert.equal((await call('DELETE', `/admin/media/${pic.json.media.id}`, { token: other.token })).status, 403);
  assert.equal((await call('DELETE', `/admin/media/${pic.json.media.id}`, { token: host.token })).status, 200);
  assert.equal((await call('GET', `/media/${pic.json.media.id}`)).status, 404);
  // Deleting a category leaves the services, just without a category.
  await call('DELETE', `/owner/categories/${cat.id}`, { token: owner.token });
  assert.equal((await call('GET', '/services')).json.services.find((s) => s.id === service.id).categoryId, null);
});

test('bookings tell the right people, show the demo line, and each calendar is private to its admin', async () => {
  const owner = await staffToken('OWNER', 'boss2@example.com', 'Main Admin 2');
  const host = await staffToken('ADMIN', 'host2@example.com', 'Hana Host');
  const other = await staffToken('ADMIN', 'other2@example.com', 'Omar Other');
  const customer = await signUp('cust2@example.com', 'Cleo Client');
  const service = (await call('POST', '/admin/services', { token: host.token, body: { name: 'Hana special', priceCents: 1000, durationMinutes: 30, linkText: 'Meeting room', linkUrl: 'https://meet.example.com/hana' } })).json.service;
  await call('POST', '/admin/services', { token: other.token, body: { name: 'Omar special', priceCents: 1000, durationMinutes: 30 } });

  const slots = (await call('GET', `/availability?serviceId=${service.id}&date=${TOMORROW}`)).json.slots;
  const booked = await call('POST', '/bookings', { token: customer.token, body: { serviceId: service.id, startsAt: slots[0].startsAt } });
  assert.equal(booked.status, 201);
  assert.match(booked.json.booking.demoNotice, /not a real booking/i);
  assert.deepEqual(booked.json.booking.link, { text: 'Meeting room', url: 'https://meet.example.com/hana' });

  const mineNotes = (await call('GET', '/notifications', { token: customer.token })).json;
  assert.equal(mineNotes.unread >= 1, true);
  assert.match(mineNotes.notifications[0].title, /went through/i);
  assert.match(mineNotes.notifications[0].body, /Hana special/);
  assert.match(mineNotes.notifications[0].body, /demo project/i);

  const hostNotes = (await call('GET', '/notifications', { token: host.token })).json.notifications;
  assert.match(hostNotes[0].body, new RegExp(`${slots[0].localTime}.*Cleo Client`));
  assert.equal(hostNotes[0].body.includes('demo'), false, 'admins see what is booked and when');
  assert.equal((await call('GET', '/notifications', { token: owner.token })).json.notifications.some((n) => n.title === 'New booking'), true);
  assert.equal((await call('GET', '/notifications', { token: other.token })).json.notifications.some((n) => n.title === 'New booking'), false, 'another admin is not told');

  // Calendars: the host sees the booking, the other admin does not, the owner sees all, and only the host can change it.
  const range = `from=${TOMORROW}&to=${TOMORROW}`;
  assert.equal((await call('GET', `/admin/bookings?${range}`, { token: host.token })).json.bookings.some((b) => b.serviceName === 'Hana special'), true);
  assert.equal((await call('GET', `/admin/bookings?${range}`, { token: other.token })).json.bookings.length, 0);
  assert.equal((await call('GET', `/admin/bookings?${range}`, { token: owner.token })).json.bookings.some((b) => b.serviceName === 'Hana special'), true);
  const id = booked.json.booking.id;
  assert.equal((await call('PATCH', `/admin/bookings/${id}`, { token: other.token, body: { status: 'COMPLETED' } })).status, 404);
  assert.equal((await call('PATCH', `/admin/bookings/${id}`, { token: host.token, body: { status: 'CANCELLED' } })).status, 200);
  assert.equal((await call('GET', '/notifications', { token: customer.token })).json.notifications[0].title, 'Booking cancelled');

  // Marking read clears the badge.
  await call('POST', '/notifications/read', { token: customer.token, body: {} });
  assert.equal((await call('GET', '/notifications/unread', { token: customer.token })).json.unread, 0);
  assert.equal((await call('GET', '/notifications')).status, 401);
});

test('the owner makes admins; chat reaches the right admin and stays private', async () => {
  const owner = await staffToken('OWNER', 'boss3@example.com', 'Main Admin 3');
  const host = await staffToken('ADMIN', 'host3@example.com', 'Hari Host');
  const customer = await signUp('cust3@example.com', 'Chloe Client');
  const stranger = await signUp('cust4@example.com', 'Stan Stranger');
  const service = (await call('POST', '/admin/services', { token: host.token, body: { name: 'Hari chat service', priceCents: 1, durationMinutes: 30 } })).json.service;

  // Asking about a service goes to the admin who posted it; the same service gives the same conversation.
  const t1 = (await call('POST', '/chat/threads', { token: customer.token, body: { serviceId: service.id } })).json.thread;
  assert.equal(t1.adminId, host.id);
  assert.equal((await call('POST', '/chat/threads', { token: customer.token, body: { serviceId: service.id } })).json.thread.id, t1.id);
  // A general question goes to the admin with the fewest conversations.
  const general = (await call('POST', '/chat/threads', { token: stranger.token, body: {} })).json.thread;
  assert.equal(typeof general.adminId, 'number');
  assert.equal((await call('POST', '/chat/threads', { token: host.token, body: {} })).status, 403, 'admins reply, they do not start chats');

  assert.equal((await call('POST', `/chat/threads/${t1.id}/messages`, { token: customer.token, body: { body: 'Is parking free?' } })).status, 201);
  assert.equal((await call('POST', `/chat/threads/${t1.id}/messages`, { token: customer.token, body: { body: '' } })).status, 400);
  assert.equal((await call('GET', `/chat/threads/${t1.id}/messages`, { token: stranger.token })).status, 404, 'other customers cannot read it');
  assert.equal((await call('POST', `/chat/threads/${t1.id}/messages`, { token: stranger.token, body: { body: 'hi' } })).status, 404);
  const hostThreads = (await call('GET', '/chat/threads', { token: host.token })).json.threads;
  assert.equal(hostThreads.find((t) => t.id === t1.id).unread, 1);
  const read = (await call('GET', `/chat/threads/${t1.id}/messages`, { token: host.token })).json.messages;
  assert.deepEqual(read.map((m) => [m.fromCustomer, m.body]), [[true, 'Is parking free?']]);
  assert.equal((await call('GET', '/chat/threads', { token: host.token })).json.threads.find((t) => t.id === t1.id).unread, 0);
  await call('POST', `/chat/threads/${t1.id}/messages`, { token: host.token, body: { body: 'Yes, it is free.' } });
  const note = (await call('GET', '/notifications', { token: customer.token })).json.notifications[0];
  assert.match(note.title, /Hari Host/);
  assert.equal((await call('GET', `/chat/threads/${t1.id}/messages?after=${read.at(-1).id}`, { token: customer.token })).json.messages.length, 1);
  assert.equal((await call('GET', '/chat/threads', { token: stranger.token })).json.threads.some((t) => t.id === t1.id), false);
  assert.equal((await call('GET', '/chat/threads', { token: owner.token })).json.threads.some((t) => t.id === t1.id), true, 'the owner supervises every conversation');

  // The owner gives a customer the admin role: they get a calendar and can add services; only the owner can do it.
  const newbie = await signUp('newbie@example.com', 'Nia Newbie');
  assert.equal((await call('POST', '/owner/admins', { token: host.token, body: { email: 'newbie@example.com' } })).status, 403);
  assert.equal((await call('POST', '/owner/admins', { token: owner.token, body: { email: 'nobody@example.com' } })).status, 404);
  assert.equal((await call('POST', '/owner/admins', { token: owner.token, body: { email: 'newbie@example.com' } })).status, 201);
  assert.equal((await call('POST', '/admin/services', { token: newbie.token, body: { name: 'Nia service', priceCents: 1, durationMinutes: 30 } })).status, 201);
  assert.equal((await call('DELETE', `/owner/admins/${newbie.user.id}`, { token: owner.token })).status, 200);
  assert.equal((await call('POST', '/admin/services', { token: newbie.token, body: { name: 'Again', priceCents: 1 } })).status, 403);
});

import { mp4Seconds, webmSeconds } from '../src/domain/studio.js';

test('video length is read from the file header', () => {
  const box = (type, payload) => { const b = Buffer.alloc(8 + payload.length); b.writeUInt32BE(b.length, 0); b.write(type, 4, 'latin1'); payload.copy(b, 8); return b; };
  const mvhd = Buffer.alloc(100); mvhd.writeUInt32BE(1000, 12); mvhd.writeUInt32BE(75000, 16);       // 75 seconds
  const mp4 = Buffer.concat([box('ftyp', Buffer.alloc(8)), box('moov', box('mvhd', mvhd))]);
  assert.equal(mp4Seconds(mp4), 75);
  const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from([0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40]), Buffer.from([0x44, 0x89, 0x84, 0x42, 0x70, 0x00, 0x00])]);   // 60 in float, 1 ms units
  assert.equal(Math.round(webmSeconds(webm)), 0);                // 60 ms units of 1,000,000 ns
  assert.equal(mp4Seconds(Buffer.alloc(40)), null);
});

test('reminders: 3 days, 1 day and 30 minutes before, once each, polite for customers and with the customer named for the admin', async () => {
  const host = await staffToken('ADMIN', 'host9@example.com', 'Hana Host');
  const customer = await signUp('cust9@example.com', 'Cleo Client');
  const service = (await call('POST', '/admin/services', { token: host.token, body: { name: 'Reminder service', priceCents: 1000, durationMinutes: 30 } })).json.service;
  const slot = (await call('GET', `/availability?serviceId=${service.id}&date=2026-12-02`)).json.slots[0];
  assert.equal((await call('POST', '/bookings', { token: customer.token, body: { serviceId: service.id, startsAt: slot.startsAt } })).status, 201);
  const cust = await world.repo.findUserByEmail('cust9@example.com');
  const hostUser = await world.repo.findUserByEmail('host9@example.com');
  const start = Date.parse(slot.startsAt);
  const titles = async (u) => (await world.repo.listNotifications(u.id)).filter((n) => n.kind === 'REMINDER');

  world.state.now = start - 100 * 3_600_000;
  await world.svc.sendDueReminders(cust);
  assert.equal((await titles(cust)).length, 0, 'too early');

  world.state.now = start - 71 * 3_600_000;
  await world.svc.sendDueReminders(cust); await world.svc.sendDueReminders(cust); await world.svc.sendDueReminders(hostUser);
  const c3 = await titles(cust);
  assert.equal(c3.length, 1, 'never twice');
  assert.equal(c3[0].title, 'Starts in 3 days');
  assert.match(c3[0].body, /friendly reminder/i);
  assert.equal(/demo/i.test(c3[0].body), false);
  const h3 = await titles(hostUser);
  assert.match(h3[0].body, /Cleo Client booked you for Reminder service/);

  world.state.now = start - 20 * 3_600_000;
  await world.svc.sendDueReminders(cust);
  world.state.now = start - 10 * 60_000;
  await world.svc.sendDueReminders(cust);
  assert.deepEqual((await titles(cust)).map((n) => n.title).sort(), ['Starts in 1 day', 'Starts in 3 days', 'Starts in 30 minutes']);
});

test('a poster is shown first and can be changed', async () => {
  const host = await staffToken('ADMIN', 'host10@example.com', 'Pia Poster');
  const svc = (await call('POST', '/admin/services', { token: host.token, body: { name: 'Poster service', priceCents: 1000 } })).json.service;
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(64)]);
  const put = async (query) => (await (await fetch(`${base}/admin/services/${svc.id}/media${query}`, { method: 'POST', headers: { Authorization: `Bearer ${host.token}`, 'Content-Type': 'application/octet-stream' }, body: png })).json()).media;
  const a = await put('');
  const b = await put('?poster=1');
  let list = (await call('GET', '/services')).json.services.find((x) => x.id === svc.id).media;
  assert.equal(list[0].id, b.id);
  assert.equal(list[0].poster, true);
  assert.equal((await call('POST', `/admin/media/${a.id}/poster`, { token: host.token })).status, 200);
  list = (await call('GET', '/services')).json.services.find((x) => x.id === svc.id).media;
  assert.deepEqual(list.map((m) => [m.id, m.poster]), [[a.id, true], [b.id, false]]);
});

test('save buttons are refused without the picture check, but Hide and Show are not', async () => {
  const host = await staffToken('ADMIN', 'host11@example.com', 'Sam Saver');
  const refused = await call('POST', '/admin/services', { token: host.token, body: { name: 'No check', priceCents: 100 }, plain: true });
  assert.equal(refused.status, 400);
  assert.equal(refused.json.error.code, 'CAPTCHA');
  const made = (await call('POST', '/admin/services', { token: host.token, body: { name: 'With check', priceCents: 100 } })).json.service;
  assert.equal((await call('PATCH', `/admin/services/${made.id}`, { token: host.token, body: { active: false } })).status, 200);
  assert.equal((await call('PATCH', `/admin/services/${made.id}`, { token: host.token, body: { name: 'Edited' }, plain: true })).status, 400);
});

test('the owner may do what admins do, is never given bookings, and can switch off an admin\'s service editing', async () => {
  const owner = await staffToken('OWNER', 'boss10@example.com', 'Main Admin 9');
  const host = await staffToken('ADMIN', 'host12@example.com', 'Hana Host');
  const made = await call('POST', '/admin/services', { token: owner.token, body: { name: 'Owner made', priceCents: 100, durationMinutes: 30 } });
  assert.equal(made.status, 201, 'the owner can add services');
  const ownStaff = await world.repo.findStaffByUserId(owner.id);
  assert.ok(!ownStaff || ownStaff.active === false, 'the owner is never given a staff record that takes bookings');
  assert.equal((await call('PATCH', `/admin/services/${made.json.service.id}`, { token: host.token, body: { name: 'Not mine' } })).status, 403, 'admins change only their own services');
  const mine = (await call('POST', '/admin/services', { token: host.token, body: { name: 'Hana service', priceCents: 5, durationMinutes: 30 } })).json.service;
  assert.equal((await call('PATCH', `/admin/services/${mine.id}`, { token: host.token, body: { name: 'Renamed by admin' } })).status, 200, 'admins may edit their own by default');

  const off = await call('PATCH', `/owner/admins/${host.id}`, { token: owner.token, body: { canManageServices: false } });
  assert.equal(off.status, 200, JSON.stringify(off.json));
  assert.equal((await call('POST', '/admin/services', { token: host.token, body: { name: 'Nope', priceCents: 1 } })).status, 403);
  assert.equal((await call('PATCH', `/admin/services/${mine.id}`, { token: host.token, body: { name: 'Nope' } })).status, 403);
  assert.equal((await call('PATCH', `/owner/admins/${host.id}`, { token: host.token, body: { canManageServices: true } })).status, 403, 'only the owner can switch it');
  assert.equal((await call('PATCH', `/admin/services/${made.json.service.id}`, { token: owner.token, body: { name: 'Owner again' } })).status, 200);
  const on = await call('PATCH', `/owner/admins/${host.id}`, { token: owner.token, body: { canManageServices: true } });
  assert.equal(on.status, 200);
  assert.equal((await call('POST', '/admin/services', { token: host.token, body: { name: 'Back again', priceCents: 1 } })).status, 201);
});
