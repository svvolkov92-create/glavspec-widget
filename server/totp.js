'use strict';
// 4.48: the second factor of the customer's login — one-time codes of an authenticator app (TOTP, RFC 6238:
// HMAC-SHA1, 30 s, 6 digits) and the QR code that sets the app up (ISO/IEC 18004, byte mode, level M, versions
// 1–20 — enough for an otpauth:// address with a Cyrillic name). No dependencies.
const crypto = require('node:crypto');

/* ---------- base32 (RFC 4648, no padding) ---------- */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(buf) {
  let bits = 0, value = 0, out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
function unbase32(s) {
  const clean = String(s || '').toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0, value = 0;
  const out = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error('not base32');
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

/* ---------- one-time codes ---------- */
const STEP = 30, DIGITS = 6;
const newSecret = () => base32(crypto.randomBytes(20));
function hotp(secret, counter) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', unbase32(secret)).update(msg).digest();
  const off = h[h.length - 1] & 15;
  const bin = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(bin % 10 ** DIGITS).padStart(DIGITS, '0');
}
const stepOf = (ms = Date.now()) => Math.floor(ms / 1000 / STEP);
// A code of this step or one step either side (the phone's clock may be off by up to 30 s). Returns the matched
// step — the caller keeps the last one used so that a code cannot be used twice — or -1.
function verify(secret, code, { now = Date.now(), after = -1 } = {}) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c) || !secret) return -1;
  const base = stepOf(now);
  for (const d of [0, -1, 1]) {
    const st = base + d;
    if (st <= after) continue;
    const want = hotp(secret, st);
    if (want.length === c.length && crypto.timingSafeEqual(Buffer.from(want), Buffer.from(c))) return st;
  }
  return -1;
}
const otpauthUri = (issuer, account, secret) =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP}`;
// The key as people type it into an app: groups of four.
const keyGroups = secret => String(secret).replace(/(.{4})/g, '$1 ').trim();

/* ---------- QR code (byte mode, error correction level M) ---------- */
const ECC_M = [null, [10, 1], [16, 1], [26, 1], [18, 2], [24, 2], [16, 4], [18, 4], [22, 4], [22, 5], [26, 5], // [ecc per block, blocks]
  [30, 5], [22, 8], [22, 9], [24, 9], [24, 10], [28, 10], [28, 11], [26, 13], [26, 14], [26, 16]];
const MAX_VERSION = ECC_M.length - 1;
const rawModules = v => { let r = (16 * v + 128) * v + 64; if (v >= 2) { const n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; if (v >= 7) r -= 36; } return r; };
const dataCodewords = v => Math.floor(rawModules(v) / 8) - ECC_M[v][0] * ECC_M[v][1];
// GF(256) with the polynomial x^8 + x^4 + x^3 + x^2 + 1.
function gfMul(x, y) { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; } return z; }
function rsDivisor(degree) {
  const r = new Array(degree).fill(0); r[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < r.length; j++) { r[j] = gfMul(r[j], root); if (j + 1 < r.length) r[j] ^= r[j + 1]; }
    root = gfMul(root, 2);
  }
  return r;
}
function rsRemainder(data, divisor) {
  const r = divisor.map(() => 0);
  for (const b of data) {
    const f = b ^ r.shift(); r.push(0);
    divisor.forEach((c, i) => { r[i] ^= gfMul(c, f); });
  }
  return r;
}
const bit = (x, i) => ((x >>> i) & 1) !== 0;
function formatBits(mask) { // level M = 0
  const data = (0 << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | rem) ^ 0x5412;
}
function versionBits(v) {
  let rem = v;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  return (v << 12) | rem;
}
function alignPositions(v, size) {
  if (v === 1) return [];
  const n = Math.floor(v / 7) + 2, step = Math.ceil((v * 4 + 4) / (n * 2 - 2)) * 2, out = [6];
  for (let pos = size - 7; out.length < n; pos -= step) out.splice(1, 0, pos);
  return out;
}
// The codewords of the text: mode, length, bytes, terminator, padding; then error correction, interleaved.
function codewords(bytes, v) {
  const bits = [];
  const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(4, 4); put(bytes.length, v < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  const cap = dataCodewords(v) * 8;
  put(0, Math.min(4, cap - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, x) => (a << 1) | x, 0));
  const [eccLen, blocks] = ECC_M[v], raw = Math.floor(rawModules(v) / 8);
  const short = blocks - (raw % blocks), shortLen = Math.floor(raw / blocks), div = rsDivisor(eccLen);
  const list = [];
  for (let i = 0, k = 0; i < blocks; i++) {
    const dat = data.slice(k, k + shortLen - eccLen + (i < short ? 0 : 1));
    k += dat.length;
    const ecc = rsRemainder(dat, div);
    if (i < short) dat.push(0);
    list.push(dat.concat(ecc));
  }
  const out = [];
  for (let i = 0; i < list[0].length; i++) list.forEach((b, j) => { if (i !== shortLen - eccLen || j >= short) out.push(b[i]); });
  return out;
}
const MASKS = [
  (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, x => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];
// The usual penalty of a symbol (lower is easier to read): runs, 2×2 blocks, finder-like patterns, balance.
function penalty(m) {
  const n = m.length;
  let score = 0;
  const lineScore = get => {
    for (let a = 0; a < n; a++) {
      let run = 1;
      for (let b = 1; b <= n; b++) {
        if (b < n && get(a, b) === get(a, b - 1)) run++;
        else { if (run >= 5) score += 3 + (run - 5); run = 1; }
      }
      for (let b = 0; b + 10 < n; b++) {
        const s = Array.from({ length: 11 }, (_, k) => get(a, b + k));
        const core = s[0] && !s[1] && s[2] && s[3] && s[4] && !s[5] && s[6];
        if ((core && !s[7] && !s[8] && !s[9] && !s[10]) || (!s[0] && !s[1] && !s[2] && !s[3] && s[4] && !s[5] && s[6] && s[7] && s[8] && !s[9] && s[10])) score += 40;
      }
    }
  };
  lineScore((y, x) => m[y][x]);
  lineScore((x, y) => m[y][x]);
  let dark = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (m[y][x]) dark++;
    if (y + 1 < n && x + 1 < n && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) score += 3;
  }
  score += Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n)) * 10;
  return score;
}
// The modules of the symbol (true = dark) for a text of up to 666 bytes.
function qrMatrix(text, { mask: only = -1 } = {}) {
  const bytes = [...Buffer.from(String(text), 'utf8')];
  let v = 1;
  while (v <= MAX_VERSION && dataCodewords(v) * 8 < 4 + (v < 10 ? 8 : 16) + bytes.length * 8) v++;
  if (v > MAX_VERSION) throw new Error('Слишком длинный текст для QR-кода.');
  const size = v * 4 + 17;
  const mod = Array.from({ length: size }, () => new Array(size).fill(false));
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (x, y, d) => { mod[y][x] = d; fn[y][x] = true; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const finder = (cx, cy) => { for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy)); if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4); } };
  finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
  const al = alignPositions(v, size), last = al.length - 1;
  al.forEach((ax, i) => al.forEach((ay, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  const drawFormat = mask => {
    const b = formatBits(mask);
    for (let i = 0; i <= 5; i++) set(8, i, bit(b, i));
    set(8, 7, bit(b, 6)); set(8, 8, bit(b, 7)); set(7, 8, bit(b, 8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(b, i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(b, i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(b, i));
    set(8, size - 8, true);
  };
  drawFormat(0); // reserves the format areas
  if (v >= 7) {
    const b = versionBits(v);
    for (let i = 0; i < 18; i++) { const a = size - 11 + (i % 3), c = Math.floor(i / 3); set(a, c, bit(b, i)); set(c, a, bit(b, i)); }
  }
  const data = codewords(bytes, v);
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
      const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - vert : vert;
      if (!fn[y][x] && i < data.length * 8) { mod[y][x] = bit(data[i >>> 3], 7 - (i & 7)); i++; }
    }
  }
  let best = null;
  for (let mask = 0; mask < 8; mask++) {
    if (only >= 0 && mask !== only) continue;
    const m = mod.map((row, y) => row.map((d, x) => (!fn[y][x] && MASKS[mask](x, y) ? !d : d)));
    const b = formatBits(mask), put = (x, y, d) => { m[y][x] = d; };
    for (let k = 0; k <= 5; k++) put(8, k, bit(b, k));
    put(8, 7, bit(b, 6)); put(8, 8, bit(b, 7)); put(7, 8, bit(b, 8));
    for (let k = 9; k < 15; k++) put(14 - k, 8, bit(b, k));
    for (let k = 0; k < 8; k++) put(size - 1 - k, 8, bit(b, k));
    for (let k = 8; k < 15; k++) put(8, size - 15 + k, bit(b, k));
    put(8, size - 8, true);
    const p = penalty(m);
    if (!best || p < best.p) best = { m, p, mask };
  }
  return best.m;
}
// The symbol as SVG (dark modules as one path) with a 4-module quiet zone.
function qrSvg(text, { px = 6, label = 'QR-код' } = {}) {
  const m = qrMatrix(text), n = m.length, q = 4, size = (n + q * 2) * px;
  let d = '';
  m.forEach((row, y) => row.forEach((dark, x) => { if (dark) d += `M${x + q} ${y + q}h1v1h-1z`; }));
  return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${label.replace(/[<>&"]/g, '')}" width="${size}" height="${size}" viewBox="0 0 ${n + q * 2} ${n + q * 2}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path fill="#000" d="${d}"/></svg>`;
}

module.exports = { base32, unbase32, newSecret, hotp, verify, stepOf, otpauthUri, keyGroups, qrMatrix, qrSvg, _test: { rsDivisor, rsRemainder, formatBits, versionBits, codewords, dataCodewords } };
