'use strict';
// 4.42: the key that signs the releases of Пульт and its server (Ed25519).
// The private half lives only in the GitHub secret PULT_UPDATE_KEY (tools/sign-release.js signs with it in the
// «release» job); this public half checks a release here (server/update-hub.js), in the root updater
// (server/verify-update.js) and in the Пульт for Windows (src-tauri/src/update.rs — the same 32 bytes).
// Changing the key: a new pair, the secret, this line and UPDATE_PUBLIC_KEY in update.rs — in one version.
const crypto = require('node:crypto');

// 4.53: a new pair — the private half of the 4.42 pair was never put into the secret and is lost (no release was signed with it).
const PUBLIC_KEY = 'rVp0nYuRZC0RaRmXafr09f3H5LABXn0JMejRe4Wg2kg=';
const SPKI_ED25519 = Buffer.from('302a300506032b6570032100', 'hex');

function publicKeyOf(b64 = PUBLIC_KEY) {
  const raw = Buffer.from(String(b64), 'base64');
  if (raw.length !== 32) throw new Error('Неверный открытый ключ подписи.');
  return crypto.createPublicKey({ key: Buffer.concat([SPKI_ED25519, raw]), format: 'der', type: 'spki' });
}

// true when sigB64 is the signature of bytes by the key (base64 of the 32 raw bytes).
function verify(bytes, sigB64, keyB64 = PUBLIC_KEY) {
  try {
    const sig = Buffer.from(String(sigB64 || ''), 'base64');
    if (sig.length !== 64) return false;
    return crypto.verify(null, Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes), publicKeyOf(keyB64), sig);
  } catch { return false; }
}

const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

module.exports = { PUBLIC_KEY, verify, sha256, publicKeyOf };
