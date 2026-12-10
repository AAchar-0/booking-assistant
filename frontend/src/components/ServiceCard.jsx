import { useState } from 'react';
import { go } from '../context.js';
import { mediaUrl } from '../api.js';
import { useAuth } from '../auth.jsx';
import { formatMoney } from '../format.js';
import Icon from '../icons.jsx';
import Carousel from './Carousel.jsx';

/** Pictures and videos an admin added, one at a time with swiping. Nothing is drawn when there are none. */
export function MediaStrip({ media, name }) {
  return <Carousel media={media} name={name} />;
}

export const isStaffUser = (user) => user?.role === 'ADMIN' || user?.role === 'OWNER';

/** The buttons under a service. Customers book or ask; staff edit or hide. They never share wording. */
export function ServiceActions({ service: s }) {
  const { user } = useAuth();
  if (isStaffUser(user)) {
    const allowed = user.canManageServices !== false;
    return (
      <div className="btn-row">
        {allowed
          ? <button type="button" className="button" onClick={() => go('/admin', { tab: 'services', edit: s.id })}>Edit service</button>
          : <span className="muted small">The owner has switched editing off for you.</span>}
      </div>
    );
  }
  const ask = () => {
    if (!user) { go('/login', { next: `/chat?service=${s.id}` }); return; }
    go('/chat', { service: s.id });
  };
  return (
    <div className="btn-row">
      <button type="button" className="button" onClick={() => go('/book', { service: s.id })}>Book this</button>
      <button type="button" className="button alt" onClick={ask}>Ask about this</button>
    </div>
  );
}

export default function ServiceCard({ service: s, categoryName, categoryIcon }) {
  const [ratio, setRatio] = useState(0); // width / height of the cover, known once it has loaded
  const cover = (s.media ?? []).find((m) => m.kind === 'IMAGE' || m.kind === 'VIDEO');
  const more = (s.media ?? []).filter((m) => m.kind === 'IMAGE' || m.kind === 'VIDEO').length - 1;
  const open = () => go('/service', { id: s.id });
  // Anywhere on the card opens the service, except the buttons and links, which do their own job.
  const onClick = (e) => { if (!e.target.closest('button, a, input, select, textarea, video')) open(); };
  return (
    <li className={`card service clickable${ratio > 1.3 ? ' wide' : ''}`} onClick={onClick}>
      {cover && (
        <div className="cover">
          {cover.kind === 'IMAGE'
            ? <img src={mediaUrl(cover.id)} alt={cover.description || s.name} loading="lazy" onLoad={(e) => setRatio(e.target.naturalWidth / e.target.naturalHeight)} />
            : <video src={mediaUrl(cover.id)} muted loop playsInline preload="metadata" onLoadedMetadata={(e) => setRatio(e.target.videoWidth / e.target.videoHeight)} />}
          {more > 0 && <span className="cover-count">+{more}</span>}
        </div>
      )}
      {categoryName && <span className="card-category"><Icon name={categoryIcon || 'tag'} size={14} />{categoryName}</span>}
      <h2><a href={`#/service?id=${s.id}`}>{s.name}</a></h2>
      {s.description && <p>{s.description}</p>}
      <p className="muted">{s.showMinutes ? `${s.durationMinutes} minutes · ` : ''}{formatMoney(s.priceCents, s.currency)}</p>
      <ServiceActions service={s} />
    </li>
  );
}
