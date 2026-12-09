// A month calendar of bookings. Customers see their own; staff see the bookings assigned to them (the server decides, not this page).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useConfig } from '../context.js';
import { addMonths, dayInZone, formatDate, timeInZone } from '../format.js';
import { Notice, Spinner, errorText } from '../ui.jsx';
import Calendar from '../components/Calendar.jsx';
import BookingDetail from '../components/BookingDetail.jsx';

export function BookingsCalendar({ staff, version = 0 }) {
  const config = useConfig();
  const [month, setMonth] = useState(config.today.slice(0, 7));
  const [rows, setRows] = useState(null);
  const [day, setDay] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    const path = staff
      ? `/admin/bookings?${new URLSearchParams({ from: `${addMonths(month, -1)}-20`, to: `${addMonths(month, 1)}-10` })}`
      : '/bookings/mine';
    api(path).then((r) => { setRows(r.bookings); setError(''); }).catch((e) => setError(errorText(e)));
  }, [staff, month]);
  useEffect(load, [load, version]);

  const live = useMemo(() => (rows ?? []).filter((b) => b.status !== 'CANCELLED'), [rows]);
  const byDay = useMemo(() => {
    const m = new Map();
    for (const b of live) { const d = dayInZone(b.startsAt, config.timezone); m.set(d, [...(m.get(d) ?? []), b]); }
    for (const list of m.values()) list.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    return m;
  }, [live, config.timezone]);

  const picked = day ? byDay.get(day) ?? [] : [];
  return (
    <>
      <Notice kind="error">{error}</Notice>
      {!rows && !error && <Spinner />}
      <Calendar selected={day} today={config.today} marked={[...byDay.keys()]} onPick={setDay} onMonth={setMonth} />
      <p className="muted small">Highlighted dates have bookings. Select one to see the details.</p>
      {day && (
        <div className="panel">
          <h2>{formatDate(day)}</h2>
          {picked.length === 0 && <p>No bookings on this day.</p>}
          {picked.map((b) => (
            <div key={b.id} className="day-item">
              {staff && <p className="time-line"><strong>{timeInZone(b.startsAt, config.timezone)}</strong></p>}
              <BookingDetail booking={b} admin={staff} />
            </div>
          ))}
        </div>
      )}
    </>
  );
}

export default function CalendarPage({ version }) {
  const { user, ready } = useAuth();
  if (!ready) return <Spinner />;
  if (!user) return <section><h1>Calendar</h1><p><a className="button" href="#/login?next=%2Fcalendar">Log in</a> to see your calendar.</p></section>;
  const staff = user.role === 'ADMIN' || user.role === 'OWNER';
  return (
    <section>
      <h1>{staff ? 'Your schedule' : 'My calendar'}</h1>
      <BookingsCalendar staff={staff} version={version} />
    </section>
  );
}
