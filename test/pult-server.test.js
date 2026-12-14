'use strict';
// «Сервер Пульта» over real HTTP: moving the base, invitations, logins, what each role gets, conflicts,
// live updates, files, turning a login off, too many wrong passwords.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer, backupNow } = require('../server/pult-server.js');

const now = new Date().toISOString();
const DATA = {
  version: 1,
  users: {
    'u-gip': { name: 'Волков С.В.', role: 'gip', directions: [], createdAt: now },
    'u-chief': { name: 'Орлов Д.', role: 'chief', directions: ['kr'], createdAt: now },
    'u-spec': { name: 'Смирнова О.', role: 'specialist', directions: ['ar'], chiefId: 'u-chief', createdAt: now },
    'u-other': { name: 'Иванов Е.', role: 'specialist', directions: ['el'], chiefId: 'u-gip', createdAt: now },
  },
  projects: {
    p1: { name: 'Цех', code: '25-047', client: 'ООО Заказчик', gipId: 'u-gip', members: ['u-chief', 'u-spec'], contract: { no: '47-П', date: '2026-05-12', sum: 9000000 }, payments: [{ date: '2026-06-01', sum: 100 }] },
    p2: { name: 'Склад', code: '25-050', gipId: 'u-gip', members: [] },
  },
  tasks: {
    t1: { projectId: 'p1', marks: ['КР'], title: 'КР', ownerId: 'u-chief', status: 'work', start: '2026-11-01', finish: '2026-12-01', budget: 500000, history: [] },
    t2: { projectId: 'p1', marks: ['АР'], title: 'АР', ownerId: 'u-spec', status: 'todo', start: '2026-11-01', finish: '2026-12-10', budget: 300000, history: [] },
    t3: { projectId: 'p2', marks: ['ЭОМ'], title: 'ЭОМ', ownerId: 'u-other', status: 'todo', start: '2026-11-01', finish: '2026-12-20', budget: 200000, history: [] },
  },
  contractors: {}, chats: {}, depts: {},
};

