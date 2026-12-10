// PostgreSQL repository. Same methods as memoryRepo.js; this one stores data for real.
// Every query uses placeholders ($1, $2 ...) so user input is never glued into SQL text (that is what stops SQL injection).
// Double bookings are prevented by the DATABASE itself (an exclusion constraint, see db/migrations/001_init.sql),
// so even two requests arriving at the same instant cannot both win.
import pg from 'pg';
import { RepoError } from './RepoError.js';

const iso = (value) => (value instanceof Date ? value.toISOString() : value);

const mapUser = (r) => r && { id: r.id, email: r.email, passwordHash: r.password_hash, fullName: r.full_name, role: r.role, createdAt: iso(r.created_at), emailVerifiedAt: iso(r.email_verified_at), canManageServices: r.can_manage_services !== false };
const mapService = (r) => r && { id: r.id, name: r.name, description: r.description, durationMinutes: r.duration_minutes,
  priceCents: r.price_cents, currency: r.currency.trim(), active: r.active, categoryId: r.category_id, keywords: r.keywords,
  linkText: r.link_text, linkUrl: r.link_url, showMinutes: r.show_minutes, createdBy: r.created_by };
const mapBooking = (r) => r && { id: r.id, customerId: r.customer_id, staffId: r.staff_id, serviceId: r.service_id,
  startsAt: iso(r.starts_at), endsAt: iso(r.ends_at), status: r.status, notes: r.notes, createdVia: r.created_via,
  createdAt: iso(r.created_at), cancelledAt: iso(r.cancelled_at), serviceName: r.service_name, durationMinutes: r.duration_minutes,
  staffName: r.staff_name, staffUserId: r.staff_user_id ?? null, customerName: r.customer_name, customerEmail: r.customer_email };

const mapNote = (r) => r && { id: r.id, userId: r.user_id, kind: r.kind, title: r.title, body: r.body, bookingId: r.booking_id,
  createdAt: iso(r.created_at), readAt: iso(r.read_at) };
const mapThread = (r) => r && { id: r.id, customerId: r.customer_id, adminId: r.admin_id, serviceId: r.service_id,
  customerReadAtId: r.customer_read_msg, adminReadAtId: r.admin_read_msg, createdAt: iso(r.created_at) };

// A booking joined with the names people want to see.
const BOOKING_SELECT = `
  SELECT b.*, s.name AS service_name, s.duration_minutes, st.name AS staff_name, st.user_id AS staff_user_id, u.full_name AS customer_name, u.email AS customer_email
  FROM bookings b
  JOIN services s ON s.id = b.service_id
  JOIN staff st ON st.id = b.staff_id
  JOIN users u ON u.id = b.customer_id`;

