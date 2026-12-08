'use strict';
// 4.48: the second factor of the cabinet — codes (RFC 6238 vectors), the QR code's building blocks (known values of
// the standard), the login with a code, turning it on and off, the GIP's reset; the packaged files of the cabinet.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const T = require('../server/totp.js');
const { createServer } = require('../server/cabinet-server.js');
const { pageModel } = require('../src/report/customer.js');

test('codes: the vectors of RFC 6238 (SHA-1), base32 both ways', () => {
  const secret = T.base32(Buffer.from('12345678901234567890'));
  assert.equal(secret, 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  for (const [sec, code] of [[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']])
    assert.equal(T.hotp(secret, Math.floor(sec / 30)), code, String(sec));
  assert.equal(T.unbase32('gezd gnbv-gy3t qojq gezd gnbv gy3t qojq').toString(), '12345678901234567890');
  assert.equal(T.newSecret().length, 32);
});

test('a code is taken one step either side, not twice, not malformed', () => {
  const secret = T.newSecret(), now = Date.parse('2026-12-08T10:00:10Z'), st = T.stepOf(now);
  assert.equal(T.verify(secret, T.hotp(secret, st), { now }), st);
  assert.equal(T.verify(secret, T.hotp(secret, st - 1), { now }), st - 1);
  assert.equal(T.verify(secret, T.hotp(secret, st + 1), { now }), st + 1);
  assert.equal(T.verify(secret, T.hotp(secret, st - 2), { now }), -1);
  assert.equal(T.verify(secret, T.hotp(secret, st), { now, after: st }), -1, 'a used code is not taken again');
  assert.equal(T.verify(secret, '12345', { now }), -1);
  assert.equal(T.verify(secret, 'abcdef', { now }), -1);
});

test('the QR code: Reed–Solomon, format and version bits as in the standard; sizes by length', () => {
  const ecc = T._test.rsRemainder([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17], T._test.rsDivisor(10));
  assert.deepEqual(ecc, [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  assert.equal(T._test.formatBits(0).toString(2).padStart(15, '0'), '101010000010010');
  assert.equal(T._test.versionBits(7).toString(2).padStart(18, '0'), '000111110010010100');
  assert.deepEqual([1, 4, 10, 14, 20].map(T._test.dataCodewords), [16, 64, 216, 365, 669]);
  assert.equal(T.qrMatrix('Hello').length, 21);
  const uri = T.otpauthUri('Мой Тандем', 'ivanov', T.newSecret());
  const m = T.qrMatrix(uri);
  assert.ok(m.length >= 21 && (m.length - 17) % 4 === 0);
  // The three finder patterns.
  for (const [x, y] of [[0, 0], [m.length - 7, 0], [0, m.length - 7]]) for (let i = 0; i < 7; i++) assert.equal(m[y][x + i], true);
  assert.match(T.qrSvg(uri), /^<svg[^>]+role="img"[^>]*>.*<path fill="#000" d="M/);
  assert.throws(() => T.qrMatrix('x'.repeat(700)), /Слишком длинный/);
});

const project = { id: 'p1', name: 'ЖК «Тест»', code: '01-26', status: 'p', phases: [], requests: [], milestones: [], docs: [] };
async function start() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cab2fa-'));
  const s = createServer({ dataDir: dir, port: 0, host: '127.0.0.1', configFile: path.join(dir, 'none.json') });
  await new Promise(r => s.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${s.server.address().port}`, key = s.teamKey();
  const api = async (method, p, body) => { const r = await fetch(base + '/api/team' + p, { method, headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, ...(await r.json()) }; };
  const jar = {};
  const web = async (method, p, form) => {
    const r = await fetch(base + p, { method, redirect: 'manual', headers: { ...(jar.c ? { Cookie: jar.c } : {}), ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) }, body: form ? new URLSearchParams(form).toString() : undefined });
    const set = r.headers.get('set-cookie');
    if (set) jar.c = set.split(';')[0];
    return { status: r.status, location: r.headers.get('location'), text: await r.text() };
  };
  return { s, api, web, jar, stop: () => new Promise(r => { s.store.flush(); s.server.close(r); }) };
}
const csrfOf = html => html.match(/name="csrf" value="([^"]+)"/)?.[1];
const keyOf = html => html.match(/class="key">([A-Z2-7 ]+)</)?.[1].replace(/ /g, '');

test('the cabinet: set up the code, log in with it, a wrong or used code fails, off with a code, the GIP resets', async () => {
  const t = await start();
  try {
    await t.api('PUT', '/projects/p1', { model: pageModel({ project, tasks: [], today: '2026-12-08' }) });
    const { password, customer } = await t.api('POST', '/customers', { name: 'Иван', login: 'ivan', projectIds: ['p1'] });
    assert.equal((await t.web('POST', '/login', { login: 'ivan', password })).status, 303);
    let page = await t.web('GET', '/security');
    assert.match(page.text, /Настроить/);
    await t.web('POST', '/c/totp-start', { csrf: csrfOf(page.text) });
    page = await t.web('GET', '/security');
    assert.match(page.text, /<svg[^>]+QR-код/);
    const secret = keyOf(page.text);
    assert.equal(secret.length, 32);
    const bad = await t.web('POST', '/c/totp-on', { csrf: csrfOf(page.text), code: '000000' === T.hotp(secret, T.stepOf()) ? '111111' : '000000' });
    assert.equal(bad.status, 400);
    const on = await t.web('POST', '/c/totp-on', { csrf: csrfOf(page.text), code: T.hotp(secret, T.stepOf()) });
    assert.match(on.text, /Вход по коду включён/);
    assert.equal((await t.api('GET', '/customers')).customers.find(c => c.id === customer.id).totp, true, 'the GIP sees that the code is on');

    // Log in again: the password, then the code.
    t.jar.c = '';
    const step1 = await t.web('POST', '/login', { login: 'ivan', password });
    assert.equal(step1.status, 200);
    assert.match(step1.text, /Код из приложения/);
    assert.equal(t.jar.c, '', 'no session before the code');
    const tok = step1.text.match(/name="t" value="([^"]+)"/)[1];
    const wrong = await t.web('POST', '/login/code', { t: tok, code: '12345' });
    assert.equal(wrong.status, 401);
    // The code used to turn it on is not taken again; the next step's is.
    const used = await t.web('POST', '/login/code', { t: tok, code: T.hotp(secret, T.stepOf()) });
    assert.equal(used.status, 401);
    const ok = await t.web('POST', '/login/code', { t: tok, code: T.hotp(secret, T.stepOf() + 1) });
    assert.equal(ok.status, 303);
    assert.ok(t.jar.c);
    assert.equal((await t.web('GET', '/p/p1')).status, 200);
    const reused = await t.web('POST', '/login/code', { t: tok, code: T.hotp(secret, T.stepOf() + 1) });
    assert.match(reused.text, /Время ввода кода вышло/, 'the token is spent');

    // The GIP resets it (the phone is lost): the password alone again.
    assert.equal((await t.api('PATCH', '/customers/' + customer.id, { resetTotp: true })).customer.totp, false);
    t.jar.c = '';
    assert.equal((await t.web('POST', '/login', { login: 'ivan', password })).status, 303);
  } finally { await t.stop(); }
});

test('the cabinet packaged with Пульт has every module its server needs', () => {
  const conf = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src-tauri', 'tauri.conf.json'), 'utf8'));
  const packed = new Set(Object.values(conf.bundle.resources).map(p => path.basename(p)));
  for (const f of ['cabinet-server.js', 'web-push.js', 'net-guard.js', 'totp.js']) {
    assert.ok(packed.has(f), f);
    const src = fs.readFileSync(path.join(__dirname, '..', 'server', f), 'utf8');
    for (const [, dep] of src.matchAll(/require\((?:path\.join\(__dirname, )?'(?:\.\/)?([a-z-]+\.js)'\)?\)/g)) assert.ok(packed.has(dep), `${f} needs ${dep}`);
  }
});
