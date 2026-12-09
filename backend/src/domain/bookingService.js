// The business rules of the booking system. No HTTP and no SQL in here: it talks to a repository (database)
// and returns plain objects, so the same rules serve the website AND the AI assistant.
import { computeSlots, dayRangeUtc, groupByStart } from './availability.js';
import { addDays, daysBetween, todayIn, utcToLocal } from '../time/zones.js';
import { conflict, forbidden, notFound, badRequest } from '../http/errors.js';
import { RepoError } from '../repo/RepoError.js';

const MINUTE = 60_000;
const HOUR = 3_600_000;

export function createBookingService({ repo, config, clock = () => Date.now() }) {
  const tz = config.business.timezone;
  const rules = config.booking;

  /** Everything needed to answer "what is free on this date for this service?" */
  async function dayContext(serviceId, date) {
    const service = await repo.getService(serviceId);
    if (!service || !service.active) throw notFound('That service does not exist.');

    const now = clock();
    const today = todayIn(tz, now);
    if (daysBetween(today, date) < 0) throw badRequest('That date is in the past.');
    if (daysBetween(today, date) > rules.maxDaysAhead) {
      throw badRequest(`Bookings open up to ${rules.maxDaysAhead} days ahead.`);
    }
    const { fromMs, toMs } = dayRangeUtc(date, tz);
    const schedule = await repo.getSchedule({ serviceId, fromMs, toMs });
    const slots = computeSlots({
      date, timeZone: tz, durationMinutes: service.durationMinutes, staff: schedule.staff, bookings: schedule.bookings,
      nowMs: now, stepMinutes: rules.slotStepMinutes, minNoticeMinutes: rules.minNoticeMinutes,
    });
    return { service, schedule, slots };
  }

  const DEMO_LINE = 'Demo project: this is not a real booking.';
  const presentBooking = (b) => ({
    id: b.id, serviceId: b.serviceId, serviceName: b.serviceName, staffName: b.staffName,
    startsAt: b.startsAt, endsAt: b.endsAt, status: b.status, notes: b.notes, createdVia: b.createdVia,
    local: utcToLocal(Date.parse(b.startsAt), tz),
    demoNotice: config.demoNotice ? DEMO_LINE : '',
  });

  // What a booking says in words, for notifications: "Standard session on Fri 27 Nov at 10:00 (Africa/Nairobi)".
  const describe = (b) => {
    const local = utcToLocal(Date.parse(b.startsAt), tz);
    const day = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
      .format(new Date(`${local.date}T00:00:00Z`)).replace(/,/g, '');
    return `${b.serviceName} on ${day} at ${local.time} (${tz})`;
  };

  // Everyone who needs to know about a booking: the customer, the admin whose calendar it is, and the owner.
  async function tellAbout(b, args) {
    try { await tellAboutUnsafe(b, args); } catch (e) { console.error('Could not save notifications:', e.message); }   // never undo a booking over a message
  }
  async function tellAboutUnsafe(b, { customerTitle, customerBody, staffTitle }) {
    await repo.addNotification({ userId: b.customerId, kind: 'BOOKING', title: customerTitle,
      body: [customerBody, config.demoNotice ? DEMO_LINE : ''].filter(Boolean).join(' '), bookingId: b.id });
    const people = new Set();
    if (b.staffUserId) people.add(b.staffUserId);
    for (const o of await repo.listUsersByRole(['OWNER'])) people.add(o.id);
    people.delete(b.customerId);
    for (const userId of people) {
      await repo.addNotification({ userId, kind: 'BOOKING', title: staffTitle, body: `${describe(b)}. Customer: ${b.customerName}.`, bookingId: b.id });
    }
  }

  // ---- reminders: 3 days, 1 day and 30 minutes before a booking. Sent when the person's app next asks for notifications
  // (so no background timer is needed on sleeping free hosting). Only the latest stage that applies is sent, and a stage is skipped
  // when the booking was made after it had already passed. Each reminder has a key so it is never sent twice.
  const STAGES = [
    { id: '30m', ms: 30 * 60 * 1000, left: '30 minutes', when: 'in 30 minutes' },
    { id: '1d', ms: 24 * HOUR, left: '1 day', when: 'tomorrow' },
    { id: '3d', ms: 72 * HOUR, left: '3 days', when: 'in 3 days' },
  ];
  const stageFor = (b, now) => {
    const toGo = Date.parse(b.startsAt) - now;
    if (toGo <= 0) return null;
    const stage = STAGES.find((x) => toGo <= x.ms);
    if (!stage) return null;
    return Date.parse(b.createdAt) < Date.parse(b.startsAt) - stage.ms ? stage : null;
  };

  // The service's own button (text and link) goes with the booking, so the customer sees it on the booking view.
  async function withLink(presented) {
    const s = await repo.getService(presented.serviceId);
    return { ...presented, link: s && s.linkUrl ? { text: s.linkText || 'Open link', url: s.linkUrl } : null };
  }

  return {
    presentBooking,

    /** Creates any reminders that are due for this person. Safe to call often. */
    async sendDueReminders(user) {
      try {
        const now = clock();
        let mine = [];
        let asStaff = false;
        if (user.role === 'CUSTOMER') mine = await repo.listBookingsForCustomer(user.id);
        else {
          const staff = await repo.findStaffByUserId(user.id);
          if (staff) { asStaff = true; mine = await repo.listBookings({ fromMs: now, toMs: now + 73 * HOUR, status: 'CONFIRMED', staffIds: [staff.id] }); }
        }
        for (const b of mine) {
          if (b.status !== 'CONFIRMED') continue;
          const stage = stageFor(b, now);
          if (!stage) continue;
          const what = describe(b);
          await repo.addNotification(asStaff
            ? { userId: user.id, kind: 'REMINDER', title: `Starts in ${stage.left}`, body: `${b.customerName ?? 'A customer'} booked you for ${what}.`, bookingId: b.id, key: `remind-${b.id}-${stage.id}` }
            : { userId: user.id, kind: 'REMINDER', title: `Starts in ${stage.left}`,
                body: `A friendly reminder: your ${what} is ${stage.when}. We look forward to seeing you.`, bookingId: b.id, key: `remind-${b.id}-${stage.id}` });
        }
      } catch (e) { console.error('Could not create reminders:', e.message); }
    },

    async listServices() {
      return repo.listServices();
    },

    async getAvailability({ serviceId, date }) {
      const { service, slots } = await dayContext(serviceId, date);
      return {
        date, timezone: tz, service: { id: service.id, name: service.name, durationMinutes: service.durationMinutes },
        slots: groupByStart(slots).map((s) => ({
          startsAt: new Date(s.startMs).toISOString(), endsAt: new Date(s.endMs).toISOString(),
          localTime: utcToLocal(s.startMs, tz).time, staffIds: s.staffIds,
        })),
      };
    },

    async createBooking({ user, serviceId, startsAt, staffId, notes = '', via = 'WEB' }) {
      const startMs = Date.parse(startsAt);
      const stepMs = rules.slotStepMinutes * MINUTE;
      if (startMs % stepMs !== 0) throw badRequest(`Start time must be on a ${rules.slotStepMinutes}-minute mark.`);

      const date = utcToLocal(startMs, tz).date;
      const { service, schedule, slots } = await dayContext(serviceId, date);

      // The chosen start must be one the availability engine offers right now (open hours, notice period, not taken).
      const offered = slots.filter((s) => s.startMs === startMs);
      if (offered.length === 0) throw conflict('SLOT_UNAVAILABLE', 'That time is not available. Please pick another.');
      let candidates = offered.map((s) => s.staffId);
      if (staffId !== undefined) {
        if (!candidates.includes(staffId)) throw conflict('SLOT_UNAVAILABLE', 'That staff member is not free at that time.');
        candidates = [staffId];
      } else {
        // Spread the work fairly: the person with the fewest bookings that day goes first (ties: lowest id).
        const load = (id) => schedule.bookings.filter((b) => b.staffId === id).length;
        candidates.sort((a, b) => load(a) - load(b) || a - b);
      }

      // Customer rules.
      const mine = await repo.listBookingsForCustomer(user.id);
      const active = mine.filter((b) => b.status === 'CONFIRMED' && Date.parse(b.endsAt) > clock());
      if (active.length >= rules.maxActiveBookingsPerCustomer) {
        throw conflict('TOO_MANY_BOOKINGS', `You can hold at most ${rules.maxActiveBookingsPerCustomer} upcoming bookings. Cancel one first.`);
      }
      const endMs = startMs + service.durationMinutes * MINUTE;
      if (active.some((b) => startMs < Date.parse(b.endsAt) && Date.parse(b.startsAt) < endMs)) {
        throw conflict('OVERLAPS_YOUR_BOOKING', 'You already have a booking at that time.');
      }

      // Try each free staff member. If the database says the slot was just taken (someone else was faster), try the next.
      for (const candidate of candidates) {
        try {
          const booking = await repo.createBooking({
            customerId: user.id, staffId: candidate, serviceId: service.id,
            startsAt: new Date(startMs).toISOString(), endsAt: new Date(endMs).toISOString(), notes, via,
          });
          await tellAbout(booking, { customerTitle: 'Your booking went through', customerBody: `${describe(booking)} is booked.`, staffTitle: 'New booking' });
          return withLink(presentBooking(booking));
        } catch (e) {
          if (!(e instanceof RepoError && e.code === 'SLOT_TAKEN')) throw e;
        }
      }
      throw conflict('SLOT_TAKEN', 'Sorry, that time was just booked by someone else. Please pick another.');
    },

    async listMyBookings(user) {
      return Promise.all((await repo.listBookingsForCustomer(user.id)).map((b) => withLink(presentBooking(b))));
    },

    /** Owners may cancel until `cancelMinHours` before the start; admins may always cancel. */
    async cancelBooking({ user, bookingId }) {
      const booking = await repo.getBooking(bookingId);
      // Same answer for "does not exist" and "belongs to someone else", so ids cannot be probed.
      if (!booking || (booking.customerId !== user.id && user.role !== 'ADMIN')) throw notFound('Booking not found.');
      if (booking.status !== 'CONFIRMED') throw conflict('NOT_CANCELLABLE', 'This booking is not active.');
      if (user.role !== 'ADMIN' && Date.parse(booking.startsAt) - clock() < rules.cancelMinHours * HOUR) {
        throw forbidden(`Bookings can be cancelled up to ${rules.cancelMinHours} hours before the start. Please contact the studio.`);
      }
      const cancelled = await repo.setBookingStatus(booking.id, 'CANCELLED', new Date(clock()).toISOString());
      await tellAbout(cancelled, { customerTitle: 'Booking cancelled', customerBody: `${describe(cancelled)} was cancelled.`, staffTitle: 'Booking cancelled' });
      return presentBooking(cancelled);
    },

    // ---- admin
    // staffIds: null/undefined = every calendar (the owner); a list = only those staff members (an admin sees their own).
    async adminListBookings({ from, to, status, staffIds }) {
      const fromMs = dayRangeUtc(from, tz).fromMs;
      const toMs = dayRangeUtc(to, tz).toMs;
      const rows = await repo.listBookings({ fromMs, toMs, status, staffIds: staffIds ?? undefined });
      return rows.map((b) => ({ ...presentBooking(b), customerName: b.customerName, customerEmail: b.customerEmail }));
    },
    async adminSetStatus({ bookingId, status, staffIds }) {
      const booking = await repo.getBooking(bookingId);
      if (!booking || (staffIds && !staffIds.includes(booking.staffId))) throw notFound('Booking not found.');
      const updated = await repo.setBookingStatus(bookingId, status, new Date(clock()).toISOString());
      if (status === 'CANCELLED' && booking.status !== 'CANCELLED') {
        await tellAbout(updated, { customerTitle: 'Booking cancelled', customerBody: `${describe(updated)} was cancelled by the studio.`, staffTitle: 'Booking cancelled' });
      }
      return { ...presentBooking(updated), customerName: updated.customerName, customerEmail: updated.customerEmail };
    },
    async adminListServices() { return repo.listServices({ includeInactive: true }); },
    async adminCreateService(input) { return repo.createService(input); },
    describe,
    async adminUpdateService(id, changes) {
      try { return await repo.updateService(id, changes); }
      catch (e) { if (e instanceof RepoError && e.code === 'NOT_FOUND') throw notFound('Service not found.'); throw e; }
    },
    async adminStats() {
      const today = todayIn(tz, clock());
      const from = addDays(today, -29);
      const { fromMs } = dayRangeUtc(from, tz);
      const { toMs } = dayRangeUtc(today, tz);
      return { from, to: today, ...(await repo.stats({ fromMs, toMs })) };
    },
  };
}