function start(extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pult-server-'));
  const app = createServer({ dataDir: dir, port: 0, host: '127.0.0.1', configFile: path.join(dir, 'none.json'), publicUrl: 'https://pult.example.ru', ...extra });
  return new Promise(resolve => app.server.listen(0, '127.0.0.1', () => {
    const base = `http://127.0.0.1:${app.server.address().port}`;
    const call = async (method, p, body, tok, headers = {}) => {
      const r = await fetch(base + p, { method, headers: { 'X-Pult-Protocol': '2', ...(body && !(body instanceof Uint8Array) ? { 'Content-Type': 'application/json' } : {}), ...(tok ? { Authorization: 'Bearer ' + tok } : {}), ...headers }, body: body instanceof Uint8Array ? body : body ? JSON.stringify(body) : undefined });
      const type = r.headers.get('content-type') || '';
      return { status: r.status, headers: r.headers, body: type.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
    };
    const rpc = async (tok, fn, ...args) => (await call('POST', '/api/rpc', { fn, args }, tok)).body;
    resolve({ app, base, call, rpc, dir, stop: () => new Promise(r => { app.close(); app.server.closeAllConnections?.(); app.server.close(() => r()); }) });
  }));
}

test('pult server: setup, invitations, rights, conflicts, live updates, files', async () => {
  const s = await start();
  try {
    const hello = await s.call('GET', '/api/hello');
    assert.equal(hello.body.setup, true);

    // Moving the base: the code from the installation, the GIP chooses login and password.
    const bad = await s.call('POST', '/api/setup', { code: 'WRONG', login: 'volkov', password: 'secret123', userId: 'u-gip', data: DATA });
    assert.equal(bad.status, 403);
    const notGip = await s.call('POST', '/api/setup', { code: s.app.acc.setupCode, login: 'orlov', password: 'secret123', userId: 'u-chief', data: DATA });
    assert.equal(notGip.status, 400, 'only the GIP moves the base');
    const setup = await s.call('POST', '/api/setup', { code: s.app.acc.setupCode, login: 'volkov', password: 'secret123', userId: 'u-gip', data: DATA, device: 'ПК ГИПа' });
    assert.equal(setup.status, 200, JSON.stringify(setup.body));
    const gip = setup.body.token;
    assert.equal((await s.call('POST', '/api/setup', { code: 'X', login: 'a', password: 'b', userId: 'u-gip', data: DATA })).status, 409);
    assert.equal((await s.call('GET', '/api/hello')).body.setup, false);

    // Without a token — nothing.
    assert.equal((await s.call('GET', '/api/view')).status, 401);

    // Versions of the exchange: an older Пульт is told to update (and writes nothing); the server says its own.
    assert.equal((await s.call('GET', '/api/hello')).body.protocol, 3);
    // 4.22: a Пульт of protocol 1 (4.21 and older) would edit the old copies of remarks and letters — refused too.
    const old = await s.call('POST', '/api/rpc', { fn: 'write', args: [[]] }, gip, { 'X-Pult-Protocol': '1' });
    assert.equal(old.status, 426);
    assert.match(old.body.message, /обновите Пульт/);

    // 65: the new Пульт on the server — only an .exe, only from the GIP; everyone gets version and SHA-256.
    const exe = new Uint8Array(4096); exe[0] = 0x4d; exe[1] = 0x5a;
    assert.equal((await s.call('POST', '/api/update', new Uint8Array(4096), gip, { 'X-Update-Version': '4.8.0' })).status, 400, 'not a Windows program');
    assert.equal((await s.call('POST', '/api/update', exe, gip, { 'X-Update-Version': 'new' })).status, 400, 'a version is three numbers');
    const put = await s.call('POST', '/api/update', exe, gip, { 'X-Update-Version': '4.8.0' });
    assert.equal(put.status, 200, JSON.stringify(put.body));
    assert.equal(put.body.update.sha256, require('node:crypto').createHash('sha256').update(exe).digest('hex'));
    assert.equal((await s.call('GET', '/api/update/file', null, gip)).body.length, exe.length);

    const gv = (await s.call('GET', '/api/view', null, gip)).body;
    assert.equal(gv.server.protocol, 3);
    assert.equal(gv.server.pult.version, '4.8.0');
    assert.equal(gv.data.tasks.length, 3);
    assert.equal(gv.data.projects.find(p => p.id === 'p1').contract.no, '47-П', 'the GIP sees the contract');

    // Invitations → logins.
    const inv = await s.rpc(gip, 'inviteCreate', 'u-chief');
    assert.ok(inv.ok && /^[A-Z2-9]{8}$/.test(inv.code) && inv.link.endsWith('/join/' + inv.code));
    const join = await s.call('POST', '/api/join', { code: inv.code, login: 'orlov', password: 'short' });
    assert.equal(join.status, 400, 'password too short');
    const joined = await s.call('POST', '/api/join', { code: inv.code, login: 'orlov', password: 'orlov-pass-1', device: 'ПК главспеца' });
    assert.equal(joined.status, 200);
    assert.equal((await s.call('POST', '/api/join', { code: inv.code, login: 'orlov2', password: 'orlov-pass-1' })).status, 403, 'an invitation works once');
    const chief = (await s.call('POST', '/api/login', { login: 'ORLOV', password: 'orlov-pass-1' })).body.token;
    assert.ok(chief);
    const exe2 = new Uint8Array(4096); exe2[0] = 0x4d; exe2[1] = 0x5a;
    assert.equal((await s.call('POST', '/api/update', exe2, chief, { 'X-Update-Version': '9.9.9' })).status, 403, 'only the GIP puts a new Пульт');
    assert.equal((await s.call('GET', '/api/update/file', null, chief)).body.length, 4096, 'everyone downloads it');
    const invS = await s.rpc(gip, 'inviteCreate', 'u-spec');
    const spec = (await s.call('POST', '/api/join', { code: invS.code, login: 'smirnova', password: 'smirnova-1' })).body.token;
    const invO = await s.rpc(gip, 'inviteCreate', 'u-other');
    const taken = await s.call('POST', '/api/join', { code: invO.code, login: 'orlov', password: 'ivanov-pass' });
    assert.equal(taken.status, 400, 'a login is unique');
    // 1.29: no login typed — one from the surname.
    const auto = await s.call('POST', '/api/join', { code: invO.code, password: 'ivanov-pass' });
    assert.equal(auto.status, 200);
    assert.equal(auto.body.login, 'ivanov', 'Иванов → ivanov');
    // 1.29: the invitation's link on a computer — a page with «Открыть в Пульте» (pult://); on a phone — the web version.
    const invP = await s.rpc(gip, 'inviteCreate', 'u-other');
    const pc = await fetch(s.base + '/join/' + invP.code, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } });
    const page = await pc.text();
    assert.equal(pc.status, 200);
    assert.ok(page.includes(`pult://join/${invP.code}?server=${encodeURIComponent('https://pult.example.ru')}`) && page.includes(`/app/#join=${invP.code}`), 'both ways on the page');
    const ph = await fetch(s.base + '/join/' + invP.code, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile' } });
    assert.equal(ph.status, 302);
    assert.equal(ph.headers.get('location'), `/app/#join=${invP.code}`);
    assert.ok(!(await (await fetch(s.base + '/join/%3Cscript%3E', { headers: { 'User-Agent': 'Windows' } })).text()).includes('<script>'), 'the code is cleaned');
    // 1.29: «Войти на телефоне» — a one-time QR link for the person signed in.
    const pair = await s.rpc(chief, 'pairCreate', 'http://ignored');
    assert.ok(pair.ok && pair.link.startsWith('https://pult.example.ru/pair/') && pair.svg.startsWith('<svg'), JSON.stringify(pair).slice(0, 200));
    const pt = pair.link.split('/pair/')[1];
    const redir = await fetch(s.base + '/pair/' + pt, { redirect: 'manual' });
    assert.equal(redir.headers.get('location'), `/app/#pair=${pt}`);
    const paired = await s.call('POST', '/api/pair', { token: pt, device: 'Телефон' });
    assert.equal(paired.status, 200);
    assert.equal(paired.body.me.id, 'u-chief');
    assert.ok((await s.call('GET', '/api/view', null, paired.body.token)).status === 200, 'the phone is signed in');
    assert.equal((await s.call('POST', '/api/pair', { token: pt })).status, 403, 'once');
    assert.equal((await s.call('POST', '/api/pair', { token: 'nonsense' })).status, 403);
    assert.equal((await s.call('POST', '/api/pair', {})).status, 403);
    const again = await s.rpc(chief, 'pairCreate', '');
    const newer = await s.rpc(chief, 'pairCreate', '');
    assert.equal((await s.call('POST', '/api/pair', { token: again.link.split('/pair/')[1] })).status, 403, 'a new code replaces the previous one');
    assert.equal((await s.call('POST', '/api/pair', { token: newer.link.split('/pair/')[1] })).status, 200);

    // What a chief gets: no money unless the GIP gives it, no contract, payments, bills.
    const cv = (await s.call('GET', '/api/view', null, chief)).body.data;
    const ct1 = cv.tasks.find(t => t.id === 't1');
    assert.ok(ct1 && ct1.budget === undefined && ct1.moneyHidden, 'the chief does not get the budget');
    const cp1 = cv.projects.find(p => p.id === 'p1');
    assert.ok(cp1 && cp1.contract === undefined && cp1.payments === undefined, 'nor the contract and payments');
    assert.ok(!cv.tasks.some(t => t.id === 't3'), 'not the cards of someone else\'s people');
    // The GIP gives the chief the money: then the budget comes.
    assert.ok((await s.rpc(gip, 'write', [{ type: 'update', col: 'users', id: 'u-chief', data: { canSeeBudget: true } }], { action: 'Права' })).ok);
    const cv2 = (await s.call('GET', '/api/view', null, chief)).body.data;
    assert.equal(cv2.tasks.find(t => t.id === 't1').budget, 500000);
    assert.equal(cv2.projects.find(p => p.id === 'p1').contract, undefined, 'the customer\'s contract stays with the GIP');

    // Counterparties (4.9): the budget chief sees contractors with contracts, customers by name only; a «set» of what
    // they see in part keeps the hidden rest.
    assert.ok((await s.rpc(gip, 'write', [
      { type: 'set', col: 'orgs', id: 'o-cust', data: { name: 'ООО «Заказчик»', roles: ['customer'], inn: '7707083893', contacts: [{ id: 'k1', name: 'Иванов' }] } },
      { type: 'set', col: 'orgs', id: 'o-sub', data: { name: 'ООО «Подряд»', roles: ['contractor'], contracts: [{ id: 'd1', no: '1', date: '2026-11-01', sum: 100 }] } },
    ], {})).ok);
    const ov = Object.fromEntries((await s.call('GET', '/api/view', null, chief)).body.data.orgs.map(o => [o.id, o]));
    assert.deepEqual(Object.keys(ov['o-cust']).sort(), ['id', 'name', 'roles']);
    assert.equal(ov['o-sub'].contracts[0].sum, 100);
    assert.ok((await s.rpc(chief, 'write', [{ type: 'set', col: 'orgs', id: 'o-cust', data: { name: 'ООО «Заказчик»', roles: ['customer'] } }], {})).ok);
    assert.equal(s.app.store.data.orgs['o-cust'].contacts[0].name, 'Иванов', 'the hidden contacts stay');
    assert.equal((await s.rpc(chief, 'write', [{ type: 'update', col: 'orgs', id: 'o-cust', data: { name: 'Х' } }], {})).ok, false);
    assert.ok((await s.rpc(chief, 'write', [{ type: 'update', col: 'orgs', id: 'o-sub', data: { contracts: [] } }], {})).ok);

    // 4.9.2: requisites by INN through the server — the team's DaData key is here, never on the computers.
    assert.equal((await s.call('GET', '/api/view', null, chief)).body.server.party, false);
    assert.equal((await s.call('POST', '/api/party', { inns: ['7707083893'] }, spec)).status, 403, 'not for a specialist');
    const nokey = (await s.call('POST', '/api/party', { inns: ['7707083893'] }, chief)).body;
    assert.match(nokey.results[0].message, /Ключ DaData/);
    assert.equal((await s.rpc(chief, 'partyKeySet', '0123456789abcdef0123456789abcdef01234567')).ok, false, 'the key is the GIP\'s');
    assert.ok((await s.rpc(gip, 'partyKeySet', '0123456789abcdef0123456789abcdef01234567')).ok);
    assert.equal((await s.call('GET', '/api/view', null, chief)).body.server.party, true);
    assert.ok(!JSON.stringify(s.app.store.data).includes('0123456789abcdef'), 'the key is not in the base');
    const realFetch = globalThis.fetch, asked = [];
    globalThis.fetch = async (u, o) => {
      if (!String(u).startsWith('https://suggestions.dadata.ru/')) return realFetch(u, o);
      asked.push([o.headers.Authorization, JSON.parse(o.body).query]);
      const inn = JSON.parse(o.body).query;
      return new Response(JSON.stringify({ suggestions: inn === '7707083893' ? [{ value: 'ПАО СБЕРБАНК', data: { type: 'LEGAL', inn, kpp: '773601001', ogrn: '1027700132195', name: { short_with_opf: 'ПАО СБЕРБАНК' }, state: { status: 'ACTIVE' } } }] : [] }), { status: 200 });
    };
    try {
      const two = (await s.call('POST', '/api/party', { inns: ['7707083893', '7736050003'] }, chief)).body;
      assert.equal(two.results[0].party.kpp, '773601001');
      assert.match(two.results[1].message, /не найден/);
      assert.equal(asked[0][0], 'Token 0123456789abcdef0123456789abcdef01234567');
    } finally { globalThis.fetch = realFetch; }
    assert.equal((await s.call('POST', '/api/party', { inns: [] }, chief)).status, 400);

    // The specialist: own cards, own project; may not edit someone else's card.
    const sv = (await s.call('GET', '/api/view', null, spec)).body.data;
    assert.deepEqual(sv.tasks.map(t => t.id), ['t2']);
    assert.deepEqual(sv.projects.map(p => p.id), ['p1']);
    const refused = await s.rpc(spec, 'write', [{ type: 'update', col: 'tasks', id: 't1', data: { status: 'done' } }], {});
    assert.equal(refused.ok, false);
    // A «set» of the whole card by someone without money keeps the hidden budget.
    const t2 = sv.tasks[0];
    const { moneyHidden, id: _id, ...t2data } = t2; void moneyHidden; void _id;
    assert.ok((await s.rpc(spec, 'write', [{ type: 'set', col: 'tasks', id: 't2', data: { ...t2data, status: 'work' } }], {})).ok);
    assert.equal(s.app.store.data.tasks.t2.budget, 300000, 'the hidden budget survived');

    // Live updates: a waiting client is answered when someone changes something.
    const rev0 = (await s.call('GET', '/api/view', null, gip)).body.rev;
    const waiting = s.call('GET', `/api/wait?rev=${rev0}`, null, gip);
    await new Promise(r => setTimeout(r, 100));
    await s.rpc(chief, 'write', [{ type: 'update', col: 'tasks', id: 't1', data: { finish: '2026-12-05' } }], {}, { 'tasks/t1': { finish: '2026-12-01' } });
    const woke = await waiting;
    assert.ok(woke.body.rev > rev0, 'woken by the change');

    // Conflict: the GIP saw the old date and changes it — the chief changed it meanwhile.
    const conflict = await s.rpc(gip, 'write', [{ type: 'update', col: 'tasks', id: 't1', data: { finish: '2026-12-15' } }], {}, { 'tasks/t1': { finish: '2026-12-01' } });
    assert.equal(conflict.ok, false);
    assert.equal(conflict.conflict[0].field, 'finish');
    assert.equal(conflict.conflict[0].theirs, '2026-12-05');
    // Different fields — no conflict; «оставить моё» — force.
    assert.ok((await s.rpc(gip, 'write', [{ type: 'update', col: 'tasks', id: 't1', data: { title: 'КР цех' } }], {}, { 'tasks/t1': { title: 'КР' } })).ok);
    assert.ok((await s.rpc(gip, 'write', [{ type: 'update', col: 'tasks', id: 't1', data: { finish: '2026-12-15' } }], { force: true }, { 'tasks/t1': { finish: '2026-12-01' } })).ok);
    assert.equal(s.app.store.data.tasks.t1.finish, '2026-12-15');
    // History: what others added stays.
    s.app.store.data.tasks.t1.history = [{ type: 'status', to: 'work', ts: now }];
    const mine = [{ type: 'status', to: 'review', ts: now }];
    assert.ok((await s.rpc(gip, 'write', [{ type: 'update', col: 'tasks', id: 't1', data: { history: mine } }], {}, { 'tasks/t1': { history: [] } })).ok);
    assert.equal(s.app.store.data.tasks.t1.history.length, 2);

    // Messenger and comments through the same rules.
    const chat = await s.rpc(gip, 'chatCreate', { title: 'Цех: КР', members: ['u-chief'] });
    assert.ok(chat.ok, JSON.stringify(chat));
    assert.ok((await s.rpc(chief, 'chatSend', chat.id, 'Принял', '')).ok);
    assert.ok(!(await s.call('GET', '/api/view', null, spec)).body.data.chats.some(c => c.id === chat.id), 'not a member — not seen');
    assert.ok((await s.rpc(spec, 'addComment', 't2', 'Готово наполовину')).ok);
    // 4.35: a topic chat inside a project — seen by the project's people, made only in a project one may write in.
    const topic = await s.rpc(gip, 'chatCreate', { title: 'Экспертиза', projectId: 'p1' });
    assert.ok(topic.ok, JSON.stringify(topic));
    assert.equal(s.app.store.data.chats[topic.id].kind, 'topic');
    assert.ok((await s.call('GET', '/api/view', null, spec)).body.data.chats.some(c => c.id === topic.id), 'the project\'s people see it');
    assert.ok((await s.rpc(spec, 'chatSend', topic.id, 'Замечания тут', '')).ok);
    assert.equal((await s.rpc(spec, 'chatCreate', { title: 'Чужой', projectId: 'p2' })).ok, false, 'not in a project one cannot write in');
    const hidden = await s.rpc(gip, 'chatCreate', { title: 'Только ГИП', projectId: 'p2' });
    assert.ok(!(await s.call('GET', '/api/view', null, spec)).body.data.chats.some(c => c.id === hidden.id), 'another project\'s topic is not seen');
    assert.equal((await s.rpc(spec, 'chatUpdate', topic.id, { closed: true })).ok, false, 'closed by its author or a GIP only');
    assert.ok((await s.rpc(gip, 'chatUpdate', topic.id, { closed: true })).ok);
    assert.equal(s.app.store.data.chats[topic.id].closed, true);
    const journal = await s.rpc(gip, 'getJournal', '');
    assert.ok(Array.isArray(journal.result) && journal.result.length > 3);

    // Files: the project must be visible; the id of a file moved from a Пульт stays.
    const up = await s.call('POST', '/api/files?project=p1', new Uint8Array([1, 2, 3, 4]), spec, { 'X-File-Name': encodeURIComponent('Обмер.pdf'), 'X-File-Type': 'application/pdf' });
    assert.equal(up.status, 200);
    assert.equal(up.body.file.name, 'Обмер.pdf');
    const down = await s.call('GET', `/api/files/p1/${up.body.file.id}`, null, chief);
    assert.deepEqual([...down.body], [1, 2, 3, 4]);
    assert.equal((await s.call('GET', `/api/files/p1/${up.body.file.id}`, null, null)).status, 401);
    assert.equal((await s.call('POST', '/api/files?project=p2', new Uint8Array([1]), spec, { 'X-File-Name': 'x' })).status, 404, 'not the specialist\'s project');
    const moved = await s.call('POST', '/api/files?project=p1', new Uint8Array([9]), gip, { 'X-File-Name': 'a.pdf', 'X-File-Id': 'fOLD123' });
    assert.equal(moved.body.file.id, 'fOLD123');

    // The GIP's copy of the base and the accounts list; others may not.
    assert.equal((await s.rpc(chief, 'backupGet')).ok, false);
    const copy = await s.rpc(gip, 'backupGet');
    assert.ok(copy.ok && copy.data.tasks.t1);
    const accs = await s.rpc(gip, 'accounts');
    assert.equal(accs.accounts.find(a => a.userId === 'u-chief').login, 'orlov');
    assert.ok(accs.accounts.find(a => a.userId === 'u-other').invite, 'a pending invitation is listed');

    // Turning a login off ends its sessions at once.
    assert.ok((await s.rpc(gip, 'accountDisable', 'u-spec', true)).ok);
    assert.equal((await s.call('GET', '/api/view', null, spec)).status, 401);
    const denied = await s.call('POST', '/api/login', { login: 'smirnova', password: 'smirnova-1' });
    assert.equal(denied.status, 401);
    assert.match(denied.body.message, /отключ/);

    // The desktop app's window may call the API (CORS), another site may not.
    const pre = await fetch(s.base + '/api/view', { method: 'OPTIONS', headers: { Origin: 'http://tauri.localhost' } });
    assert.equal(pre.headers.get('access-control-allow-origin'), 'http://tauri.localhost');
    const evil = await fetch(s.base + '/api/view', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } });
    assert.equal(evil.headers.get('access-control-allow-origin'), null);

    // Too many wrong passwords → wait.
    for (let i = 0; i < 10; i++) await s.call('POST', '/api/login', { login: 'volkov', password: 'nope' + i });
    assert.equal((await s.call('POST', '/api/login', { login: 'volkov', password: 'secret123' })).status, 429);

    // The base is on disk after a flush; the nightly copy is made.
    s.app.base.flush();
    { // 1.14: the base is data.sqlite — read it through a second connection, as a report would.
      const other = require('../server/sqlite-base.js').openBase(s.dir, { collections: require('../src/core/store-core.js').COLLECTIONS });
      assert.ok(other.load().tasks.t1); other.close();
      assert.ok(!fs.existsSync(path.join(s.dir, 'data.json')), 'no data.json any more');
    }
    assert.ok(!JSON.stringify(JSON.parse(fs.readFileSync(path.join(s.dir, 'accounts.json'), 'utf8'))).includes('secret123'), 'passwords are not stored as text');
  } finally { await s.stop(); }
});