export function createPgRepo(databaseUrl, { ssl } = {}) {
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    max: 10,
    // Hosted databases (Neon, Supabase, Render) require an encrypted connection.
    ssl: ssl ?? (/localhost|127\.0\.0\.1/.test(databaseUrl) ? false : { rejectUnauthorized: true }),
  });
  const q = (text, params) => pool.query(text, params);

  return {
    kind: 'postgres',
    pool,
    async ping() { await q('SELECT 1'); return true; },

    async createUser({ email, passwordHash, fullName, role = 'CUSTOMER', verified = true }) {
      try {
        const { rows } = await q(
          `INSERT INTO users (email, password_hash, full_name, role, email_verified_at) VALUES ($1, $2, $3, $4, CASE WHEN $5 THEN now() END) RETURNING *`,
          [email, passwordHash, fullName, role, verified]);
        return mapUser(rows[0]);
      } catch (e) {
        if (e.code === '23505') throw new RepoError('EMAIL_TAKEN');     // unique violation
        throw e;
      }
    },
    async findUserByEmail(email) {
      const { rows } = await q('SELECT * FROM users WHERE lower(email) = lower($1)', [email]);
      return mapUser(rows[0]);
    },
    async setCanManageServices(id, flag) {
      const { rows } = await q('UPDATE users SET can_manage_services = $2 WHERE id = $1 RETURNING *', [id, !!flag]);
      if (!rows.length) throw new RepoError('NOT_FOUND');
      return mapUser(rows[0]);
    },
    async findUserById(id) {
      const { rows } = await q('SELECT * FROM users WHERE id = $1', [id]);
      return mapUser(rows[0]);
    },

    async setUserRole(id, role) {
      const { rows } = await q('UPDATE users SET role = $2 WHERE id = $1 RETURNING *', [id, role]);
      if (!rows.length) throw new RepoError('NOT_FOUND');
      return mapUser(rows[0]);
    },
    async markEmailVerified(id) {
      return mapUser((await q('UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1 RETURNING *', [id])).rows[0]);
    },
    async resetUnverifiedUser(id, { fullName, passwordHash }) {
      const { rows } = await q('UPDATE users SET full_name = $2, password_hash = $3 WHERE id = $1 AND email_verified_at IS NULL RETURNING *', [id, fullName, passwordHash]);
      if (!rows.length) throw new RepoError('NOT_FOUND');
      return mapUser(rows[0]);
    },
    async listUsersByRole(roles) { return (await q('SELECT * FROM users WHERE role = ANY($1::text[]) ORDER BY id', [roles])).rows.map(mapUser); },

    async saveLoginCode({ userId, codeHash, expiresAtMs }) {
      await q('DELETE FROM login_codes WHERE user_id = $1', [userId]);
      const { rows } = await q('INSERT INTO login_codes (user_id, code_hash, expires_at) VALUES ($1, $2, $3) RETURNING *', [userId, codeHash, new Date(expiresAtMs)]);
      return { id: rows[0].id, userId, codeHash, expiresAtMs, attempts: 0 };
    },
    async getLoginCode(id) {
      const { rows } = await q('SELECT * FROM login_codes WHERE id = $1', [id]);
      const r = rows[0];
      return r && { id: r.id, userId: r.user_id, codeHash: r.code_hash, expiresAtMs: r.expires_at.getTime(), attempts: r.attempts };
    },
    async bumpLoginCodeAttempts(id) { await q('UPDATE login_codes SET attempts = attempts + 1 WHERE id = $1', [id]); },
    async deleteLoginCode(id) { await q('DELETE FROM login_codes WHERE id = $1', [id]); },

    async listCategories() { return (await q('SELECT id, name, icon FROM categories ORDER BY lower(name)')).rows; },
    async createCategory({ name, icon = 'tag' }) {
      try { return (await q('INSERT INTO categories (name, icon) VALUES ($1, $2) RETURNING id, name, icon', [name, icon])).rows[0]; }
      catch (e) { if (e.code === '23505') throw new RepoError('NAME_TAKEN'); throw e; }
    },
    async deleteCategory(id) {
      const r = await q('DELETE FROM categories WHERE id = $1', [id]);
      if (!r.rowCount) throw new RepoError('NOT_FOUND');
    },

    async listServices({ includeInactive = false } = {}) {
      const { rows } = await q(`SELECT * FROM services ${includeInactive ? '' : 'WHERE active'} ORDER BY id`);
      return rows.map(mapService);
    },
    async getService(id) {
      const { rows } = await q('SELECT * FROM services WHERE id = $1', [id]);
      return mapService(rows[0]);
    },
    async createService({ name, description = '', durationMinutes, priceCents, currency = 'KES', categoryId = null, keywords = '',
      linkText = '', linkUrl = '', showMinutes = true, createdBy = null }) {
      const { rows } = await q(
        `INSERT INTO services (name, description, duration_minutes, price_cents, currency, category_id, keywords, link_text, link_url, show_minutes, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
        [name, description, durationMinutes, priceCents, currency, categoryId, keywords, linkText, linkUrl, showMinutes, createdBy]);
      return mapService(rows[0]);
    },
    async updateService(id, c) {
      // COALESCE keeps the old value when a field was not supplied.
      const { rows } = await q(
        `UPDATE services SET name = COALESCE($2, name), description = COALESCE($3, description),
           duration_minutes = COALESCE($4, duration_minutes), price_cents = COALESCE($5, price_cents),
           currency = COALESCE($6, currency), active = COALESCE($7, active),
           category_id = CASE WHEN $8::boolean THEN $9::int ELSE category_id END, keywords = COALESCE($10, keywords),
           link_text = COALESCE($11, link_text), link_url = COALESCE($12, link_url), show_minutes = COALESCE($13, show_minutes)
         WHERE id = $1 RETURNING *`,
        [id, c.name ?? null, c.description ?? null, c.durationMinutes ?? null, c.priceCents ?? null, c.currency ?? null, c.active ?? null,
          c.categoryId !== undefined, c.categoryId ?? null, c.keywords ?? null, c.linkText ?? null, c.linkUrl ?? null, c.showMinutes ?? null]);
      if (rows.length === 0) throw new RepoError('NOT_FOUND');
      return mapService(rows[0]);
    },
    async createStaff({ name, userId = null }) {
      const { rows } = await q('INSERT INTO staff (name, user_id) VALUES ($1, $2) RETURNING id, name, active, user_id', [name, userId]);
      return { id: rows[0].id, name: rows[0].name, active: rows[0].active, userId: rows[0].user_id };
    },
    async findStaffByUserId(userId) {
      const r = (await q('SELECT id, name, active, user_id FROM staff WHERE user_id = $1', [userId])).rows[0];
      return r && { id: r.id, name: r.name, active: r.active, userId: r.user_id };
    },

    async addMedia({ serviceId, kind, contentType = '', data = null, url = '', description = '', poster = false }) {
      const r = (await q(
        `INSERT INTO service_media (service_id, kind, content_type, data, url, description, position)
         VALUES ($1, $2, $3, $4, $5, $6, (SELECT COUNT(*) FROM service_media WHERE service_id = $1)) RETURNING id, service_id, kind, content_type, url, description`,
        [serviceId, kind, contentType, data, url, description])).rows[0];
      if (poster) await q('UPDATE service_media SET poster = (id = $1) WHERE service_id = $2', [r.id, serviceId]);
      return { id: r.id, serviceId: r.service_id, kind: r.kind, contentType: r.content_type, url: r.url, description: r.description, poster: !!poster };
    },
    async listMedia(serviceIds) {
      if (!serviceIds.length) return [];
      return (await q('SELECT id, service_id, kind, content_type, url, description, poster FROM service_media WHERE service_id = ANY($1::int[]) ORDER BY poster DESC, position, id', [serviceIds]))
        .rows.map((r) => ({ id: r.id, serviceId: r.service_id, kind: r.kind, contentType: r.content_type, url: r.url, description: r.description, poster: r.poster }));
    },
    async getMedia(id) {
      const r = (await q('SELECT * FROM service_media WHERE id = $1', [id])).rows[0];
      return r && { id: r.id, serviceId: r.service_id, kind: r.kind, contentType: r.content_type, url: r.url, data: r.data };
    },
    async deleteMedia(id) { if (!(await q('DELETE FROM service_media WHERE id = $1', [id])).rowCount) throw new RepoError('NOT_FOUND'); },
    async setPoster(id) {
      const done = await q('UPDATE service_media SET poster = (id = $1) WHERE service_id = (SELECT service_id FROM service_media WHERE id = $1) RETURNING id', [id]);
      if (!done.rowCount) throw new RepoError('NOT_FOUND');
    },
    async countMedia(serviceId) { return (await q('SELECT COUNT(*)::int AS n FROM service_media WHERE service_id = $1', [serviceId])).rows[0].n; },
    async linkStaffService(staffId, serviceId) {
      await q('INSERT INTO staff_services (staff_id, service_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [staffId, serviceId]);
    },
    async setStaffHours(staffId, rowsIn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('DELETE FROM staff_hours WHERE staff_id = $1', [staffId]);
        for (const r of rowsIn) {
          await client.query('INSERT INTO staff_hours (staff_id, weekday, start_time, end_time) VALUES ($1, $2, $3, $4)',
            [staffId, r.weekday, r.start, r.end]);
        }
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    },

    async getSchedule({ serviceId, fromMs, toMs }) {
      const people = (await q(
        `SELECT st.id, st.name FROM staff st JOIN staff_services ss ON ss.staff_id = st.id
         WHERE ss.service_id = $1 AND st.active ORDER BY st.id`, [serviceId])).rows;
      const ids = people.map((p) => p.id);
      if (ids.length === 0) return { staff: [], bookings: [] };
      const hours = (await q(
        `SELECT staff_id, weekday, to_char(start_time, 'HH24:MI') AS start_hm, to_char(end_time, 'HH24:MI') AS end_hm
         FROM staff_hours WHERE staff_id = ANY($1::int[]) ORDER BY staff_id, weekday, start_time`, [ids])).rows;
      const booked = (await q(
        `SELECT staff_id, starts_at, ends_at FROM bookings
         WHERE staff_id = ANY($1::int[]) AND status IN ('CONFIRMED', 'COMPLETED')
           AND starts_at < $3 AND ends_at > $2`,
        [ids, new Date(fromMs), new Date(toMs)])).rows;
      return {
        staff: people.map((p) => ({ id: p.id, name: p.name,
          hours: hours.filter((h) => h.staff_id === p.id).map((h) => ({ weekday: h.weekday, start: h.start_hm, end: h.end_hm })) })),
        bookings: booked.map((b) => ({ staffId: b.staff_id, startMs: b.starts_at.getTime(), endMs: b.ends_at.getTime() })),
      };
    },

    async createBooking({ customerId, staffId, serviceId, startsAt, endsAt, notes = '', via = 'WEB' }) {
      try {
        const { rows } = await q(
          `INSERT INTO bookings (customer_id, staff_id, service_id, starts_at, ends_at, notes, created_via)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
          [customerId, staffId, serviceId, startsAt, endsAt, notes, via]);
        return this.getBooking(rows[0].id);
      } catch (e) {
        if (e.code === '23P01') throw new RepoError('SLOT_TAKEN');      // exclusion violation: someone booked it first
        throw e;
      }
    },
    async getBooking(id) {
      const { rows } = await q(`${BOOKING_SELECT} WHERE b.id = $1`, [id]);
      return mapBooking(rows[0]);
    },
    async listBookingsForCustomer(customerId) {
      const { rows } = await q(`${BOOKING_SELECT} WHERE b.customer_id = $1 ORDER BY b.starts_at`, [customerId]);
      return rows.map(mapBooking);
    },
    async listBookings({ fromMs, toMs, status, staffIds }) {
      const { rows } = await q(
        `${BOOKING_SELECT} WHERE b.starts_at >= $1 AND b.starts_at < $2 AND ($3::text IS NULL OR b.status = $3)
           AND ($4::int[] IS NULL OR b.staff_id = ANY($4::int[])) ORDER BY b.starts_at`,
        [new Date(fromMs), new Date(toMs), status ?? null, staffIds ?? null]);
      return rows.map(mapBooking);
    },
    async setBookingStatus(id, status, cancelledAtIso = null) {
      const { rows } = await q(
        `UPDATE bookings SET status = $2, cancelled_at = CASE WHEN $2 = 'CANCELLED' THEN $3::timestamptz ELSE cancelled_at END
         WHERE id = $1 RETURNING id`, [id, status, cancelledAtIso]);
      if (rows.length === 0) throw new RepoError('NOT_FOUND');
      return this.getBooking(id);
    },
    async stats({ fromMs, toMs }) {
      const range = [new Date(fromMs), new Date(toMs)];
      const byStatus = {};
      for (const r of (await q('SELECT status, COUNT(*)::int AS n FROM bookings WHERE starts_at >= $1 AND starts_at < $2 GROUP BY status', range)).rows) {
        byStatus[r.status] = r.n;
      }
      const top = (await q(
        `SELECT s.name, COUNT(*)::int AS n FROM bookings b JOIN services s ON s.id = b.service_id
         WHERE b.starts_at >= $1 AND b.starts_at < $2 AND b.status <> 'CANCELLED'
         GROUP BY s.name ORDER BY n DESC, s.name`, range)).rows;
      return { byStatus, topServices: top.map((r) => ({ name: r.name, count: r.n })) };
    },
    async countServices() {
      return (await q('SELECT COUNT(*)::int AS n FROM services')).rows[0].n;
    },

    async addNotification({ userId, kind, title, body = '', bookingId = null, key = null }) {
      const rows = (await q('INSERT INTO notifications (user_id, kind, title, body, booking_id, dedupe_key) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING RETURNING *',
        [userId, kind, title, body, bookingId, key])).rows;
      return rows.length ? mapNote(rows[0]) : null;
    },
    async listNotifications(userId, limit = 50) {
      return (await q('SELECT * FROM notifications WHERE user_id = $1 ORDER BY id DESC LIMIT $2', [userId, limit])).rows.map(mapNote);
    },
    async countUnread(userId) { return (await q('SELECT COUNT(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [userId])).rows[0].n; },
    async markNotificationsRead(userId, ids = null) {
      await q('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL AND ($2::int[] IS NULL OR id = ANY($2::int[]))', [userId, ids]);
    },

    async findOrCreateThread({ customerId, adminId, serviceId = null }) {
      await q(`INSERT INTO chat_threads (customer_id, admin_id, service_id) VALUES ($1, $2, $3) ON CONFLICT (customer_id, admin_id, COALESCE(service_id, 0)) DO NOTHING`,
        [customerId, adminId, serviceId]);
      return mapThread((await q('SELECT * FROM chat_threads WHERE customer_id = $1 AND admin_id = $2 AND COALESCE(service_id, 0) = $3', [customerId, adminId, serviceId ?? 0])).rows[0]);
    },
    async getThread(id) { return mapThread((await q('SELECT * FROM chat_threads WHERE id = $1', [id])).rows[0]); },
    async listThreads({ customerId, adminId }) {
      const { rows } = await q(
        `SELECT t.*, cu.full_name AS customer_name, ad.full_name AS admin_name, sv.name AS service_name,
                lm.body AS last_body, COALESCE(lm.created_at, t.created_at) AS last_at, lm.sender_id AS last_sender_id,
                (SELECT COUNT(*)::int FROM chat_messages m WHERE m.thread_id = t.id AND m.id > t.customer_read_msg AND m.sender_id <> t.customer_id) AS unread_for_customer,
                (SELECT COUNT(*)::int FROM chat_messages m WHERE m.thread_id = t.id AND m.id > t.admin_read_msg AND m.sender_id = t.customer_id) AS unread_for_admin
         FROM chat_threads t
         JOIN users cu ON cu.id = t.customer_id JOIN users ad ON ad.id = t.admin_id
         LEFT JOIN services sv ON sv.id = t.service_id
         LEFT JOIN LATERAL (SELECT body, created_at, sender_id FROM chat_messages WHERE thread_id = t.id ORDER BY id DESC LIMIT 1) lm ON TRUE
         WHERE ($1::int IS NULL OR t.customer_id = $1) AND ($2::int IS NULL OR t.admin_id = $2)
         ORDER BY last_at DESC`, [customerId ?? null, adminId ?? null]);
      return rows.map((r) => ({ ...mapThread(r), customerName: r.customer_name, adminName: r.admin_name, serviceName: r.service_name,
        lastBody: r.last_body ?? '', lastAt: iso(r.last_at), lastSenderId: r.last_sender_id,
        unreadForCustomer: r.unread_for_customer, unreadForAdmin: r.unread_for_admin }));
    },
    async countOpenThreadsByAdmin() {
      return new Map((await q('SELECT admin_id, COUNT(*)::int AS n FROM chat_threads GROUP BY admin_id')).rows.map((r) => [r.admin_id, r.n]));
    },
    async listMessages(threadId, afterId = 0) {
      return (await q('SELECT * FROM chat_messages WHERE thread_id = $1 AND id > $2 ORDER BY id', [threadId, afterId])).rows
        .map((r) => ({ id: r.id, threadId: r.thread_id, senderId: r.sender_id, body: r.body, createdAt: iso(r.created_at) }));
    },
    async addMessage({ threadId, senderId, body }) {
      const r = (await q('INSERT INTO chat_messages (thread_id, sender_id, body) VALUES ($1, $2, $3) RETURNING *', [threadId, senderId, body])).rows[0];
      return { id: r.id, threadId: r.thread_id, senderId: r.sender_id, body: r.body, createdAt: iso(r.created_at) };
    },
    async markThreadRead(threadId, who) {
      const column = who === 'customer' ? 'customer_read_msg' : 'admin_read_msg';
      await q(`UPDATE chat_threads SET ${column} = COALESCE((SELECT MAX(id) FROM chat_messages WHERE thread_id = $1), 0) WHERE id = $1`, [threadId]);
    },

    async close() { await pool.end(); },
  };
}
