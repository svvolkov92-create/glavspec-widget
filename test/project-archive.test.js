'use strict';
// 4.92: the shared rules (src/core/handlers.js) never erase a project: a write that deletes it or puts it into the
// trash is refused, and the 30-day cleaning of the trash leaves projects (and the tasks that went with them) alone.
const test = require('node:test');
const assert = require('node:assert/strict');
const SC = require('../src/core/store-core.js');
const L = require('../src/renderer/logic.js');
const A = require('../src/renderer/access.js');
const Composition = require('../src/renderer/composition.js');
const JournalDiff = require('../src/core/journal-diff.js');
const createCore = require('../src/core/handlers.js');

function core(data) {
  const store = { data: SC.fromParsed(data), snapshot() { return SC.snapshot(this.data); }, apply(op) { SC.applyOp(this.data, op); }, applyAll(ops) { for (const op of ops) SC.applyOp(this.data, op); } };
  const journal = { append() {}, read: async () => [] };
  const c = createCore({ store, journal, settings: { get: k => (k === 'userId' ? 'g' : undefined), set() {} }, A, L, Composition, diffBatch: JournalDiff.diffBatch, StoreError: SC.StoreError, changed() {} });
  return { c, store };
}
const old = '2026-01-01T00:00:00.000Z', now = new Date().toISOString();
const base = () => ({
  version: 1,
  users: { g: { name: 'ГИП', role: 'gip', createdAt: now } },
  projects: { p1: { name: 'Цех', gipId: 'g' }, p2: { name: 'Склад', gipId: 'g', deletedAt: old } },
  tasks: { t1: { projectId: 'p1', sections: ['КР'], status: 'in_progress' }, t2: { projectId: 'p2', sections: ['АР'], status: 'done', deletedAt: old, deletedWith: 'p2' }, t3: { projectId: 'p1', sections: ['ОВ'], status: 'done', deletedAt: old } },
  contractors: {}, chats: {}, depts: {},
});

test('a write that deletes a project or puts it into the trash is refused; the archive works', async () => {
  const { c, store } = core(base());
  assert.equal((await c.write([{ type: 'delete', col: 'projects', id: 'p1' }])).ok, false);
  assert.equal((await c.write([{ type: 'update', col: 'projects', id: 'p1', data: { deletedAt: now } }])).ok, false);
  assert.ok(store.data.projects.p1 && !store.data.projects.p1.deletedAt);
  assert.equal((await c.write([{ type: 'update', col: 'projects', id: 'p1', data: { archived: true } }])).ok, true);
  assert.equal(store.data.projects.p1.archived, true);
  assert.equal((await c.write([{ type: 'update', col: 'projects', id: 'p2', data: { deletedAt: null, archived: true } }])).ok, true, 'out of the trash into the archive');
});

test('the trash cleaning keeps projects and their tasks, erases the rest', () => {
  const { c, store } = core(base());
  c.purgeTrash();
  assert.ok(store.data.projects.p2, 'the project stays');
  assert.ok(store.data.tasks.t2, 'its task stays');
  assert.equal(store.data.tasks.t3, undefined, 'a task trashed on its own goes after 30 days');
});
