// Search over service names, descriptions, search words and category names. Results open ABOVE the box on phones (where the box
// sits at the bottom, just over the keyboard) and BELOW it on wide screens (where the box is at the top).
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { go } from '../context.js';
import { parseHash } from '../format.js';
import Icon from '../icons.jsx';
import { formatMoney } from '../format.js';

let cache = null;
export const loadCatalog = () => (cache ? Promise.resolve(cache) : api('/services').then((r) => { cache = r; return r; }));

export function matchServices(catalog, text, limit = 8) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!catalog || words.length === 0) return [];
  const cats = new Map(catalog.categories.map((c) => [c.id, c.name.toLowerCase()]));
  return catalog.services.filter((s) => {
    const hay = `${s.name} ${s.description} ${s.keywords || ''} ${cats.get(s.categoryId) || ''}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  }).slice(0, limit);
}

export default function SearchBox({ direction = 'up', autoFocus = false, onDone, className = '' }) {
  const [text, setText] = useState('');
  const [catalog, setCatalog] = useState(null);
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const input = useRef(null);
  useEffect(() => { loadCatalog().then(setCatalog).catch(() => {}); }, []);
  useEffect(() => { if (autoFocus) input.current?.focus(); }, [autoFocus]);
  useEffect(() => {
    const away = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, []);
  // The page follows what is typed: every change updates the home page's list at once (replace, so Back is not filled with letters).
  const follow = (value) => {
    const q = value.trim();
    window.location.replace(q ? `#/?q=${encodeURIComponent(q)}` : '#/');
  };
  // If the search word is changed somewhere else (for example "Show everything"), the box follows.
  useEffect(() => {
    const sync = () => { const { path, params } = parseHash(window.location.hash); if (path === '/') setText(params.q || ''); };
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  const results = useMemo(() => matchServices(catalog, text), [catalog, text]);

  function pick(s) { setOpen(false); setText(''); onDone?.(); go('/book', { service: s.id }); }
  function submit(e) { e.preventDefault(); setOpen(false); onDone?.(); go('/', { q: text.trim() }); }

  return (
    <form className={`searchbox ${direction} ${className}`} ref={box} onSubmit={submit} role="search">
      <Icon name="search" size={20} className="search-icon" />
      <input ref={input} type="search" value={text} placeholder="Search" aria-label="Search services" maxLength="80" autoComplete="off" enterKeyHint="search"
        onChange={(e) => { setText(e.target.value); setOpen(true); follow(e.target.value); }}
        onFocus={() => { setOpen(true); if (direction === 'up') setTimeout(() => input.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }), 250); }} />
      {open && text.trim() && (
        <ul className="search-results" role="listbox">
          {results.length === 0 && <li className="muted search-none">Nothing found. Try another word.</li>}
          {results.map((s) => (
            <li key={s.id}><button type="button" onClick={() => pick(s)}><span>{s.name}</span><span className="muted small">{formatMoney(s.priceCents, s.currency)}</span></button></li>
          ))}
        </ul>
      )}
    </form>
  );
}
