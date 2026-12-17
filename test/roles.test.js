'use strict';
// 4.26: the table «роли × права» — defaults equal the rules before 4.26; tuned and custom roles; who edits the table.
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../src/renderer/access.js');

let table = {};
A.setRoleSource(() => table);
const dir = { id: 'd', role: 'director' }, gip = { id: 'g', role: 'gip' }, chief = { id: 'c', role: 'chief' }, spec = { id: 's', role: 'specialist', chiefId: 'c' };
const zam = { id: 'z', role: 'gip', roleId: 'zam' };
const users = [dir, gip, chief, spec, zam];

test('defaults are the rules before 4.26', () => {
  table = {};
  for (const [u, rights] of [[dir, A.PERMS.map(p => p.key)], [gip, ['customerMoney', 'money', 'contacts', 'createTasks', 'editTasks', 'deleteTasks', 'catalog', 'cabinet', 'users', 'orgStructure', 'dataTools']],
    [chief, ['createTasks', 'editTasks', 'deleteTasks', 'catalog', 'cabinet']], [spec, []]]) {
    assert.deepEqual(A.PERMS.map(p => p.key).filter(k => A.can(u, k)), rights, u.role);
  }
  assert.equal(A.canSeeMoney({ ...chief, canSeeBudget: true }), true, 'the tick on a chief still opens the budget');
  assert.equal(A.canSeeContacts({ ...chief, canSeeContacts: true }), true);
  assert.equal(A.projectRole(gip, { id: 'p', gipId: 'other' }), null, 'a GIP sees other GIPs’ projects only when invited');
});

test('a custom role «Зам ГИПа» on the GIP base: no people, no money, no deleting', () => {
  table = { zam: { label: 'Зам ГИПа', base: 'gip', perms: { ...A.rolePerms('gip'), users: false, money: false, customerMoney: false, deleteTasks: false, dataTools: false } } };
  assert.equal(A.roleLabel(zam), 'Зам ГИПа');
  assert.equal(A.titleFor(zam), 'Пульт · Зам ГИПа');
  assert.equal(A.canManageUsers(zam), false);
  assert.equal(A.canUseDataTools(zam), false);
  assert.equal(A.canSeeMoney(zam), false);
  assert.equal(A.isGip(zam), true, 'sees like a GIP');
  const snap = { users, projects: [{ id: 'p', name: 'P', gipId: 'z', contract: { no: '1', sum: 5 } }], tasks: [{ id: 't', projectId: 'p', ownerId: 's', budget: 100, status: 'in_progress' }] };
  const v = A.viewFor(zam, snap);
  assert.equal(v.tasks[0].budget, undefined, 'card money hidden');
  assert.equal(v.projects[0].contract, undefined, 'the customer’s contract hidden');
  const t = snap.tasks[0];
  assert.match(A.checkWrite(zam, 'tasks', t, null, users, 't', snap.projects) || '', /удаление/);
  assert.match(A.checkWrite(zam, 'tasks', t, { ...t, deletedAt: '2026-11-29' }, users, 't', snap.projects) || '', /удаление/, 'the trash is deleting too');
  assert.match(A.checkWrite(zam, 'tasks', t, { ...t, budget: 5 }, users, 't', snap.projects) || '', /бюджет/i);
  assert.equal(A.checkWrite(zam, 'tasks', t, { ...t, finish: '2026-12-01' }, users, 't', snap.projects), null, 'dates are his');
  assert.match(A.checkWrite(zam, 'users', { name: 'X', role: 'specialist' }, { name: 'X', role: 'gip' }, users, 's') || '', /ГИП/);
  // the role taken away: as the base again
  table.zam.deletedAt = '2026-11-29';
  assert.equal(A.canManageUsers(zam), true);
});