test('pult server: the customer cabinet on the shared base', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pult-cab-'));
  const cabPort = 20000 + Math.floor(Math.random() * 20000);
  const app = createServer({ dataDir: dir, host: '127.0.0.1', configFile: path.join(dir, 'none.json'), cabinetPort: cabPort, cabinetUrl: 'https://kabinet.example.ru' });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const post = async (p, body, tok) => (await fetch(base + p, { method: 'POST', headers: { 'X-Pult-Protocol': '2', 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify(body) })).json();
  const rpc = (tok, fn, ...args) => post('/api/rpc', { fn, args }, tok);
  try {
    await new Promise(r => setTimeout(r, 200));
    const gip = (await post('/api/setup', { code: app.acc.setupCode, login: 'volkov', password: 'secret123', userId: 'u-gip', data: DATA })).token;
    const inv = await rpc(gip, 'inviteCreate', 'u-chief');
    const chief = (await post('/api/join', { code: inv.code, login: 'orlov', password: 'orlov-pass-1' })).token;

    const v = await rpc(gip, 'cabinet', 'view');
    assert.ok(v.allowed && v.onServer && v.configured, JSON.stringify(v));
    assert.equal(v.publicUrl, 'https://kabinet.example.ru');
    // A card of «Цех» that the chief does not see (another group): it is on the customer's page all the same.
    await rpc(gip, 'write', [{ type: 'set', col: 'tasks', id: 't4', data: { projectId: 'p1', marks: ['ЭОМ'], title: 'ЭОМ', ownerId: 'u-other', status: 'todo', start: '2026-11-01', finish: '2026-12-20', history: [] } }], {});
    const pub = await rpc(gip, 'cabinet', 'publish', 'p1');
    assert.ok(pub.ok, JSON.stringify(pub));
    // The page is the same whoever presses «Обновить»: a chief (no money, not every card) does not change it,
    // and the next sync has nothing to send again.
    const hash = () => app.cabinet.client.state.published.p1?.hash;
    const h0 = hash();
    assert.ok(h0);
    assert.ok((await rpc(chief, 'cabinet', 'sync')).ok !== false);
    assert.equal(hash(), h0, 'a chief\'s sync keeps the page built as the GIP sees it');
    assert.ok((await rpc(chief, 'cabinet', 'publish', 'p1')).ok);
    assert.equal(hash(), h0, 'a chief\'s publish too');
    // Customers and their contacts: the GIP; a chief only if the GIP opened contacts to them.
    const made = await rpc(gip, 'cabinet', 'customerCreate', { name: 'ООО Заказчик', login: 'zakazchik', projectIds: ['p1'] });
    assert.ok(made.ok && made.password, JSON.stringify(made));
    const no = await rpc(chief, 'cabinet', 'customers');
    assert.equal(no.ok, false);
    await rpc(gip, 'write', [{ type: 'update', col: 'users', id: 'u-chief', data: { canSeeContacts: true } }], {});
    const yes = await rpc(chief, 'cabinet', 'customers');
    assert.ok(yes.ok && yes.customers.length === 1, JSON.stringify(yes));
    // The customer logs into the inner cabinet and sees the project page.
    const page = await fetch(`http://127.0.0.1:${cabPort}/login`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `login=zakazchik&password=${encodeURIComponent(made.password)}`, redirect: 'manual' });
    assert.ok([302, 303].includes(page.status), 'customer login works: ' + page.status);
  } finally { app.close(); app.server.closeAllConnections?.(); await new Promise(r => app.server.close(r)); }
});

