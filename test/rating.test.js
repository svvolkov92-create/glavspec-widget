'use strict';
// 4.49: the customer rates a finished stage — the card in the cabinet, once per stage, the message for the GIP.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServer } = require('../server/cabinet-server.js');
const { pageModel } = require('../src/report/customer.js');

const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const project = { id: 'p1', name: 'ЖК «Тест»', status: 'expertise', requests: [], milestones: [], docs: [],
  phases: [{ key: 'contract', start: day(-200), finish: day(-190), done: day(-190) }, { key: 'p', start: day(-120), finish: day(-20), done: day(-10) }, { key: 'expertise', start: day(-9), finish: day(60), done: '' }] };

async function start() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cabrate-'));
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
  return { api, web, stop: () => new Promise(r => { s.store.flush(); s.server.close(r); }) };
}
const csrfOf = html => html.match(/name="csrf" value="([^"]+)"/)?.[1];

test('a finished stage asks for a rating once; the GIP gets it with the score', async () => {
  const t = await start();
  try {
    await t.api('PUT', '/projects/p1', { model: pageModel({ project, tasks: [], today: day(0) }) });
    const { password } = await t.api('POST', '/customers', { name: 'Иван', login: 'ivan', projectIds: ['p1'] });
    await t.web('POST', '/login', { login: 'ivan', password });
    let page = await t.web('GET', '/p/p1');
    assert.match(page.text, /Этап «Стадия П» завершён/);
    assert.doesNotMatch(page.text, /Этап «Договор/, 'the contract is not rated');
    const csrf = csrfOf(page.text);
    assert.match((await t.web('POST', '/c/rate', { csrf, project: 'p1', phase: 'p', score: '7' })).location, /ok=norate/);
    assert.match((await t.web('POST', '/c/rate', { csrf, project: 'p1', phase: 'expertise', score: '5' })).location, /ok=norate/, 'a stage not finished is not rated');
    assert.match((await t.web('POST', '/c/rate', { csrf, project: 'p1', phase: 'p', score: '4', text: 'Быстро, но много переписки' })).location, /ok=rated/);
    assert.match((await t.web('POST', '/c/rate', { csrf, project: 'p1', phase: 'p', score: '1' })).location, /ok=rated/);
    page = await t.web('GET', '/p/p1?ok=rated');
    assert.match(page.text, /Спасибо за оценку/);
    assert.doesNotMatch(page.text, /Как вам работа/, 'rated — the card is gone');
    const inbox = (await t.api('GET', '/inbox?after=0')).messages.filter(m => m.kind === 'rating');
    assert.equal(inbox.length, 1, 'once per stage');
    assert.equal(inbox[0].score, 4);
    assert.equal(inbox[0].phase, 'p');
    assert.match(inbox[0].text, /Оценка этапа «Стадия П»: 4 из 5\. Быстро/);
  } finally { await t.stop(); }
});

test('the Pult keeps the score of a rating and the kind', async () => {
  const { Cabinet, KINDS } = require('../src/cabinet.js');
  assert.equal(KINDS.rating, 'Оценка этапа');
  const c = new Cabinet('', { url: () => 'http://127.0.0.1:1', key: () => 'k', storage: { load: () => null, save: () => {} } });
  c.request = async () => ({ messages: [{ id: 'm1', seq: 1, projectId: 'p1', kind: 'rating', text: 'Оценка', score: 9, phase: 'p', ts: 'x' }] });
  const fresh = await c.poll();
  assert.equal(fresh[0].kind, 'rating');
  assert.equal(fresh[0].score, 5, 'clamped to 1…5');
  assert.equal(fresh[0].phase, 'p');
});