test('a tuned built-in role and a chief without «editTasks»', () => {
  table = { chief: { base: 'chief', perms: { editTasks: false, deleteTasks: false } } };
  const t = { id: 't', projectId: 'p', ownerId: 's', status: 'in_progress', finish: '2026-12-01' };
  assert.match(A.checkWrite(chief, 'tasks', t, { ...t, finish: '2026-12-05' }, users, 't') || '', /только статус/);
  assert.equal(A.checkWrite(chief, 'tasks', t, { ...t, status: 'review' }, users, 't'), null);
  assert.match(A.checkWrite(chief, 'tasks', t, null, users, 't') || '', /удаление/);
  table = { gip: { base: 'gip', perms: { allProjects: true } } };
  assert.equal(A.projectRole(gip, { id: 'p', gipId: 'other' }), 'own', '«видит все проекты»');
});

test('who keeps the table and what it accepts', () => {
  table = {};
  assert.equal(A.checkWrite(dir, 'roles', null, { label: 'Зам ГИПа', base: 'gip', perms: { users: false } }, users, 'zam'), null);
  assert.match(A.checkWrite(gip, 'roles', null, { label: 'Зам', base: 'gip' }, users, 'zam') || '', /директор/, 'a GIP when there is a director');
  assert.equal(A.checkWrite(gip, 'roles', null, { label: 'Зам', base: 'gip' }, [gip, chief], 'zam'), null, 'a GIP while there is no director');
  assert.ok(A.checkWrite(chief, 'roles', null, { label: 'Зам', base: 'gip' }, [gip, chief], 'zam'));
  assert.ok(A.checkWrite(spec, 'roles', null, { label: 'Зам', base: 'gip' }, [spec], 'zam'), 'a specialist never');
  assert.ok(A.checkWrite(dir, 'roles', null, { label: 'Свой директор', base: 'director' }, users, 'x'), 'no roles on the director');
  assert.ok(A.checkWrite(dir, 'roles', null, { base: 'chief', perms: { users: 'yes' } }, users, 'chief'), 'broken rights');
  assert.ok(A.checkWrite(dir, 'roles', null, { label: 'X', base: 'gip', perms: { nonsense: true } }, users, 'x'));
  table = { zam: { label: 'Зам ГИПа', base: 'gip', perms: {} } };
  assert.match(A.checkWrite(dir, 'roles', table.zam, null, users, 'zam') || '', /есть люди/, 'not deleted while people have it');
  assert.equal(A.checkWrite(dir, 'roles', table.chief || { base: 'chief' }, null, users, 'chief'), null, 'a built-in back to defaults');
  assert.match(A.checkWrite(dir, 'users', { name: 'Z', role: 'gip' }, { name: 'Z', role: 'chief', roleId: 'zam' }, users, 'z') || '', /Роль не найдена/, 'roleId must match the base');
  assert.equal(A.checkWrite(dir, 'users', { name: 'Z', role: 'chief' }, { name: 'Z', role: 'gip', roleId: 'zam' }, users, 'z'), null);
});

test('4.92: a project is never deleted — the archive instead; the trash gives back what an older version put there', () => {
  table = {};
  const p = { id: 'p', name: 'P', gipId: 'g' }, ps = [p];
  for (const u of [dir, gip]) {
    assert.match(A.checkWrite(u, 'projects', p, null, users, 'p', ps) || '', /нельзя удалить/, `${u.role}: delete`);
    assert.match(A.checkWrite(u, 'projects', p, { ...p, deletedAt: '2026-12-17T00:00:00Z' }, users, 'p', ps) || '', /архив/, `${u.role}: to the trash`);
    assert.equal(A.checkWrite(u, 'projects', p, { ...p, archived: true }, users, 'p', ps), null, `${u.role}: to the archive`);
    assert.equal(A.checkWrite(u, 'projects', { ...p, archived: true }, { ...p, archived: false }, users, 'p', ps), null, `${u.role}: back from the archive`);
    assert.equal(A.checkWrite(u, 'projects', { ...p, deletedAt: '2026-01-01' }, { ...p, deletedAt: null, archived: true }, users, 'p', ps), null, `${u.role}: out of the trash`);
  }
  assert.equal(A.checkWrite(gip, 'projects', null, p, users, 'p', ps), null, 'a new project');
});
