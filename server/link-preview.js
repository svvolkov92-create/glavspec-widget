'use strict';
// 4.43: the card of a link in a chat — the title and the site of a web page, taken by the server.
// The server stands in the office network, so a link must never make it open an inner address (the router, a
// printer, the server itself): every address is checked at the moment of connecting (the `lookup` of the request),
// also after a redirect. Only http/https, ports 80/443, an HTML page, the first 256 KB, 5 seconds.
const http = require('node:http');
const https = require('node:https');
const dns = require('node:dns');
const net = require('node:net');

const MAX_BYTES = 256 * 1024;
const TIMEOUT = 5000;
const MAX_REDIRECTS = 3;

// Addresses a page from a chat may not lead to: private, loopback, link-local, carrier-grade NAT, multicast, …
function blocked(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
    if (mapped) return blocked(mapped[1]);
    return v === '::' || v === '::1' || /^f[cd]/.test(v) || /^fe[89ab]/.test(v) || /^ff/.test(v) || /^64:ff9b:/.test(v) || /^2001:db8:/.test(v);
  }
  return true;
}
function safeLookup(host, opts, cb) {
  dns.lookup(host, { ...opts, all: true }, (err, list) => {
    if (err) return cb(err);
    const bad = list.find(a => blocked(a.address));
    if (bad || !list.length) return cb(Object.assign(new Error('Внутренний адрес — не открываю.'), { code: 'EBLOCKED' }));
    if (opts && opts.all) return cb(null, list);
    cb(null, list[0].address, list[0].family);
  });
}

function checkUrl(raw) {
  let u;
  try { u = new URL(String(raw)); } catch { return null; }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return null;
  if (u.port && !['80', '443'].includes(u.port)) return null;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && blocked(host)) return null;
  if (/^(localhost|.*\.local|.*\.internal|.*\.lan|.*\.home)$/i.test(host)) return null;
  return u;
}

function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp|laquo|raquo|mdash|ndash);/gi, (m, e) => {
    const k = e.toLowerCase();
    if (k[0] === '#') { const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', laquo: '«', raquo: '»', mdash: '—', ndash: '–' }[k] || m;
  });
}
const clean = (s, n) => decodeEntities(String(s || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, n);

function parse(html) {
  const head = html.slice(0, MAX_BYTES);
  const meta = name => {
    const re = new RegExp(`<meta[^>]+(?:property|name)\\s*=\\s*["']${name}["'][^>]*>`, 'i');
    const tag = re.exec(head)?.[0];
    return tag ? /content\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1] || '' : '';
  };
  const title = clean(meta('og:title') || /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1] || '', 200);
  return { title, site: clean(meta('og:site_name'), 80), desc: clean(meta('og:description') || meta('description'), 240) };
}

function charsetOf(type, bytes) {
  const fromHeader = /charset=([\w-]+)/i.exec(type || '')?.[1];
  const fromMeta = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(bytes.subarray(0, 4096).toString('latin1'))?.[1];
  const cs = (fromHeader || fromMeta || 'utf-8').toLowerCase();
  return cs === 'cp1251' ? 'windows-1251' : cs;
}

function get(u, hops = 0) {
  return new Promise((resolve, reject) => {
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.get(u, { lookup: safeLookup, timeout: TIMEOUT, headers: { 'User-Agent': 'Mozilla/5.0 (Pult link preview)', Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'ru,en;q=0.8' } }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (hops >= MAX_REDIRECTS) return reject(new Error('Слишком много переадресаций.'));
        const next = checkUrl(new URL(res.headers.location, u).toString());
        if (!next) return reject(new Error('Переадресация на недопустимый адрес.'));
        return get(next, hops + 1).then(resolve, reject);
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`Страница ответила ${res.statusCode}.`)); }
      const type = String(res.headers['content-type'] || '');
      if (!/text\/html|application\/xhtml/i.test(type)) { res.resume(); return resolve({ url: u, type, html: '' }); }
      const parts = []; let size = 0;
      res.on('data', c => { size += c.length; parts.push(c); if (size >= MAX_BYTES) { res.destroy(); } });
      const done = () => {
        const bytes = Buffer.concat(parts).subarray(0, MAX_BYTES);
        let html;
        try { html = new TextDecoder(charsetOf(type, bytes)).decode(bytes); } catch { html = bytes.toString('utf8'); }
        resolve({ url: u, type, html });
      };
      res.on('end', done); res.on('close', done);
    });
    req.on('timeout', () => req.destroy(new Error('Страница не ответила вовремя.')));
    req.on('error', reject);
  });
}

function createLinkPreview({ now = () => Date.now(), fetchPage = get } = {}) {
  const cache = new Map();
  const perUser = new Map();
  async function preview(raw, userId = '') {
    const u = checkUrl(raw);
    if (!u) return { ok: false, message: 'Эту ссылку сервер не открывает.' };
    const key = u.toString();
    const hit = cache.get(key);
    if (hit && now() - hit.at < (hit.ok ? 24 : 1) * 3600e3) return hit.r;
    // 60 new pages a minute per person — a chat cannot turn the server into a crawler.
    const t = now(), list = (perUser.get(userId) || []).filter(x => t - x < 60e3);
    if (list.length >= 60) return { ok: false, message: 'Слишком много ссылок подряд — попробуйте позже.' };
    perUser.set(userId, [...list, t]);
    let r;
    try {
      const page = await fetchPage(u);
      const info = page.html ? parse(page.html) : { title: '', site: '', desc: '' };
      r = { ok: true, url: key, host: page.url.hostname.replace(/^www\./, ''), title: info.title, site: info.site, desc: info.desc };
    } catch (e) {
      r = { ok: false, url: key, host: u.hostname.replace(/^www\./, ''), message: e.message };
    }
    if (cache.size >= 500) cache.delete(cache.keys().next().value);
    cache.set(key, { at: now(), ok: r.ok, r });
    return r;
  }
  return { preview };
}

module.exports = { createLinkPreview, checkUrl, blocked, parse, safeLookup, get };
