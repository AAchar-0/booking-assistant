// A month calendar. "marked" is a Set (or array) of dates to highlight; "onPick" gets the clicked date.
import { useState } from 'react';
import Icon from '../icons.jsx';
import { addMonths, monthGrid, monthTitle } from '../format.js';

const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

export default function Calendar({ selected, marked = [], marks = null, min, max, today, onPick, onMonth }) {
  const [month, setMonth] = useState((selected || today || min || new Date().toISOString().slice(0, 10)).slice(0, 7));
  // marks: { '2026-12-10': ['CONFIRMED', 'NO_SHOW'] } colours a day by its most important status and adds a dot per status.
  const set = new Set(marks ? Object.keys(marks) : marked);
  const primary = (list) => ['NO_SHOW', 'CONFIRMED', 'COMPLETED', 'CANCELLED'].find((s) => list.includes(s)) ?? list[0];
  const move = (d) => { const next = addMonths(month, d); setMonth(next); onMonth?.(next); };
  return (
    <div className="calendar">
      <div className="cal-head">
        <button type="button" className="icon-button" aria-label="Previous month" onClick={() => move(-1)}><Icon name="left" size={18} /></button>
        <strong aria-live="polite">{monthTitle(month)}</strong>
        <button type="button" className="icon-button" aria-label="Next month" onClick={() => move(1)}><Icon name="right" size={18} /></button>
      </div>
      <div className="cal-grid" role="grid">
        {DAYS.map((d) => <span key={d} className="cal-dow" role="columnheader">{d}</span>)}
        {monthGrid(month).flat().map((d, i) => {
          if (!d) return <span key={`p${i}`} className="cal-pad" />;
          const off = (min && d < min) || (max && d > max);
          const cls = ['cal-day', set.has(d) ? 'marked' : '', marks?.[d] ? `st-${primary(marks[d]).toLowerCase()}` : '', d === selected ? 'selected' : '', d === today ? 'today' : ''].join(' ');
          return (
            <button key={d} type="button" className={cls} disabled={off} aria-pressed={d === selected}
              aria-label={`${d}${set.has(d) ? ', has bookings' : ''}`} onClick={() => onPick?.(d)}>
              {Number(d.slice(8))}
              {marks?.[d] && <span className="dots" aria-hidden="true">{[...new Set(marks[d])].map((s) => <i key={s} className={`dot st-${s.toLowerCase()}`} />)}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
