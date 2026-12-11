// 4.63: «Связи проекта» like MS Project — predecessors as text; assignments out of the network.
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../src/renderer/logic.js');

const nums = { a: 1, b: 2, c: 3 }, ids = { 1: 'a', 2: 'b', 3: 'c' };
const numOf = id => nums[id] || 0, idOf = n => ids[n] || '';

test('predecessors read as in MS Project: plain number for ОН without a shift', () => {
  const t = { dependsOn: ['a', 'b', 'c', 'gone'], depOpts: { b: { type: 'SS', lag: 2, unit: 'w' }, c: { type: 'FF', lag: -1, unit: 'c' } } };
  assert.equal(L.predText(t, numOf), '1; 2НН+2; 3ОО-1к');
  assert.equal(L.predText({}, numOf), '');
});

test('the line parses back; types in Russian or Latin; calendar days with «к»', () => {
  const r = L.parsePred('1; 2нн+2; 3FF-1к', idOf);
  assert.deepEqual(r.deps, ['a', 'b', 'c']);
  assert.deepEqual(r.depOpts.a, { type: 'FS', lag: 0, unit: 'w', soft: false });
  assert.deepEqual(r.depOpts.b, { type: 'SS', lag: 2, unit: 'w', soft: false });
  assert.deepEqual(r.depOpts.c, { type: 'FF', lag: -1, unit: 'c', soft: false });
  assert.deepEqual(L.parsePred('2HH+3', idOf).depOpts.b.type, 'SS', 'Latin H and O typed by mistake still read');
  assert.deepEqual(L.parsePred('', idOf), { deps: [], depOpts: {} });
});

test('a re-typed link keeps «мягкая» and its unit', () => {
  const prev = { dependsOn: ['b'], depOpts: { b: { type: 'SS', lag: 0, unit: 'c', soft: true } } };
  assert.deepEqual(L.parsePred('2НН', idOf, prev).depOpts.b, { type: 'SS', lag: 0, unit: 'c', soft: true });
});

test('mistakes are named', () => {
  assert.match(L.parsePred('9', idOf).error, /Строки 9 нет/);
  assert.match(L.parsePred('1ХХ', idOf).error, /нет такого типа/);
  assert.match(L.parsePred('1; 1НН', idOf).error, /дважды/);
  assert.match(L.parsePred('первая', idOf).error, /Не понял/);
});

test('«раздел → задание → раздел» becomes «раздел → раздел» НН with the assignment\'s offset', () => {
  const tasks = [
    { id: 'eom', start: '2026-12-01', finish: '2026-12-25' },
    { id: 'z1', kind: 'assign', parentId: 'eom', start: '2026-12-01', finish: '2026-12-10' },
    { id: 'ss', start: '2026-12-11', finish: '2026-12-30', dependsOn: ['z1', 'ar'], depOpts: { ar: { type: 'FS', lag: 0, unit: 'w' } } },
    { id: 'ar', start: '2026-11-01', finish: '2026-11-30' },
  ];
  const { changes, count } = L.assignChains(tasks);
  assert.equal(count, 1);
  const c = changes.get('ss');
  assert.deepEqual(c.dependsOn, ['ar', 'eom']);
  assert.deepEqual(c.depOpts.eom, { type: 'SS', lag: 8, unit: 'w', soft: false }, '7 working days from 01.12 to 10.12, +1 — the day after');
  assert.ok(!('z1' in c.depOpts));
  // the schedule then asks the same: СС starts not before the 9th working day from 01.12 = 11.12
  assert.deepEqual(L.linkNeed(tasks[0], c.depOpts.eom), { start: '2026-12-11' });
});

test('a chain onto a section already linked, or that would make a loop, is only dropped', () => {
  const tasks = [
    { id: 'a', start: '2026-12-01', finish: '2026-12-10', dependsOn: ['b'] },
    { id: 'z', kind: 'assign', parentId: 'a', finish: '2026-12-05' },
    { id: 'b', start: '2026-12-01', finish: '2026-12-10', dependsOn: ['z'] },
    { id: 'z2', kind: 'assign', parentId: 'a', finish: '2026-12-05' },
    { id: 'c', start: '2026-12-01', dependsOn: ['a', 'z2'] },
  ];
  const { changes, count } = L.assignChains(tasks);
  assert.equal(count, 2);
  assert.deepEqual(changes.get('b').dependsOn, [], 'b → a would close the loop a → b');
  assert.deepEqual(changes.get('c').dependsOn, ['a'], 'c already waits for a');
});
