// A month calendar of bookings. Customers see their own; staff see the bookings assigned to them (the server decides, not this page).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useConfig } from '../context.js';
import { addMonths, dayInZone, formatDate, timeInZone } from '../format.js';
import { Notice, Spinner, errorText } from '../ui.jsx';
import Icon from '../icons.jsx';
import Calendar from '../components/Calendar.jsx';
import BookingDetail from '../components/BookingDetail.jsx';

export const STATUS_KEY = [
  { status: 'CONFIRMED', label: 'Confirmed' },
  { status: 'COMPLETED', label: 'Completed' },
  { status: 'NO_SHOW', label: 'No show' },
  { status: 'CANCELLED', label: 'Cancelled' },
];

export function BookingsCalendar({ staff, version = 0 }) {
  const config = useConfig();
  const [month, setMonth] = useState(config.today.slice(0, 7));
  const [rows, setRows] = useState(null);
  const [day, setDay] = useState(null);
  const [filter, setFilter] = useState(null); // a status picked in the key
  const [open, setOpen] = useState(null);     // one booking opened from the key's list
  const [error, setError] = useState('');

  const load = useCallback(() => {
    const path = staff
      ? `/admin/bookings?${new URLSearchParams({ from: `${addMonths(month, -1)}-20`, to: `${addMonths(month, 1)}-10` })}`
      : '/bookings/mine';
    api(path).then((r) => { setRows(r.bookings); setError(''); }).catch((e) => setError(errorText(e)));
  }, [staff, month]);
  useEffect(load, [load, version]);

  const live = rows ?? [];
  const byDay = useMemo(() => {
    const m = new Map();
    for (const b of live) { const d = dayInZone(b.startsAt, config.timezone); m.set(d, [...(m.get(d) ?? []), b]); }
    for (const list of m.values()) list.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    return m;
  }, [live, config.timezone]);

  const picked = day ? byDay.get(day) ?? [] : [];
  const marks = useMemo(() => Object.fromEntries([...byDay].map(([d, list]) => [d, list.map((b) => b.status)])), [byDay]);
  const listed = filter ? live.filter((b) => b.status === filter).sort((a, b) => a.startsAt.localeCompare(b.startsAt)) : [];
  const keyName = STATUS_KEY.find((k) => k.status === filter)?.label;
  return (
    <>
      <Notice kind="error">{error}</Notice>
      {!rows && !error && <Spinner />}
      <Calendar selected={day} today={config.today} marks={marks} onPick={(d) => { setDay(d); setFilter(null); setOpen(null); }} onMonth={setMonth} />
      <ul className="cal-key" aria-label="Colour key">
        {STATUS_KEY.map((k) => (
          <li key={k.status}>
            <button type="button" className={`key-button${filter === k.status ? ' on' : ''}`} aria-pressed={filter === k.status}
              onClick={() => { setFilter(filter === k.status ? null : k.status); setOpen(null); }}>
              <i className={`dot st-${k.status.toLowerCase()}`} />{k.label} ({live.filter((b) => b.status === k.status).length})
            </button>
          </li>
        ))}
      </ul>
      <p className="muted small">Colours show the status of the bookings on a date. Select a date, or a colour above to list every booking with that status.</p>
      {filter && !open && (
        <div className="panel">
          <h2>{keyName}</h2>
          {listed.length === 0 && <p>Nothing here for these dates.</p>}
          <ul className="key-list">
            {listed.map((b) => (
              <li key={b.id}>
                <button type="button" className="key-item" onClick={() => setOpen(b)}>
                  <strong>{b.serviceName}</strong>
                  <span className="muted small">{formatDate(dayInZone(b.startsAt, config.timezone))} · {timeInZone(b.startsAt, config.timezone)}{staff ? ` · ${b.customerName}` : ''}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {filter && open && (
        <div className="panel">
          <p><button type="button" className="icon-button" aria-label={`Back to the ${keyName} list`} onClick={() => setOpen(null)}><Icon name="left" size={22} /></button></p>
          <BookingDetail booking={open} admin={staff} />
        </div>
      )}
      {day && !filter && (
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
