// Staff area: bookings, services and a 30-day summary. Every call here is also protected on the server (admin role).
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useConfig } from '../context.js';
import { useAuth } from '../auth.jsx';
import { addDays, formatDateTime, formatMoney } from '../format.js';
import { Notice, Spinner, errorText } from '../ui.jsx';
import { Check, DateField, Select, StatusButton, useStatus } from '../components/Controls.jsx';
import CaptchaField, { useCaptcha } from '../components/CaptchaField.jsx';
import ServiceEditor from '../components/ServiceEditor.jsx';
import { BookingsCalendar } from './CalendarPage.jsx';
import { refreshNotes } from '../context.js';
import Icon, { CATEGORY_ICONS, iconLabel } from '../icons.jsx';

function Bookings() {
  const config = useConfig();
  const [from, setFrom] = useState(config.today);
  const [to, setTo] = useState(addDays(config.today, 14));
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    const q = new URLSearchParams({ from, to, ...(status ? { status } : {}) });
    api(`/admin/bookings?${q}`).then((r) => { setRows(r.bookings); setError(''); }).catch((e) => setError(errorText(e)));
  }, [from, to, status]);
  useEffect(load, [load]);

  async function setBookingStatus(id, next) {
    try { await api(`/admin/bookings/${id}`, { method: 'PATCH', body: { status: next } }); load(); refreshNotes(); }
    catch (e) { setError(errorText(e)); }
  }

  return (
    <>
      <div className="form-row">
        <DateField label="From" value={from} onChange={setFrom} />
        <DateField label="To" value={to} onChange={setTo} />
        <Select label="Status" value={status} onChange={setStatus}
          options={[{ value: '', label: 'All' }, ...['CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW'].map((x) => ({ value: x, label: x.replace('_', ' ') }))]} />
      </div>
      <Notice kind="error">{error}</Notice>
      {!rows && !error && <Spinner />}
      {rows && rows.length === 0 && <p>No bookings in this range.</p>}
      {rows && rows.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>When</th><th>Service</th><th>Staff</th><th>Customer</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {rows.map((b) => (
                <tr key={b.id}>
                  <td>{formatDateTime(b.startsAt, config.timezone)}</td>
                  <td>{b.serviceName}</td>
                  <td>{b.staffName}</td>
                  <td>{b.customerName}<br /><span className="muted small">{b.customerEmail}</span></td>
                  <td><span className={`badge badge-${b.status.toLowerCase()}`}>{b.status.replace('_', ' ')}</span></td>
                  <td className="actions">
                    {b.status === 'CONFIRMED' && <>
                      <button type="button" className="button small" onClick={() => setBookingStatus(b.id, 'COMPLETED')}>Complete</button>
                      <button type="button" className="button small alt" onClick={() => setBookingStatus(b.id, 'NO_SHOW')}>No-show</button>
                      <button type="button" className="button small danger" onClick={() => setBookingStatus(b.id, 'CANCELLED')}>Cancel</button>
                    </>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Services({ editId }) {
  const { user } = useAuth();
  const canManage = user.canManageServices !== false;
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(null);      // a service, 'new', or null
  const [error, setError] = useState('');
  const load = useCallback(() => { api('/admin/services').then(setData).catch((e) => setError(errorText(e))); }, []);
  useEffect(load, [load]);
  // Coming from "Edit service" on a card: open that service as soon as the list has loaded.
  useEffect(() => {
    if (editId && data) { const found = data.services.find((s) => s.id === Number(editId)); if (found && canManage) setEditing(found); }
  }, [editId, data, canManage]);
  async function toggle(s) {
    try { await api(`/admin/services/${s.id}`, { method: 'PATCH', body: { active: !s.active } }); load(); }
    catch (err) { setError(errorText(err)); }
  }
  if (editing) return <ServiceEditor key={editing === 'new' ? 'new' : editing.id} service={editing === 'new' ? null : editing} categories={data?.categories ?? []} onSaved={load} onCancel={() => setEditing(null)} />;
  return (
    <>
      <Notice kind="error">{error}</Notice>
      {!data && !error && <Spinner />}
      {canManage
        ? <p><button type="button" className="button" onClick={() => setEditing('new')}><Icon name="plus" size={18} />Add a service</button></p>
        : <Notice kind="info">The owner has switched off adding and editing services for you. You can still see the list.</Notice>}
      {user.role === 'OWNER' && <p className="muted small">Bookings for services you add go to your team of staff, never to you. Add staff in the Team tab first.</p>}
      {editId && data && !data.services.some((s) => s.id === Number(editId)) && <Notice kind="info">That service was added by someone else, so you cannot change it.</Notice>}
      {data && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Category</th><th>Price</th><th>Shown</th><th /></tr></thead>
            <tbody>
              {data.services.map((s) => (
                <tr key={s.id}>
                  <td>{s.name}</td><td>{data.categories.find((c) => c.id === s.categoryId)?.name ?? ''}</td>
                  <td>{formatMoney(s.priceCents, s.currency)}</td><td>{s.active ? 'Yes' : 'Hidden'}</td>
                  <td className="actions">
                    {canManage && <button type="button" className="button small" onClick={() => setEditing(s)}>Edit</button>}
                    {canManage && <button type="button" className="button small alt" onClick={() => toggle(s)}>{s.active ? 'Hide' : 'Show'}</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// Owner only: the category list and who is on the team.
function Team() {
  const [cats, setCats] = useState([]);
  const [admins, setAdmins] = useState([]);
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('none');
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const capCat = useCaptcha();
  const capStaff = useCaptcha();
  const [catStatus, runCat] = useStatus();
  const [staffStatus, runStaff] = useStatus();
  const load = useCallback(() => {
    api('/categories').then((r) => setCats(r.categories)).catch((e) => setError(errorText(e)));
    api('/owner/admins').then((r) => setAdmins(r.admins)).catch((e) => setError(errorText(e)));
  }, []);
  useEffect(load, [load]);
  const run = async (fn) => { setError(''); try { await fn(); load(); return true; } catch (e) { setError(errorText(e)); return false; } };
  return (
    <>
      <Notice kind="error">{error}</Notice>
      <h2>Categories</h2>
      <ul className="chip-list">
        {cats.map((c) => (
          <li key={c.id}><Icon name={c.icon} size={18} />{c.name}
            <button type="button" className="icon-button small" aria-label={`Delete ${c.name}`} onClick={() => run(() => api(`/owner/categories/${c.id}`, { method: 'DELETE' }))}><Icon name="close" size={16} /></button></li>
        ))}
      </ul>
      <form className="form-row" onSubmit={(e) => { e.preventDefault(); runCat(() => run(async () => { await api('/owner/categories', { method: 'POST', body: { name, icon, ...capCat.proof } }); setName(''); })).finally(capCat.refresh); }}>
        <label>New category <input required maxLength="60" value={name} onChange={(e) => setName(e.target.value)} /></label>
        <Select label="Icon" value={icon} onChange={setIcon} options={CATEGORY_ICONS.map((i) => ({ value: i, label: iconLabel(i), icon: i === 'none' ? undefined : i }))} />
        <CaptchaField captcha={capCat} />
        <StatusButton type="submit" status={catStatus} label="Add category" busyText="Adding..." doneText="Added" />
      </form>
      <h2>Staff</h2>
      <p className="muted small">Staff post services and have their own calendar and chats. The person needs an account first.</p>
      <ul className="chip-list">
        {admins.map((a) => (
          <li key={a.id}>{a.fullName} <span className="muted small">{a.email}</span>
            {a.role !== 'OWNER' && <Check checked={a.canManageServices !== false}
              onChange={(v) => run(() => api(`/owner/admins/${a.id}`, { method: 'PATCH', body: { canManageServices: v } }))}>Can add and edit services</Check>}
            {a.role !== 'OWNER' && <button type="button" className="icon-button small" aria-label={`Remove ${a.fullName}`} onClick={() => run(() => api(`/owner/admins/${a.id}`, { method: 'DELETE' }))}><Icon name="close" size={16} /></button>}</li>
        ))}
      </ul>
      <form className="form-row" onSubmit={(e) => { e.preventDefault(); runStaff(() => run(async () => { await api('/owner/admins', { method: 'POST', body: { email, ...capStaff.proof } }); setEmail(''); })).finally(capStaff.refresh); }}>
        <label>Email of the new staff member <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <CaptchaField captcha={capStaff} />
        <StatusButton type="submit" status={staffStatus} label="Make staff" busyText="Working..." doneText="Staff added" />
      </form>
    </>
  );
}

function Stats() {
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api('/admin/stats').then(setStats).catch((e) => setError(errorText(e))); }, []);
  if (error) return <Notice kind="error">{error}</Notice>;
  if (!stats) return <Spinner />;
  const total = Object.values(stats.byStatus).reduce((a, b) => a + b, 0);
  return (
    <>
      <p className="muted">{stats.from} to {stats.to}</p>
      <ul className="cards">
        <li className="card"><h3>All bookings</h3><p className="big">{total}</p></li>
        {Object.entries(stats.byStatus).map(([k, n]) => <li key={k} className="card"><h3>{k.replace('_', ' ')}</h3><p className="big">{n}</p></li>)}
      </ul>
      <h2>Most booked services</h2>
      {stats.topServices.length === 0 ? <p>No bookings yet.</p> : (
        <ol>{stats.topServices.map((s) => <li key={s.name}>{s.name}: {s.count}</li>)}</ol>
      )}
    </>
  );
}

export default function AdminPage({ params = {} }) {
  const { user, ready } = useAuth();
  const [tab, setTab] = useState(params.tab || 'bookings');
  useEffect(() => { if (params.tab) setTab(params.tab); }, [params.tab, params.edit]);
  if (!ready) return <Spinner />;
  if (user?.role !== 'ADMIN' && user?.role !== 'OWNER') return <section><h1>Admin</h1><p>This area is for studio staff only.</p></section>;
  const tabs = [['bookings', 'Bookings'], ['calendar', 'Calendar'], ['services', 'Services'], ['stats', 'Last 30 days'], ...(user.role === 'OWNER' ? [['team', 'Team']] : [])];
  return (
    <section>
      <h1>{user.role === 'OWNER' ? 'Owner area' : 'Admin area'}</h1>
      <div className="tabs" role="tablist">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={`tab${tab === id ? ' active' : ''}`} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {tab === 'bookings' && <Bookings />}
      {tab === 'calendar' && <BookingsCalendar staff />}
      {tab === 'services' && <Services editId={params.edit} />}
      {tab === 'stats' && <Stats />}
      {tab === 'team' && <Team />}
    </section>
  );
}
