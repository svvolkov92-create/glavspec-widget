'use strict';
// 4.43: link cards in chats — the server reads a page's title, never an inner address.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { createLinkPreview, checkUrl, blocked, parse, get } = require('../server/link-preview.js');

test('inner addresses are refused before and while connecting', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.5', '192.168.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']) assert.ok(blocked(ip), ip);
  for (const ip of ['8.8.8.8', '77.88.55.88', '2a02:6b8::2:242']) assert.ok(!blocked(ip), ip);
  for (const u of ['http://127.0.0.1/', 'http://localhost/', 'http://printer.local/', 'https://example.com:8443/', 'ftp://example.com/', 'http://a:b@example.com/', 'javascript:alert(1)', 'http://[::1]/'])
    assert.strictEqual(checkUrl(u), null, u);
  assert.ok(checkUrl('https://docs.google.com/spreadsheets/d/x/edit'));
  // A name that resolves to an inner address is stopped by the lookup of the request itself.
  const srv = http.createServer((q, r) => r.end('<title>secret</title>'));
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  try {
    await assert.rejects(get(new URL(`http://localhost:${srv.address().port}/`)), e => e.code === 'EBLOCKED');
  } finally { srv.close(); }
});

test('the title, the site and the description of a page (UTF-8, windows-1251, entities)', () => {
  const p = parse('<html><head><meta property="og:site_name" content="Госуслуги"><meta property="og:title" content="Проверка &laquo;ИНН&raquo; &amp; ОГРН"><title>не это</title></head></html>');
  assert.deepStrictEqual({ title: p.title, site: p.site }, { title: 'Проверка «ИНН» & ОГРН', site: 'Госуслуги' });
  assert.strictEqual(parse('<title>\n  Замечания   экспертизы \n</title>').title, 'Замечания экспертизы');
  assert.strictEqual(parse('<p>нет заголовка</p>').title, '');
});

test('answers are kept a day; a person cannot make the server read 60+ pages a minute', async () => {
  let n = 0, t = 0;
  const lp = createLinkPreview({ now: () => t, fetchPage: async u => { n++; return { url: u, html: `<title>Страница ${n}</title>` }; } });
  const a = await lp.preview('https://example.com/a', 'u1');
  assert.deepStrictEqual([a.ok, a.title, a.host], [true, 'Страница 1', 'example.com']);
  assert.strictEqual((await lp.preview('https://example.com/a', 'u1')).title, 'Страница 1', 'from the memory');
  assert.strictEqual(n, 1);
  for (let i = 0; i < 59; i++) await lp.preview(`https://example.com/p${i}`, 'u1');
  assert.match((await lp.preview('https://example.com/too-many', 'u1')).message, /Слишком много/);
  assert.strictEqual((await lp.preview('https://example.com/b', 'u2')).ok, true, 'another person is not held');
  t += 61e3;
  assert.strictEqual((await lp.preview('https://example.com/later', 'u1')).ok, true, 'a minute later — again');
  const bad = await createLinkPreview({ fetchPage: async () => { throw new Error('Страница ответила 404.'); } }).preview('https://example.com/x');
  assert.deepStrictEqual([bad.ok, bad.host], [false, 'example.com']);
});

test('4.45: inner addresses written the IPv6 way are refused too', () => {
  for (const ip of ['::ffff:7f00:1', '::ffff:c0a8:101', '0:0:0:0:0:ffff:c0a8:101', '::7f00:1', '::127.0.0.1', '64:ff9b::c0a8:101', '2002:c0a8:101::1', '2001:0:4136:e378::1', 'fec0::1', 'fe80::1%eth0', 'FD12:3456::1'])
    assert.ok(blocked(ip), ip);
  for (const ip of ['::ffff:8.8.8.8', '2a00:1450:4010:c0e::8b', '2606:4700::6810:84e5']) assert.ok(!blocked(ip), ip);
  for (const u of ['http://[::ffff:127.0.0.1]/', 'http://[::ffff:192.168.1.1]/', 'http://[0:0:0:0:0:ffff:c0a8:101]/', 'http://[::127.0.0.1]/', 'http://router.home.lan/', 'http://x.localhost/'])
    assert.strictEqual(checkUrl(u), null, u);
});
