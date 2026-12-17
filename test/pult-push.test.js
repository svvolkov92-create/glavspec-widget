'use strict';
// 1.36 (Пульт 4.90): push notifications from the server — a device is subscribed in a session, gets what the person
// chose (personal and @, tasks, customers), nothing about what was already read, nothing after signing out; a dead
// subscription is dropped; the encrypted body opens with the device's key.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../server/pult-server.js');

const now = new Date().toISOString();
const DATA = {
  version: 1,
  users: {
    g: { name: 'Волков Сергей', role: 'gip', createdAt: now },
    c: { name: 'Орлов Дмитрий', role: 'chief', directions: ['kr'], createdAt: now },
    s: { name: 'Смирнова Ольга', role: 'specialist', directions: ['ar'], chiefId: 'c', createdAt: now },
  },
  projects: { p1: { name: 'Цех', gipId: 'g', members: ['c', 's'] } },
  tasks: { t1: { projectId: 'p1', sections: ['КР'], title: 'Рамы', ownerId: 'c', status: 'in_progress', start: '2026-11-01', finish: '2026-12-30', history: [] } },
  contractors: {}, chats: {}, depts: {},
};

// A device: its key pair (the server encrypts for it) and what it received.
function device(name) {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  const sub = { endpoint: `https://fcm.googleapis.com/fcm/send/${name}-${crypto.randomBytes(6).toString('hex')}`, keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } };
  // RFC 8291 / 8188 decryption, to check what the phone would show.
  const open = body => {
    const salt = body.subarray(0, 16), idlen = body[20], asPublic = body.subarray(21, 21 + idlen), data = body.subarray(21 + idlen);
    const secret = ecdh.computeSecret(asPublic);
    const ikm = Buffer.from(crypto.hkdfSync('sha256', secret, auth, Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), asPublic]), 32));
    const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
    const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
    const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
    d.setAuthTag(data.subarray(data.length - 16));
    const plain = Buffer.concat([d.update(data.subarray(0, data.length - 16)), d.final()]);
    return JSON.parse(plain.subarray(0, plain.lastIndexOf(2)).toString('utf8'));
  };
  return { sub, open };
}

