// A month calendar of bookings. Customers see their own; staff see the bookings assigned to them (the server decides, not this page).
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { go, useConfig } from '../context.js';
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

/** Every booking this person can see, a year either side of today. The lists and the booking page use the same set as the calendar. */
export function loadAllBookings(staff, today) {
  const path = staff ? `/admin/bookings?${new URLSearchParams({ from: addMonths(today.slice(0, 7), -12) + '-01', to: addMonths(today.slice(0, 7), 13) + '-01' })}` : '/bookings/mine';
  return api(path).then((r) => r.bookings);
}

export function BookingsCalendar({ staff, version = 0 }) {
  const config = useConfig();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { loadAllBookings(staff, config.today).then((r) => { setRows(r); setError(''); }).catch((e) => setError(errorText(e))); }, [staff, version, config.today]);

  const byDay = useMemo(() => {
    const m = new Map();
    for (const b of rows ?? []) { const d = dayInZone(b.startsAt, config.timezone); m.set(d, [...(m.get(d) ?? []), b]); }
    return m;
  }, [rows, config.timezone]);
  const marks = useMemo(() => Object.fromEntries([...byDay].map(([d, list]) => [d, list.map((b) => b.status)])), [byDay]);
  const count = (status) => (rows ?? []).filter((b) => b.status === status).length;

  return (
    <>
      <Notice kind="error">{error}</Notice>
      {!rows && !error && <Spinner />}
      <div className="cal-layout">
        <Calendar today={config.today} marks={marks} onPick={(d) => go('/list', { date: d })} />
        <div className="cal-side">
          <h2 className="cal-key-title">Key</h2>
          <ul className="cal-key" aria-label="Colour key">
            {STATUS_KEY.map((k) => (
              <li key={k.status}>
                <button type="button" className="key-button" onClick={() => go('/list', { status: k.status })}>
                  <i className={`dot st-${k.status.toLowerCase()}`} />{k.label} ({count(k.status)})
                </button>
              </li>
            ))}
          </ul>
          <p className="muted small">Colours show the status of the bookings on a date. Select a date, or a colour, to open the list.</p>
        </div>
      </div>
    </>
  );
}

function BackArrow({ label = 'Back' }) {
  return <p><button type="button" className="icon-button" aria-label={label} onClick={() => (window.history.length > 1 ? window.history.back() : go('/calendar'))}><Icon name="left" size={24} /></button></p>;
}

/** A list of bookings, opened from a calendar date or from a colour in the key. */
export function BookingListPage({ params }) {
  const { user, ready } = useAuth();
  const config = useConfig();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const staff = user?.role === 'ADMIN' || user?.role === 'OWNER';
  useEffect(() => { if (user) loadAllBookings(staff, config.today).then(setRows).catch((e) => setError(errorText(e))); }, [user, staff, config.today]);
  if (!ready) return <Spinner />;
  if (!user) return <section><p><a className="button" href="#/login">Log in</a> to see your bookings.</p></section>;
  const key = STATUS_KEY.find((k) => k.status === params.status);
  const list = (rows ?? []).filter((b) => (params.date ? dayInZone(b.startsAt, config.timezone) === params.date : b.status === params.status))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  return (
    <section>
      <BackArrow />
      <h1>{params.date ? formatDate(params.date) : key?.label ?? 'Bookings'}</h1>
      <Notice kind="error">{error}</Notice>
      {!rows && !error && <Spinner />}
      {rows && list.length === 0 && <p>{params.date ? 'No bookings on this day.' : 'No bookings with this status.'}</p>}
      <ul className="key-list">
        {list.map((b) => (
          <li key={b.id}>
            <button type="button" className="key-item" onClick={() => go('/booking', { id: b.id })}>
              <strong>{b.serviceName} <span className={`badge badge-${b.status.toLowerCase()}`}>{b.status.replace('_', ' ')}</span></strong>
              <span className="muted small">{params.date ? '' : `${formatDate(dayInZone(b.startsAt, config.timezone))} · `}{timeInZone(b.startsAt, config.timezone)}{staff ? ` · ${b.customerName}` : ''}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One booking in full: service, time, staff, the customer (for staff), note and status. */
export function BookingPage({ params }) {
  const { user, ready } = useAuth();
  const config = useConfig();
  const [booking, setBooking] = useState(undefined);
  const [error, setError] = useState('');
  const staff = user?.role === 'ADMIN' || user?.role === 'OWNER';
  useEffect(() => { if (user) loadAllBookings(staff, config.today).then((r) => setBooking(r.find((b) => b.id === Number(params.id)) ?? null)).catch((e) => setError(errorText(e))); }, [user, staff, params.id, config.today]);
  if (!ready) return <Spinner />;
  if (!user) return <section><p><a className="button" href="#/login">Log in</a> to see this booking.</p></section>;
  return (
    <section>
      <BackArrow />
      <Notice kind="error">{error}</Notice>
      {booking === undefined && !error && <Spinner />}
      {booking === null && <p>Booking not found.</p>}
      {booking && <div className="panel"><BookingDetail booking={booking} admin={staff} /></div>}
    </section>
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
