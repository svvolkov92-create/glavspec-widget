// 4.59: typed links between cards — «конец → начало», «начало → начало», «конец → конец», «начало → конец»,
// a shift in working or calendar days, «only warn» links, and the schedule laid out by them.
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../src/renderer/logic.js');

const T = (id, start, finish, dependsOn = [], depOpts, status = 'not_started') => ({ id, start, finish, dependsOn, depOpts, status, sections: [id.toUpperCase()] });

test('a link without options is the old one: «конец → начало», no shift, calendar days', () => {
  assert.deepEqual(L.linkOpts({ dependsOn: ['a'] }, 'a'), { type: 'FS', lag: 0, unit: 'c', soft: false });
  assert.deepEqual(L.linkOpts({ depOpts: { a: { type: 'XX', lag: 'x' } } }, 'a'), { type: 'FS', lag: 0, unit: 'c', soft: false });
  assert.equal(L.linkLabel({ type: 'SS', lag: 5, unit: 'w' }), 'НН +5 р.д.');
  assert.equal(L.linkLabel({ type: 'FS', lag: -2, unit: 'c' }), 'ОН −2 дн.');
  assert.equal(L.linkLabel({ type: 'FF', lag: 0, unit: 'w' }), 'ОО');
});

test('working-day shift skips weekends and holidays', () => {
  assert.equal(L.shiftWork('2026-12-11', 1), '2026-12-14'); // Fri → Mon
  assert.equal(L.shiftWork('2026-12-14', -1), '2026-12-11');
  assert.equal(L.shiftWork('2026-12-14', 0), '2026-12-14');
});

test('what each link type asks of the successor', () => {
  const a = { start: '2026-12-01', finish: '2026-12-11' };
  assert.deepEqual(L.linkNeed(a, { type: 'FS', lag: 2, unit: 'w' }), { start: '2026-12-16' }); // Fri + 1 + 2 working days
  assert.deepEqual(L.linkNeed(a, { type: 'FS', lag: 0, unit: 'c' }), { start: '2026-12-12' });
  assert.deepEqual(L.linkNeed(a, { type: 'SS', lag: 5, unit: 'w' }), { start: '2026-12-08' });
  assert.deepEqual(L.linkNeed(a, { type: 'FF', lag: 3, unit: 'w' }), { finish: '2026-12-16' });
  assert.deepEqual(L.linkNeed(a, { type: 'SF', lag: 0, unit: 'c' }), { finish: '2026-11-30' });
  assert.deepEqual(L.linkNeed(a, { type: 'FS', lag: -3, unit: 'w' }), { start: '2026-12-09' }); // three days overlap
});

test("broken links: by type, in the link's days; «only warn» links are still reported", () => {
  const a = T('a', '2026-12-01', '2026-12-11');
  const b = T('b', '2026-12-14', '2026-12-18', ['a'], { a: { type: 'FS', lag: 2, unit: 'w' } });
  const c = T('c', '2026-12-01', '2026-12-10', ['a'], { a: { type: 'FF', lag: 0, unit: 'c', soft: true } });
  const byId = new Map([a, b, c].map(t => [t.id, t]));
  const ib = L.dependencyIssues(b, byId, '2026-11-20');
  assert.equal(ib.length, 1); assert.equal(ib[0].days, 2); assert.match(ib[0].text, /с учётом сдвига \+2 р\.д\./);
  const ic = L.dependencyIssues(c, byId, '2026-11-20');
  assert.equal(ic[0].days, 1); assert.equal(ic[0].soft, true); assert.match(ic[0].text, /конец → конец/);
});

