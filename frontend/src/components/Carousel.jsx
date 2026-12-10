// Pictures and videos of one service, one at a time. Swipe on a phone (the browser snaps to each one), use the arrows or the
// keyboard on a computer. The counter says where you are, for example "3 / 7".
import { useEffect, useRef, useState } from 'react';
import { mediaUrl } from '../api.js';
import Icon from '../icons.jsx';

export default function Carousel({ media, name = '' }) {
  const items = (media ?? []).filter((m) => m.kind === 'IMAGE' || m.kind === 'VIDEO');
  const track = useRef(null);
  const [index, setIndex] = useState(0);
  const [height, setHeight] = useState(0);
  const slides = useRef([]);
  useEffect(() => { setIndex(0); if (track.current) track.current.scrollLeft = 0; }, [items.length]);
  // The frame is as tall as the picture or video being shown, so there is no empty space around it.
  useEffect(() => {
    const el = slides.current[index];
    if (!el) return undefined;
    const fit = () => setHeight(el.offsetHeight);
    fit();
    const watcher = new ResizeObserver(fit);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [index, items.length]);
  if (items.length === 0) return null;

  const show = (n) => {
    const el = track.current;
    if (!el) return;
    const next = Math.max(0, Math.min(items.length - 1, n));
    el.scrollTo({ left: next * el.clientWidth, behavior: 'smooth' });
    setIndex(next);
  };
  const onScroll = () => {
    const el = track.current;
    if (el && el.clientWidth) setIndex(Math.round(el.scrollLeft / el.clientWidth));
  };
  const onKey = (e) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); show(index + 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); show(index - 1); }
  };

  return (
    <div className="carousel" role="group" aria-roledescription="carousel" aria-label={`Pictures and videos of ${name}`}>
      <div className="carousel-track" style={height ? { height } : undefined} ref={track} onScroll={onScroll} onKeyDown={onKey} tabIndex={0}>
        {items.map((m, i) => (
          <figure key={m.id} ref={(el) => { slides.current[i] = el; }} className="slide" aria-label={`${i + 1} of ${items.length}`}>
            {m.kind === 'IMAGE'
              ? <img src={mediaUrl(m.id)} alt={m.description || `${name}, picture ${i + 1}`} loading={i === 0 ? 'eager' : 'lazy'} />
              : <video src={mediaUrl(m.id)} controls preload="metadata" playsInline />}
            {m.description && <figcaption>{m.description}</figcaption>}
          </figure>
        ))}
      </div>
      <span className="carousel-count" aria-live="polite">{index + 1} / {items.length}</span>
      {items.length > 1 && (
        <>
          <button type="button" className="carousel-arrow prev" aria-label="Previous" disabled={index === 0} onClick={() => show(index - 1)}><Icon name="left" size={22} /></button>
          <button type="button" className="carousel-arrow next" aria-label="Next" disabled={index === items.length - 1} onClick={() => show(index + 1)}><Icon name="right" size={22} /></button>
        </>
      )}
    </div>
  );
}
