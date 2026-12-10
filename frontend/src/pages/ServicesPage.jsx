// The home page: services grouped by category, with a search word or a category picked from the address.
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth.jsx';
import { go } from '../context.js';
import { errorText, Notice, Spinner } from '../ui.jsx';
import PackedGrid from '../components/PackedGrid.jsx';
import ServiceCard from '../components/ServiceCard.jsx';
import { loadCatalog, matchServices } from '../components/SearchBox.jsx';

export default function ServicesPage({ params }) {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { loadCatalog().then(setData).catch((e) => setError(errorText(e))); }, []);

  const q = (params.q || '').trim();
  const cat = params.cat ? Number(params.cat) : null;
  // One list, ordered by category, so the cards fill each row from left to right and then go down, with no gaps between categories.
  const list = useMemo(() => {
    if (!data) return [];
    const found = q ? matchServices(data, q, Infinity) : data.services;
    const wanted = cat ? found.filter((s) => s.categoryId === cat) : found;
    const rank = new Map(data.categories.map((c, i) => [c.id, i]));
    return wanted.map((s, i) => ({ s, i, r: rank.has(s.categoryId) ? rank.get(s.categoryId) : 9999, c: data.categories.find((x) => x.id === s.categoryId) }))
      .sort((x, y) => x.r - y.r || x.i - y.i);
  }, [data, q, cat]);
  const staff = user?.role === 'ADMIN' || user?.role === 'OWNER';

  return (
    <>
      <section className="hero">
        {staff ? (
          <>
            <h1>Your services</h1>
            <p>This is what customers see. Use Edit service on a card to change it.</p>
          </>
        ) : (
          <>
            <h1>Book your appointment</h1>
            <p>Pick a service, choose a time that suits you, and you are done.</p>
          </>
        )}
        {!user && <p><a className="button" href="#/login">Log in or create an account</a></p>}
      </section>
      {(q || cat) && (
        <p className="filter-line">
          {q && <>Results for <strong>{q}</strong>. </>}
          {cat && data && <>Category: <strong>{data.categories.find((c) => c.id === cat)?.name}</strong>. </>}
          <button type="button" className="button small alt" onClick={() => go('/')}>Show everything</button>
        </p>
      )}
      <Notice kind="error">{error}</Notice>
      {!data && !error && <Spinner />}
      {data && list.length === 0 && <p>Nothing matches. Try another word.</p>}
      {list.length > 0 && (
        <PackedGrid>
          {list.map(({ s: sv, c }) => <ServiceCard key={sv.id} service={sv} categoryName={c?.name} categoryIcon={c?.icon} />)}
        </PackedGrid>
      )}
    </>
  );
}
