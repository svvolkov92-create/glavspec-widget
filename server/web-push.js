'use strict';
// 4.32: Web Push without dependencies — notifications on the customer's phone or computer from the cabinet.
// Encryption of the message: RFC 8291 (aes128gcm, RFC 8188); the server's signature: VAPID, RFC 8292 (ES256 JWT).
// The keys of the server are made once and kept with the cabinet's data.
const crypto = require('node:crypto');
const https = require('node:https');
const { checkUrl, safeLookup } = require('./net-guard.js');

// 4.45: the address of a subscription is written by the customer's browser — that is, by anyone with a login. It is
// taken only as https on port 443 to an outside host; the message goes there with the address checked at
// connecting (no inner addresses of the office) and without following redirects.
const validEndpoint = endpoint => !!checkUrl(endpoint, { schemes: ['https:'], ports: ['443'] }) && String(endpoint).length <= 1000;
function safePost(url, { headers, body }) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, { method: 'POST', headers: { ...headers, 'Content-Length': body.length }, lookup: safeLookup, timeout: 15_000 }, res => {
      res.resume();
      resolve({ status: res.statusCode });
    });
    req.on('timeout', () => req.destroy(new Error('сервис уведомлений не ответил')));
    req.on('error', reject);
    req.end(body);
  });
}

const b64u = buf => Buffer.from(buf).toString('base64url');
const fromB64u = s => Buffer.from(String(s || ''), 'base64url');

// A new VAPID key pair: { publicKey: base64url of the raw point (65 bytes), privateJwk }.
function makeVapidKeys() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = publicKey.export({ format: 'jwk' });
  return { publicKey: b64u(Buffer.concat([Buffer.from([4]), fromB64u(jwk.x), fromB64u(jwk.y)])), privateJwk: privateKey.export({ format: 'jwk' }) };
}

/**
 * The body of a push message for one subscription (RFC 8291). `salt` and `asKeys` only for tests.
 * @param {Buffer|string} payload
 * @param {{ keys: { p256dh: string, auth: string } }} sub
 */
function encrypt(payload, sub, { salt = crypto.randomBytes(16), asKeys = null } = {}) {
  const uaPublic = fromB64u(sub.keys.p256dh), authSecret = fromB64u(sub.keys.auth);
  if (uaPublic.length !== 65 || authSecret.length < 16) throw new Error('bad subscription keys');
  const as = asKeys || crypto.createECDH('prime256v1');
  if (!asKeys) as.generateKeys();
  const asPublic = as.getPublicKey();
  const ecdhSecret = as.computeSecret(uaPublic);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic]);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', ecdhSecret, authSecret, keyInfo, 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, body]);
}

// The VAPID header for a push service (the origin of the endpoint), valid 12 hours.
function vapidAuth(endpoint, vapid, subject) {
  const aud = new URL(endpoint).origin;
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject }));
  const key = crypto.createPrivateKey({ key: vapid.privateJwk, format: 'jwk' });
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${claims}`), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${claims}.${b64u(sig)}, k=${vapid.publicKey}`;
}

/**
 * Sends one message. Resolves { ok, gone } — gone: the subscription is dead (404/410), forget it.
 * @param {{ endpoint: string, keys: { p256dh: string, auth: string } }} sub
 * @param {object} message { title, body, url }
 */
async function send(sub, message, { vapid, subject = 'mailto:noreply@example.ru', fetchImpl = safePost, ttl = 24 * 3600 } = {}) {
  if (!validEndpoint(sub?.endpoint)) return { ok: false, gone: true };
  try {
    const r = await fetchImpl(sub.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', 'Content-Encoding': 'aes128gcm', TTL: String(ttl), Urgency: 'normal', Authorization: vapidAuth(sub.endpoint, vapid, subject) },
      body: encrypt(JSON.stringify(message), sub),
      signal: AbortSignal.timeout(15_000),
    });
    return { ok: r.status >= 200 && r.status < 300, gone: r.status === 404 || r.status === 410, status: r.status };
  } catch (e) { return { ok: false, gone: false, error: e.message }; }
}

module.exports = { makeVapidKeys, encrypt, vapidAuth, send, validEndpoint };