test('4.26: the server enforces the table «роли × права» (a «Зам ГИПа» without people and money)', async () => {
  const s = await start();
  try {
    const data = JSON.parse(JSON.stringify(DATA));
    data.users['u-zam'] = { name: 'Петров П.', role: 'gip', directions: [], createdAt: now };
    const gip = (await s.call('POST', '/api/setup', { code: s.app.acc.setupCode, login: 'volkov', password: 'secret123', userId: 'u-gip', data })).body.token;
    const w = (tok, ops) => s.rpc(tok, 'write', ops, {});
    // no director yet: the GIP keeps the table
    assert.equal((await w(gip, [{ type: 'set', col: 'roles', id: 'zam', data: { label: 'Зам ГИПа', base: 'gip', perms: { allProjects: true, users: false, money: false, customerMoney: false, deleteTasks: false, dataTools: false } } }])).ok, true);
    assert.equal((await w(gip, [{ type: 'update', col: 'users', id: 'u-zam', data: { roleId: 'zam' } }])).ok, true);
    const inv = await s.rpc(gip, 'inviteCreate', 'u-zam');
    const zam = (await s.call('POST', '/api/join', { code: inv.code, login: 'petrov', password: 'petrov-pass-1' })).body.token;
    const view = (await s.call('GET', '/api/view', null, zam)).body;
    assert.equal(view.data.roles.find(r => r.id === 'zam').label, 'Зам ГИПа', 'everyone gets the table');
    assert.equal(view.data.tasks.find(t => t.id === 't1').budget, undefined, 'no card money');
    assert.equal(view.data.projects.find(p => p.id === 'p1').contract, undefined, 'no customer contract');
    assert.equal((await s.rpc(zam, 'inviteCreate', 'u-spec')).ok, false, 'no invitations');
    assert.equal((await s.rpc(zam, 'accounts')).ok, false, 'no logins list');
    assert.equal((await w(zam, [{ type: 'delete', col: 'tasks', id: 't2' }])).ok, false, 'no deleting cards');
    assert.equal((await w(zam, [{ type: 'update', col: 'tasks', id: 't2', data: { budget: 1 } }])).ok, false, 'no money');
    assert.equal((await w(zam, [{ type: 'update', col: 'tasks', id: 't2', data: { finish: '2026-12-15' } }])).ok, true, 'dates are his');
    assert.equal((await w(zam, [{ type: 'set', col: 'roles', id: 'zam', data: { label: 'Зам ГИПа', base: 'gip', perms: {} } }])).ok, false, 'he does not edit the table');
    assert.equal((await w(zam, [{ type: 'update', col: 'users', id: 'u-zam', data: { roleId: '' } }])).ok, false, 'nor his own role');
    // the table changed — at once, no restart
    assert.equal((await w(gip, [{ type: 'set', col: 'roles', id: 'zam', data: { label: 'Зам ГИПа', base: 'gip', perms: { allProjects: true, users: true } } }])).ok, true);
    assert.equal((await s.rpc(zam, 'accounts')).ok, true, 'opened by the table');
  } finally { await s.stop(); }
});

