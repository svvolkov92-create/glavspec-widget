'use strict';
// 4.45: where the server may go when the address comes from a person (a link in a chat, a customer's push
// subscription). The server stands in the office network: a person must never make it open an inner address —
// the router, a printer, the server itself. Used by link-preview.js and web-push.js.
//   checkUrl(raw, { schemes, ports }) — the address itself (scheme, port, no login in it, no inner host)
//   safeLookup — the `lookup` of a request: every address the name resolves to is checked at the moment of connecting
const dns = require('node:dns');
const net = require('node:net');

// An IPv6 address as 16 bytes (null if not one). Takes every way of writing it: «::ffff:192.168.1.1»,
// «::ffff:c0a8:101», «0:0:0:0:0:ffff:c0a8:101», «::127.0.0.1», a zone (fe80::1%eth0).
function v6bytes(ip) {
  let s = String(ip).toLowerCase().replace(/%.*$/, '');
  if (!net.isIPv6(s)) return null;
  const tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (tail) {
    const [a, b, c, d] = tail[1].split('.').map(Number);
    s = s.slice(0, -tail[1].length) + ((a << 8) | b).toString(16) + ':' + ((c << 8) | d).toString(16);
  }
  const [head, rest] = s.split('::');
  const h = head ? head.split(':') : [], r = rest !== undefined && rest !== '' ? rest.split(':') : [];
  const groups = rest === undefined ? h : [...h, ...Array(8 - h.length - r.length).fill('0'), ...r];
  if (groups.length !== 8) return null;
  const out = [];
  for (const g of groups) { const n = parseInt(g, 16); out.push(n >> 8, n & 255); }
  return out;
}

function blocked4(ip) {
  const [a, b] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
}

// Addresses a person's link may not lead to: private, loopback, link-local, carrier-grade NAT, multicast, reserved;
// IPv6 — also every form that carries an IPv4 inside (mapped, compatible, NAT64, 6to4, Teredo).
function blocked(ip) {
  if (net.isIPv4(ip)) return blocked4(ip);
  const b = v6bytes(ip);
  if (!b) return true;
  const zero = n => b.slice(0, n).every(x => x === 0);
  const v4 = (i = 12) => b.slice(i, i + 4).join('.');
  if (zero(10) && b[10] === 0xff && b[11] === 0xff) return blocked4(v4()); // ::ffff:a.b.c.d
  if (zero(12)) return true;                                                 // ::, ::1, ::a.b.c.d (compatible)
  if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b) return true; // 64:ff9b::/96 NAT64
  if (b[0] === 0x20 && b[1] === 0x02) return true;                          // 2002::/16 6to4
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x00 && b[3] === 0x00) return true; // 2001::/32 Teredo
  if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x0d && b[3] === 0xb8) return true; // 2001:db8::/32 documentation
  if ((b[0] & 0xfe) === 0xfc) return true;                                  // fc00::/7 unique local
  if (b[0] === 0xfe && (b[1] & 0xc0) === 0x80) return true;                 // fe80::/10 link-local
  if (b[0] === 0xfe && (b[1] & 0xc0) === 0xc0) return true;                 // fec0::/10 site-local (old)
  if (b[0] === 0xff) return true;                                           // multicast
  return false;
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

function checkUrl(raw, { schemes = ['http:', 'https:'], ports = ['80', '443'] } = {}) {
  let u;
  try { u = new URL(String(raw)); } catch { return null; }
  if (!schemes.includes(u.protocol) || u.username || u.password) return null;
  if (u.port && !ports.includes(u.port)) return null;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && blocked(host)) return null;
  if (/^(localhost|.*\.localhost|.*\.local|.*\.internal|.*\.lan|.*\.home|.*\.corp|.*\.intranet)$/i.test(host)) return null;
  return u;
}

module.exports = { blocked, safeLookup, checkUrl, v6bytes };