test('schedule «только отодвигать»: later only, length kept in working days, soft links and started cards stay', () => {
  const a = T('a', '2026-12-01', '2026-12-11', [], undefined, 'in_progress');
  const b = T('b', '2026-12-14', '2026-12-23', ['a'], { a: { type: 'FS', lag: 2, unit: 'w' } }); // 8 working days
  const c = T('c', '2026-12-28', '2026-12-30', ['b'], { b: { type: 'FF', lag: 0, unit: 'w' } }); // fine already
  const d = T('d', '2026-12-01', '2026-12-04', ['a'], { a: { type: 'FS', lag: 0, unit: 'w', soft: true } }); // breaks, only warns
  const e = T('e', '2026-12-01', '2026-12-04', ['a'], undefined, 'in_progress'); // breaks, but already started
  const r = L.schedule([a, b, c, d, e], { mode: 'push', keepStarted: true, today: '2026-11-20' });
  assert.deepEqual(r.dates.get('b'), { start: '2026-12-16', finish: '2026-12-25' });
  assert.equal(r.dates.has('c'), false);
  assert.equal(r.dates.has('d'), false);
  assert.equal(r.dates.has('e'), false);
  assert.deepEqual(r.broken.map(x => x.to).sort(), ['d', 'e']);
  // with started cards allowed to move, «e» goes after «a»
  assert.equal(L.schedule([a, b, c, d, e], { mode: 'push', keepStarted: false, today: '2026-11-20' }).dates.get('e').start, '2026-12-12');
});

test('schedule «отодвигать и подтягивать»: to the earliest allowed date, not before today; «не трогать» moves nothing', () => {
  const a = T('a', '2026-12-01', '2026-12-11', [], undefined, 'in_progress');
  const b = T('b', '2027-02-01', '2027-02-05', ['a'], { a: { type: 'SS', lag: 5, unit: 'w' } });
  assert.equal(L.schedule([a, b], { mode: 'pull', today: '2026-11-20' }).dates.get('b').start, '2026-12-08');
  assert.equal(L.schedule([a, b], { mode: 'pull', today: '2026-12-10' }).dates.get('b').start, '2026-12-10');
  assert.equal(L.schedule([a, b], { mode: 'push', today: '2026-11-20' }).dates.size, 0);
  const late = T('c', '2026-12-02', '2026-12-04', ['a']);
  const off = L.schedule([a, late], { mode: 'off', today: '2026-11-20' });
  assert.equal(off.dates.size, 0); assert.equal(off.broken.length, 1);
});

test('a «конец → конец» link moves the successor so that it finishes in time', () => {
  const a = T('a', '2026-12-01', '2026-12-18', [], undefined, 'in_progress');
  const b = T('b', '2026-12-07', '2026-12-11', ['a'], { a: { type: 'FF', lag: 0, unit: 'w' } }); // 5 working days
  assert.deepEqual(L.schedule([a, b], { mode: 'push', today: '2026-11-20' }).dates.get('b'), { start: '2026-12-14', finish: '2026-12-18' });
});

test('dragging: only the cards linked after the moved one follow it', () => {
  const a = T('a', '2026-12-01', '2026-12-04');
  const b = T('b', '2026-12-07', '2026-12-11', ['a']);
  const x = T('x', '2026-12-01', '2026-12-04', ['z']); // already broken, not linked to «a» — not touched
  const z = T('z', '2026-12-01', '2026-12-10');
  const m = L.shiftFollowers([a, b, x, z], 'a', { start: '2026-12-08', finish: '2026-12-11' });
  assert.deepEqual([...m.keys()].sort(), ['a', 'b']);
  assert.equal(m.get('b').start, '2026-12-12');
});

test('critical path follows link types', () => {
  const a = T('a', '2026-12-01', '2026-12-10', [], undefined, 'in_progress');
  const b = T('b', '2026-12-03', '2026-12-20', ['a'], { a: { type: 'SS', lag: 2, unit: 'c' } }); // holds the end
  const c = T('c', '2026-12-05', '2026-12-15', ['a'], { a: { type: 'FF', lag: 0, unit: 'c' } }); // may slip 5 days
  const r = L.criticalPath([a, b, c]);
  assert.equal(r.end, '2026-12-20');
  assert.ok(r.critical.has('a') && r.critical.has('b'));
  assert.equal(r.float.get('c'), 5);
});
