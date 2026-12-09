import { useEffect, useState } from 'react';
import { go } from '../context.js';
import { errorText, Notice, Spinner } from '../ui.jsx';
import Icon from '../icons.jsx';
import { loadCatalog } from '../components/SearchBox.jsx';

export default function CategoriesPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { loadCatalog().then(setData).catch((e) => setError(errorText(e))); }, []);
  return (
    <section>
      <h1>Categories</h1>
      <Notice kind="error">{error}</Notice>
      {!data && !error && <Spinner />}
      {data && data.categories.length === 0 && <p>No categories yet.</p>}
      <ul className="cards tiles">
        {data?.categories.map((c) => (
          <li key={c.id}>
            <button type="button" className="tile" onClick={() => go('/', { cat: c.id })}>
              <Icon name={c.icon} size={30} /><span>{c.name}</span>
              <span className="muted small">{data.services.filter((s) => s.categoryId === c.id).length} services</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
