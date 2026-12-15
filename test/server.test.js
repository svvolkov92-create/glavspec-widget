'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../server/cabinet-server.js');
const { pageModel } = require('../src/report/customer.js');

const project = { id: 'p1', name: 'ЖК «Тест»', code: '01-26', client: 'ООО Заказчик', status: 'expertise',
  phases: [{ key: 'contract', start: '2026-01-01', finish: '2026-02-01', done: '2026-02-01' }, { key: 'expertise', start: '2026-09-18', finish: '2026-12-27', done: '' }],
  requests: [{ id: 'r1', title: 'ТУ 630 кВт', due: '2026-12-07' }], milestones: [], docs: [] };
const tasks = [{ id: 't1', projectId: 'p1', sections: ['СС'], status: 'in_progress', budget: 777000, contractorId: 'c', finish: '2026-11-20' }];
const model = pageModel({ project, tasks, contact: { name: 'ГИП', phone: '+7 900' }, today: '2026-11-05' });

async function start() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cab-'));
  const s = createServer({ dataDir: dir, port: 0, host: '127.0.0.1', configFile: path.join(dir, 'none.json') });
  await new Promise(r => s.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${s.server.address().port}`;
  const key = s.teamKey();
  const api = async (method, p, body) => {
    const r = await fetch(base + '/api/team' + p, { method, headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, ...(await r.json()) };
  };
  // A tiny browser: keeps the cookie, never follows redirects.
  const jar = {};
  const web = async (method, p, form, headers = {}) => {
    const r = await fetch(base + p, { method, redirect: 'manual', headers: { ...(jar.c ? { Cookie: jar.c } : {}), ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}), ...headers }, body: form ? new URLSearchParams(form).toString() : undefined });
    const set = r.headers.get('set-cookie');
    if (set) jar.c = set.split(';')[0];
    return { status: r.status, location: r.headers.get('location'), text: await r.text(), headers: r.headers };
  };
  const stop = () => new Promise(r => { s.store.flush(); s.server.close(r); });
  return { s, base, api, web, jar, stop, dir };
}
const csrfOf = html => html.match(/name="csrf" value="([^"]+)"/)?.[1];

test('team API needs the key', async () => {
  const t = await start();
  try {
    const r = await fetch(t.base + '/api/team/ping');
    assert.equal(r.status, 401);
    const bad = await fetch(t.base + '/api/team/ping', { headers: { Authorization: 'Bearer nope' } });
    assert.equal(bad.status, 401);
    assert.equal((await t.api('GET', '/ping')).ok, true);
  } finally { await t.stop(); }
});

test('customer flow: publish, log in, see only own project, answer, call, urgent, inbox', async () => {
  const t = await start();
  try {
    assert.equal((await t.api('PUT', '/projects/p1', { model })).ok, true);
    assert.equal((await t.api('PUT', '/projects/p2', { model: { ...model, project: { ...model.project, id: 'p2', name: 'Чужой объект' } } })).ok, true);
    assert.equal((await t.api('PUT', '/projects/p3', { model })).status, 400, 'id in the path must match the model');
    const created = await t.api('POST', '/customers', { name: 'Иван Заказчиков', login: 'Ivan', projectIds: ['p1'] });
    assert.equal(created.ok, true);
    assert.match(created.password, /^[a-zA-Z2-9]{10}$/);
    assert.equal((await t.api('POST', '/customers', { name: 'X', login: 'ivan' })).status, 409, 'logins are case-insensitive and unique');

    assert.equal((await t.web('GET', '/')).location, '/login');
    assert.equal((await t.web('POST', '/login', { login: 'ivan', password: 'wrong' })).status, 401);
    const evil = await t.web('POST', '/login', { login: 'ivan', password: created.password }, { Origin: 'https://evil.example' });
    assert.equal(evil.status, 403, 'login form from another site is refused');
    const ok = await t.web('POST', '/login', { login: 'IVAN', password: created.password });
    assert.equal(ok.status, 303);
    assert.match(ok.headers.get('set-cookie'), /HttpOnly; SameSite=Lax/);
    assert.equal((await t.web('GET', '/')).location, '/p/p1', 'a single project opens directly');

    const page = await t.web('GET', '/p/p1');
    assert.equal(page.status, 200);
    assert.match(page.text, /ЖК «Тест»/);
    assert.match(page.text, /ТУ 630 кВт/);
    assert.doesNotMatch(page.text, /777 ?000|₽/, 'no money on the customer side');
    assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal((await t.web('GET', '/p/p2')).status, 404, 'another customer\'s project is invisible');
    const csrf = csrfOf(page.text);
    assert.ok(csrf);

    assert.equal((await t.web('POST', '/c/answer', { csrf: 'forged', project: 'p1', request: 'r1', text: 'x' })).status, 403);
    assert.equal((await t.web('POST', '/c/answer', { csrf, project: 'p2', request: 'r1', text: 'x' })).status, 404);
    const ans = await t.web('POST', '/c/answer', { csrf, project: 'p1', request: 'r1', text: 'ТУ получены, ссылка: disk/1' });
    assert.equal(ans.location, '/p/p1?ok=answer#q');
    const after = await t.web('GET', ans.location);
    assert.match(after.text, /Ответ отправлен/);
    assert.match(after.text, /Ваш ответ отправлен: «ТУ получены/);
    await t.web('POST', '/c/call', { csrf, project: 'p1', text: '' });
    assert.equal((await t.web('POST', '/c/urgent', { csrf, project: 'p1', text: '' })).location, '/p/p1?ok=empty');
    await t.web('POST', '/c/urgent', { csrf, project: 'p1', text: 'Срочно: <script>alert(1)</script>' });

    const inbox = await t.api('GET', '/inbox?after=0');
    assert.deepEqual(inbox.messages.map(m => m.kind), ['answer', 'call', 'urgent']);
    assert.equal(inbox.messages[0].requestId, 'r1');
    assert.equal(inbox.messages[0].customerName, 'Иван Заказчиков');
    assert.equal(inbox.messages[1].text, 'Перезвоните, пожалуйста');
    assert.equal((await t.api('GET', `/inbox?after=${inbox.seq}`)).messages.length, 0, 'the cursor skips what was already taken');

    const out = await t.web('POST', '/logout', { csrf });
    assert.equal(out.location, '/login');
    assert.equal((await t.web('GET', '/p/p1')).location, '/login');
  } finally { await t.stop(); }
});

test('password reset ends sessions; disabled customers cannot log in; data survives a restart', async () => {
  const t = await start();
  let dir;
  try {
    dir = t.dir;
    await t.api('PUT', '/projects/p1', { model });
    const c = await t.api('POST', '/customers', { name: 'Пётр', login: 'petr', projectIds: ['p1', 'p2'] });
    await t.web('POST', '/login', { login: 'petr', password: c.password });
    assert.equal((await t.web('GET', '/')).location, '/p/p1', 'an unpublished linked project is skipped');
    const reset = await t.api('PATCH', '/customers/' + c.customer.id, { resetPassword: true });
    assert.notEqual(reset.password, c.password);
    assert.equal((await t.web('GET', '/')).location, '/login', 'old session ended');
    assert.equal((await t.web('POST', '/login', { login: 'petr', password: c.password })).status, 401);
    await t.api('PATCH', '/customers/' + c.customer.id, { disabled: true });
    assert.equal((await t.web('POST', '/login', { login: 'petr', password: reset.password })).status, 401);
    const list = await t.api('GET', '/customers');
    assert.equal(list.customers[0].disabled, true);
    assert.ok(!('hash' in list.customers[0]) && !('salt' in list.customers[0]), 'password hashes never leave the server');
  } finally { await t.stop(); }
  const again = createServer({ dataDir: dir, port: 0, configFile: path.join(dir, 'none.json') });
  assert.equal(Object.keys(again.store.data.customers).length, 1);
  assert.ok(again.store.data.projects.p1);
});

test('login throttling after repeated failures', async () => {
  const t = await start();
  try {
    await t.api('POST', '/customers', { name: 'A', login: 'a' });
    let last;
    for (let i = 0; i < 9; i++) last = await t.web('POST', '/login', { login: 'a', password: 'x' + i });
    assert.equal(last.status, 429);
  } finally { await t.stop(); }
});

test('3.7 customer page: blocks, questions to the team, meeting reschedule and calendar file', async () => {
  const t = await start();
  try {
    const p = { ...project, members: ['u2'], contactId: 'u1',
      ird: [{ id: 'i1', title: 'ГПЗУ', who: 'Заказчик', status: 'wait', due: '2026-12-01' }],
      meetings: [{ id: 'mt1', date: '2026-12-10', from: '11:00', to: '12:00', title: 'Совещание', place: 'онлайн' }],
      contract: { no: '26/07', date: '2026-04-14', sum: 1000000, status: 'signed' }, payments: [{ id: 'pay', title: 'Аванс', sum: 300000, status: 'paid' }], bills: [] };
    const m = pageModel({ project: p, tasks, contact: { name: 'Сериков Сергей', role: 'ГИП', phone: '+7 900' }, team: [{ name: 'Волков Сергей', role: 'главный специалист, электрика' }], today: '2026-11-05' });
    await t.api('PUT', '/projects/p1', { model: m });
    const c = await t.api('POST', '/customers', { name: 'Игорь', login: 'igor', projectIds: ['p1'] });
    await t.web('POST', '/login', { login: 'igor', password: c.password });
    const page = await t.web('GET', '/p/p1');
    for (const s of ['Главная', 'План работ', 'Договор и финансы', 'Исходные данные', 'Вопросы', 'Встречи и протоколы', 'Навигатор по проекту', '3D-модель', 'Вы вошли как', 'Игорь', 'Волков С.']) assert.ok(page.text.includes(s), s);
    assert.match(page.text, /1 000 000 ₽/, 'the contract the GIP filled in');
    assert.doesNotMatch(page.text, /777 ?000/, 'internal budgets never');
    assert.doesNotMatch(page.text, /<script(?![^>]*src=)/i, 'no inline scripts: blocks switch by anchors');
    const csrf = csrfOf(page.text);
    const q = await t.web('POST', '/c/question', { csrf, project: 'p1', to: 'Волков Сергей', text: 'Где ввод электроснабжения?' });
    assert.equal(q.location, '/p/p1?ok=question#q');
    const forged = await t.web('POST', '/c/question', { csrf, project: 'p1', to: 'Посторонний', text: 'x' });
    assert.equal(forged.status, 303);
    const mt = await t.web('POST', '/c/meeting', { csrf, project: 'p1', meeting: 'mt1', text: 'Можно в четверг?' });
    assert.equal(mt.location, '/p/p1?ok=meeting#meet');
    const inbox = await t.api('GET', '/inbox?after=0');
    assert.deepEqual(inbox.messages.map(x => [x.kind, x.to || '']), [['question', 'Волков Сергей'], ['question', 'Сериков Сергей'], ['meeting', '']]);
    const after = await t.web('GET', '/p/p1');
    assert.match(after.text, /Где ввод электроснабжения\?/, 'own questions are listed');
    const ics = await t.web('GET', '/p/p1/meeting/mt1.ics');
    assert.equal(ics.status, 200);
    assert.match(ics.text, /DTSTART:20261210T110000/);
    assert.equal((await t.web('GET', '/p/p1/meeting/none.ics')).status, 404);
  } finally { await t.stop(); }
});

test('4.0: files for approval — upload, customer downloads, «Согласовано» / remarks, delete with the project', async () => {
  const t = await start();
  try {
    const withFiles = pageModel({ project: { ...project, requests: [{ id: 'r2', title: 'Согласовать планировку', due: '2026-12-07', files: [{ id: 'f1', name: 'Планировка этажа.pdf', size: 5 }] }] }, tasks, contact: { name: 'ГИП' }, today: '2026-11-05' });
    assert.deepEqual(withFiles.project.requests[0].files, [{ id: 'f1', name: 'Планировка этажа.pdf', size: 5 }]);
    assert.equal((await t.api('PUT', '/projects/p1', { model: withFiles })).ok, true);
    const up = await t.api('PUT', '/projects/p1/files/f1', { name: 'Планировка этажа.pdf', type: 'application/pdf', data: Buffer.from('%PDF-').toString('base64') });
    assert.equal(up.ok, true);
    assert.equal((await t.api('PUT', '/projects/p1/files/..%2Fx', { name: 'x', data: 'AA==' })).status, 400, 'file ids are plain');
    const c = await t.api('POST', '/customers', { name: 'Иван', login: 'ivan', projectIds: ['p1'] });
    await t.web('POST', '/login', { login: 'ivan', password: c.password });
    const page = await t.web('GET', '/p/p1');
    assert.match(page.text, /href="\/p\/p1\/f\/f1" download>Планировка этажа\.pdf</);
    assert.match(page.text, /name="decision" value="approve"/);
    const file = await t.web('GET', '/p/p1/f/f1');
    assert.equal(file.status, 200);
    assert.equal(file.text, '%PDF-');
    assert.match(file.headers.get('content-disposition'), /filename\*=UTF-8''%D0%9F/);
    assert.equal((await t.web('GET', '/p/p1/f/nope')).status, 404);
    const csrf = csrfOf(page.text);
    const ok = await t.web('POST', '/c/answer', { csrf, project: 'p1', request: 'r2', decision: 'approve' });
    assert.equal(ok.status, 303);
    const inbox = await t.api('GET', '/inbox?after=0');
    const m = inbox.messages.at(-1);
    assert.equal(m.decision, 'approve');
    assert.equal(m.text, 'Согласовано');
    // Without a text remarks are refused.
    assert.match((await t.web('POST', '/c/answer', { csrf, project: 'p1', request: 'r2', decision: 'remarks' })).location, /ok=empty/);
    assert.equal((await t.api('DELETE', '/projects/p1')).ok, true);
    assert.equal(fs.existsSync(path.join(t.dir, 'files', 'p1')), false, 'files go with the project');
  } finally { await t.stop(); }
});

test('4.24: the project chat both ways, «на контроль», decisions registry, phone bottom bar', async () => {
  const t = await start();
  try {
    const p = { ...project, requests: [{ id: 'r2', title: 'Опросный лист ОЛ-03', due: '2026-12-07', files: [{ id: 'f1', name: 'ОЛ-03.pdf', size: 5 }] }],
      custChat: [{ id: 'x1', ts: '2026-11-05T09:40:00.000Z', user: 'Волков Сергей', role: 'ГИП', text: 'Принял, ворота 10 т.' }, { id: 'x2', ts: 'bad', user: 'Пусто', text: '' }] };
    const m = pageModel({ project: p, tasks, contact: { name: 'Волков Сергей', role: 'ГИП' }, today: '2026-11-05' });
    assert.deepEqual(m.chat.map(x => x.text), ['Принял, ворота 10 т.'], 'empty replies are not published');
    await t.api('PUT', '/projects/p1', { model: m });
    const a = await t.api('POST', '/customers', { name: 'Петров Андрей', login: 'petrov', projectIds: ['p1'] });
    const b = await t.api('POST', '/customers', { name: 'Сидоров Кирилл', login: 'sid', projectIds: ['p1'] });
    await t.web('POST', '/login', { login: 'sid', password: b.password });
    let page = await t.web('GET', '/p/p1');
    let csrf = csrfOf(page.text);
    assert.equal((await t.web('POST', '/c/chat', { csrf, project: 'p1', text: 'Фото ворот пришлю завтра' })).location, '/p/p1?ok=chat#chat');
    await t.web('POST', '/logout', { csrf });
    await t.web('POST', '/login', { login: 'petrov', password: a.password });
    page = await t.web('GET', '/p/p1');
    csrf = csrfOf(page.text);
    assert.match((await t.web('POST', '/c/chat', { csrf, project: 'p1', text: '' })).location, /ok=empty#chat/);
    assert.equal((await t.web('POST', '/c/chat', { csrf, project: 'p1', text: 'Когда решение по трубам?', control: '1' })).location, '/p/p1?ok=control#chat');
    await t.web('POST', '/c/answer', { csrf, project: 'p1', request: 'r2', decision: 'approve' });
    const inbox = (await t.api('GET', '/inbox?after=0')).messages;
    assert.deepEqual(inbox.map(x => [x.kind, !!x.viaChat]), [['chat', false], ['question', true], ['answer', false]]);
    assert.equal(inbox[1].to, 'Волков Сергей', '«на контроль» goes to the GIP');
    page = await t.web('GET', '/p/p1');
    const chat = page.text.slice(page.text.indexOf('id="chat"'), page.text.indexOf('id="dec"'));
    for (const s of ['Принял, ворота 10 т.', 'Фото ворот пришлю завтра', 'Сидоров К.', 'Когда решение по трубам?', 'на контроле', 'action="/c/chat"']) assert.ok(chat.includes(s), s);
    assert.ok(chat.indexOf('Когда решение по трубам?') < chat.indexOf('Фото ворот') && chat.indexOf('Фото ворот') < chat.indexOf('Принял'), 'newest first in the markup (shown bottom-up)');
    const dec = page.text.slice(page.text.indexOf('id="dec"'));
    assert.match(dec, /Реестр решений[\s\S]*Опросный лист ОЛ-03[\s\S]*Петров Андрей/);
    assert.match(page.text, /<nav class="bnav"[^]*?t-home[^]*?t-chat[^]*?t-dec[^]*?t-q[^]*?t-more/, 'phone bar: Главная, Чат, Решения, Вопросы, Ещё');
    for (let i = 0; i < 9; i++) await t.web('POST', '/c/chat', { csrf, project: 'p1', text: 'спам ' + i });
    assert.match((await t.web('POST', '/c/chat', { csrf, project: 'p1', text: 'ещё' })).location, /ok=slow/, 'ten a minute at most');
  } finally { await t.stop(); }
});

test('4.24: a saved customer page has no chat or decisions tabs', () => {
  const { customerHtml } = require('../src/report/customer.js');
  const html = customerHtml({ project, tasks, contact: { name: 'ГИП' }, today: '2026-11-05' });
  assert.doesNotMatch(html, /id="chat"|id="dec"/);
  assert.match(html, /<nav class="bnav"[^]*?t-plan/);
});

test('4.24: chat texts and names are escaped on the customer page', () => {
  const { renderPage } = require('../src/report/customer.js');
  const X = '<img src=x onerror=alert(1)>';
  const m = pageModel({ project: { ...project, custChat: [{ id: 'a', ts: '2026-11-05T09:00:00Z', user: X, role: X, text: X }] }, tasks, contact: { name: 'ГИП' }, today: '2026-11-05' });
  const html = renderPage(m, { today: '2026-11-05', cabinet: { csrf: 'c', base: '', sent: {}, messages: [], chat: [{ text: X, ts: '2026-11-05T10:00:00Z', name: X, mine: false }], decisions: [{ title: X, ts: '2026-11-05T10:00:00Z', name: X }], projects: 1, customerName: 'x' } });
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test('1.31: /.well-known/assetlinks.json names the Android app «Мой Тандем» (no sign-in needed)', async () => {
  const t = await start();
  try {
    const r = await t.web('GET', '/.well-known/assetlinks.json');
    const j = JSON.parse(r.text);
    assert.equal(j[0].target.package_name, 'ru.tandem.kabinet');
    assert.match(j[0].target.sha256_cert_fingerprints[0], /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    assert.deepEqual(j[0].relation, ['delegate_permission/common.handle_all_urls']);
  } finally { await t.stop(); }
});

test('1.30: the project name opens the switcher of the customer\'s projects (only his, with «нужно от вас»)', async () => {
  const t = await start();
  try {
    const p = { ...project, requests: [{ id: 'r2', title: 'Опросный лист', due: '2026-12-07' }], phases: [{ key: 'p', start: '2026-01-01', finish: '2099-01-01' }] };
    await t.api('PUT', '/projects/p1', { model: pageModel({ project: p, tasks, today: '2026-11-05' }) });
    await t.api('PUT', '/projects/p9', { model: pageModel({ project: { id: 'p9', name: 'Склад', code: '25-051', status: 'done' }, tasks: [], today: '2026-11-05' }) });
    await t.api('PUT', '/projects/px', { model: pageModel({ project: { id: 'px', name: 'Чужой объект' }, tasks: [], today: '2026-11-05' }) });
    const a = await t.api('POST', '/customers', { name: 'Петров Андрей', login: 'petrov', projectIds: ['p1', 'p9'] });
    await t.web('POST', '/login', { login: 'petrov', password: a.password });
    const page = (await t.web('GET', '/p/p1')).text;
    const sw = page.slice(page.indexOf('<details class="psw">'), page.indexOf('</details>', page.indexOf('<details class="psw">')));
    assert.match(sw, /Ваши проекты · 2/);
    assert.match(sw, /class="pi cur" href="\/p\/p1" aria-current="page"><b>ЖК «Тест»<\/b><small>[^<]*нужно от вас: 1<\/small><span class="ok">/);
    assert.match(sw, /href="\/p\/p9"><b>Склад<\/b><small>25-051 · Завершён<\/small><\/a>/);
    assert.match(sw, /class="all" href="\/">/);
    assert.doesNotMatch(sw, /Чужой объект|\/p\/px/);
    // One project: no switcher, the plain name.
    const b = await t.api('POST', '/customers', { name: 'Козлов Игорь', login: 'kozlov', projectIds: ['p1'] });
    await t.web('POST', '/logout', { csrf: csrfOf(page) });
    await t.web('POST', '/login', { login: 'kozlov', password: b.password });
    const one = (await t.web('GET', '/p/p1')).text;
    assert.doesNotMatch(one, /class="psw"/);
    assert.match(one, /<div class="top-t"><h1>ЖК «Тест»<\/h1>/);
  } finally { await t.stop(); }
});

test('4.25: «Нужно время», «Пригласить коллегу», closed sections, «Мои проекты» by stage', async () => {
  const t = await start();
  try {
    const p = { ...project, requests: [{ id: 'r2', title: 'Опросный лист ОЛ-03', due: '2026-12-07', files: [{ id: 'f1', name: 'ОЛ-03.pdf', size: 5 }] }],
      contract: { no: '47-П', sum: 9e6 }, phases: [{ key: 'p', start: '2026-01-01', finish: '2099-01-01' }] };
    const m = pageModel({ project: p, tasks, contact: { name: 'Волков Сергей', role: 'ГИП' }, today: '2026-11-05' });
    await t.api('PUT', '/projects/p1', { model: m });
    await t.api('PUT', '/projects/p9', { model: pageModel({ project: { id: 'p9', name: 'Склад', status: 'done' }, tasks: [], today: '2026-11-05' }) });
    const a = await t.api('POST', '/customers', { name: 'Петров Андрей', login: 'petrov', projectIds: ['p1', 'p9'], role: 'Директор' });
    assert.equal(a.customer.role, 'Директор');
    await t.web('POST', '/login', { login: 'petrov', password: a.password });
    const list = await t.web('GET', '/');
    assert.match(list.text, /Здравствуйте[\s\S]*Петров Андрей/);
    assert.match(list.text, /href="#g-design"[\s\S]*href="#g-done"/, 'chips by stage');
    assert.match(list.text, /id="g-design"[\s\S]*ЖК «Тест»[\s\S]*ждёт вашего решения: 1[\s\S]*id="g-done"[\s\S]*Склад/);
    let page = await t.web('GET', '/p/p1');
    const csrf = csrfOf(page.text);
    assert.match(page.text, /href="#team"/);
    assert.match(page.text, /action="\/c\/extend"/);
    assert.match((await t.web('POST', '/c/extend', { csrf, project: 'p1', request: 'r2', until: '2020-01-01' })).location, /ok=nodate/);
    assert.match((await t.web('POST', '/c/extend', { csrf, project: 'p1', request: 'r2', until: '2099-12-01', text: 'Ждём директора' })).location, /ok=extend#dec/);
    page = await t.web('GET', '/p/p1');
    assert.match(page.text, /Попросили продлить до 01\.12\.99/);
    assert.match((await t.web('POST', '/c/invite', { csrf, project: 'p1', name: '' })).location, /ok=noname/);
    assert.match((await t.web('POST', '/c/invite', { csrf, project: 'p1', name: 'Козлов Игорь', contact: '+7 900', role: 'Технадзор', see_docs: '1', see_chat: '1' })).location, /ok=invite#team/);
    const inbox = (await t.api('GET', '/inbox?after=0')).messages;
    assert.equal(inbox[0].kind, 'extend'); assert.equal(inbox[0].until, '2099-12-01'); assert.equal(inbox[0].requestId, 'r2');
    assert.deepEqual(inbox[1].invite, { name: 'Козлов Игорь', contact: '+7 900', role: 'Технадзор', see: ['docs', 'chat'] });
    page = await t.web('GET', '/p/p1');
    const team = page.text.slice(page.text.indexOf('id="team"'));
    assert.match(team, /Петров Андрей[\s\S]*Директор · видит всё[\s\S]*Козлов Игорь[\s\S]*приглашение у ГИПа/);
    // The GIP opens the login with docs and chat only: no questions, decisions, finance.
    const k = await t.api('POST', '/customers', { name: 'Козлов Игорь', login: 'kozlov', projectIds: ['p1'], role: 'Технадзор', hide: ['q', 'finance', 'bogus'] });
    assert.deepEqual(k.customer.hide, ['q', 'finance']);
    await t.web('POST', '/logout', { csrf });
    await t.web('POST', '/login', { login: 'kozlov', password: k.password });
    page = await t.web('GET', '/p/p1');
    assert.doesNotMatch(page.text, /href="#q"|href="#dec"|href="#finance"|47-П|ОЛ-03/, 'closed sections and their data are not in the page');
    assert.match(page.text, /href="#chat"/);
    assert.match(page.text, /Козлов Игорь[\s\S]*не видит: вопросы и решения, договор и финансы/);
    const c2 = csrfOf(page.text);
    assert.match((await t.web('POST', '/c/answer', { csrf: c2, project: 'p1', request: 'r2', decision: 'approve' })).location, /ok=noaccess/);
  } finally { await t.stop(); }
});

test('4.27: the consent with two ticks, the policy page, requisites through the team API', async () => {
  const t = await start();
  try {
    assert.equal((await t.api('PUT', '/projects/p1', { model })).ok, true);
    const created = await t.api('POST', '/customers', { name: 'Иван <b>Заказчиков</b>', login: 'ivan', projectIds: ['p1'] });
    // Not filled in: no consent asked, no policy page, nothing in the login page.
    assert.equal((await t.web('GET', '/policy')).status, 404);
    assert.doesNotMatch((await t.web('GET', '/login')).text, /Политика/);
    await t.web('POST', '/login', { login: 'ivan', password: created.password });
    assert.equal((await t.web('GET', '/p/p1')).status, 200);
    assert.doesNotMatch((await t.web('GET', '/p/p1')).text, /Согласие на обработку/);

    const empty = await t.api('GET', '/legal');
    assert.equal(empty.ready, false);
    assert.ok(empty.fields.some(f => f.key === 'operator') && empty.fields.some(f => f.key === 'inn'));
    const saved = await t.api('PUT', '/legal', { legal: { operator: 'ООО «Тандем»', inn: '7700000000', email: 'pd@tandem.ru', address: 'Москва', junk: 'x', retention: '<script>x</script>' } });
    assert.equal(saved.ready, true);
    assert.equal(saved.legal.rev, 1);
    assert.equal(saved.legal.junk, undefined, 'only the known fields are kept');
    assert.equal((await t.api('PUT', '/legal', { legal: { operator: 'ООО «Тандем»' } })).legal.rev, 1, 'nothing changed — the same edition');

    // The policy is public; the login page links it; scripts in the requisites are escaped.
    const pol = await t.web('GET', '/policy');
    assert.equal(pol.status, 200);
    assert.match(pol.text, /Политика обработки персональных данных/);
    assert.match(pol.text, /ООО «Тандем»/);
    assert.match(pol.text, /ИНН 7700000000/);
    assert.match(pol.text, /152-ФЗ/);
    assert.doesNotMatch(pol.text, /<script>x/);
    assert.match((await t.web('GET', '/login')).text, /href="\/policy"/);

    // The logged-in customer now meets the consent instead of the project.
    const gate = await t.web('GET', '/p/p1');
    assert.equal(gate.status, 200);
    assert.match(gate.text, /Согласие на обработку персональных данных/);
    assert.match(gate.text, /name="pd"/);
    assert.match(gate.text, /name="policy"/);
    assert.match(gate.text, /Иван &lt;b&gt;Заказчиков/, 'the name is escaped');
    assert.doesNotMatch(gate.text, /ТУ 630 кВт/, 'nothing of the project before the consent');
    const csrf = csrfOf(gate.text);
    assert.equal((await t.web('POST', '/c/call', { csrf, project: 'p1', text: '' })).location, '/', 'no messages before the consent');
    assert.equal((await t.api('GET', '/inbox?after=0')).messages.length, 0);
    assert.equal((await t.web('POST', '/c/consent', { csrf: 'forged', pd: '1', policy: '1' })).status, 403);
    const one = await t.web('POST', '/c/consent', { csrf, pd: '1' });
    assert.equal(one.status, 400, 'both ticks are needed');
    assert.match(one.text, /обе галки/);
    assert.equal((await t.web('POST', '/c/consent', { csrf, pd: '1', policy: '1' })).location, '/');
    assert.match((await t.web('GET', '/p/p1')).text, /ТУ 630 кВт/, 'the project opens after the consent');
    const cust = (await t.api('GET', '/customers')).customers[0];
    assert.equal(cust.consent.current, true);
    assert.ok(cust.consent.at);
    assert.equal(t.s.store.data.consentLog.length, 1);
    assert.equal(t.s.store.data.consentLog[0].login, 'ivan');

    // A change of requisites: everyone confirms again.
    assert.equal((await t.api('PUT', '/legal', { legal: { email: 'law@tandem.ru' } })).legal.rev, 2);
    assert.equal((await t.api('GET', '/customers')).customers[0].consent.current, false);
    const again = await t.web('GET', '/p/p1');
    assert.match(again.text, /Условия обновились/);
    assert.match(again.text, /law@tandem\.ru/);
    await t.web('POST', '/c/consent', { csrf, pd: '1', policy: '1' });
    assert.match((await t.web('GET', '/p/p1')).text, /ТУ 630 кВт/);
    // Logging out stays possible from the consent page.
    await t.api('PUT', '/legal', { legal: { phone: '+7 495 000-00-00' } });
    assert.equal((await t.web('POST', '/logout', { csrf })).location, '/login');
  } finally { await t.stop(); }
});

test('4.28: «смотреть» — PDF and pictures inline only when the bytes are one, everything else downloads', async () => {
  const t = await start();
  try {
    const pdf = Buffer.from('%PDF-1.4\n%test'), png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const html = Buffer.from('<html><script>alert(1)</script></html>');
    for (const [id, b] of [['fpdf', pdf], ['fpng', png], ['fhtml', html]]) await t.api('PUT', `/projects/p1/files/${id}`, { name: id === 'fhtml' ? 'план.pdf' : id === 'fpng' ? 'фото.png' : 'Лист 1.pdf', type: 'application/pdf', data: b.toString('base64') });
    const m = { ...model, project: { ...model.project, requests: [{ id: 'r1', title: 'ТУ', due: '2026-12-07', files: [{ id: 'fpdf', name: 'Лист 1.pdf', size: pdf.length }, { id: 'fpng', name: 'фото.png', size: png.length }, { id: 'fhtml', name: 'план.pdf', size: html.length }] }] } };
    await t.api('PUT', '/projects/p1', { model: m });
    const c = await t.api('POST', '/customers', { name: 'И', login: 'i', projectIds: ['p1'] });
    await t.web('POST', '/login', { login: 'i', password: c.password });
    const page = await t.web('GET', '/p/p1');
    assert.match(page.text, /\/p\/p1\/f\/fpdf\?view=1" target="_blank" rel="noopener">смотреть/);
    assert.match(page.text, /<img src="\/p\/p1\/f\/fpng\?view=1"/, 'a picture gets a thumbnail');
    const v = await t.web('GET', '/p/p1/f/fpdf?view=1');
    assert.equal(v.status, 200);
    assert.equal(v.headers.get('content-type'), 'application/pdf');
    assert.match(v.headers.get('content-disposition'), /^inline/);
    const i = await t.web('GET', '/p/p1/f/fpng?view=1');
    assert.equal(i.headers.get('content-type'), 'image/png');
    assert.match(i.headers.get('content-security-policy'), /default-src 'none'/);
    const h = await t.web('GET', '/p/p1/f/fhtml?view=1');
    assert.match(h.headers.get('content-disposition'), /^attachment/, 'HTML named .pdf is never shown inline');
    assert.notEqual(h.headers.get('content-type'), 'text/html');
    assert.match((await t.web('GET', '/p/p1/f/fpdf')).headers.get('content-disposition'), /^attachment/, 'without view — a download, as before');
  } finally { await t.stop(); }
});

test('4.32: push — a subscription, a new reply of the team is sent encrypted (RFC 8291) with a VAPID signature', async () => {
  const crypto = require('node:crypto');
  const WebPush = require('../server/web-push.js');
  // The browser's side: its keys and a decryption of what the push service gets.
  const ua = crypto.createECDH('prime256v1'); ua.generateKeys();
  const auth = crypto.randomBytes(16);
  const decrypt = body => {
    const salt = body.subarray(0, 16), idlen = body[20], asPublic = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
    const ecdh = ua.computeSecret(asPublic);
    const ikm = Buffer.from(crypto.hkdfSync('sha256', ecdh, auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPublic]), 32));
    const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
    const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
    const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(ct.subarray(-16));
    const plain = Buffer.concat([d.update(ct.subarray(0, -16)), d.final()]);
    assert.equal(plain.at(-1), 2, 'the last record delimiter');
    return JSON.parse(plain.subarray(0, -1).toString());
  };
  const sent = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cab-push-'));
  const s = createServer({ dataDir: dir, port: 0, host: '127.0.0.1', configFile: path.join(dir, 'none.json'),
    pushFetch: async (url, o) => { sent.push({ url, headers: o.headers, body: o.body }); return { status: url.includes('gone') ? 410 : 201 }; } });
  await new Promise(r => s.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${s.server.address().port}`, key = s.teamKey();
  const api = async (method, p, body) => (await fetch(base + '/api/team' + p, { method, headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();
  let cookie = '';
  const web = async (method, p, form) => {
    const r = await fetch(base + p, { method, redirect: 'manual', headers: { ...(cookie ? { Cookie: cookie } : {}), ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) }, body: form ? new URLSearchParams(form).toString() : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: r.status, text: await r.text(), headers: r.headers };
  };
  try {
    await api('PUT', '/projects/p1', { model });
    const c = await api('POST', '/customers', { name: 'И', login: 'i', projectIds: ['p1'] });
    await web('POST', '/login', { login: 'i', password: c.password });
    const page = await web('GET', '/p/p1');
    assert.match(page.text, /id="push-on"[^>]+data-key="[A-Za-z0-9_-]{87}"/, 'the button with the server key');
    assert.match(page.headers.get('content-security-policy'), /connect-src 'self'/);
    assert.match((await web('GET', '/push.js')).text, /pushManager\.subscribe/);
    assert.match((await web('GET', '/sw.js')).text, /showNotification/);
    const csrf = page.text.match(/name="csrf" value="([^"]+)"/)[1];
    const sub = { endpoint: 'https://push.example.ru/send/abc', p256dh: ua.getPublicKey('base64url'), auth: auth.toString('base64url') };
    assert.equal((await web('POST', '/c/push', { csrf, ...sub })).status, 200);
    assert.equal((await web('POST', '/c/push', { csrf: 'forged', ...sub })).status, 403);
    assert.equal((await web('POST', '/c/push', { csrf, ...sub, endpoint: 'http://evil/x' })).status, 400, 'only https push services');
    // 4.45: a subscription may not point the server into the office network.
    for (const endpoint of ['https://192.168.1.1/x', 'https://[::ffff:c0a8:101]/x', 'https://localhost/x', 'https://router.lan/x', 'https://push.example.ru:8443/x', 'https://u:p@push.example.ru/x'])
      assert.equal((await web('POST', '/c/push', { csrf, ...sub, endpoint })).status, 400, endpoint);
    await web('POST', '/c/push', { csrf, endpoint: 'https://push.example.ru/gone/1', p256dh: sub.p256dh, auth: sub.auth });

    // Re-published without news: nothing. A new reply of the team: a push to every device of the customer.
    await api('PUT', '/projects/p1', { model });
    assert.equal(sent.length, 0);
    await api('PUT', '/projects/p1', { model: { ...model, chat: [{ id: 'm1', ts: '2026-12-01T10:00:00Z', user: 'Волков С.В.', role: 'ГИП', text: 'ТУ получили, спасибо!' }] } });
    await new Promise(r => setTimeout(r, 200));
    const ok = sent.find(x => x.url === sub.endpoint);
    assert.ok(ok, JSON.stringify(sent.map(x => x.url)));
    assert.equal(ok.headers['Content-Encoding'], 'aes128gcm');
    const msg = decrypt(ok.body);
    assert.equal(msg.title, 'ЖК «Тест»: ответ команды');
    assert.match(msg.body, /Волков С\.В\.: ТУ получили/);
    assert.equal(msg.url, '/p/p1#chat');
    // VAPID: a JWT signed by the key the page gave to the browser, for the push service's origin.
    const [, t, k] = ok.headers.Authorization.match(/^vapid t=([^,]+), k=(.+)$/);
    const [h, claims, sig] = t.split('.');
    assert.equal(JSON.parse(Buffer.from(claims, 'base64url')).aud, 'https://push.example.ru');
    const raw = Buffer.from(k, 'base64url');
    const pub = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') }, format: 'jwk' });
    assert.ok(crypto.verify('sha256', Buffer.from(`${h}.${claims}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
    // The dead subscription (410) is forgotten.
    assert.deepEqual(s.store.data.push[c.customer.id].map(x => x.endpoint), [sub.endpoint]);
    // A new request to the customer: «нужно от вас».
    sent.length = 0;
    await api('PUT', '/projects/p1', { model: { ...model, chat: [{ id: 'm1', ts: '2026-12-01T10:00:00Z', user: 'Волков С.В.', text: 'ТУ получили, спасибо!' }], project: { ...model.project, requests: [...model.project.requests, { id: 'r2', title: 'Опросный лист', due: '2026-12-20' }] } } });
    await new Promise(r => setTimeout(r, 200));
    assert.equal(decrypt(sent[0].body).title, 'ЖК «Тест»: нужно от вас');
    assert.ok(WebPush.encrypt('x', { keys: { p256dh: sub.p256dh, auth: sub.auth } }).length > 86);
  } finally { await new Promise(r => { s.store.flush(); s.server.close(r); }); }
});

test('4.45: the default push transport does not connect to an inner address (even for a stored subscription)', async () => {
  const WebPush = require('../server/web-push.js');
  const crypto = require('node:crypto');
  const ua = crypto.createECDH('prime256v1'); ua.generateKeys();
  const sub = k => ({ endpoint: k, keys: { p256dh: ua.getPublicKey('base64url'), auth: crypto.randomBytes(16).toString('base64url') } });
  const vapid = WebPush.makeVapidKeys();
  assert.deepEqual(await WebPush.send(sub('https://10.0.0.5/x'), { title: 't' }, { vapid }), { ok: false, gone: true });
  // A name of this machine (it resolves to an inner address here): refused at connecting, nothing is sent.
  const host = require('node:os').hostname();
  const addrs = await require('node:dns').promises.lookup(host, { all: true }).catch(() => []);
  if (addrs.length && addrs.every(a => /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd])/.test(a.address))) {
    const r = await WebPush.send(sub(`https://${host}/x`), { title: 't' }, { vapid });
    assert.equal(r.ok, false);
    assert.match(String(r.error), /Внутренний адрес/);
  }
});
