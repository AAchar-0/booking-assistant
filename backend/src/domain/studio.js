// The studio side of the business: categories, pictures and videos, who looks after which calendar, and chat.
// No HTTP and no SQL in here, like bookingService.js: it talks to the repository only.
import { badRequest, conflict, forbidden, notFound } from '../http/errors.js';
import { RepoError } from '../repo/RepoError.js';

export const ICONS = ['tag', 'scissors', 'heart', 'sparkle', 'camera', 'book', 'music', 'home', 'leaf', 'star', 'tools', 'users'];
const DEFAULT_HOURS = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, start: '09:00', end: '17:00' })).concat([{ weekday: 6, start: '09:00', end: '13:00' }]);

export const isStaffRole = (user) => user?.role === 'ADMIN' || user?.role === 'OWNER';

// What a file must look like inside, whatever its name or its claimed type says.
function sniff(buffer) {
  const b = buffer;
  if (b.length > 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { kind: 'IMAGE', type: 'image/jpeg' };
  if (b.length > 12 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { kind: 'IMAGE', type: 'image/png' };
  if (b.length > 12 && b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return { kind: 'IMAGE', type: 'image/webp' };
  if (b.length > 12 && b.subarray(4, 8).toString() === 'ftyp') return { kind: 'VIDEO', type: 'video/mp4' };
  if (b.length > 12 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { kind: 'VIDEO', type: 'video/webm' };
  return null;
}
export const LIMITS = { imageBytes: 1_000_000, videoBytes: 8_000_000, perService: 8 };

export function createStudioService({ repo, config }) {
  /** Every admin and the owner gets a calendar of their own. Created the first time it is needed. */
  async function ensureStaff(user) {
    let person = await repo.findStaffByUserId(user.id);
    if (!person) {
      person = await repo.createStaff({ name: user.fullName, userId: user.id });
      await repo.setStaffHours(person.id, DEFAULT_HOURS);
    }
    return person;
  }

  /** Which staff calendars this person may see: the owner sees all (null), an admin sees only their own. */
  async function calendarScope(user) {
    if (user.role === 'OWNER') return null;
    const person = await repo.findStaffByUserId(user.id);
    return person ? [person.id] : [];
  }

  async function mayEditService(user, serviceId) {
    const service = await repo.getService(serviceId);
    if (!service) throw notFound('Service not found.');
    if (user.role !== 'OWNER' && service.createdBy !== user.id) throw forbidden('You can only change services you added.');
    return service;
  }

  // ---- chat
  async function chooseAdmin(serviceId) {
    if (serviceId) {
      const service = await repo.getService(serviceId);
      if (!service || !service.active) throw notFound('That service does not exist.');
      const owner = service.createdBy ? await repo.findUserById(service.createdBy) : null;
      if (owner && isStaffRole(owner)) return owner.id;               // the person who posted the service answers questions about it
    }
    // General questions: the admin with the fewest conversations so far; the owner when there are no admins.
    const admins = await repo.listUsersByRole(['ADMIN']);
    const pool = admins.length ? admins : await repo.listUsersByRole(['OWNER']);
    if (!pool.length) throw conflict('NO_ADMIN', 'Nobody is available to chat right now.');
    const load = await repo.countOpenThreadsByAdmin();
    pool.sort((a, b) => (load.get(a.id) ?? 0) - (load.get(b.id) ?? 0) || a.id - b.id);
    return pool[0].id;
  }

  const may = (thread, user) => thread && (user.role === 'OWNER' || thread.customerId === user.id || thread.adminId === user.id);
  const sideOf = (thread, user) => (thread.customerId === user.id ? 'customer' : thread.adminId === user.id ? 'admin' : null);

  return {
    ensureStaff, calendarScope, mayEditService,

    // ---- what customers see: services with their pictures, videos and category
    async catalog({ includeInactive = false, onlyCreatedBy } = {}) {
      let services = await repo.listServices({ includeInactive });
      if (onlyCreatedBy !== undefined) services = services.filter((s) => s.createdBy === onlyCreatedBy);
      const files = await repo.listMedia(services.map((s) => s.id));
      return services.map((s) => ({
        ...s, createdBy: undefined,
        media: files.filter((m) => m.serviceId === s.id).map((m) => ({ id: m.id, kind: m.kind, url: m.kind === 'VIDEO_LINK' ? m.url : '' })),
      }));
    },

    // ---- categories
    listCategories: () => repo.listCategories(),
    async createCategory({ name, icon }) {
      if (!ICONS.includes(icon)) throw badRequest('Some fields are not valid.', { icon: `must be one of: ${ICONS.join(', ')}` });
      try { return await repo.createCategory({ name, icon }); }
      catch (e) { if (e instanceof RepoError && e.code === 'NAME_TAKEN') throw conflict('NAME_TAKEN', 'There is already a category with that name.'); throw e; }
    },
    async deleteCategory(id) {
      try { await repo.deleteCategory(id); } catch (e) { if (e instanceof RepoError) throw notFound('Category not found.'); throw e; }
    },

    // ---- media
    async addUpload({ user, serviceId, data }) {
      await mayEditService(user, serviceId);
      if (!Buffer.isBuffer(data) || data.length === 0) throw badRequest('Send the file itself as the request body.');
      const found = sniff(data);
      if (!found) throw badRequest('Only JPEG, PNG or WebP pictures and MP4 or WebM videos are accepted.');
      if (found.kind === 'IMAGE' && data.length > LIMITS.imageBytes) throw badRequest('Pictures can be at most 1 MB. Make it smaller and try again.');
      if (found.kind === 'VIDEO' && data.length > LIMITS.videoBytes) throw badRequest('Uploaded videos can be at most 8 MB. For a longer video, add a link instead.');
      if ((await repo.countMedia(serviceId)) >= LIMITS.perService) throw conflict('TOO_MANY_FILES', `A service can have at most ${LIMITS.perService} pictures and videos.`);
      return repo.addMedia({ serviceId, kind: found.kind, contentType: found.type, data });
    },
    async addVideoLink({ user, serviceId, url }) {
      await mayEditService(user, serviceId);
      if ((await repo.countMedia(serviceId)) >= LIMITS.perService) throw conflict('TOO_MANY_FILES', `A service can have at most ${LIMITS.perService} pictures and videos.`);
      return repo.addMedia({ serviceId, kind: 'VIDEO_LINK', url });
    },
    async removeMedia({ user, mediaId }) {
      const m = await repo.getMedia(mediaId);
      if (!m) throw notFound('File not found.');
      await mayEditService(user, m.serviceId);
      await repo.deleteMedia(mediaId);
    },
    async getFile(mediaId) {
      const m = await repo.getMedia(mediaId);
      if (!m || !m.data) throw notFound('File not found.');
      const service = await repo.getService(m.serviceId);
      if (!service || !service.active) throw notFound('File not found.');     // hidden services keep their files private too
      return m;
    },

    // ---- people
    /** The owner gives an existing account the admin role. The new admin also gets a calendar. */
    async makeAdmin({ email }) {
      const person = await repo.findUserByEmail(email);
      if (!person) throw notFound('No account with that email. Ask them to create an account first.');
      if (person.role === 'OWNER') throw conflict('ALREADY_OWNER', 'That account is the owner already.');
      const updated = await repo.setUserRole(person.id, 'ADMIN');
      await ensureStaff(updated);
      return { id: updated.id, email: updated.email, fullName: updated.fullName, role: updated.role };
    },
    async removeAdmin({ id }) {
      const person = await repo.findUserById(id);
      if (!person || person.role !== 'ADMIN') throw notFound('Admin not found.');
      await repo.setUserRole(id, 'CUSTOMER');
    },
    async listAdmins() {
      return (await repo.listUsersByRole(['ADMIN', 'OWNER'])).map((u) => ({ id: u.id, email: u.email, fullName: u.fullName, role: u.role }));
    },

    // ---- chat
    async startThread({ user, serviceId }) {
      if (user.role !== 'CUSTOMER') throw forbidden('Only customers start a chat. Open one of your conversations to reply.');
      const adminId = await chooseAdmin(serviceId);
      return repo.findOrCreateThread({ customerId: user.id, adminId, serviceId: serviceId ?? null });
    },
    async listThreads(user) {
      const list = await repo.listThreads(user.role === 'OWNER' ? {} : user.role === 'ADMIN' ? { adminId: user.id } : { customerId: user.id });
      return list.map((t) => ({
        id: t.id, serviceId: t.serviceId, serviceName: t.serviceName, customerName: t.customerName, adminName: t.adminName,
        lastBody: t.lastBody, lastAt: t.lastAt, unread: sideOf(t, user) === 'customer' ? t.unreadForCustomer : sideOf(t, user) === 'admin' ? t.unreadForAdmin : 0,
        mine: sideOf(t, user) !== null,
      }));
    },
    async readThread({ user, threadId, afterId = 0 }) {
      const thread = await repo.getThread(threadId);
      if (!may(thread, user)) throw notFound('Conversation not found.');     // same answer as "not yours", so ids cannot be probed
      const messages = await repo.listMessages(threadId, afterId);
      const side = sideOf(thread, user);
      if (side) await repo.markThreadRead(threadId, side);
      return { messages: messages.map((m) => ({ id: m.id, mine: m.senderId === user.id, fromCustomer: m.senderId === thread.customerId, body: m.body, createdAt: m.createdAt })) };
    },
    async sendMessage({ user, threadId, body }) {
      const thread = await repo.getThread(threadId);
      if (!may(thread, user)) throw notFound('Conversation not found.');
      const message = await repo.addMessage({ threadId, senderId: user.id, body });
      const toCustomer = user.id !== thread.customerId;
      await repo.addNotification({
        userId: toCustomer ? thread.customerId : thread.adminId, kind: 'CHAT', title: `New message from ${user.fullName}`,
        body: body.length > 140 ? `${body.slice(0, 137)}...` : body,
      });
      return { id: message.id, mine: true, fromCustomer: !toCustomer, body: message.body, createdAt: message.createdAt };
    },
  };
}
