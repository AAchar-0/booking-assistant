// Create or edit one service: text, category, price, optional length, optional link, pictures and videos.
import { useRef, useState } from 'react';
import { api, upload, mediaUrl } from '../api.js';
import { errorText, Notice } from '../ui.jsx';
import Icon from '../icons.jsx';
import { Check, Select, StatusButton, useStatus } from './Controls.jsx';
import CaptchaField, { useCaptcha } from './CaptchaField.jsx';

const EMPTY = { name: '', description: '', keywords: '', price: '', minutes: '', showMinutes: false, categoryId: null };
const MAX_VIDEO_SECONDS = 60;
const MAX_VIDEO_BYTES = 25_000_000;

/** Shrinks a picture in the browser until it is under 1 MB, so phone photos upload without fuss. */
export async function shrinkImage(file, maxBytes = 900_000) {
  if (file.size <= maxBytes) return file;
  const bitmap = await createImageBitmap(file);
  let scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  for (let i = 0; i < 6; i += 1) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    if (blob && blob.size <= maxBytes) return blob;
    scale *= 0.75;
  }
  throw new Error('That picture is too large. Please pick a smaller one.');
}

/** How long a video is, read in the browser before anything is uploaded. */
export function videoSeconds(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.onloadedmetadata = () => { URL.revokeObjectURL(url); resolve(Number.isFinite(v.duration) ? v.duration : null); };
    v.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
    v.src = url;
  });
}

function fromService(s) {
  return {
    name: s.name, description: s.description ?? '', keywords: s.keywords ?? '', price: String(s.priceCents / 100),
    minutes: s.showMinutes ? String(s.durationMinutes) : '', showMinutes: !!s.showMinutes, categoryId: s.categoryId ?? null,
  };
}

let stagedId = 0;

