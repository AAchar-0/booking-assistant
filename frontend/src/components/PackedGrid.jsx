// A grid that packs its cards: each card is placed in the lowest free spot, a wide card (a wide picture) takes two columns,
// and a card that would leave a hole is held back while later cards fill the space first. Empty space only remains at the very end.
import { useEffect, useRef } from 'react';

const ROW = 8;      // pixels per grid row
const GAP = 16;     // space kept under each card
const TOLERANCE = 8; // rows (64px): the most a wide card may leave empty beside it

export function pack(items, columns) {
  const heights = new Array(columns).fill(0);
  const placed = [];
  const waiting = items.map((item, index) => ({ ...item, index }));
  const bestPair = () => {
    let best = null;
    for (let c = 0; c + 1 < columns; c++) {
      const waste = Math.abs(heights[c] - heights[c + 1]);
      if (!best || waste < best.waste) best = { col: c, waste };
    }
    return best;
  };
  while (waiting.length) {
    let pick = -1;
    let at = null;
    let span = 1;
    for (let i = 0; i < waiting.length; i++) {
      const it = waiting[i];
      if (!it.wide || columns < 2) { pick = i; at = { col: heights.indexOf(Math.min(...heights)) }; break; }
      const pair = bestPair();
      if (pair && pair.waste <= TOLERANCE) { pick = i; at = pair; span = 2; break; }
    }
    if (pick < 0) { pick = 0; at = { col: heights.indexOf(Math.min(...heights)) }; } // only wide cards are left and none fits flush: use one column so no hole is left
    const it = waiting.splice(pick, 1)[0];
    const rows = span === 2 ? it.rowsWide : it.rowsNarrow;
    const top = Math.max(...heights.slice(at.col, at.col + span));
    for (let c = at.col; c < at.col + span; c++) heights[c] = top + rows;
    placed.push({ index: it.index, col: at.col + 1, row: top + 1, rows, span });
  }
  return placed;
}

export default function PackedGrid({ children, className = '' }) {
  const list = useRef(null);
  useEffect(() => {
    const ul = list.current;
    if (!ul) return undefined;
    const layout = () => {
      const columns = getComputedStyle(ul).gridTemplateColumns.split(' ').filter(Boolean).length || 1;
      const cards = [...ul.children];
      const rowsOf = (el) => Math.ceil((el.offsetHeight + GAP) / ROW);
      // Measure every card one column wide, then the wide ones two columns wide, because a card's height depends on its width.
      cards.forEach((el) => { el.style.gridColumnEnd = 'span 1'; });
      const narrow = cards.map(rowsOf);
      cards.forEach((el) => { if (el.classList.contains('wide') && columns >= 2) el.style.gridColumnEnd = 'span 2'; });
      const items = cards.map((el, i) => ({ rowsNarrow: narrow[i], rowsWide: el.classList.contains('wide') && columns >= 2 ? rowsOf(el) : narrow[i], wide: el.classList.contains('wide') }));
      for (const p of pack(items, columns)) {
        const el = cards[p.index];
        const set = { gridColumnStart: String(p.col), gridColumnEnd: `span ${p.span}`, gridRowStart: String(p.row), gridRowEnd: `span ${p.rows}` };
        for (const [k, v] of Object.entries(set)) if (el.style[k] !== v) el.style[k] = v;
      }
    };
    layout();
    const watcher = new ResizeObserver(layout);
    watcher.observe(ul);
    const watched = new Set();
    const watchCards = () => [...ul.children].forEach((el) => { if (!watched.has(el)) { watched.add(el); watcher.observe(el); } });
    watchCards();
    const changes = new MutationObserver(() => { watchCards(); layout(); });
    changes.observe(ul, { childList: true, attributes: true, attributeFilter: ['class'], subtree: true });
    return () => { watcher.disconnect(); changes.disconnect(); };
  }, []);
  return <ul ref={list} className={`cards packed ${className}`}>{children}</ul>;
}
