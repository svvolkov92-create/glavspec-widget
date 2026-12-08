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

test('the rate is seen only with the budget', () => {
  const snap = { users, tasks: [], projects: [] };
  assert.equal(A.viewFor(gip, snap).users.find(u => u.id === 'sp').rate, 700);
  assert.equal('rate' in A.viewFor(chief, snap).users.find(u => u.id === 'sp'), false);
  assert.equal('rate' in A.viewFor({ ...chief, canSeeBudget: true }, { ...snap, users: [gip, { ...chief, canSeeBudget: true }, { ...spec, rate: 700 }] }).users.find(u => u.id === 'sp'), true);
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
