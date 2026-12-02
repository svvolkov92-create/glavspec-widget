'use strict';
// 4.34: the base in SQLite (server/sqlite-base.js) — the move from data.json, writes of the changed records only,
// the journal, the copies as JSON. The Rust core (src-tauri/src/base.rs) keeps the same layout.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { openBase } = require('../server/sqlite-base.js');
const { COLLECTIONS } = require('../src/core/store-core.js');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pult-sqlite-'));

test('sqlite base: an old data.json and journal.jsonl move in once, the old files are kept aside', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'data.json'), JSON.stringify({ version: 1, tasks: { t1: { title: 'Работа', b: 1, a: 2 } }, projects: { p1: { name: 'Объект' } }, unknown: { x: {} } }));
  fs.writeFileSync(path.join(dir, 'journal.jsonl'), '{"ts":"2026-11-01T00:00:00Z","n":1}\n{"ts":"2026-11-05T00:00:00Z","n":2}\n{"torn');
  const b = openBase(dir, { collections: COLLECTIONS });
  const d = b.load();
  assert.equal(d.tasks.t1.title, 'Работа');
  assert.deepEqual(Object.keys(d.tasks.t1), ['title', 'b', 'a'], 'field order kept');
  assert.equal(d.projects.p1.name, 'Объект');
  assert.ok(!('unknown' in d));
  assert.ok(!fs.existsSync(path.join(dir, 'data.json')) && fs.existsSync(path.join(dir, 'data.before-sqlite.json')));
  assert.ok(fs.existsSync(path.join(dir, 'journal.before-sqlite.jsonl')));
  assert.deepEqual(b.journalRead().map(e => e.n), [2, 1], 'newest first, the torn line skipped');
  assert.equal(b.journalRead({ since: '2026-11-03' }).length, 1);
  b.close();
  // A data.json put back later is not moved in again.
  fs.writeFileSync(path.join(dir, 'data.json'), JSON.stringify({ version: 1, tasks: {} }));
  const b2 = openBase(dir, { collections: COLLECTIONS });
  assert.ok(b2.load().tasks.t1);
  b2.close();
});

test('sqlite base: writes, deletes, replace, export and the journal text', () => {
  const dir = tmp();
  const b = openBase(dir, { collections: COLLECTIONS });
  assert.equal(b.load(), null, 'an empty base is a first start');
  b.write({ puts: [['tasks', 't1', JSON.stringify({ title: 'A' })], ['users', 'u1', { name: 'Иван' }]] });
  b.write({ puts: [['tasks', 't1', JSON.stringify({ title: 'B' })]], dels: [['users', 'u1']] });
  let d = b.load();
  assert.equal(d.tasks.t1.title, 'B');
  assert.ok(!d.users.u1);
  assert.throws(() => b.write({ puts: [['nope', 'x', '{}']] }), /коллекция/);
  assert.equal(b.load().tasks.t1.title, 'B', 'a failed write changes nothing');
  const exported = JSON.parse(b.exportJson());
  assert.equal(exported.version, 1);
  assert.equal(exported.tasks.t1.title, 'B');
  assert.deepEqual(Object.keys(exported).filter(k => k !== 'version').sort(), [...COLLECTIONS].sort());
  b.replace({ projects: { p9: { name: 'Новый' } } });
  d = b.load();
  assert.ok(d.projects.p9 && !d.tasks.t1);
  b.journalAppend([{ ts: '2026-12-01T00:00:00Z', x: 1 }]);
  b.journalReplace('{"ts":"2026-10-01T00:00:00Z","y":1}\n{"ts":"2026-10-02T00:00:00Z","y":2}\n');
  assert.deepEqual(b.journalRead().map(e => e.y), [2, 1]);
  assert.equal(b.journalText().trim().split('\n').length, 2);
  b.close();
});

test('sqlite base: a broken data.json is put aside with a warning', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'data.json'), '{ not json');
  const b = openBase(dir, { collections: COLLECTIONS });
  assert.match(b.warning, /data\.corrupt-/);
  assert.equal(b.load(), null);
  b.close();
});

test('sqlite base: another connection writing is seen by data_version', () => {
  const dir = tmp();
  const a = openBase(dir, { collections: COLLECTIONS }), b = openBase(dir, { collections: COLLECTIONS });
  const v = a.dataVersion();
  a.write({ puts: [['tasks', 't1', '{}']] });
  assert.equal(a.dataVersion(), v, 'own writes do not count');
  b.write({ puts: [['tasks', 't2', '{}']] });
  assert.notEqual(a.dataVersion(), v);
  a.close(); b.close();
});
