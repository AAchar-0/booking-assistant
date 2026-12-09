import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Notice, Spinner, errorText } from '../ui.jsx';
import Icon from '../icons.jsx';
import { StatusButton, useStatus } from '../components/Controls.jsx';

const when = (iso) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));

export default function NotificationsPage({ onChange }) {
  const { user, ready } = useAuth();
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [readStatus, runRead] = useStatus();
  const load = useCallback(() => api('/notifications').then((r) => { setList(r.notifications); onChange?.(); }).catch((e) => setError(errorText(e))), [onChange]);
  useEffect(() => { if (user) load(); }, [user]);   // eslint-disable-line react-hooks/exhaustive-deps

  const readAll = () => runRead(async () => {
    try { await api('/notifications/read', { method: 'POST', body: {} }); await load(); return true; } catch (e) { setError(errorText(e)); return false; }
  });
  if (!ready) return <Spinner />;
  if (!user) return <section><h1>Notifications</h1><p><a className="button" href="#/login?next=%2Fnotifications">Log in</a> to see your notifications.</p></section>;
  const unread = (list ?? []).filter((n) => !n.readAt).length;
  return (
    <section>
      <h1>Notifications</h1>
      <Notice kind="error">{error}</Notice>
      {!list && !error && <Spinner />}
      {list && list.length === 0 && <p>Nothing yet. New bookings and messages show up here.</p>}
      {(unread > 0 || readStatus === 'done') && <p><StatusButton type="button" className="button small" status={readStatus} onClick={readAll} icon="check" label="Mark all as read" busyText="Marking..." doneText="All read" /></p>}
      <ul className="notes">
        {list?.map((n) => (
          <li key={n.id} className={`note-item${n.readAt ? '' : ' unread'}`}>
            {n.kind === 'REMINDER' ? <p className="countdown"><Icon name="clock" size={18} />{n.title}</p> : <strong>{n.title}</strong>}
            {n.body && <p>{n.body}</p>}
            <span className="muted small">{when(n.createdAt)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
