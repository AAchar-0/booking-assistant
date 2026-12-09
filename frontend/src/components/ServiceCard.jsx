import { go } from '../context.js';
import { mediaUrl, api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { formatMoney } from '../format.js';

/** Pictures and videos an admin added. Nothing is drawn when there are none. */
export function MediaStrip({ media }) {
  if (!media?.length) return null;
  return (
    <div className="media">
      {media.filter((m) => m.kind === 'IMAGE' || m.kind === 'VIDEO').map((m) => (
        <figure key={m.id}>
          {m.kind === 'IMAGE'
            ? <img src={mediaUrl(m.id)} alt={m.description || ''} loading="lazy" />
            : <video src={mediaUrl(m.id)} controls preload="none" playsInline />}
          {m.description && <figcaption>{m.description}</figcaption>}
        </figure>
      ))}
    </div>
  );
}

export default function ServiceCard({ service: s }) {
  const cover = (s.media ?? []).find((m) => m.kind === 'IMAGE' || m.kind === 'VIDEO');
  const { user } = useAuth();
  async function ask() {
    if (!user) { go('/login', { next: `/chat?service=${s.id}` }); return; }
    go('/chat', { service: s.id });
  }
  return (
    <li className="card service">
      {cover && (
        <div className="cover">
          {cover.kind === 'IMAGE' ? <img src={mediaUrl(cover.id)} alt={cover.description || s.name} loading="lazy" /> : <video src={mediaUrl(cover.id)} muted loop playsInline preload="metadata" />}
        </div>
      )}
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
