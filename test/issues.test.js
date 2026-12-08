'use strict';
// 4.50: issues of a section — the data checked, the customer's model (only shown issues, the last with its files),
// the cabinet's «Выпуски разделов» and the download (not when «Документация» is closed to the person).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const A = require('../src/renderer/access.js');
const { pageModel } = require('../src/report/customer.js');
const { createServer } = require('../server/cabinet-server.js');

const file = (id, name) => ({ id, name, size: 2048, type: 'application/pdf' });
const issue = (n, pub, files, note = '') => ({ id: 'is' + n, n, date: `2026-0${n}-10`, note, public: pub, files });
const task = { id: 't1', projectId: 'p1', sections: ['АР'], status: 'in_progress', files: [file('f1', 'АР.pdf'), file('f2', 'АР-ПЗ.pdf')],
  issues: [issue(1, true, [file('f0', 'АР.pdf')], 'первый'), issue(2, true, [file('f1', 'АР.pdf'), file('f2', 'АР-ПЗ.pdf')], 'по замечаниям'), issue(3, false, [file('f1', 'АР.pdf')], 'внутренний')] };
const project = { id: 'p1', name: 'ЖК', status: 'p', phases: [], requests: [], milestones: [], docs: [] };

test('the issues are checked', () => {
  const gip = { id: 'g', role: 'gip' }, users = [gip];
  const t0 = { id: 't1', projectId: 'p1', status: 'in_progress' };
  assert.equal(A.checkWrite(gip, 'tasks', t0, { ...t0, issues: task.issues }, users, 't1', []), null);
  assert.match(A.checkWrite(gip, 'tasks', t0, { ...t0, issues: [{ ...issue(1, true, [file('../x', 'a')]) }] }, users, 't1', []), /Выпуски/);
  assert.match(A.checkWrite(gip, 'tasks', t0, { ...t0, issues: [{ ...issue(1, true, []), n: 0 }] }, users, 't1', []), /Выпуски/);
});

test('the customer\'s model: the last shown issue with its files, the earlier ones briefly', () => {
  const s = pageModel({ project, tasks: [task], today: '2026-05-01' }).sections[0];
  assert.equal(s.issue.n, 2, 'the hidden № 3 is not shown');
  assert.deepEqual(s.issue.files.map(f => f.id), ['f1', 'f2']);
  assert.equal(s.issue.note, 'по замечаниям');
  assert.deepEqual(s.issuesBefore.map(x => x.n), [1]);
  assert.equal(pageModel({ project, tasks: [{ ...task, issues: [] }], today: '2026-05-01' }).sections[0].issue, null);
});

test('the cabinet shows the issue and gives its files; not to a person without «Документация»', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cabiss-'));
  const s = createServer({ dataDir: dir, port: 0, host: '127.0.0.1', configFile: path.join(dir, 'none.json') });
  await new Promise(r => s.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${s.server.address().port}`, key = s.teamKey();
  const api = async (method, p, body) => { const r = await fetch(base + '/api/team' + p, { method, headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, ...(await r.json()) }; };
  const browser = () => {
    const jar = {};
    return async (method, p, form) => {
      const r = await fetch(base + p, { method, redirect: 'manual', headers: { ...(jar.c ? { Cookie: jar.c } : {}), ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) }, body: form ? new URLSearchParams(form).toString() : undefined });
      const set = r.headers.get('set-cookie');
      if (set) jar.c = set.split(';')[0];
      return { status: r.status, text: await r.text() };
    };
  };
  try {
    await api('PUT', '/projects/p1', { model: pageModel({ project, tasks: [task], today: '2026-05-01' }) });
    for (const id of ['f1', 'f2', 'f9']) await api('PUT', `/projects/p1/files/${id}`, { name: id + '.pdf', type: 'application/pdf', data: Buffer.from('%PDF-1.4 ' + id).toString('base64') });
    const a = await api('POST', '/customers', { name: 'Иван', login: 'ivan', projectIds: ['p1'] });
    const b = await api('POST', '/customers', { name: 'Бухгалтер', login: 'buh', projectIds: ['p1'], hide: ['docs'] });
    const ivan = browser(), buh = browser();
    await ivan('POST', '/login', { login: 'ivan', password: a.password });
    await buh('POST', '/login', { login: 'buh', password: b.password });
    const page = await ivan('GET', '/p/p1');
    assert.match(page.text, /Выпуски разделов/);
    assert.match(page.text, /Выпуск № 2/);
    assert.match(page.text, /href="\/p\/p1\/f\/f1" download/);
    assert.doesNotMatch(page.text, /внутренний/, 'the hidden issue is not on the page');
    const got = await ivan('GET', '/p/p1/f/f1');
    assert.equal(got.status, 200);
    assert.match(got.text, /%PDF-1\.4 f1/);
    assert.equal((await ivan('GET', '/p/p1/f/f9')).status, 404, 'a file the cabinet has but no issue or request lists');
    assert.equal((await buh('GET', '/p/p1/f/f1')).status, 404, '«Документация» closed — no files of the sections');
  } finally { await new Promise(r => { s.store.flush(); s.server.close(r); }); }
});
