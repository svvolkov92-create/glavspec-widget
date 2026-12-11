// 4.60: norms from history, the autoplan, load by direction, project risk.
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../src/renderer/logic.js');
const Techcard = require('../src/renderer/techcard.js');

test('area from the passport text', () => {
  assert.equal(L.parseArea('18 450 м²'), 18450);
  assert.equal(L.parseArea('0,86 га'), 8600);
  assert.equal(L.parseArea('около 5000'), 5000);
  assert.equal(L.parseArea(''), 0);
  assert.equal(L.projectArea({ passport: { built: '1 940 м²' } }), 1940);
});

test('norms: median working days and hours per 1 000 m², only types with enough accepted cards', () => {
  const projects = [1, 2, 3, 4].map(i => ({ id: 'p' + i, objType: 'warehouse', passport: { total: '5 000 м²' } })).concat({ id: 'px', objType: '', passport: {} });
  const done = (id, pid, start, end, hours) => ({ id, projectId: pid, status: 'done', start, finish: end, sections: ['ОВ'],
    history: [{ type: 'status', to: 'done', date: end }], timeLog: hours ? [{ from: '2026-01-01T00:00:00Z', to: new Date(Date.parse('2026-01-01T00:00:00Z') + hours * 3600e3).toISOString() }] : [] });
  const tasks = [
    done('a', 'p1', '2026-11-02', '2026-11-13', 150), // 9 working days (4.11 is a holiday), 30 h / 1000 m²
    done('b', 'p2', '2026-11-02', '2026-11-20', 200), // 15 → 40
    done('c', 'p3', '2026-11-02', '2026-11-27', 250), // 20 → 50
    done('d', 'p4', '2026-11-02', '2026-11-04', 0),   // 3, no hours
    done('e', 'px', '2026-11-02', '2026-11-27', 99),  // no object type — not counted
    { ...done('f', 'p1', '2026-11-02', '2026-11-27', 0), sections: ['КР'] }, // one КР card — not enough for a norm
  ];
  const nm = L.norms(tasks, projects, t => (t.sections || [])[0]);
  const ov = L.normOf(nm, 'warehouse', 'ОВ');
  assert.equal(ov.n, 4);
  assert.equal(ov.days, 12); // 4 November is a holiday: 2, 9, 14, 19 working days → median 11.5
  assert.equal(ov.hours, 40);
  assert.equal(L.normOf(nm, 'warehouse', 'КР'), null);
  assert.equal(nm.has(''), false);
});

test('autoplan: lengths by the norm, links from the tech card, pushed by them, started cards stay', () => {
  const nm = new Map([['warehouse', new Map([['АР', { days: 10 }], ['ИОС4', { days: 8 }], ['ПЗ', { days: 3 }]])]]);
  const cards = [
    { id: 'ar', key: 'АР', status: 'not_started', start: '2026-12-01', finish: '2026-12-02' },
    { id: 'ov', key: 'ИОС4', status: 'not_started', start: '2026-12-01', finish: '2026-12-02' },
    { id: 'kr', key: 'КР', status: 'in_progress', start: '2026-12-01', finish: '2026-12-31' },
    { id: 'pz', key: 'ПЗ', status: 'not_started', start: '', finish: '' },
  ];
  const r = L.autoplan(cards, { start: '2027-01-11', objType: 'warehouse', norms: nm, tc: Techcard, today: '2026-12-11' });
  const by = new Map(r.cards.map(c => [c.id, c]));
  assert.deepEqual([by.get('ar').start, by.get('ar').finish], ['2027-01-11', '2027-01-22']); // 10 working days
  // АР → ИОС4: «начало → начало» + half of АР (5 working days)
  assert.deepEqual(by.get('ov').depOpts.ar, { type: 'SS', lag: 5, unit: 'w', soft: false });
  assert.equal(by.get('ov').start, '2027-01-18');
  assert.equal(by.get('kr').start, '2026-12-01'); // in progress — kept
  // ПЗ (last wave) finishes after the sections of the wave before it
  assert.ok(by.get('pz').dependsOn.length >= 1 && Object.values(by.get('pz').depOpts).every(o => o.type === 'FF'));
  assert.ok(by.get('pz').finish >= by.get('ov').finish);
  assert.ok(r.added.length >= 2);
  assert.equal(r.dates.has('kr'), false);
});

test('load by direction: card working days over people working days, per month', () => {
  const months = ['2027-02', '2027-03'];
  const cards = [{ dir: 'el', start: '2027-02-01', finish: '2027-02-28' }, { dir: 'el', start: '2027-02-01', finish: '2027-02-14' }, { dir: 'ov', start: '2027-03-01', finish: '2027-03-31' }];
  const m = L.loadByDirection(cards, new Map([['el', 1], ['ov', 2], ['vk', 1]]), months);
  assert.ok(m.get('el')[0] > 140 && m.get('el')[0] < 160, String(m.get('el')[0])); // 1.5 jobs on one person
  assert.equal(m.get('el')[1], 0);
  assert.equal(m.get('ov')[1], 50);
  assert.deepEqual(m.get('vk'), [0, 0]);
  // a person added from March: capacity by month
  const m2 = L.loadByDirection(cards, (d, i) => (d === 'el' ? 1 + (i >= 0 ? 1 : 0) : 1), months);
  assert.ok(m2.get('el')[0] < 80);
});

test('risk: weighted reasons, capped at 100', () => {
  const r = L.riskScore({ custWait: 9, overdue: 3, overload: 2, shifts: 3, broken: 1, ird: 1, deadline: { days: 10, lag: 20 } });
  assert.equal(r.score, 100);
  assert.equal(r.reasons[0].w, 20); // the heaviest first (deadline, load: 20 each)
  assert.match(r.reasons.find(x => x.key === 'customer').text, /9 дней/);
  assert.deepEqual(L.riskScore({ shifts: 1, deadline: { days: 40, lag: 30 } }), { score: 0, reasons: [] });
});

test('autoplan adds no link into a section already under way', () => {
  const cards = [
    { id: 'ar', key: 'АР', status: 'in_progress', start: '2026-12-01', finish: '2026-12-20' },
    { id: 'kr', key: 'КР', status: 'in_progress', start: '2026-12-01', finish: '2026-12-25' },
  ];
  const r = L.autoplan(cards, { start: '2027-01-11', tc: Techcard, today: '2026-12-11' });
  assert.equal(r.added.length, 0);
  assert.equal(r.dates.size, 0);
});
