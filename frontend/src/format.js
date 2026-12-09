// Small formatting helpers (plain JavaScript, so they can be unit-tested without a browser).

/** 150000 cents of KES -> "KES 1,500" */
export function formatMoney(cents, currency = 'KES') {
  const amount = cents / 100;
  return `${currency} ${amount.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/** "2026-11-27" -> "Fri 27 Nov 2026". Works on the calendar date only, so no time zone can shift it. */
export function formatDate(date) {
  const [y, m, d] = date.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(y, m - 1, d))).replace(/,/g, '');      // some Intl versions add a comma, some do not
}

/** "2026-11-27T07:00:00.000Z" in a time zone -> "Fri 27 Nov, 10:00" */
export function formatDateTime(iso, timeZone) {
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone })
    .format(new Date(iso)).replace(/,/g, '');
}

export function addDays(date, days) {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return t.toISOString().slice(0, 10);
}

/** Parses "#/book?service=2&date=2026-12-01" into { path: '/book', params: { service: '2', date: '2026-12-01' } }. */
export function parseHash(hash) {
  const text = (hash || '').replace(/^#/, '') || '/';
  const [path, query = ''] = text.split('?');
  return { path: path || '/', params: Object.fromEntries(new URLSearchParams(query)) };
}

export function buildHash(path, params = {}) {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '')).toString();
  return `#${path}${query ? `?${query}` : ''}`;
}

/** "2026-12" -> weeks of a month as rows of 7 cells (Monday first). A cell is a "YYYY-MM-DD" text, or null for padding. */
export function monthGrid(month) {
  const [y, m] = month.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const lead = (first.getUTCDay() + 6) % 7;               // Monday = 0
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  const rows = [];
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
  return rows;
}

/** Moves "2026-12" forward or back by whole months. */
export function addMonths(month, delta) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function monthTitle(month) {
  const [y, m] = month.split('-').map(Number);
  return new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 1)));
}

/** The calendar day of an instant, in the business time zone: "2026-11-27". */
export function dayInZone(iso, timeZone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

export function timeInZone(iso, timeZone) {
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone }).format(new Date(iso));
}

/** Splits "Acacia Studio" into ["Acacia", "Studio"] for the coloured name box. */
export function splitBrand(name) {
  const [first, ...rest] = String(name || 'Acacia Studio').trim().split(/\s+/);
  return [first, rest.join(' ')];
}
