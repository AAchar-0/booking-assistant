// Create or edit one service: text, category, price, optional length, optional link, pictures and videos.
import { useRef, useState } from 'react';
import { api, upload, mediaUrl } from '../api.js';
import { errorText, Notice } from '../ui.jsx';
import Icon from '../icons.jsx';
import { Check, Select } from './Controls.jsx';

const EMPTY = { name: '', description: '', keywords: '', price: '', minutes: '', showMinutes: false, categoryId: null, linkText: '', linkUrl: '' };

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

function fromService(s) {
  return {
    name: s.name, description: s.description ?? '', keywords: s.keywords ?? '', price: String(s.priceCents / 100),
    minutes: s.showMinutes ? String(s.durationMinutes) : '', showMinutes: !!s.showMinutes, categoryId: s.categoryId ?? null,
    linkText: s.linkText ?? '', linkUrl: s.linkUrl ?? '',
  };
}

export default function ServiceEditor({ service, categories, onSaved, onCancel }) {
  const [form, setForm] = useState(service ? fromService(service) : EMPTY);
  const [current, setCurrent] = useState(service);
  const [videoLink, setVideoLink] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);
  const picture = useRef(null);
  const video = useRef(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  async function save(e) {
    e.preventDefault(); setError(''); setDone(''); setBusy(true);
    const minutes = form.minutes.trim() === '' ? undefined : Number(form.minutes);
    const body = {
      name: form.name, description: form.description, keywords: form.keywords, priceCents: Math.round(Number(form.price) * 100),
      categoryId: form.categoryId, linkText: form.linkText, linkUrl: form.linkUrl,
      ...(minutes === undefined ? {} : { durationMinutes: minutes, showMinutes: form.showMinutes }),
    };
    if (minutes === undefined && current) body.showMinutes = false;       // no length entered: nothing shown to customers
    if (!body.linkUrl) { delete body.linkUrl; delete body.linkText; }
    try {
      const r = current
        ? await api(`/admin/services/${current.id}`, { method: 'PATCH', body })
        : await api('/admin/services', { method: 'POST', body: { ...body, categoryId: body.categoryId ?? undefined } });
      setCurrent((c) => ({ ...(c ?? {}), ...r.service, media: c?.media ?? [] }));
      setDone(current ? 'Saved.' : 'Service added. You can add a picture or video now.');
      onSaved?.();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }

  async function addFile(kind, file) {
    if (!file || !current) return;
    setError(''); setBusy(true);
    try {
      const data = kind === 'picture' ? await shrinkImage(file) : file;
      const r = await upload(`/admin/services/${current.id}/media`, data);
      setCurrent({ ...current, media: [...(current.media ?? []), r.media] });
      onSaved?.();
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  async function addLink() {
    setError('');
    try {
      const r = await api(`/admin/services/${current.id}/video-link`, { method: 'POST', body: { url: videoLink } });
      setCurrent({ ...current, media: [...(current.media ?? []), r.media] }); setVideoLink(''); onSaved?.();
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
          options={[{ value: null, label: 'No category' }, ...categories.map((c) => ({ value: c.id, label: c.name }))]} />
        <label>Description <textarea rows="3" maxLength="500" value={form.description} onChange={set('description')} /></label>
        <label>Search words <span className="muted small">(separate with spaces, customers can find the service with these)</span>
          <input maxLength="200" value={form.keywords} onChange={set('keywords')} /></label>
        <label>Price (KES) <input type="number" inputMode="decimal" min="0" step="1" required value={form.price} onChange={set('price')} /></label>
        <label>Minutes, optional <span className="muted small">(a multiple of 5; leave empty to skip)</span>
          <input type="number" inputMode="numeric" min="5" max="480" step="5" value={form.minutes} onChange={set('minutes')} /></label>
        {form.minutes.trim() !== '' && <Check checked={form.showMinutes} onChange={(v) => setForm({ ...form, showMinutes: v })}>Show the minutes to customers</Check>}
        <label>Link button text, optional <input maxLength="40" value={form.linkText} onChange={set('linkText')} placeholder="For example: Join the meeting" /></label>
        <label>Link address, optional <input type="url" maxLength="500" value={form.linkUrl} onChange={set('linkUrl')} placeholder="https://" /></label>
        <Notice kind="error">{error}</Notice>
        <Notice kind="success">{done}</Notice>
        <div className="btn-row">
          <button type="submit" className="button" disabled={busy}>{current ? 'Save' : 'Add service'}</button>
          {onCancel && <button type="button" className="button alt" onClick={onCancel}>Close</button>}
        </div>
      </form>

      {current && (
        <div className="media-admin">
          <h3>Pictures and videos</h3>
          <p className="muted small">Optional. Customers only see what you add here.</p>
          <ul className="media-list">
            {(current.media ?? []).map((m) => (
              <li key={m.id}>
                {m.kind === 'IMAGE' && <img src={mediaUrl(m.id)} alt="" />}
                {m.kind === 'VIDEO' && <video src={mediaUrl(m.id)} preload="metadata" muted />}
                {m.kind === 'VIDEO_LINK' && <span className="small">{m.url}</span>}
                <button type="button" className="button small danger" onClick={() => remove(m.id)}><Icon name="trash" size={16} />Remove</button>
              </li>
            ))}
          </ul>
          <div className="btn-row">
            <input ref={picture} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { addFile('picture', e.target.files[0]); e.target.value = ''; }} />
            <input ref={video} type="file" accept="video/mp4,video/webm" hidden onChange={(e) => { addFile('video', e.target.files[0]); e.target.value = ''; }} />
            <button type="button" className="button" disabled={busy} onClick={() => picture.current.click()}><Icon name="camera" size={18} />Add a picture</button>
            <button type="button" className="button" disabled={busy} onClick={() => video.current.click()}><Icon name="plus" size={18} />Add a video</button>
          </div>
          <p className="muted small">Uploaded videos can be up to 8 MB. For a longer video, paste a link instead.</p>
          <div className="chat-form">
            <input type="url" value={videoLink} onChange={(e) => setVideoLink(e.target.value)} placeholder="https:// video link" aria-label="Video link" />
            <button type="button" className="button" disabled={!videoLink} onClick={addLink}><Icon name="link" size={18} />Add link</button>
          </div>
        </div>
      )}
    </div>
  );
}
