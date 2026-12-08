#!/usr/bin/env node
'use strict';
// 4.42: signs a release of Пульт (the Windows installer) and of its server (install-pult-server.sh).
//   PULT_UPDATE_KEY="<PEM of the Ed25519 private key>" node tools/sign-release.js \
//     --pult <setup.exe> --pult-version 4.42.0 --server <install-pult-server.sh> --server-version 1.15.0 --out <dir>
// Writes <dir>/manifest.json (versions, sizes, SHA-256 and the signature of every file) and manifest.json.sig.
// The files themselves are copied to <dir> under ASCII names (GitHub renames non-ASCII asset names).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { sha256, verify, PUBLIC_KEY } = require('../server/update-key.js');

function args(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i += 2) o[argv[i].replace(/^--/, '')] = argv[i + 1];
  return o;
}

// 4.53: the secret as people paste it — line breaks turned into spaces, Windows line ends, quotes around it, the
// body without the BEGIN/END lines — is rebuilt into a proper PEM. What it says is never printed.
function privateKeyOf(text) {
  const t = String(text || '').trim().replace(/^["']|["']$/g, '');
  const body = (t.match(/-----BEGIN PRIVATE KEY-----([\s\S]*?)-----END PRIVATE KEY-----/)?.[1] ?? t).replace(/[^A-Za-z0-9+/=]/g, '');
  if (!body) throw new Error('Секрет PULT_UPDATE_KEY пустой или не похож на ключ.');
  const pem = `-----BEGIN PRIVATE KEY-----\n${body.match(/.{1,64}/g).join('\n')}\n-----END PRIVATE KEY-----\n`;
  try { return crypto.createPrivateKey(pem); } catch { throw new Error('Секрет PULT_UPDATE_KEY не читается как закрытый ключ Ed25519 — вставьте содержимое файла PULT_UPDATE_KEY.txt целиком.'); }
}

function signRelease({ key, keyPub = PUBLIC_KEY, pult, pultVersion, server, serverVersion, out, created = new Date().toISOString() }) {
  if (!key) throw new Error('Нет закрытого ключа (PULT_UPDATE_KEY).');
  const priv = privateKeyOf(key);
  const okVer = v => /^\d{1,3}\.\d{1,3}\.\d{1,4}$/.test(String(v || ''));
  fs.mkdirSync(out, { recursive: true });
  const manifest = { format: 1, created };
  const add = (kind, src, version, name) => {
    if (!src) return;
    if (!okVer(version)) throw new Error(`Неверная версия ${kind}: ${version}`);
    const bytes = fs.readFileSync(src);
    const sig = crypto.sign(null, bytes, priv).toString('base64');
    if (!verify(bytes, sig, keyPub)) throw new Error('Подпись не сходится с открытым ключом в server/update-key.js — секрет PULT_UPDATE_KEY от другой пары.');
    fs.copyFileSync(src, path.join(out, name));
    manifest[kind] = { version, file: name, size: bytes.length, sha256: sha256(bytes), sig };
  };
  add('pult', pult, pultVersion, `Pult.TANDEM_${pultVersion}_x64-setup.exe`);
  add('server', server, serverVersion, `install-pult-server-${serverVersion}.sh`);
  if (!manifest.pult && !manifest.server) throw new Error('Нечего подписывать.');
  const text = JSON.stringify(manifest, null, 1);
  fs.writeFileSync(path.join(out, 'manifest.json'), text);
  fs.writeFileSync(path.join(out, 'manifest.json.sig'), crypto.sign(null, Buffer.from(text), priv).toString('base64'));
  return manifest;
}

if (require.main === module) {
  const a = args(process.argv.slice(2));
  try {
    const m = signRelease({ key: process.env.PULT_UPDATE_KEY, pult: a.pult, pultVersion: a['pult-version'], server: a.server, serverVersion: a['server-version'], out: a.out || 'dist/release' });
    console.log(`Подписано: Пульт ${m.pult?.version || '—'}, сервер ${m.server?.version || '—'} → ${a.out || 'dist/release'}`);
  } catch (e) { console.error(e.message); process.exit(1); }
}

module.exports = { privateKeyOf, signRelease };
