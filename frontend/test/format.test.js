import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, buildHash, formatDate, formatDateTime, formatMoney, parseHash } from '../src/format.js';

test('money is shown in whole units, with cents only when needed', () => {
  assert.equal(formatMoney(150000, 'KES'), 'KES 1,500');
  assert.equal(formatMoney(150050, 'KES'), 'KES 1,500.50');
  assert.equal(formatMoney(0, 'KES'), 'KES 0');
});

test('dates do not shift with the visitor time zone', () => {
  assert.equal(formatDate('2026-11-27'), 'Fri 27 Nov 2026');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

test('date-times are shown in the business time zone', () => {
  assert.equal(formatDateTime('2026-11-27T07:00:00.000Z', 'Africa/Nairobi'), 'Fri 27 Nov 10:00');
  assert.equal(formatDateTime('2026-11-27T07:00:00.000Z', 'America/New_York'), 'Fri 27 Nov 02:00');
});

test('hash routes round-trip', () => {
  assert.deepEqual(parseHash(''), { path: '/', params: {} });
  assert.deepEqual(parseHash('#/book?service=2&date=2026-12-01'), { path: '/book', params: { service: '2', date: '2026-12-01' } });
  assert.equal(buildHash('/book', { service: 2, date: '', x: undefined }), '#/book?service=2');
  assert.equal(buildHash('/mine'), '#/mine');
});

import { addMonths, dayInZone, monthGrid, monthTitle, splitBrand, timeInZone } from '../src/format.js';
import { iconColumns } from '../src/layout.js';

test('a month grid starts on Monday and every row has seven cells', () => {
  const rows = monthGrid('2026-12');            // 1 Dec 2026 is a Tuesday
  assert.ok(rows.every((r) => r.length === 7));
  assert.equal(rows[0][0], null);
  assert.equal(rows[0][1], '2026-12-01');
  assert.equal(rows.flat().filter(Boolean).length, 31);
});

test('months move forward and back across a year', () => {
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(addMonths('2026-01', -1), '2025-12');
  assert.equal(monthTitle('2026-12'), 'December 2026');
});

test('a booking time is placed on the right day in the business time zone', () => {
  assert.equal(dayInZone('2026-11-27T22:30:00.000Z', 'Africa/Nairobi'), '2026-11-28');
  assert.equal(timeInZone('2026-11-27T07:00:00.000Z', 'Africa/Nairobi'), '10:00');
});

test('the brand name splits into a boxed word and the rest', () => {
  assert.deepEqual(splitBrand('Acacia Studio'), ['Acacia', 'Studio']);
  assert.deepEqual(splitBrand('Solo'), ['Solo', '']);
});

test('icons fill every cell of the grid, or fit one row', () => {
  assert.equal(iconColumns(5, 8), 5);
  assert.equal(iconColumns(10, 6), 5);       // 5 x 2
  assert.equal(iconColumns(9, 6), 3);        // 3 x 3
  assert.equal(iconColumns(7, 6), 6);        // no even split: the caller shrinks the cells
});
