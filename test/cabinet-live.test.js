'use strict';
// 1.14 / server 1.34 / 4.88: live updates of the customer cabinet — the page's version and /c/wait, the Сервер Пульта
// sending a change of the base to the cabinet in seconds, and a customer's message reaching the Пульты through /api/wait.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../server/cabinet-server.js');
const { pageModel } = require('../src/report/customer.js');

const project = { id: 'p1', name: 'ЖК «Тест»', code: '01-26', client: 'ООО Заказчик', status: 'work', phases: [], requests: [], milestones: [], docs: [] };
const model = pageModel({ project, tasks: [], contact: { name: 'ГИП', phone: '+7 900' }, today: '2026-11-05' });
const csrfOf = html => html.match(/name="csrf" value="([^"]+)"/)?.[1];
const liveOf = html => { const m = html.match(/<meta name="cab-live" data-p="([^"]*)" data-v="(\d+)">/); return m ? { p: m[1], v: m[2] } : null; };

async function cabinet(extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cab-live-'));
  const s = createServer({ dataDir: dir, port: 0, host: '127.0.0.1', configFile: path.join(dir, 'none.json'), ...extra });
  await new Promise(r => s.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${s.server.address().port}`;
  const api = async (method, p, body) => (await fetch(base + '/api/team' + p, { method, headers: { Authorization: 'Bearer ' + s.teamKey(), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();
  const browser = () => {
    const jar = {};
    return async (method, p, form) => {
      const r = await fetch(base + p, { method, redirect: 'manual', headers: { ...(jar.c ? { Cookie: jar.c } : {}), ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) }, body: form ? new URLSearchParams(form).toString() : undefined });
      const set = r.headers.get('set-cookie');
      if (set) jar.c = set.split(';')[0];
      return { status: r.status, text: await r.text(), type: r.headers.get('content-type') || '' };
    };
  };
  const stop = () => new Promise(r => { s.store.flush(); s.server.closeAllConnections?.(); s.server.close(r); });
  return { s, base, api, browser, stop };
}

test('1.14: the page carries its version; /c/wait answers when it moves', async () => {
  let inbox = 0;
  const t = await cabinet({ onInbox: () => { inbox++; }, waitMs: 600 });
  try {
    await t.api('PUT', '/projects/p1', { model });
    const made = await t.api('POST', '/customers', { name: 'Иван', login: 'ivan', projectIds: ['p1'] });
    await t.api('POST', '/customers', { name: 'Пётр', login: 'petr', projectIds: ['p1'] });
    const ivan = t.browser(), petr = t.browser();
    assert.equal((await ivan('GET', '/c/wait?p=p1&v=1')).status, 401, 'no session — 401, not the login page');
    await ivan('POST', '/login', { login: 'ivan', password: made.password });
    const page = await ivan('GET', '/p/p1');
    const live = liveOf(page.text);
    assert.ok(live && live.p === 'p1', 'the page says what to wait for');
    assert.match(page.text, /<script src="\/live\.js" defer><\/script>/);

    // A wrong version — at once; the same one — waits, and after waitMs gives the same number back.
    assert.notEqual(JSON.parse((await ivan('GET', '/c/wait?p=p1&v=0')).text).v, 0);
    const t0 = Date.now();
    const same = JSON.parse((await ivan('GET', `/c/wait?p=p1&v=${live.v}`)).text);
    assert.equal(String(same.v), live.v);
    assert.ok(Date.now() - t0 >= 500, 'it waited');

    // The team publishes again → the wait ends with a new number.
    const waiting = ivan('GET', `/c/wait?p=p1&v=${live.v}`);
    await new Promise(r => setTimeout(r, 100));
    await t.api('PUT', '/projects/p1', { model: { ...model, chat: [{ id: 'm1', text: 'Ответ команды', ts: '2026-11-05T10:00:00Z', user: 'ГИП' }] } });
    const moved = JSON.parse((await waiting).text);
    assert.notEqual(String(moved.v), live.v, 'a publication moves the version');

    // Another person of the customer writes in the chat → Иван's wait ends; the server is told (onInbox).
    const v2 = liveOf((await ivan('GET', '/p/p1')).text).v;
    const w2 = ivan('GET', `/c/wait?p=p1&v=${v2}`);
    await petr('POST', '/login', { login: 'petr', password: (await t.api('PATCH', `/customers/${(await t.api('GET', '/customers')).customers.find(c => c.login === 'petr').id}`, { resetPassword: true })).password });
    const ppage = await petr('GET', '/p/p1');
    await petr('POST', '/c/chat', { csrf: csrfOf(ppage.text), project: 'p1', text: 'Привет' });
    assert.notEqual(String(JSON.parse((await w2).text).v), v2, 'a message of a colleague moves the version');
    assert.equal(inbox, 1, 'the server is told about the message');
    assert.match((await ivan('GET', '/p/p1')).text, /Привет/);

    // The script is served and is plain JavaScript.
    const js = await ivan('GET', '/live.js');
    assert.match(js.type, /javascript/);
    assert.doesNotThrow(() => new Function(js.text));
  } finally { await t.stop(); }
});

test('1.14: a customer sees only his projects in a wait; changing his access moves his page', async () => {
  const t = await cabinet({ waitMs: 400 });
  try {
    await t.api('PUT', '/projects/p1', { model });
    await t.api('PUT', '/projects/p2', { model: { ...model, project: { ...model.project, id: 'p2', name: 'Второй' } } });
    const made = await t.api('POST', '/customers', { name: 'Иван', login: 'ivan', projectIds: ['p1', 'p2'] });
    const ivan = t.browser();
    await ivan('POST', '/login', { login: 'ivan', password: made.password });
    const list = liveOf((await ivan('GET', '/')).text);
    assert.ok(list && list.p === '', 'the list of projects waits on all of them');
    const w = ivan('GET', `/c/wait?p=&v=${list.v}`);
    await new Promise(r => setTimeout(r, 50));
    await t.api('PUT', '/projects/p2', { model: { ...model, project: { ...model.project, id: 'p2', name: 'Второй (новое имя)' } } });
    assert.notEqual(String(JSON.parse((await w).text).v), list.v);
    // A project he does not see: «p» is ignored, the wait is on his own projects.
    await t.api('PUT', '/projects/p9', { model: { ...model, project: { ...model.project, id: 'p9' } } });
    const v = liveOf((await ivan('GET', '/')).text).v;
    const r = JSON.parse((await ivan('GET', `/c/wait?p=p9&v=${v}`)).text);
    assert.equal(String(r.v), v, 'another customer\'s project does not wake him');
    // The GIP closes a project to him → his page moves.
    const w3 = ivan('GET', `/c/wait?p=&v=${v}`);
    await new Promise(r2 => setTimeout(r2, 50));
    await t.api('PATCH', `/customers/${made.customer.id}`, { projectIds: ['p1'] });
    assert.notEqual(String(JSON.parse((await w3).text).v), v);
  } finally { await t.stop(); }
});

test('server 1.34: a change of the base reaches the cabinet in seconds; a customer\'s message reaches /api/wait?cab=', async () => {
  const { createServer: createPult } = require('../server/pult-server.js');
  const now = new Date().toISOString();
  const DATA = {
    version: 1,
    users: { 'u-gip': { name: 'Волков С.В.', role: 'gip', directions: [], createdAt: now } },
    projects: { p1: { name: 'Цех', code: '25-047', client: 'ООО Заказчик', gipId: 'u-gip', members: [] } },
    tasks: { t1: { projectId: 'p1', marks: ['КР'], title: 'КР', ownerId: 'u-gip', status: 'work', start: '2026-11-01', finish: '2026-12-01', history: [] } },
    contractors: {}, chats: {}, depts: {},
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pult-live-'));
  const cabPort = 20000 + Math.floor(Math.random() * 20000);
  const app = createPult({ dataDir: dir, host: '127.0.0.1', configFile: path.join(dir, 'none.json'), cabinetPort: cabPort, cabinetUrl: 'https://kabinet.example.ru' });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`, cab = `http://127.0.0.1:${cabPort}`;
  const post = async (p, body, tok) => (await fetch(base + p, { method: 'POST', headers: { 'X-Pult-Protocol': '3', 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify(body) })).json();
  const get = async (p, tok) => (await fetch(base + p, { headers: { 'X-Pult-Protocol': '3', Authorization: 'Bearer ' + tok } })).json();
  const rpc = (tok, fn, ...args) => post('/api/rpc', { fn, args }, tok);
  const jar = {};
  const web = async (method, p, form) => {
    const r = await fetch(cab + p, { method, redirect: 'manual', headers: { ...(jar.c ? { Cookie: jar.c } : {}), ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) }, body: form ? new URLSearchParams(form).toString() : undefined });
    const set = r.headers.get('set-cookie');
    if (set) jar.c = set.split(';')[0];
    return { status: r.status, text: await r.text() };
  };
  try {
    await new Promise(r => setTimeout(r, 200));
    const gip = (await post('/api/setup', { code: app.acc.setupCode, login: 'volkov', password: 'secret123', userId: 'u-gip', data: DATA })).token;
    assert.ok((await rpc(gip, 'cabinet', 'publish', 'p1')).ok);
    const made = await rpc(gip, 'cabinet', 'customerCreate', { name: 'ООО Заказчик', login: 'zakazchik', projectIds: ['p1'] });
    await web('POST', '/login', { login: 'zakazchik', password: made.password });
    const page = await web('GET', '/p/p1');
    const live = liveOf(page.text);
    assert.ok(live, 'the inner cabinet gives a live page');

    // The GIP moves a date → the customer's wait ends in seconds, without the two-minute round.
    const waiting = web('GET', `/c/wait?p=p1&v=${live.v}`);
    await new Promise(r => setTimeout(r, 100));
    const t0 = Date.now();
    assert.equal((await rpc(gip, 'write', [{ type: 'update', col: 'tasks', id: 't1', data: { finish: '2026-12-24' } }], {})).ok, true);
    const moved = JSON.parse((await waiting).text);
    assert.notEqual(String(moved.v), live.v);
    assert.ok(Date.now() - t0 < 8000, `in seconds: ${Date.now() - t0} ms`);
    assert.match((await web('GET', '/p/p1')).text, /24\.12/, 'the new date is on the page');

    // A Пульт waits with «cab»; the customer writes → the wait ends with a new number, the message is in the view.
    const w0 = await get('/api/wait?rev=0', gip);
    assert.equal(typeof w0.cab, 'number', 'a server with the cabinet says the number');
    const pultWait = get(`/api/wait?rev=${w0.rev}&cab=${w0.cab}`, gip);
    await new Promise(r => setTimeout(r, 100));
    const p2 = await web('GET', '/p/p1');
    await web('POST', '/c/chat', { csrf: csrfOf(p2.text), project: 'p1', text: 'Когда экспертиза?' });
    const w1 = await pultWait;
    assert.notEqual(w1.cab, w0.cab, 'the customers\' number moved');
    const v = await rpc(gip, 'cabinet', 'view');
    assert.ok(v.messages.some(m => m.text === 'Когда экспертиза?'), 'the message is already on the server');
    // An old Пульт (no «cab») waits as before: the number of the base only.
    const tOld = Date.now();
    const old = await Promise.race([get(`/api/wait?rev=${w1.rev}`, gip), new Promise(r => setTimeout(() => r('still waiting'), 700))]);
    assert.ok(old === 'still waiting' || old.rev !== w1.rev, `${JSON.stringify(old)} after ${Date.now() - tOld} ms`);
  } finally { app.close(); app.server.closeAllConnections?.(); await new Promise(r => app.server.close(r)); }
});