test('4.29: the AI node — the customer asks the assistant, unknown and «не помогло» go to the GIP', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pult-ai-'));
  const cabPort = 20000 + Math.floor(Math.random() * 20000);
  const app = createServer({ dataDir: dir, host: '127.0.0.1', configFile: path.join(dir, 'none.json'), cabinetPort: cabPort, cabinetUrl: 'https://kabinet.example.ru' });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`, cab = `http://127.0.0.1:${cabPort}`;
  const post = async (p, body, tok, extra = {}) => (await fetch(base + p, { method: 'POST', headers: { 'X-Pult-Protocol': '3', 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}), ...extra }, body: JSON.stringify(body) })).json();
  const rpc = (tok, fn, ...args) => post('/api/rpc', { fn, args }, tok);
  let cookie = '';
  const web = async (method, p, form) => {
    const r = await fetch(cab + p, { method, redirect: 'manual', headers: { ...(cookie ? { Cookie: cookie } : {}), ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) }, body: form ? new URLSearchParams(form).toString() : undefined });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
    return { status: r.status, location: r.headers.get('location'), text: await r.text() };
  };
  // A stand-in for the office computer: takes questions, answers from what it was given.
  let nodeOn = true;
  const seen = [];
  async function node(key) {
    while (nodeOn) {
      const r = await fetch(base + '/api/ai/next', { headers: { Authorization: 'Bearer ' + key, 'X-AI-Model': 'qwen3:8b' } }).then(x => x.json()).catch(() => null);
      const job = r?.job;
      if (!job) continue;
      const user = job.messages.at(-1).content;
      seen.push(job.messages);
      const text = /экспертиз/i.test(user) && /Экспертиза: 15\.03\.2027/.test(user) ? '<think>ищу</think>Проект уйдёт в экспертизу по плану 15.03.2027.'
        : /погода/i.test(user) ? 'НЕТ ОТВЕТА' : 'да';
      await fetch(base + '/api/ai/result', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: job.id, text }) });
    }
  }
  const waitFor = async (fn, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise(r => setTimeout(r, 50)); } return false; };
  try {
    await new Promise(r => setTimeout(r, 200));
    const gip = (await post('/api/setup', { code: app.acc.setupCode, login: 'volkov', password: 'secret123', userId: 'u-gip', data: DATA })).token;
    const inv = await rpc(gip, 'inviteCreate', 'u-chief');
    const chief = (await post('/api/join', { code: inv.code, login: 'orlov', password: 'orlov-pass-1' })).token;
    await rpc(gip, 'write', [{ type: 'update', col: 'projects', id: 'p1', data: { status: 'p', phases: [{ key: 'p', start: '2026-10-01', finish: '2027-03-01', done: '' }, { key: 'expertise', start: '2027-03-15', finish: '2027-05-15', done: '' }] } }], {});
    await rpc(gip, 'cabinet', 'publish', 'p1');
    const made = await rpc(gip, 'cabinet', 'customerCreate', { name: 'Петров П.', login: 'petrov', projectIds: ['p1'] });

    // Nothing on: the node key is the GIP's to give; a wrong key is refused.
    assert.equal((await rpc(chief, 'aiNodeOn')).ok, false);
    assert.equal((await fetch(base + '/api/ai/next', { headers: { Authorization: 'Bearer nope' } })).status, 401);
    assert.equal((await rpc(gip, 'aiStatus')).online, false);

    // The node is off: the question goes straight to the GIP.
    await web('POST', '/login', { login: 'petrov', password: made.password });
    let page = await web('GET', '/p/p1');
    assert.match(page.text, /Спросить ИИ-помощника/);
    assert.match(page.text, /Помощник сейчас недоступен/);
    const csrf = page.text.match(/name="csrf" value="([^"]+)"/)[1];
    assert.equal((await web('POST', '/c/ai', { csrf, project: 'p1', text: 'Когда экспертиза?' })).location, '/p/p1?ok=aigip#ai');
    let inbox = app.cabinet.inner.store.data.inbox;
    assert.equal(inbox.at(-1).kind, 'question');
    assert.equal(inbox.at(-1).viaAi, true);

    // The GIP turns this computer into the node: the model answers from the project's data.
    const on = await rpc(gip, 'aiNodeOn');
    assert.ok(on.ok && on.key, JSON.stringify(on));
    node(on.key);
    assert.ok(await waitFor(async () => (await rpc(gip, 'aiStatus')).online), 'the node is online');
    assert.equal((await post('/api/ai/test', { text: 'Ты на связи?' }, gip)).text, 'да');
    assert.equal((await post('/api/ai/test', { text: 'x' }, chief)).ok, false, 'only the GIP checks');

    assert.equal((await web('POST', '/c/ai', { csrf, project: 'p1', text: 'Когда проект уйдёт в экспертизу?' })).location, '/p/p1?ok=aiwait#ai');
    assert.ok(await waitFor(() => app.cabinet.inner.store.data.aiq.p1.at(-1).status === 'done'), JSON.stringify(app.cabinet.inner.store.data.aiq));
    page = await web('GET', '/p/p1');
    assert.match(page.text, /Проект уйдёт в экспертизу по плану 15\.03\.2027\./);
    assert.doesNotMatch(page.text, /ищу/, 'the reasoning block is cut off');
    assert.doesNotMatch(page.text, /http-equiv="refresh"/, 'answered: no more refreshing');
    assert.match(page.text, /Подробнее: <a href="#plan">План работ<\/a>/, '4.31: where in the cabinet the answer comes from');
    // What the model got: the stages of the project, and never the money closed from the customer's page.
    const sent = JSON.stringify(seen.find(m => /экспертиз/i.test(m.at(-1).content)));
    assert.match(sent, /Экспертиза: 15\.03\.2027/);
    assert.doesNotMatch(sent, /500 ?000|500000/, 'no card budgets in the request');
    inbox = app.cabinet.inner.store.data.inbox;
    assert.equal(inbox.at(-1).kind, 'ai', 'the GIP sees every answer of the assistant');

    // «Не помогло» → a question to the GIP with the assistant's answer.
    const id = app.cabinet.inner.store.data.aiq.p1.at(-1).id;
    assert.equal((await web('POST', '/c/ai-fb', { csrf, project: 'p1', id, v: 'no' })).location, '/p/p1?ok=aigip#ai');
    assert.equal(app.cabinet.inner.store.data.inbox.at(-1).kind, 'question');
    assert.match(app.cabinet.inner.store.data.inbox.at(-1).text, /Ответ ИИ не помог/);

    // The model does not know → straight to the GIP.
    await web('POST', '/c/ai', { csrf, project: 'p1', text: 'Какая завтра погода?' });
    assert.ok(await waitFor(() => app.cabinet.inner.store.data.aiq.p1.at(-1).status === 'gip'));
    assert.match(app.cabinet.inner.store.data.inbox.at(-1).aiNote, /не нашёл ответа/);

    // 4.31: a draft of the GIP's reply (from the customer's page) and the GIP's brief — through the same node.
    const draft = await post('/api/ai/draft', { projectId: 'p1', text: 'Когда проект пойдёт на экспертизу?', customer: 'Петров П.' }, gip);
    assert.equal(draft.ok, true, JSON.stringify(draft));
    assert.match(draft.text, /15\.03\.2027/);
    assert.match(seen.at(-1)[0].content, /черновик ответа от лица ГИПа/);
    assert.equal((await post('/api/ai/draft', { projectId: 'nope', text: 'x' }, gip)).ok, false);
    const brief = await post('/api/ai/brief', { facts: ['Срок сорван на 3 дн.: КР — Цех, исполнитель Орлов Д.'] }, gip);
    assert.equal(brief.ok, true, JSON.stringify(brief));
    assert.match(seen.at(-1)[1].content, /Срок сорван на 3 дн/);
    assert.equal((await fetch(base + '/api/ai/brief', { method: 'POST', headers: { 'X-Pult-Protocol': '3', 'Content-Type': 'application/json', Authorization: 'Bearer ' + chief }, body: '{"facts":["x"]}' })).status, 403, 'the brief is the GIP\'s');

    // The GIP switches the assistant off in the cabinet; the node stays.
    await rpc(gip, 'aiCustomer', false);
    assert.match((await web('GET', '/p/p1')).text, /Помощник сейчас недоступен/);
    const off = await rpc(gip, 'aiNodeOff');
    assert.ok(off.ok);
    assert.equal((await fetch(base + '/api/ai/next', { headers: { Authorization: 'Bearer ' + on.key } })).status, 401, 'the old key is dead');
  } finally { nodeOn = false; app.close(); app.server.closeAllConnections?.(); await new Promise(r => app.server.close(r)); }
});

