'use strict';
// 4.47: hours, rates and the cost of a section; who sees the rate and the share, who adds hours for whom.
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../src/renderer/logic.js');
const A = require('../src/renderer/access.js');

const at = (d, h) => ({ from: `${d}T09:00:00.000Z`, to: new Date(Date.parse(`${d}T09:00:00.000Z`) + h * 3600e3).toISOString() });
const rates = { kim: 1200, sid: 800 };
const rateOf = id => rates[id] || 0;
const kr = {
  id: 'kr', status: 'in_progress', readiness: 65, planHours: 240, contractorId: 'c1', budget: 90000, contractShare: 420000,
  timeLog: [{ userId: 'kim', ...at('2026-03-02', 96) }, { userId: 'sid', ...at('2026-03-10', 76) }, { userId: 'sid', from: 'x', to: 'y' }],
};

test('the hours by person, priced by the rates', () => {
  const l = L.laborOf(kr, rateOf);
  assert.equal(l.min, 172 * 60);
  assert.equal(l.cost, 96 * 1200 + 76 * 800);
  assert.deepEqual(l.rows.map(r => [r.userId, r.hours, r.cost]), [['kim', 96, 115200], ['sid', 76, 60800]]);
});

test('the section: due by readiness, the forecast by pace, the cost with the outside executor, the margin', () => {
  const e = L.economics(kr, rateOf);
  assert.equal(e.dueH, 156);
  assert.equal(Math.round(e.overH), 16);
  assert.equal(Math.round(e.fcH), 265);
  assert.equal(e.now, 176000 + 90000);
  assert.equal(e.fc, Math.round(176000 / 0.65) + 90000);
  assert.equal(e.margin, 420000 - e.fc);
  assert.equal(e.pct, 14);
  assert.equal(e.low, true);
  assert.equal(e.loss, false);
});

test('below 25 % of readiness the forecast follows the plan, priced by the executor\'s rate', () => {
  const e = L.economics({ status: 'in_progress', readiness: 10, planHours: 220, contractShare: 400000, timeLog: [{ userId: 'x', ...at('2026-04-01', 30) }] }, () => 1100, 1100);
  assert.equal(e.byPlan, true);
  assert.equal(e.fcH, 220);
  assert.equal(e.fc, 220 * 1100);
  assert.equal(e.pct, 40);
  const none = L.economics({ status: 'not_started', planHours: 120, contractShare: 250000 }, () => 0, 1000);
  assert.equal(none.fc, 120000);
  assert.equal(none.factH, 0);
});

test('no share — no margin; an outside executor counts only with a contractor', () => {
  const e = L.economics({ status: 'done', budget: 50000, timeLog: [] }, rateOf);
  assert.equal(e.margin, null);
  assert.equal(e.ext, 0);
  assert.equal(L.economics({ status: 'done', budget: 50000, contractorId: 'c' }, rateOf).ext, 50000);
});

const gip = { id: 'g', role: 'gip' }, chief = { id: 'ch', role: 'chief' }, spec = { id: 'sp', role: 'specialist', chiefId: 'ch' };
const users = [gip, { ...chief, rate: 1000 }, { ...spec, rate: 700 }];

test('the rate is seen only by the director and GIPs with money (4.54: not by a chief even with the budget)', () => {
  const snap = { users, tasks: [], projects: [] };
  assert.equal(A.viewFor(gip, snap).users.find(u => u.id === 'sp').rate, 700);
  assert.equal('rate' in A.viewFor(chief, snap).users.find(u => u.id === 'sp'), false);
  assert.equal('rate' in A.viewFor({ ...chief, canSeeBudget: true }, { ...snap, users: [gip, { ...chief, canSeeBudget: true }, { ...spec, rate: 700 }] }).users.find(u => u.id === 'sp'), false);
  assert.match(A.userDataError({ rate: -5 }), /Ставка/);
  assert.equal(A.userDataError({ rate: 1200 }), null);
});

