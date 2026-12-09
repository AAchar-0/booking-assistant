// The round logo scroll handle, same as on the portfolio site. Only on wide screens with a mouse; phones keep their own scrollbar.
import { useEffect, useRef } from 'react';

const SIZE = 36;
const GAP = 10;

export default function ScrollThumb() {
  const ref = useRef(null);
  useEffect(() => {
    const thumb = ref.current;
    const wide = window.matchMedia('(min-width: 1050px) and (pointer: fine)');
    const maxScroll = () => document.documentElement.scrollHeight - window.innerHeight;
    const range = () => {
      const header = document.querySelector('.site-header');
      const top = (header ? header.getBoundingClientRect().height : 0) + GAP;
      return { top, bottom: Math.max(top, window.innerHeight - SIZE - GAP) };
    };
    const place = () => {
      if (!wide.matches) return;
      const s = maxScroll();
      thumb.hidden = s <= 0;
      const p = s > 0 ? Math.min(1, Math.max(0, window.scrollY / s)) : 0;
      const { top, bottom } = range();
      thumb.style.transform = `translateY(${top + p * (bottom - top)}px)`;
    };
    let dragging = false;
    const down = (e) => { dragging = true; thumb.setPointerCapture(e.pointerId); thumb.classList.add('dragging'); e.preventDefault(); };
    const move = (e) => {
      if (!dragging) return;
      const { top, bottom } = range();
      const y = Math.min(bottom, Math.max(top, e.clientY - SIZE / 2));
      window.scrollTo({ top: (bottom > top ? (y - top) / (bottom - top) : 0) * maxScroll(), behavior: 'instant' });
    };
    const up = () => { dragging = false; thumb.classList.remove('dragging'); };
    const watcher = new ResizeObserver(place);
    watcher.observe(document.body);
    window.addEventListener('scroll', place, { passive: true });
    window.addEventListener('resize', place);
    thumb.addEventListener('pointerdown', down); thumb.addEventListener('pointermove', move);
    thumb.addEventListener('pointerup', up); thumb.addEventListener('pointercancel', up);
    place();
    return () => {
      watcher.disconnect();
      window.removeEventListener('scroll', place); window.removeEventListener('resize', place);
      thumb.removeEventListener('pointerdown', down); thumb.removeEventListener('pointermove', move);
      thumb.removeEventListener('pointerup', up); thumb.removeEventListener('pointercancel', up);
    };
  }, []);
  return (
    <div className="scroll-thumb" ref={ref} aria-hidden="true" hidden>
      <span className="scroll-thumb-disc"><img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" width="32" height="32" /></span>
    </div>
  );
}
