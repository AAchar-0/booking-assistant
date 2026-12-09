// The home page: services grouped by category, with a search word or a category picked from the address.
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../auth.jsx';
import { go } from '../context.js';
import { errorText, Notice, Spinner } from '../ui.jsx';
import Icon from '../icons.jsx';
import ServiceCard from '../components/ServiceCard.jsx';
import { loadCatalog, matchServices } from '../components/SearchBox.jsx';

export default function ServicesPage({ params }) {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { loadCatalog().then(setData).catch((e) => setError(errorText(e))); }, []);

  const q = (params.q || '').trim();
  const cat = params.cat ? Number(params.cat) : null;
  const groups = useMemo(() => {
    if (!data) return [];
    const list = q ? matchServices({ ...data, services: data.services }, q) : data.services;
    const wanted = cat ? list.filter((s) => s.categoryId === cat) : list;
    const out = data.categories.map((c) => ({ category: c, services: wanted.filter((s) => s.categoryId === c.id) })).filter((g) => g.services.length);
    const loose = wanted.filter((s) => !data.categories.some((c) => c.id === s.categoryId));
    if (loose.length) out.push({ category: { id: 0, name: 'More services', icon: 'tag' }, services: loose });
    return out;
  }, [data, q, cat]);

  return (
    <>
      <section className="hero">
        <h1>Book your appointment</h1>
        <p>Pick a service, choose a time that suits you, and you are done.</p>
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
      {data && groups.length === 0 && <p>Nothing matches. Try another word.</p>}
      {groups.map((g) => (
        <section key={g.category.id} className="group">
          <h2 className="group-title"><Icon name={g.category.icon} size={22} />{g.category.name}</h2>
          <ul className="cards">{g.services.map((s) => <ServiceCard key={s.id} service={s} />)}</ul>
        </section>
      ))}
    </>
  );
}
