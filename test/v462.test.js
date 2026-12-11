// 4.62: «Аналитика» — on time, rounds, shifts and their days, the timer, by direction, by month, recent against before.
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../src/renderer/logic.js');

const TODAY = '2026-12-11';
const st = (date, from, to) => ({ type: 'status', date, from, to });
const card = (id, o) => ({ id, status: 'in_progress', history: [], timeLog: [], ...o });
const log = (from, minutes) => ({ userId: 'u', from, to: new Date(Date.parse(from) + minutes * 60000).toISOString() });

test('on time, rounds and the first-time share count accepted cards only', () => {
  const a = L.analytics([
    card('a', { status: 'done', finish: '2026-11-20', history: [st('2026-11-10', 'in_progress', 'review'), st('2026-11-18', 'review', 'done')] }),
    card('b', { status: 'done', finish: '2026-11-01', history: [st('2026-10-20', 'review', 'revision'), st('2026-10-28', 'revision', 'review'), st('2026-11-05', 'review', 'done')] }),
    card('c', { status: 'review', finish: '2026-11-01', history: [st('2026-10-20', 'review', 'revision')] }),
  ], TODAY);
  assert.equal(a.acc, 2);
  assert.equal(a.ok, 1, 'b was accepted after its finish');
  assert.equal(a.rounds, 1, 'the open card c does not count');
  assert.equal(a.first, 1);
});

test('only moves to a later finish are shifts; days and reasons add up; the longest come first', () => {
  const a = L.analytics([
    card('a', { history: [{ type: 'finish', date: '2026-10-01', from: '2026-10-10', to: '2026-10-24', reason: 'input' }, { type: 'finish', date: '2026-10-05', from: '2026-10-24', to: '2026-10-20' }] }),
    card('b', { history: [{ type: 'finish', date: '2026-12-01', from: '2026-12-01', to: '2026-12-04', reason: 'customer', note: 'новое ТЗ' }, { type: 'finish', date: '2026-12-02', from: '', to: '2026-12-10' }] }),
  ], TODAY);
  assert.equal(a.shifts, 2);
  assert.equal(a.days, 17);
  assert.deepEqual(a.reasons, { input: { n: 1, days: 14 }, customer: { n: 1, days: 3 } });
  assert.deepEqual(a.longest.map(x => [x.t.id, x.days]), [['a', 14], ['b', 3]]);
});

test('the last 12 months end with the current one; the last 90 days are compared with the 90 before', () => {
  const a = L.analytics([
    card('a', { status: 'done', finish: '2026-12-31', history: [st('2026-12-05', 'review', 'done')] }),
    card('b', { status: 'done', finish: '2026-07-01', history: [st('2026-07-10', 'review', 'done')] }),
    card('c', { status: 'done', finish: '2025-12-31', history: [st('2025-12-20', 'review', 'done')] }),
  ], TODAY);
  assert.equal(a.months.length, 12);
  assert.equal(a.months[0].key, '2026-01');
  assert.equal(a.months.at(-1).key, '2026-12');
  assert.equal(a.months.at(-1).acc, 1);
  assert.equal(a.months.find(m => m.key === '2026-07').ok, 0);
  assert.equal(a.acc, 3, 'the totals are all-time, a year-old card included');
  assert.deepEqual([a.recent.acc, a.recent.ok, a.prev.acc, a.prev.ok], [1, 1, 1, 0]);
});

test('the timer: minutes by the day they ran; hours per work over accepted cards with a timer only', () => {
  const a = L.analytics([
    card('a', { status: 'done', finish: '2026-12-31', history: [st('2026-12-01', 'review', 'done')], timeLog: [log('2026-11-20T01:00:00.000Z', 120), log('2026-12-01T01:00:00.000Z', 60)] }),
    card('b', { status: 'done', finish: '2026-12-31', history: [st('2026-12-02', 'review', 'done')] }),
    card('c', { timeLog: [log('2026-12-03T01:00:00.000Z', 30), { from: 'bad', to: 'bad' }] }),
  ], TODAY);
  assert.equal(a.minutes, 210);
  assert.equal(a.doneMinutes, 180);
  assert.equal(a.doneTimed, 1, 'b has no timer and does not dilute the hours per work');
  assert.equal(a.months.find(m => m.key === '2026-11').minutes, 120);
  assert.equal(a.months.at(-1).minutes, 90);
});

test('groups (directions) carry the same figures', () => {
  const a = L.analytics([
    card('a', { status: 'done', marks: 'АР', finish: '2026-12-31', history: [st('2026-12-01', 'review', 'done')] }),
    card('b', { status: 'done', marks: 'ОВ', finish: '2026-11-01', history: [st('2026-11-10', 'review', 'done'), { type: 'finish', date: '2026-10-01', from: '2026-10-25', to: '2026-11-01', reason: 'contractor' }] }),
  ], TODAY, t => (t.marks === 'АР' ? 'Архитекторы' : 'Отопление и вентиляция'));
  const g = Object.fromEntries(a.groups.map(x => [x.label, x]));
  assert.deepEqual([g['Архитекторы'].acc, g['Архитекторы'].ok, g['Архитекторы'].shifts], [1, 1, 0]);
  assert.deepEqual([g['Отопление и вентиляция'].acc, g['Отопление и вентиляция'].ok, g['Отопление и вентиляция'].shifts, g['Отопление и вентиляция'].days], [1, 0, 1, 7]);
});

test('empty input', () => {
  const a = L.analytics([], TODAY);
  assert.deepEqual([a.acc, a.shifts, a.minutes, a.longest.length, a.groups.length], [0, 0, 0, 0, 0]);
});