export default function ServiceEditor({ service, categories, onSaved, onCancel }) {
  const [form, setForm] = useState(service ? fromService(service) : EMPTY);
  const [current, setCurrent] = useState(service);
  const [staged, setStaged] = useState([]);         // files chosen but not uploaded yet: { id, kind, file, preview, caption }
  const [error, setError] = useState('');
  const [status, run] = useStatus();
  const captcha = useCaptcha();
  const poster = useRef(null);
  const picture = useRef(null);
  const video = useRef(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function choose(kind, file, asPoster = false) {
    if (!file) return;
    if (asPoster) kind = file.type.startsWith('video') ? 'video' : 'picture';
    setError('');
    try {
      let data = file;
      if (kind === 'picture') data = await shrinkImage(file);
      else {
        if (file.size > MAX_VIDEO_BYTES) throw new Error('This video file is too large (the limit is 25 MB). Please trim it to 1 minute or lower its quality.');
        const seconds = await videoSeconds(file);
        if (seconds !== null && seconds > MAX_VIDEO_SECONDS + 0.5) {
          throw new Error(`This video is ${Math.round(seconds)} seconds long. Videos can be 1 minute at most. Please pick a shorter one.`);
        }
      }
      setStaged((list) => [...(asPoster ? list.map((x) => ({ ...x, poster: false })) : list), { id: ++stagedId, kind, file: data, preview: URL.createObjectURL(data), caption: '', poster: asPoster }]);
    } catch (e) { setError(e.message); }
  }
  const unstage = (id) => setStaged((list) => list.filter((x) => x.id !== id));
  const caption = (id, text) => setStaged((list) => list.map((x) => (x.id === id ? { ...x, caption: text } : x)));

  const save = (e) => {
    e.preventDefault();
    return run(async () => {
      setError('');
      const minutes = form.minutes.trim() === '' ? undefined : Number(form.minutes);
      const body = {
        name: form.name, description: form.description, keywords: form.keywords, priceCents: Math.round(Number(form.price) * 100), categoryId: form.categoryId,
        ...(minutes === undefined ? {} : { durationMinutes: minutes, showMinutes: form.showMinutes }),
      };
      if (minutes === undefined && current) body.showMinutes = false;       // no length entered: nothing shown to customers
      Object.assign(body, captcha.proof);
      let saved = current;
      try {
        const r = current
          ? await api(`/admin/services/${current.id}`, { method: 'PATCH', body })
          : await api('/admin/services', { method: 'POST', body: { ...body, categoryId: body.categoryId ?? undefined } });
        saved = { ...(current ?? {}), ...r.service, media: current?.media ?? [] };
      } catch (err) { setError(errorText(err)); captcha.refresh(); return false; }
      captcha.refresh();
      // Files go up after the service exists. One that fails stays in the list with its reason; the others are kept.
      const left = [];
      let failed = '';
      for (const item of staged) {
        try {
          const parts = [item.caption.trim() && `description=${encodeURIComponent(item.caption.trim())}`, item.poster && 'poster=1'].filter(Boolean);
          const q = parts.length ? `?${parts.join('&')}` : '';
          const r = await upload(`/admin/services/${saved.id}/media${q}`, item.file);
          saved = { ...saved, media: [...saved.media, r.media] };
        } catch (err) { failed = errorText(err); left.push(item); }
      }
      setCurrent(saved); setStaged(left);
      onSaved?.();
      if (failed) { setError(`The service was saved, but a file was not added: ${failed}`); return false; }
      return true;
    });
  };

  async function makeCover(id) {
    try {
      await api(`/admin/media/${id}/poster`, { method: 'POST' });
      const list = current.media.map((m) => ({ ...m, poster: m.id === id }));
      setCurrent({ ...current, media: [...list.filter((m) => m.poster), ...list.filter((m) => !m.poster)] });
      onSaved?.();
    } catch (err) { setError(errorText(err)); }
  }

  async function remove(id) {
    try { await api(`/admin/media/${id}`, { method: 'DELETE' }); setCurrent({ ...current, media: current.media.filter((m) => m.id !== id) }); onSaved?.(); }
    catch (err) { setError(errorText(err)); }
  }

  return (
    <div className="panel editor">
      <h2>{current ? 'Edit service' : 'Add a service'}</h2>
      <form onSubmit={save}>
        <label>Name <input required maxLength="100" value={form.name} onChange={set('name')} /></label>
        <Select label="Category" value={form.categoryId} placeholder="No category" onChange={(v) => setForm({ ...form, categoryId: v })}
          options={[{ value: null, label: 'No category' }, ...categories.map((c) => ({ value: c.id, label: c.name, icon: c.icon }))]} />
        <label>Description <textarea rows="3" maxLength="500" value={form.description} onChange={set('description')} /></label>
        <label>Search words <span className="muted small">(separate with spaces, customers can find the service with these)</span>
          <input maxLength="200" value={form.keywords} onChange={set('keywords')} /></label>
        <label>Price (KES) <input type="number" inputMode="decimal" min="0" step="1" required value={form.price} onChange={set('price')} /></label>
        <label>Minutes, optional <span className="muted small">(a multiple of 5; leave empty to skip)</span>
          <input type="number" inputMode="numeric" min="5" max="480" step="5" value={form.minutes} onChange={set('minutes')} /></label>
        {form.minutes.trim() !== '' && <Check checked={form.showMinutes} onChange={(v) => setForm({ ...form, showMinutes: v })}>Show the minutes to customers</Check>}

        <div className="media-admin">
          <h3>Pictures and videos</h3>
          <p className="muted small">Optional. Customers only see what you add. A short caption under each file is optional too and is shown with the service description.</p>
          <ul className="media-list">
            {(current?.media ?? []).map((m, i) => (
              <li key={`m${m.id}`}>
                {m.kind === 'IMAGE' && <img src={mediaUrl(m.id)} alt="" />}
                {m.kind === 'VIDEO' && <video src={mediaUrl(m.id)} preload="metadata" muted />}
                {m.description && <span className="small">{m.description}</span>}
                {(m.poster || (i === 0 && !current.media.some((x) => x.poster))) && <span className="cover-tag">Cover</span>}
                {i > 0 || (!m.poster && current.media.some((x) => x.poster)) ? <button type="button" className="button small alt" onClick={() => makeCover(m.id)}>Make cover</button> : null}
                <button type="button" className="button small danger" onClick={() => remove(m.id)}><Icon name="trash" size={16} />Remove</button>
              </li>
            ))}
            {staged.map((x) => (
              <li key={`s${x.id}`} className="staged">
                {x.kind === 'picture' ? <img src={x.preview} alt="" /> : <video src={x.preview} preload="metadata" muted />}
                <input value={x.caption} maxLength="200" onChange={(e) => caption(x.id, e.target.value)} placeholder="Caption, optional" aria-label="Caption, optional" />
                {x.poster && <span className="cover-tag">Poster</span>}
                <span className="muted small">Added when you save</span>
                <button type="button" className="button small alt" onClick={() => unstage(x.id)}>Take out</button>
              </li>
            ))}
          </ul>
          <p className="poster-note"><strong>Poster:</strong> the poster is the cover of this service. If you add one, it is the only picture or video customers see on the services list. Your other pictures and videos show after they open the service. If you add pictures or videos without a poster, the first one is used as the cover automatically.</p>
          <div className="btn-row">
            <input ref={poster} type="file" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" hidden onChange={(e) => { choose('picture', e.target.files[0], true); e.target.value = ''; }} />
            <button type="button" className="button" onClick={() => poster.current.click()}><Icon name="star" size={18} />Add a poster</button>
          </div>
          <div className="btn-row">
            <input ref={picture} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { choose('picture', e.target.files[0]); e.target.value = ''; }} />
            <input ref={video} type="file" accept="video/mp4,video/webm" hidden onChange={(e) => { choose('video', e.target.files[0]); e.target.value = ''; }} />
            <button type="button" className="button alt" onClick={() => picture.current.click()}><Icon name="camera" size={18} />Add a picture</button>
            <button type="button" className="button alt" onClick={() => video.current.click()}><Icon name="film" size={18} />Add a video</button>
          </div>
          <p className="muted small">Pictures are made small automatically. Videos can be 1 minute long at most (up to 25 MB).</p>
        </div>

        <CaptchaField captcha={captcha} />
        <Notice kind="error">{error}</Notice>
        <div className="btn-row">
          <StatusButton type="submit" status={status} disabled={!captcha.ready} label={current ? 'Save' : 'Add service'} busyText="Saving..." doneText={current ? 'Saved' : 'Added'} />
          {onCancel && <button type="button" className="button alt" onClick={onCancel}>Close</button>}
        </div>
      </form>
    </div>
  );
}
