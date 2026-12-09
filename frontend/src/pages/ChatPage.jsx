// Chat between customers and the staff who post the services. Customers start a conversation (about one service, or in general);
// staff reply; the owner can read every conversation. New messages are fetched every few seconds.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { go, refreshNotes } from '../context.js';
import { Notice, Spinner, errorText } from '../ui.jsx';
import Icon from '../icons.jsx';
import { StatusButton, useStatus } from '../components/Controls.jsx';

function Conversation({ thread, user, onBack }) {
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [sendStatus, runSend] = useStatus(1500);
  const last = useRef(0);
  const end = useRef(null);

  const fetchNew = useCallback(async () => {
    try {
      const r = await api(`/chat/threads/${thread.id}/messages?after=${last.current}`);
      if (r.messages.length) {
        last.current = r.messages[r.messages.length - 1].id;
        setMessages((m) => [...m, ...r.messages.filter((x) => !m.some((y) => y.id === x.id))]);
      }
    } catch (e) { setError(errorText(e)); }
  }, [thread.id]);
  useEffect(() => { last.current = 0; setMessages([]); fetchNew(); const t = setInterval(fetchNew, 5000); return () => clearInterval(t); }, [thread.id, fetchNew]);
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'nearest' }); }, [messages]);

  function send(e) {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    runSend(async () => {
      setText(''); setError('');
      try {
        const r = await api(`/chat/threads/${thread.id}/messages`, { method: 'POST', body: { body } });
        last.current = Math.max(last.current, r.message.id);
        setMessages((m) => [...m, r.message]);
        return true;
      } catch (err) { setError(errorText(err)); setText(body); return false; }
    });
  }
  const who = user.role === 'CUSTOMER' ? thread.adminName : thread.customerName;
  return (
    <div className="conversation">
      <p className="btn-row"><button type="button" className="button small alt" onClick={onBack}><Icon name="left" size={16} />All chats</button></p>
      <h2>{who}{thread.serviceName ? ` · ${thread.serviceName}` : ''}</h2>
      <div className="chat-log" aria-live="polite">
        {messages.length === 0 && <p className="muted">No messages yet. Say hello.</p>}
        {messages.map((m) => <div key={m.id} className={`bubble ${m.mine ? 'mine' : 'theirs'}`}>{m.body}</div>)}
        <div ref={end} />
      </div>
      <Notice kind="error">{error}</Notice>
      {thread.mine && (
        <form className="chat-form" onSubmit={send}>
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength="1000" placeholder="Write a message" aria-label="Message" />
          <StatusButton type="submit" status={sendStatus} disabled={!text.trim()} icon="send" label="Send" busyText="Sending..." doneText="Sent" />
        </form>
      )}
    </div>
  );
}

export default function ChatPage({ params }) {
  const { user, ready } = useAuth();
  const [threads, setThreads] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [error, setError] = useState('');
  const started = useRef(false);

  const load = useCallback(() => api('/chat/threads').then((r) => { setThreads(r.threads); return r.threads; }).catch((e) => { setError(errorText(e)); return []; }), []);
  useEffect(() => { if (user) { load(); const t = setInterval(load, 8000); return () => clearInterval(t); } return undefined; }, [user, load]);

  async function start(serviceId) {
    setError('');
    try {
      const r = await api('/chat/threads', { method: 'POST', body: serviceId ? { serviceId } : {} });
      await load(); setOpenId(r.thread.id); refreshNotes();
    } catch (e) { setError(errorText(e)); }
  }
  // "Ask about this" arrives as #/chat?service=3 and opens (or creates) that conversation once.
  useEffect(() => {
    if (user && user.role === 'CUSTOMER' && params.service && !started.current) { started.current = true; start(Number(params.service)); }
  }, [user, params.service]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (!ready) return <Spinner />;
  if (!user) return <section><h1>Chat</h1><p><a className="button" href="#/login?next=%2Fchat">Log in</a> to chat with the studio.</p></section>;
  const open = threads?.find((t) => t.id === openId);
  if (open) return <section><Conversation thread={open} user={user} onBack={() => { setOpenId(null); go('/chat'); }} /></section>;
  const customer = user.role === 'CUSTOMER';
  return (
    <section>
      <h1>Chat</h1>
      {customer && <p><button type="button" className="button" onClick={() => start(null)}><Icon name="chat" size={18} />Ask a general question</button></p>}
      <Notice kind="error">{error}</Notice>
      {!threads && !error && <Spinner />}
      {threads && threads.length === 0 && <p>{customer ? 'No conversations yet. Use "Ask about this" on a service, or start a general question.' : 'No conversations yet. Customers will appear here when they write to you.'}</p>}
      <ul className="thread-list">
        {threads?.map((t) => (
          <li key={t.id}>
            <button type="button" className="thread" onClick={() => setOpenId(t.id)}>
              <span><strong>{customer ? t.adminName : t.customerName}</strong>{t.serviceName ? ` · ${t.serviceName}` : ' · General'}</span>
              <span className="muted small">{t.lastBody || 'No messages yet'}</span>
              {t.unread > 0 && <span className="badge-count static">{t.unread}</span>}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
