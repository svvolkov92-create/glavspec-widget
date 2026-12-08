'use strict';
// 4.46: the baseline of a project — the snapshot, the comparison, the reasons; the checks of the data and who fixes it.
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../src/renderer/logic.js');
const A = require('../src/renderer/access.js');

const tasks = [
  { id: 'ar', projectId: 'p', start: '2026-03-02', finish: '2026-04-02', status: 'done' },
  { id: 'kr', projectId: 'p', start: '2026-03-12', finish: '2026-04-23', status: 'in_progress',
    history: [
      { ts: '2026-03-01T10:00:00.000Z', type: 'finish', from: '2026-04-10', to: '2026-04-13', reason: 'customer' }, // before the baseline
      { ts: '2026-03-18T10:00:00.000Z', type: 'finish', from: '2026-04-13', to: '2026-04-20', reason: 'assign' },
      { date: '2026-04-02', type: 'finish', from: '2026-04-20', to: '2026-04-23', reason: 'customer' },
    ] },
  { id: 'ss', projectId: 'p', start: '2026-03-30', finish: '2026-04-17', status: 'in_progress' },
  { id: 'eom', projectId: 'p', start: '2026-03-23', finish: '2026-04-20', status: 'in_progress' },
  { id: 'new', projectId: 'p', start: '2026-04-20', finish: '2026-05-18', status: 'not_started' },
  { id: 'gone', projectId: 'p', start: '2026-03-02', finish: '2026-03-05', deletedAt: '2026-03-06' },
  { id: 'nodate', projectId: 'p', start: '', finish: '' },
];
const base = {
  id: 'b1', name: 'Договорной график', at: '2026-03-10T00:00:00.000Z', by: 'u-gip',
  items: { ar: { s: '2026-03-02', f: '2026-03-30' }, kr: { s: '2026-03-09', f: '2026-04-13' }, ss: { s: '2026-03-30', f: '2026-04-20' }, eom: { s: '2026-03-23', f: '2026-04-20' } },
};

test('the snapshot keeps the dates of live cards that have both', () => {
  const items = L.baselineItems(tasks);
  assert.deepEqual(Object.keys(items).sort(), ['ar', 'eom', 'kr', 'new', 'ss']);
  assert.deepEqual(items.kr, { s: '2026-03-12', f: '2026-04-23' });
});

test('the comparison: shift of each finish, counts, the end then and now, new cards', () => {
  const c = L.baselineCompare(base, tasks);
  assert.equal(c.rows.get('kr').shift, 10);
  assert.equal(c.rows.get('ar').shift, 3);
  assert.equal(c.rows.get('ss').shift, -3);
  assert.equal(c.rows.get('eom').shift, 0);
  assert.equal(c.rows.has('new'), false);
  assert.deepEqual([c.later, c.earlier, c.onTime, c.added], [2, 1, 1, 1]);
  assert.equal(c.end0, '2026-04-20');
  assert.equal(c.end1, '2026-05-18');
  assert.equal(c.endShift, 28);
});

test('the reasons count only the moves after the baseline was fixed, in days', () => {
  const c = L.baselineCompare(base, tasks);
  assert.deepEqual(c.reasons, { assign: 7, customer: 3 });
  assert.deepEqual(c.top, { reason: 'assign', days: 7 });
  assert.equal(L.movesSince(tasks[1], base.at).length, 2);
  assert.equal(L.baselineCompare({ ...base, at: '2026-05-01T00:00:00Z' }, tasks).top, null);
});

test('no baseline — nothing to compare', () => {
  const c = L.baselineCompare(null, tasks);
  assert.equal(c.rows.size, 0);
  assert.equal(c.endShift, null);
});

const gip = { id: 'u-gip', role: 'gip' }, gip2 = { id: 'u-gip2', role: 'gip' }, chief = { id: 'u-ch', role: 'chief' };
const users = [gip, gip2, chief];
const project = { id: 'p', name: 'Дом', gipId: 'u-gip', members: ['u-gip2'] };

test('the data of a baseline is checked', () => {
  assert.equal(A.projectDataError({ ...project, baselines: [base] }), null);
  assert.match(A.projectDataError({ ...project, baselines: [{ ...base, items: { kr: { s: '2026-03-09', f: 'вчера' } } }] }), /повреждены/);
  assert.match(A.projectDataError({ ...project, baselines: [{ ...base, id: '../x' }] }), /повреждён/);
  assert.match(A.projectDataError({ ...project, baselines: [{ ...base, name: ' ' }] }), /повреждён/);
  assert.match(A.projectDataError({ ...project, baselines: Array.from({ length: 21 }, (_, i) => ({ ...base, id: 'b' + i })) }), /не больше 20/);
});

test('only the project\'s own GIP fixes or removes a baseline; others keep editing the project', () => {
  const after = { ...project, baselines: [base] };
  const w = user => A.checkWrite(user, 'projects', project, after, users, 'p', [project]);
  assert.equal(w(gip), null);
  assert.match(w(chief), /ГИП проекта/);
  assert.match(w(gip2), /ГИП проекта|Договор/);
  // A chief changes other fields of a project that already has a baseline.
  assert.equal(A.checkWrite(chief, 'projects', after, { ...after, name: 'Дом 2' }, users, 'p', [after]), null);
});
