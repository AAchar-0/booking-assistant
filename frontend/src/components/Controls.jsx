// Our own form controls, drawn by us instead of the browser, so they look the same everywhere.
import { useEffect, useRef, useState } from 'react';
import Icon from '../icons.jsx';
import Calendar from './Calendar.jsx';
import { formatDate } from '../format.js';

/** Closes a popup when you press Escape or click elsewhere. */
function useDismiss(open, close, ref) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) close(); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDown); };
  }, [open, close, ref]);
}

export function Select({ label, value, options, onChange, placeholder = 'Choose' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useDismiss(open, () => setOpen(false), ref);
  const current = options.find((o) => o.value === value);
  return (
    <div className="field" ref={ref}>
      {label && <span className="field-label">{label}</span>}
      <button type="button" className="select-button" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className={current ? '' : 'muted'}>{current ? current.label : placeholder}</span>
        <Icon name="down" size={18} />
      </button>
      {open && (
        <ul className="select-list" role="listbox">
          {options.map((o) => (
            <li key={String(o.value)} role="option" aria-selected={o.value === value}>
              <button type="button" className={o.value === value ? 'on' : ''} onClick={() => { onChange(o.value); setOpen(false); }}>{o.label}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Check({ checked, onChange, children }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} className="check" onClick={() => onChange(!checked)}>
      <span className="check-box">{checked && <Icon name="check" size={16} />}</span>
      <span>{children}</span>
    </button>
  );
}

export function DateField({ label, value, onChange, min, max, marked }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useDismiss(open, () => setOpen(false), ref);
  return (
    <div className="field" ref={ref}>
      {label && <span className="field-label">{label}</span>}
      <button type="button" className="select-button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{value ? formatDate(value) : 'Pick a date'}</span>
        <Icon name="calendar" size={18} />
      </button>
      {open && (
        <div className="popup" role="dialog" aria-label="Pick a date">
          <Calendar selected={value} min={min} max={max} marked={marked} onPick={(d) => { onChange(d); setOpen(false); }} />
        </div>
      )}
    </div>
  );
}

export function PasswordField({ label, value, onChange, autoComplete, minLength, hint }) {
  const [shown, setShown] = useState(false);
  return (
    <label>{label} {hint}
      <span className="with-icon-end">
        <input type={shown ? 'text' : 'password'} required minLength={minLength} autoComplete={autoComplete} value={value} onChange={onChange} />
        <button type="button" className="icon-end" aria-label={shown ? 'Hide password' : 'Show password'} aria-pressed={shown} onClick={() => setShown(!shown)}>
          <Icon name={shown ? 'eyeOff' : 'eye'} size={20} />
        </button>
      </span>
    </label>
  );
}