test('4.44: a slow page for a link card does not hold the other people\'s requests', async () => {
  let open;
  const gate = new Promise(r => { open = r; });
  const s = await start({ linkFetch: async u => { await gate; return { url: u, html: '<title>Медленная страница</title>' }; } });
  try {
    const setup = await s.call('POST', '/api/setup', { code: s.app.acc.setupCode, login: 'volkov', password: 'secret123', userId: 'u-gip', data: DATA });
    const tok = setup.body.token;
    let slowDone = false;
    const slow = s.rpc(tok, 'linkPreview', 'https://example.com/slow').then(r => { slowDone = true; return r; });
    await new Promise(r => setTimeout(r, 100)); // the slow one is waiting for the page now
    const quick = await Promise.race([s.rpc(tok, 'chatSeen', 'p_p1'), new Promise(r => setTimeout(() => r('held'), 3000))]);
    assert.notEqual(quick, 'held', 'a command of the queue waited for a page from the internet');
    assert.equal(slowDone, false);
    open();
    assert.equal((await slow).title, 'Медленная страница');
    assert.equal((await s.rpc(tok, 'updCheck')).ok, true, 'the GIP still checks updates');
  } finally { open(); await s.stop(); }
});

test('4.44: the nightly copy keeps the journal and the logins too', async () => {
  const s = await start();
  try {
    const setup = await s.call('POST', '/api/setup', { code: s.app.acc.setupCode, login: 'volkov', password: 'secret123', userId: 'u-gip', data: DATA });
    assert.equal(setup.status, 200);
    const old = path.join(s.dir, 'backups', 'journal-2020-01-01.jsonl.gz');
    fs.writeFileSync(old, 'x'); fs.writeFileSync(path.join(s.dir, 'backups', 'accounts-2020-01-01.json'), '{}');
    const file = backupNow(s.app.base, 30);
    const day = path.basename(file).slice(5, 15);
    const zlib = require('node:zlib');
    const journal = zlib.gunzipSync(fs.readFileSync(path.join(s.dir, 'backups', `journal-${day}.jsonl.gz`))).toString('utf8');
    assert.match(journal, /База перенесена на сервер/, 'the journal is in the copy');
    const accCopy = path.join(s.dir, 'backups', `accounts-${day}.json`);
    assert.equal(JSON.parse(fs.readFileSync(accCopy, 'utf8')).byUser['u-gip'].login, 'volkov', 'the logins are in the copy');
    if (process.platform !== 'win32') assert.equal(fs.statSync(accCopy).mode & 0o777, 0o600, 'only the service reads the logins');
    assert.ok(!fs.existsSync(old) && !fs.existsSync(path.join(s.dir, 'backups', 'accounts-2020-01-01.json')), 'old copies are removed by the same rule');
  } finally { await s.stop(); }
});