test('push: subscribe, what comes, choices, read, sign out, dead subscription', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pult-push-'));
  const sent = [];
  let reply = 201;
  const devices = {};
  const pushSend = async (url, { headers, body }) => { sent.push({ url, headers, msg: Object.values(devices).find(d => d.sub.endpoint === url)?.open(body) }); return { status: reply }; };
  const app = createServer({ dataDir: dir, host: '127.0.0.1', configFile: path.join(dir, 'none.json'), publicUrl: 'https://pult.example.ru', pushSend, pushDelay: 20 });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r));
  const B = `http://127.0.0.1:${app.server.address().port}`;
  const post = async (p, b, t) => (await fetch(B + p, { method: 'POST', headers: { 'X-Pult-Protocol': '2', 'Content-Type': 'application/json', ...(t ? { Authorization: 'Bearer ' + t } : {}) }, body: JSON.stringify(b) })).json();
  const rpc = (t, fn, ...args) => post('/api/rpc', { fn, args }, t);
  const settle = () => new Promise(r => setTimeout(r, 120));
  try {
    const gip = (await post('/api/setup', { code: app.acc.setupCode, login: 'volkov', password: 'secret123', userId: 'g', data: DATA })).token;
    const join = async (uid, login) => (await post('/api/join', { code: (await rpc(gip, 'inviteCreate', uid)).code, login, password: login + '-pass-1', device: 'тест' })).token;
    const chief = await join('c', 'orlov'), spec = await join('s', 'smirnova');

    const key = await rpc(chief, 'pushKey');
    assert.ok(key.ok && Buffer.from(key.key, 'base64url').length === 65, 'the server has its VAPID key');
    assert.equal((await rpc(chief, 'pushSubscribe', { endpoint: 'https://127.0.0.1/x', keys: devices.x }, 'x')).ok, false, 'an inner address is refused');
    devices.c = device('chief'); devices.s = device('spec');
    assert.ok((await rpc(chief, 'pushSubscribe', devices.c.sub, 'Телефон Орлова')).ok);
    assert.ok((await rpc(spec, 'pushSubscribe', devices.s.sub, 'Телефон Смирновой')).ok);

    // A personal message: pushed to the other one, with the sender as the title; VAPID signed for the push service.
    const d = await rpc(gip, 'chatDirect', 'c');
    await rpc(gip, 'chatSend', d.id, 'Завтра планёрка в 9:00');
    await settle();
    assert.equal(sent.length, 1, JSON.stringify(sent.map(x => x.msg)));
    assert.equal(sent[0].url, devices.c.sub.endpoint);
    assert.match(sent[0].headers.Authorization, /^vapid t=.+, k=/);
    assert.deepEqual(sent[0].msg, { title: 'Волков Сергей', body: 'Завтра планёрка в 9:00', tag: 'chat:' + d.id, target: 'chat:' + d.id });

    // The project chat: only an @-mention comes by default; «все сообщения» brings the rest.
    sent.length = 0;
    await rpc(gip, 'chatSend', 'p_p1', 'Коллеги, сдаём в пятницу', 'p1');
    await settle();
    assert.equal(sent.length, 0, 'no mention — no push by default');
    await rpc(gip, 'chatSend', 'p_p1', '@Смирнова посмотри фасады', 'p1');
    await settle();
    assert.deepEqual(sent.map(x => [x.url === devices.s.sub.endpoint, x.msg.title]), [[true, '@ Цех']]);
    assert.equal(sent[0].msg.body, 'Волков Сергей: @Смирнова посмотри фасады');
    sent.length = 0;
    assert.equal((await rpc(chief, 'pushPrefs', { chats: 'all' })).prefs.chats, 'all');
    await rpc(gip, 'chatSend', 'p_p1', 'И ещё: ТУ пришли', 'p1');
    await settle();
    assert.deepEqual(sent.map(x => x.url), [devices.c.sub.endpoint], 'the chief chose every chat message');

    // Read on the desktop before the look — not pushed.
    sent.length = 0;
    await rpc(gip, 'chatSend', d.id, 'Видел?');
    await rpc(chief, 'chatSeen', d.id);
    await settle();
    assert.equal(sent.length, 0, 'already read');

    // A task returned: the owner gets it — even when the Пульт that wrote the mark has its clock years behind.
    // Tasks turned off — nothing.
    const t1 = app.store.data.tasks.t1;
    const wr = await rpc(gip, 'write', [{ type: 'update', col: 'tasks', id: 't1', data: { status: 'revision', notify: { c: '2020-01-01T00:00:00.000Z' }, history: [...t1.history, { ts: now, type: 'status', from: 'in_progress', to: 'revision', note: 'Р-4' }] } }], { force: true });
    await settle();
    assert.ok(wr.ok, JSON.stringify(wr));
    assert.deepEqual(sent.map(x => [x.url === devices.c.sub.endpoint, x.msg.title, x.msg.body]), [[true, 'КР · Рамы', 'Цех — вернули на доработку']]);
    sent.length = 0;
    await rpc(chief, 'pushPrefs', { tasks: false });
    await rpc(gip, 'addComment', 't1', 'Жду к четвергу');
    await settle();
    assert.equal(sent.length, 0, 'tasks turned off');

    // The device turned off: nothing more to it.
    await rpc(spec, 'pushUnsubscribe', devices.s.sub.endpoint);
    await rpc(gip, 'chatSend', 'p_p1', '@Смирнова ещё раз', 'p1');
    await settle();
    assert.ok(!sent.some(x => x.url === devices.s.sub.endpoint), 'unsubscribed');

    // A test push to my own devices; a gone subscription (410) is forgotten.
    sent.length = 0;
    const t = await rpc(chief, 'pushTest');
    assert.ok(t.ok && sent[0].msg.body.includes('Проверка'), JSON.stringify(t));
    reply = 410;
    assert.equal((await rpc(chief, 'pushTest')).ok, false);
    assert.equal((await rpc(chief, 'pushPrefs')).devices.length, 0, 'the dead subscription is gone');

    // Signed out: the subscription made in that session goes with it.
    reply = 201;
    devices.c2 = device('chief2');
    await rpc(chief, 'pushSubscribe', devices.c2.sub, 'Телефон Орлова');
    for (const [k, sess] of Object.entries(app.acc.sessions)) if (sess.userId === 'c') delete app.acc.sessions[k];
    sent.length = 0;
    await rpc(gip, 'chatSend', d.id, 'Ты где?');
    await settle();
    assert.equal(sent.length, 0, 'no pushes after signing out');
    const file = JSON.parse(fs.readFileSync(path.join(dir, 'push.json'), 'utf8'));
    assert.equal(Object.keys(file.subs).length, 0);
    if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, 'push.json')).mode & 0o077, 0, 'the keys file is the service\'s only');
  } finally { app.close(); app.server.closeAllConnections?.(); app.server.close(); }
});

test('push: a customer\'s message goes to those who work with the cabinet and see the project', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pult-push-cab-'));
  const users = { g: { name: 'ГИП', role: 'gip' }, s: { name: 'Спец', role: 'specialist' } };
  const store = { data: { users, chats: {}, tasks: {} }, snapshot: () => ({ projects: [{ id: 'p1', name: 'Цех' }] }) };
  const A = { canSeeChat: () => false, isUnread: () => false, canUseCabinet: u => u.role === 'gip' };
  const cab = [{ id: 'm0', projectId: 'p1', kind: 'chat', text: 'старое', ts: now, customerName: 'Петров' }];
  const sent = [], dev = { g: device('g'), s: device('s') };
  const push = require('../server/pult-push.js')({ dataDir: dir, store, A, sessionAlive: () => true, sees: (uid, pid) => pid === 'p1', cabMessages: () => cab,
    sendImpl: async (url, { body }) => { sent.push({ url, msg: Object.values(dev).find(d => d.sub.endpoint === url).open(body) }); return { status: 201 }; }, delayMs: 5 });
  push.subscribe({ userId: 'g', sessionKey: 'k1' }, dev.g.sub, 'тел');
  push.subscribe({ userId: 's', sessionKey: 'k2' }, dev.s.sub, 'тел');
  await push.scan();
  assert.equal(sent.length, 0, 'what was there before the start is not news');
  cab.push({ id: 'm1', projectId: 'p1', kind: 'urgent', text: 'Когда подаёте в экспертизу?', ts: new Date().toISOString(), customerName: 'Петров А.П.' });
  await push.scan();
  assert.deepEqual(sent.map(x => [x.url === dev.g.sub.endpoint, x.msg.title, x.msg.body, x.msg.target]), [[true, 'Заказчик · Цех', '🔥 Горящий вопрос — Петров А.П.: Когда подаёте в экспертизу?', 'cust:p1']]);
  await push.scan();
  assert.equal(sent.length, 1, 'once');
  push.stop();
});
