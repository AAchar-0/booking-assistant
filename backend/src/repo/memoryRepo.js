// In-memory repository. It has TWO jobs:
//  1. fast, database-free tests of the business rules;
//  2. a "demo mode" so the app runs with `npm start` before any database exists.
// It implements exactly the same methods as pgRepo.js. A shared contract test (test/repo.contract.js) runs against
// both, so the two cannot drift apart. Data is lost when the process stops.
import { RepoError } from './RepoError.js';

const ACTIVE = new Set(['CONFIRMED', 'COMPLETED']);   // statuses that occupy the calendar

export function createMemoryRepo({ clock = () => Date.now() } = {}) {
  let nextId = { user: 1, service: 1, staff: 1, booking: 1, category: 1, media: 1, note: 1, thread: 1, message: 1, code: 1 };
  const users = [], services = [], staff = [], bookings = [];
  const categories = [], media = [], notifications = [], threads = [], messages = [], codes = [];
  const staffServices = new Set();          // "staffId:serviceId"
  const staffHours = new Map();             // staffId -> [{ weekday, start, end }]
  const clone = (x) => (x === undefined ? undefined : structuredClone(x));

  const view = (b) => {                     // a booking joined with names, like the SQL join in pgRepo
    const service = services.find((s) => s.id === b.serviceId);
    const person = staff.find((s) => s.id === b.staffId);
    const customer = users.find((u) => u.id === b.customerId);
    return clone({ ...b, serviceName: service?.name, durationMinutes: service?.durationMinutes, staffName: person?.name,
      staffUserId: person?.userId ?? null, customerName: customer?.fullName, customerEmail: customer?.email });
  };

  return {
    kind: 'memory',
    async ping() { return true; },

    // ---- users
    async createUser({ email, passwordHash, fullName, role = 'CUSTOMER', verified = true }) {
      if (users.some((u) => u.email.toLowerCase() === email.toLowerCase())) throw new RepoError('EMAIL_TAKEN');
      const user = { id: nextId.user++, email, passwordHash, fullName, role, createdAt: new Date().toISOString(), emailVerifiedAt: verified ? new Date().toISOString() : null, canManageServices: true };
      users.push(user);
      return clone(user);
    },
    async findUserByEmail(email) { return clone(users.find((u) => u.email.toLowerCase() === email.toLowerCase())); },
    async setCanManageServices(id, flag) { const u = users.find((x) => x.id === id); if (!u) throw new RepoError('NOT_FOUND'); u.canManageServices = !!flag; return clone(u); },
    async findUserById(id) { return clone(users.find((u) => u.id === id)); },
    async setUserRole(id, role) { const u = users.find((x) => x.id === id); if (!u) throw new RepoError('NOT_FOUND'); u.role = role; return clone(u); },
    async markEmailVerified(id) { const u = users.find((x) => x.id === id); if (u && !u.emailVerifiedAt) u.emailVerifiedAt = new Date().toISOString(); return clone(u); },
    async resetUnverifiedUser(id, { fullName, passwordHash }) {
      const u = users.find((x) => x.id === id);
      if (!u || u.emailVerifiedAt) throw new RepoError('NOT_FOUND');
      Object.assign(u, { fullName, passwordHash });
      return clone(u);
    },
    async listUsersByRole(roles) { return clone(users.filter((u) => roles.includes(u.role))); },

    // ---- sign-in codes (only a hash is kept)
    async saveLoginCode({ userId, codeHash, expiresAtMs }) {
      for (let i = codes.length - 1; i >= 0; i--) if (codes[i].userId === userId) codes.splice(i, 1);   // a new code replaces the old one
      const c = { id: nextId.code++, userId, codeHash, expiresAtMs, attempts: 0, createdAtMs: Date.now() };
      codes.push(c); return clone(c);
    },
    async getLoginCode(id) { return clone(codes.find((c) => c.id === id)); },
    async bumpLoginCodeAttempts(id) { const c = codes.find((x) => x.id === id); if (c) c.attempts += 1; },
    async deleteLoginCode(id) { const i = codes.findIndex((c) => c.id === id); if (i >= 0) codes.splice(i, 1); },

    // ---- categories
    async listCategories() { return clone(categories.slice().sort((a, b) => a.name.localeCompare(b.name))); },
    async createCategory({ name, icon = 'tag' }) {
      if (categories.some((c) => c.name.toLowerCase() === name.toLowerCase())) throw new RepoError('NAME_TAKEN');
      const c = { id: nextId.category++, name, icon }; categories.push(c); return clone(c);
    },
    async deleteCategory(id) {
      const i = categories.findIndex((c) => c.id === id);
      if (i < 0) throw new RepoError('NOT_FOUND');
      categories.splice(i, 1);
      for (const sv of services) if (sv.categoryId === id) sv.categoryId = null;
    },

    // ---- services and staff
    async listServices({ includeInactive = false } = {}) {
      return clone(services.filter((s) => includeInactive || s.active).sort((a, b) => a.id - b.id));
    },
    async getService(id) { return clone(services.find((s) => s.id === id)); },
    async createService({ name, description = '', durationMinutes, priceCents, currency = 'KES', categoryId = null, keywords = '',
      linkText = '', linkUrl = '', showMinutes = true, createdBy = null }) {
      const service = { id: nextId.service++, name, description, durationMinutes, priceCents, currency, active: true,
        categoryId, keywords, linkText, linkUrl, showMinutes, createdBy };
      services.push(service);
      return clone(service);
    },
    async updateService(id, changes) {
      const service = services.find((s) => s.id === id);
      if (!service) throw new RepoError('NOT_FOUND');
      for (const key of ['name', 'description', 'durationMinutes', 'priceCents', 'currency', 'active', 'categoryId', 'keywords', 'linkText', 'linkUrl', 'showMinutes']) {
        if (changes[key] !== undefined) service[key] = changes[key];
      }
      return clone(service);
    },
    async createStaff({ name, userId = null }) { const s = { id: nextId.staff++, name, active: true, userId }; staff.push(s); return clone(s); },
    async findStaffByUserId(userId) { return clone(staff.find((s) => s.userId === userId)); },

    // ---- pictures and videos of a service
    async addMedia({ serviceId, kind, contentType = '', data = null, url = '', description = '', poster = false }) {
      const position = media.filter((m) => m.serviceId === serviceId).length;
      const m = { id: nextId.media++, serviceId, kind, contentType, data: data ? Buffer.from(data) : null, url, description, poster: false, position };
      media.push(m);
      if (poster) for (const x of media) if (x.serviceId === serviceId) x.poster = x.id === m.id;
      return clone({ ...m, data: undefined });
    },
    async listMedia(serviceIds) {
      return media.filter((m) => serviceIds.includes(m.serviceId)).sort((a, b) => Number(b.poster) - Number(a.poster) || a.position - b.position || a.id - b.id)
        .map((m) => ({ id: m.id, serviceId: m.serviceId, kind: m.kind, contentType: m.contentType, url: m.url, description: m.description ?? '', poster: !!m.poster }));
    },
    async setPoster(id) {
      const m = media.find((x) => x.id === id); if (!m) throw new RepoError('NOT_FOUND');
      for (const x of media) if (x.serviceId === m.serviceId) x.poster = x.id === id;
    },
    async getMedia(id) { const m = media.find((x) => x.id === id); return m && { ...m, data: m.data ? Buffer.from(m.data) : null }; },
    async deleteMedia(id) { const i = media.findIndex((m) => m.id === id); if (i < 0) throw new RepoError('NOT_FOUND'); media.splice(i, 1); },
    async countMedia(serviceId) { return media.filter((m) => m.serviceId === serviceId).length; },
    async linkStaffService(staffId, serviceId) { staffServices.add(`${staffId}:${serviceId}`); },
    async setStaffHours(staffId, rows) { staffHours.set(staffId, clone(rows)); },

    // ---- scheduling data for one service and one time window
    async getSchedule({ serviceId, fromMs, toMs }) {
      const people = staff.filter((s) => s.active && staffServices.has(`${s.id}:${serviceId}`)).sort((a, b) => a.id - b.id);
      return {
        staff: people.map((p) => ({ id: p.id, name: p.name, hours: clone(staffHours.get(p.id) ?? []) })),
        bookings: bookings
          .filter((b) => people.some((p) => p.id === b.staffId) && ACTIVE.has(b.status)
            && Date.parse(b.startsAt) < toMs && Date.parse(b.endsAt) > fromMs)
          .map((b) => ({ staffId: b.staffId, startMs: Date.parse(b.startsAt), endMs: Date.parse(b.endsAt) })),
      };
    },

    // ---- bookings
    async createBooking({ customerId, staffId, serviceId, startsAt, endsAt, notes = '', via = 'WEB' }) {
      // No `await` between the check and the insert, so in a single Node process this is atomic.
      const clash = bookings.some((b) => b.staffId === staffId && ACTIVE.has(b.status)
        && Date.parse(startsAt) < Date.parse(b.endsAt) && Date.parse(b.startsAt) < Date.parse(endsAt));
      if (clash) throw new RepoError('SLOT_TAKEN');
      const booking = { id: nextId.booking++, customerId, staffId, serviceId, startsAt, endsAt, status: 'CONFIRMED',
        notes, createdVia: via, createdAt: new Date(clock()).toISOString(), cancelledAt: null };
      bookings.push(booking);
      return view(booking);
    },
    async getBooking(id) { const b = bookings.find((x) => x.id === id); return b ? view(b) : undefined; },
    async listBookingsForCustomer(customerId) {
      return bookings.filter((b) => b.customerId === customerId).sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)).map(view);
    },
    async listBookings({ fromMs, toMs, status, staffIds }) {
      return bookings
        .filter((b) => Date.parse(b.startsAt) >= fromMs && Date.parse(b.startsAt) < toMs && (!status || b.status === status)
          && (!staffIds || staffIds.includes(b.staffId)))
        .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)).map(view);
    },
    async setBookingStatus(id, status, cancelledAtIso = null) {
      const b = bookings.find((x) => x.id === id);
      if (!b) throw new RepoError('NOT_FOUND');
      b.status = status;
      b.cancelledAt = status === 'CANCELLED' ? cancelledAtIso : b.cancelledAt;
      return view(b);
    },
    async stats({ fromMs, toMs }) {
      const inRange = bookings.filter((b) => Date.parse(b.startsAt) >= fromMs && Date.parse(b.startsAt) < toMs);
      const byStatus = {};
      const byService = new Map();
      for (const b of inRange) {
        byStatus[b.status] = (byStatus[b.status] ?? 0) + 1;
        if (b.status !== 'CANCELLED') {
          const name = services.find((s) => s.id === b.serviceId)?.name ?? 'Unknown';
          byService.set(name, (byService.get(name) ?? 0) + 1);
        }
      }
      return { byStatus, topServices: [...byService].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)) };
    },
    async countServices() { return services.length; },

    // ---- notifications
    async addNotification({ userId, kind, title, body = '', bookingId = null, key = null }) {
      if (key && notifications.some((x) => x.userId === userId && x.key === key)) return null;
      const n = { key, id: nextId.note++, userId, kind, title, body, bookingId, createdAt: new Date().toISOString(), readAt: null };
      notifications.push(n); return clone(n);
    },
    async listNotifications(userId, limit = 50) { return clone(notifications.filter((n) => n.userId === userId).sort((a, b) => b.id - a.id).slice(0, limit)); },
    async countUnread(userId) { return notifications.filter((n) => n.userId === userId && !n.readAt).length; },
    async markNotificationsRead(userId, ids = null) {
      for (const n of notifications) if (n.userId === userId && !n.readAt && (!ids || ids.includes(n.id))) n.readAt = new Date().toISOString();
    },

    // ---- chat
    async findOrCreateThread({ customerId, adminId, serviceId = null }) {
      let t = threads.find((x) => x.customerId === customerId && x.adminId === adminId && (x.serviceId ?? 0) === (serviceId ?? 0));
      if (!t) { t = { id: nextId.thread++, customerId, adminId, serviceId, customerReadAtId: 0, adminReadAtId: 0, createdAt: new Date().toISOString() }; threads.push(t); }
      return clone(t);
    },
    async getThread(id) { return clone(threads.find((t) => t.id === id)); },
    async listThreads({ customerId, adminId }) {
      return threads.filter((t) => (customerId === undefined || t.customerId === customerId) && (adminId === undefined || t.adminId === adminId))
        .map((t) => {
          const mine = messages.filter((m) => m.threadId === t.id);
          const last = mine.at(-1);
          const customer = users.find((u) => u.id === t.customerId), admin = users.find((u) => u.id === t.adminId);
          return clone({ ...t, customerName: customer?.fullName, adminName: admin?.fullName,
            serviceName: services.find((s) => s.id === t.serviceId)?.name ?? null,
            lastBody: last?.body ?? '', lastAt: last?.createdAt ?? t.createdAt, lastSenderId: last?.senderId ?? null,
            unreadForCustomer: mine.filter((m) => m.id > t.customerReadAtId && m.senderId !== t.customerId).length,
            unreadForAdmin: mine.filter((m) => m.id > t.adminReadAtId && m.senderId === t.customerId).length });
        }).sort((a, b) => Date.parse(b.lastAt) - Date.parse(a.lastAt));
    },
    async countOpenThreadsByAdmin() {
      const out = new Map(); for (const t of threads) out.set(t.adminId, (out.get(t.adminId) ?? 0) + 1); return out;
    },
    async listMessages(threadId, afterId = 0) { return clone(messages.filter((m) => m.threadId === threadId && m.id > afterId)); },
    async addMessage({ threadId, senderId, body }) {
      const m = { id: nextId.message++, threadId, senderId, body, createdAt: new Date().toISOString() }; messages.push(m); return clone(m);
    },
    async markThreadRead(threadId, who) {
      const t = threads.find((x) => x.id === threadId); if (!t) return;
      const lastId = messages.filter((m) => m.threadId === threadId).at(-1)?.id ?? 0;
      if (who === 'customer') t.customerReadAtId = lastId; else t.adminReadAtId = lastId;
    },
    async close() {},
  };
}