// 4.57: «Сейчас открыто у …» (in memory, only those who may see the card) and reactions under comments and messages.
test('pult server: presence on a card, reactions 👍 👀 ✅', async () => {
  const s = await start();
  try {
    const gip = (await s.call('POST', '/api/setup', { code: s.app.acc.setupCode, login: 'volkov', password: 'secret123', userId: 'u-gip', data: DATA })).body.token;
    const join = async uid => { const inv = await s.rpc(gip, 'inviteCreate', uid); return (await s.call('POST', '/api/join', { code: inv.code, login: 'l-' + uid, password: 'password-' + uid })).body.token; };
    const chief = await join('u-chief'), other = await join('u-other');

    assert.deepEqual((await s.rpc(gip, 'presence', 't1', false)).others, [], 'nobody else yet');
    const seen = await s.rpc(chief, 'presence', 't1', true);
    assert.equal(seen.others.length, 1);
    assert.equal(seen.others[0].userId, 'u-gip');
    const back = await s.rpc(gip, 'presence', 't1', false);
    assert.deepEqual(back.others.map(x => [x.userId, x.editing]), [['u-chief', true]], 'the GIP sees the chief editing');
    assert.deepEqual((await s.rpc(other, 'presence', 't1', false)).others, [], 'a card he may not see — nothing, and he is not noted');
    assert.equal((await s.rpc(gip, 'presence', 't1', false)).others.length, 1, 'the stranger did not appear');
    await s.rpc(chief, 'presence', '', false);
    assert.deepEqual((await s.rpc(gip, 'presence', 't1', false)).others, [], 'closed the card — gone');

    // Reactions under a comment: one per person and kind; the same press takes it back; unknown kinds refused.
    assert.ok((await s.rpc(chief, 'addComment', 't1', 'Готово, смотрите')).ok);
    // 4.58: «@Фамилия» in a card's discussion — only those who may see the card.
    assert.ok((await s.rpc(chief, 'addComment', 't1', '@Волков @Иванов гляньте')).ok);
    const ment = (await s.call('GET', '/api/view', null, gip)).body.data.tasks.find(t => t.id === 't1');
    assert.deepEqual(ment.comments.at(-1).mentions, ['u-gip'], 'Иванов does not see t1 — not mentioned');
    assert.ok(ment.notify['u-gip']);
    const cid = (await s.call('GET', '/api/view', null, gip)).body.data.tasks.find(t => t.id === 't1').comments.at(-2).id;
    assert.equal((await s.rpc(gip, 'reactComment', 't1', cid, 'ok')).on, true);
    assert.equal((await s.rpc(chief, 'reactComment', 't1', cid, 'ok')).on, true);
    assert.equal((await s.rpc(gip, 'reactComment', 't1', cid, 'seen')).on, true);
    assert.equal((await s.rpc(gip, 'reactComment', 't1', cid, 'seen')).on, false, 'pressed again — taken back');
    assert.equal((await s.rpc(gip, 'reactComment', 't1', cid, 'love')).ok, false);
    assert.equal((await s.rpc(other, 'reactComment', 't1', cid, 'ok')).ok, false, 'not his card');
    const c = (await s.call('GET', '/api/view', null, gip)).body.data.tasks.find(t => t.id === 't1').comments.at(-2);
    assert.deepEqual(c.reactions, { ok: ['u-gip', 'u-chief'] });

    // Reactions under a chat message.
    const dm = await s.rpc(gip, 'chatDirect', 'u-chief');
    assert.ok((await s.rpc(gip, 'chatSend', dm.id, 'Привет')).ok);
    const mid = (await s.call('GET', '/api/view', null, chief)).body.data.chats.find(x => x.id === dm.id).messages.at(-1).id;
    assert.equal((await s.rpc(chief, 'chatReact', dm.id, mid, 'done')).on, true);
    assert.equal((await s.rpc(other, 'chatReact', dm.id, mid, 'done')).ok, false, 'not his chat');
    assert.deepEqual((await s.call('GET', '/api/view', null, gip)).body.data.chats.find(x => x.id === dm.id).messages.at(-1).reactions, { done: ['u-chief'] });
  } finally { await s.stop(); }
});