test('the share of the contract is money of the card; the plan of hours is checked', () => {
  assert.ok(A.MONEY_FIELDS.includes('contractShare'));
  const t = { id: 't', projectId: 'p', ownerId: 'sp', status: 'in_progress' };
  assert.match(A.checkWrite(gip, 'tasks', t, { ...t, planHours: -3 }, users, 't', []), /План часов/);
  assert.equal(A.checkWrite(gip, 'tasks', t, { ...t, planHours: 240 }, users, 't', []), null);
});

test('a specialist logs his own hours, not someone else\'s', () => {
  const t = { id: 't', projectId: 'p', ownerId: 'sp', status: 'in_progress', timeLog: [] };
  assert.equal(A.checkWrite(spec, 'tasks', t, { ...t, timeLog: [{ userId: 'sp', ...at('2026-04-01', 2), manual: true }] }, users, 't', []), null);
  assert.match(A.checkWrite(spec, 'tasks', t, { ...t, timeLog: [{ userId: 'ch', ...at('2026-04-01', 2), manual: true }] }, users, 't', []), /только себе/);
  assert.equal(A.checkWrite(gip, 'tasks', t, { ...t, timeLog: [{ userId: 'sp', ...at('2026-04-01', 2), manual: true }] }, users, 't', []), null);
});

// 4.54: rates with the date they act from — the hours of a day are priced by the rate of that day.
test('rates by date: a new rate does not reprice the past', () => {
  const u = { rates: [{ from: '', rate: 1000 }, { from: '2026-03-05', rate: 1500 }] };
  assert.equal(L.rateAt(u, '2026-03-04'), 1000);
  assert.equal(L.rateAt(u, '2026-03-05'), 1500);
  assert.equal(L.rateAt({ rates: [{ from: '2026-03-05', rate: 1500 }] }, '2026-03-01'), 0, 'before the first dated rate there is none');
  assert.equal(L.rateAt({ rate: 700 }, '2026-01-01'), 700, 'the single rate of 4.47');
  const t = { timeLog: [{ userId: 'kim', ...at('2026-03-02', 10) }, { userId: 'kim', ...at('2026-03-10', 10) }] };
  const l = L.laborOf(t, (id, day) => L.rateAt(u, day));
  assert.equal(l.cost, 10 * 1000 + 10 * 1500);
  assert.deepEqual(l.rows[0].rates, [1000, 1500]);
  assert.equal(l.rows[0].rate, 1250, 'the average shown for mixed rates');
  assert.match(A.userDataError({ rates: [{ from: '2026-01-01', rate: 1 }, { from: '2026-01-01', rate: 2 }] }), /одной датой/);
  assert.match(A.userDataError({ rates: [{ from: 'вчера', rate: 1 }] }), /Ставки/);
  assert.equal(A.userDataError({ rates: [{ from: '', rate: 900 }, { from: '2026-02-01', rate: 1100 }] }), null);
});

test('the cost (share of the contract, rates) is for the director and the project GIP only', () => {
  const g2 = { id: 'g2', name: 'Петров', role: 'gip' };
  const all = [...users, g2];
  const p = { id: 'p', gipId: 'g2', members: ['g'] }; // the GIP «g» is only invited
  const t = { id: 't', projectId: 'p', ownerId: 'sp', status: 'in_progress', budget: 5, contractShare: 1000 };
  const snap = { users: all, tasks: [t], projects: [p] };
  assert.equal(A.viewFor(g2, snap).tasks[0].contractShare, 1000);
  assert.equal('contractShare' in A.viewFor(gip, snap).tasks[0], false, 'an invited GIP');
  const seen = A.viewFor({ ...chief, canSeeBudget: true }, { ...snap, projects: [{ ...p, gipId: '' }] }).tasks.find(x => x.id === 't');
  assert.ok(seen && seen.budget === 5, 'a chief with the budget sees the budget…');
  assert.equal('contractShare' in seen, false, '…but not the share of the contract');
  assert.equal(A.checkWrite({ ...chief, canSeeBudget: true }, 'tasks', t, { ...t, contractShare: 2000 }, all, 't', [p]) !== null, true);
  assert.equal(A.checkWrite(g2, 'tasks', t, { ...t, contractShare: 2000 }, all, 't', [p]), null);
  assert.equal(A.seesProjectCost(chief, null), false);
  assert.equal(A.seesProjectCost({ id: 'd', role: 'director' }, p), true);
});
