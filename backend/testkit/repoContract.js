// The same checks run against EVERY repository implementation (memory always, PostgreSQL when DATABASE_URL is set).
// If both pass, swapping the database cannot change the app's behaviour.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RepoError } from '../src/repo/RepoError.js';

export function runRepoContract(label, makeRepo, { skip = false } = {}) {
  const t = (name, fn) => test(`[${label}] ${name}`, { skip }, async () => {
    const { repo, cleanup } = await makeRepo();
    try { await fn(repo); } finally { await cleanup?.(); }
  });

  async function basics(repo) {
    const customer = await repo.createUser({ email: `c${Date.now()}${Math.random()}@example.com`, passwordHash: 'x', fullName: 'Cee' });
    const service = await repo.createService({ name: 'Cut', durationMinutes: 30, priceCents: 1000 });
    const staff = await repo.createStaff({ name: 'Sam' });
    await repo.linkStaffService(staff.id, service.id);
    await repo.setStaffHours(staff.id, [{ weekday: 1, start: '09:00', end: '17:00' }]);
    return { customer, service, staff };
  }

  t('emails are unique ignoring case', async (repo) => {
    await repo.createUser({ email: 'Ann@Example.com', passwordHash: 'x', fullName: 'Ann' });
    await assert.rejects(repo.createUser({ email: 'ann@example.com', passwordHash: 'x', fullName: 'Ann2' }),
      (e) => e instanceof RepoError && e.code === 'EMAIL_TAKEN');
    assert.equal((await repo.findUserByEmail('ANN@EXAMPLE.COM')).fullName, 'Ann');
  });

  t('services can be created, updated and hidden', async (repo) => {
    const s = await repo.createService({ name: 'A', description: 'd', durationMinutes: 45, priceCents: 5000 });
    assert.equal(s.currency, 'KES');
    const updated = await repo.updateService(s.id, { priceCents: 6000, active: false });
    assert.equal(updated.priceCents, 6000);
    assert.equal((await repo.listServices()).length, 0);
    assert.equal((await repo.listServices({ includeInactive: true })).length, 1);
    await assert.rejects(repo.updateService(9999, { name: 'x' }), (e) => e.code === 'NOT_FOUND');
  });

  t('schedule returns staff, hours and active bookings in the window', async (repo) => {
    const { customer, service, staff } = await basics(repo);
    await repo.createBooking({ customerId: customer.id, staffId: staff.id, serviceId: service.id,
      startsAt: '2026-11-30T07:00:00.000Z', endsAt: '2026-11-30T07:30:00.000Z' });
    const win = { serviceId: service.id, fromMs: Date.parse('2026-11-30T00:00:00Z'), toMs: Date.parse('2026-12-01T00:00:00Z') };
    const schedule = await repo.getSchedule(win);
    assert.deepEqual(schedule.staff.map((s) => [s.id, s.name]), [[staff.id, 'Sam']]);
    assert.deepEqual(schedule.staff[0].hours, [{ weekday: 1, start: '09:00', end: '17:00' }]);
    assert.equal(schedule.bookings.length, 1);
    assert.equal(schedule.bookings[0].startMs, Date.parse('2026-11-30T07:00:00Z'));
    const empty = await repo.getSchedule({ ...win, fromMs: Date.parse('2026-12-02T00:00:00Z'), toMs: Date.parse('2026-12-03T00:00:00Z') });
    assert.equal(empty.bookings.length, 0);
  });

  t('overlapping bookings for one staff member are refused, back-to-back is fine', async (repo) => {
    const { customer, service, staff } = await basics(repo);
    const book = (a, b) => repo.createBooking({ customerId: customer.id, staffId: staff.id, serviceId: service.id, startsAt: a, endsAt: b });
    await book('2026-11-30T07:00:00.000Z', '2026-11-30T07:30:00.000Z');
    await assert.rejects(book('2026-11-30T07:15:00.000Z', '2026-11-30T07:45:00.000Z'), (e) => e.code === 'SLOT_TAKEN');
    await assert.rejects(book('2026-11-30T06:45:00.000Z', '2026-11-30T07:15:00.000Z'), (e) => e.code === 'SLOT_TAKEN');
    await book('2026-11-30T07:30:00.000Z', '2026-11-30T08:00:00.000Z');          // starts exactly when the other ends
  });

  t('simultaneous requests for the same slot: exactly one wins', async (repo) => {
    const { customer, service, staff } = await basics(repo);
    const attempts = await Promise.allSettled(Array.from({ length: 8 }, () => repo.createBooking({
      customerId: customer.id, staffId: staff.id, serviceId: service.id,
      startsAt: '2026-12-07T07:00:00.000Z', endsAt: '2026-12-07T07:30:00.000Z' })));
    assert.equal(attempts.filter((a) => a.status === 'fulfilled').length, 1);
    assert.ok(attempts.filter((a) => a.status === 'rejected').every((a) => a.reason.code === 'SLOT_TAKEN'));
  });

  t('cancelling frees the time again', async (repo) => {
    const { customer, service, staff } = await basics(repo);
    const first = await repo.createBooking({ customerId: customer.id, staffId: staff.id, serviceId: service.id,
      startsAt: '2026-11-30T07:00:00.000Z', endsAt: '2026-11-30T07:30:00.000Z' });
    const cancelled = await repo.setBookingStatus(first.id, 'CANCELLED', '2026-11-29T10:00:00.000Z');
    assert.equal(cancelled.status, 'CANCELLED');
    await repo.createBooking({ customerId: customer.id, staffId: staff.id, serviceId: service.id,
      startsAt: '2026-11-30T07:00:00.000Z', endsAt: '2026-11-30T07:30:00.000Z' });
  });

  t('bookings come back joined with names and filterable', async (repo) => {
    const { customer, service, staff } = await basics(repo);
    const b = await repo.createBooking({ customerId: customer.id, staffId: staff.id, serviceId: service.id,
      startsAt: '2026-11-30T07:00:00.000Z', endsAt: '2026-11-30T07:30:00.000Z', notes: 'hello', via: 'ASSISTANT' });
    assert.equal(b.serviceName, 'Cut');
    assert.equal(b.staffName, 'Sam');
    assert.equal(b.customerName, 'Cee');
    assert.equal(b.createdVia, 'ASSISTANT');
    assert.equal((await repo.getBooking(b.id)).notes, 'hello');
    assert.equal((await repo.listBookingsForCustomer(customer.id)).length, 1);
    const win = { fromMs: Date.parse('2026-11-30T00:00:00Z'), toMs: Date.parse('2026-12-01T00:00:00Z') };
    assert.equal((await repo.listBookings(win)).length, 1);
    assert.equal((await repo.listBookings({ ...win, status: 'CANCELLED' })).length, 0);
    const stats = await repo.stats(win);
    assert.equal(stats.byStatus.CONFIRMED, 1);
    assert.deepEqual(stats.topServices, [{ name: 'Cut', count: 1 }]);
    await assert.rejects(repo.setBookingStatus(99999, 'COMPLETED'), (e) => e.code === 'NOT_FOUND');
  });

  t('categories, service details, staff links, files, notifications, chat and sign-in codes', async (repo) => {
    const boss = await repo.createUser({ email: 'boss@example.com', passwordHash: 'x', fullName: 'Boss', role: 'OWNER' });
    const host = await repo.createUser({ email: 'host@example.com', passwordHash: 'x', fullName: 'Host', role: 'ADMIN' });
    const cust = await repo.createUser({ email: 'cust@example.com', passwordHash: 'x', fullName: 'Cust', verified: false });
    assert.equal(cust.emailVerifiedAt, null);
    assert.ok((await repo.markEmailVerified(cust.id)).emailVerifiedAt);
    assert.equal((await repo.setUserRole(host.id, 'ADMIN')).role, 'ADMIN');
    assert.deepEqual((await repo.listUsersByRole(['OWNER'])).map((u) => u.email), ['boss@example.com']);
    const person = await repo.createStaff({ name: 'Host', userId: host.id });
    assert.equal((await repo.findStaffByUserId(host.id)).id, person.id);
    assert.equal(await repo.findStaffByUserId(cust.id), undefined);

    const cat = await repo.createCategory({ name: 'Hair', icon: 'scissors' });
    await assert.rejects(repo.createCategory({ name: 'hair' }), (e) => e.code === 'NAME_TAKEN');
    const s = await repo.createService({ name: 'Press', durationMinutes: 60, priceCents: 5000, categoryId: cat.id, keywords: 'a, b',
      linkText: 'Pay', linkUrl: 'https://x.example.com', showMinutes: false, createdBy: host.id });
    assert.deepEqual([s.categoryId, s.keywords, s.linkText, s.linkUrl, s.showMinutes, s.createdBy], [cat.id, 'a, b', 'Pay', 'https://x.example.com', false, host.id]);
    const changed = await repo.updateService(s.id, { categoryId: null, linkUrl: '', showMinutes: true });
    assert.deepEqual([changed.categoryId, changed.linkUrl, changed.showMinutes, changed.keywords], [null, '', true, 'a, b']);
    assert.equal((await repo.updateService(s.id, { categoryId: cat.id })).categoryId, cat.id);
    const m1 = await repo.addMedia({ serviceId: s.id, kind: 'IMAGE', contentType: 'image/png', data: Buffer.from([1, 2, 3]) });
    await repo.addMedia({ serviceId: s.id, kind: 'VIDEO_LINK', url: 'https://v.example.com' });
    const captioned = await repo.addMedia({ serviceId: s.id, kind: 'IMAGE', contentType: 'image/png', data: Buffer.from('x'), description: 'Front desk' });
    assert.equal(captioned.description, 'Front desk');
    await repo.setPoster(captioned.id);
    assert.deepEqual((await repo.listMedia([s.id])).map((m) => m.id)[0], captioned.id, 'the poster comes first');
    await assert.rejects(repo.setPoster(999999), (e) => e.code === 'NOT_FOUND');
    assert.equal((await repo.listMedia([s.id])).find((m) => m.id === captioned.id).description, 'Front desk');
    assert.ok(await repo.addNotification({ userId: boss.id, kind: 'REMINDER', title: 'a', key: 'k1' }));
    assert.equal(await repo.addNotification({ userId: boss.id, kind: 'REMINDER', title: 'a', key: 'k1' }), null, 'same key is stored once');
    assert.equal(await repo.countMedia(s.id), 3);
    assert.deepEqual([...(await repo.getMedia(m1.id)).data], [1, 2, 3]);
    assert.deepEqual((await repo.listMedia([s.id])).map((m) => m.kind), ['IMAGE', 'IMAGE', 'VIDEO_LINK']);
    await repo.deleteMedia(m1.id);
    await assert.rejects(repo.deleteMedia(m1.id), (e) => e.code === 'NOT_FOUND');
    await repo.deleteCategory(cat.id);
    assert.equal((await repo.getService(s.id)).categoryId, null);

    const n = await repo.addNotification({ userId: cust.id, kind: 'BOOKING', title: 'Hello', body: 'b' });
    await repo.addNotification({ userId: cust.id, kind: 'CHAT', title: 'Second' });
    assert.equal(await repo.countUnread(cust.id), 2);
    assert.deepEqual((await repo.listNotifications(cust.id)).map((x) => x.title), ['Second', 'Hello']);
    await repo.markNotificationsRead(cust.id, [n.id]);
    assert.equal(await repo.countUnread(cust.id), 1);
    await repo.markNotificationsRead(cust.id);
    assert.equal(await repo.countUnread(cust.id), 0);

    const t = await repo.findOrCreateThread({ customerId: cust.id, adminId: host.id, serviceId: s.id });
    assert.equal((await repo.findOrCreateThread({ customerId: cust.id, adminId: host.id, serviceId: s.id })).id, t.id);
    const general = await repo.findOrCreateThread({ customerId: cust.id, adminId: host.id });
    assert.notEqual(general.id, t.id);
    assert.equal((await repo.findOrCreateThread({ customerId: cust.id, adminId: host.id })).id, general.id);
    const first = await repo.addMessage({ threadId: t.id, senderId: cust.id, body: 'Hi' });
    let row = (await repo.listThreads({ adminId: host.id })).find((x) => x.id === t.id);
    assert.deepEqual([row.lastBody, row.unreadForAdmin, row.unreadForCustomer, row.serviceName, row.customerName], ['Hi', 1, 0, 'Press', 'Cust']);
    await repo.markThreadRead(t.id, 'admin');
    await repo.addMessage({ threadId: t.id, senderId: host.id, body: 'Hello' });
    row = (await repo.listThreads({ customerId: cust.id })).find((x) => x.id === t.id);
    assert.deepEqual([row.unreadForAdmin, row.unreadForCustomer], [0, 1]);
    assert.deepEqual((await repo.listMessages(t.id, first.id)).map((m) => m.body), ['Hello']);
    assert.equal((await repo.countOpenThreadsByAdmin()).get(host.id), 2);

    const code = await repo.saveLoginCode({ userId: cust.id, codeHash: 'h1', expiresAtMs: Date.now() + 1000 });
    const code2 = await repo.saveLoginCode({ userId: cust.id, codeHash: 'h2', expiresAtMs: Date.now() + 1000 });
    assert.equal(await repo.getLoginCode(code.id), undefined, 'a new code replaces the old one');
    await repo.bumpLoginCodeAttempts(code2.id);
    assert.deepEqual([(await repo.getLoginCode(code2.id)).attempts, (await repo.getLoginCode(code2.id)).codeHash], [1, 'h2']);
    await repo.deleteLoginCode(code2.id);
    assert.equal(await repo.getLoginCode(code2.id), undefined);
    await repo.createUser({ email: 'u2@example.com', passwordHash: 'x', fullName: 'U2', verified: false });
    const u2 = await repo.findUserByEmail('u2@example.com');
    assert.equal((await repo.resetUnverifiedUser(u2.id, { fullName: 'New', passwordHash: 'y' })).fullName, 'New');
    await assert.rejects(repo.resetUnverifiedUser(cust.id, { fullName: 'x', passwordHash: 'y' }), (e) => e.code === 'NOT_FOUND');
  });
}
