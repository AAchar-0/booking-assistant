import { go } from '../context.js';
import { mediaUrl, api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { formatMoney } from '../format.js';
import Icon from '../icons.jsx';

/** Pictures and videos an admin added. Nothing is drawn when there are none. */
export function MediaStrip({ media }) {
  if (!media?.length) return null;
  const pictures = media.filter((m) => m.kind === 'IMAGE');
  const videos = media.filter((m) => m.kind === 'VIDEO');
  const links = media.filter((m) => m.kind === 'VIDEO_LINK');
  return (
    <div className="media">
      {pictures.map((m) => <img key={m.id} src={mediaUrl(m.id)} alt="" loading="lazy" />)}
      {videos.map((m) => <video key={m.id} src={mediaUrl(m.id)} controls preload="none" playsInline />)}
      {links.map((m) => <a key={m.id} className="button small" href={m.url} target="_blank" rel="noopener noreferrer"><Icon name="link" size={16} />Watch video</a>)}
    </div>
  );
}

export default function ServiceCard({ service: s }) {
  const { user } = useAuth();
  async function ask() {
    if (!user) { go('/login', { next: `/chat?service=${s.id}` }); return; }
    go('/chat', { service: s.id });
  }
  return (
    <li className="card service">
      <MediaStrip media={s.media} />
      <h2>{s.name}</h2>
      {s.description && <p>{s.description}</p>}
      <p className="muted">{s.showMinutes ? `${s.durationMinutes} minutes · ` : ''}{formatMoney(s.priceCents, s.currency)}</p>
      <div className="btn-row">
        <button type="button" className="button" onClick={() => go('/book', { service: s.id })}>Book this</button>
        <button type="button" className="button alt" onClick={ask}>Ask about this</button>
      </div>
    </li>
  );
}
