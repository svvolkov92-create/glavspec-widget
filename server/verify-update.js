#!/usr/bin/env node
'use strict';
// 4.42: run by the root updater (server/pult-update.sh) before it installs a new server.
//   node verify-update.js <updates dir> <work dir (root only)> <current version>
// Copies updates/server/next.json and its file into the work dir first — the `pult` user, who wrote them, can no
// longer change what is checked — then checks the size, the SHA-256 and the Ed25519 signature (server/update-key.js,
// a root-owned copy in /opt/pult-server). Prints the version and exits 0 only when everything agrees.
const fs = require('node:fs');
const path = require('node:path');
const { verify, sha256 } = require('./update-key.js');

const VER = /^\d{1,3}\.\d{1,3}\.\d{1,4}$/;
const newer = (a, b) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
};

// 4.45: the files of the service are read as plain files only: a link put there by `pult` (to /etc/shadow, say) is
// refused — not followed, and its text never shows in a message.
function readPlain(file) {
  let fd;
  try { fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0)); }
  catch (e) { throw new Error(e.code === 'ELOOP' ? `${path.basename(file)} — ссылка, а не файл` : `нет файла ${path.basename(file)}`); }
  try {
    if (!fs.fstatSync(fd).isFile()) throw new Error(`${path.basename(file)} — не обычный файл`);
    return fs.readFileSync(fd);
  } finally { fs.closeSync(fd); }
}

function main([updates, work, current], keyB64 = undefined) { // keyB64: tests only (the CLI always takes the built-in key)
  let next;
  try { next = JSON.parse(readPlain(path.join(updates, 'server', 'next.json')).toString('utf8')); }
  catch (e) { throw new Error(/ссылка|не обычный|нет файла/.test(e.message) ? e.message : 'описание новой версии испорчено'); }
  if (!VER.test(String(next.version)) || !/^install-pult-server-\d{1,3}\.\d{1,3}\.\d{1,4}\.sh$/.test(String(next.file))) throw new Error('описание новой версии испорчено');
  if (VER.test(String(current)) && !newer(next.version, current)) throw new Error(`версия ${next.version} не новее установленной ${current}`);
  fs.mkdirSync(work, { recursive: true, mode: 0o700 });
  const pkg = path.join(work, 'pkg.sh');
  fs.writeFileSync(pkg, readPlain(path.join(updates, 'server', next.file)), { mode: 0o600 });
  const bytes = fs.readFileSync(pkg);
  if (bytes.length !== next.size || sha256(bytes) !== next.sha256) throw new Error('файл не совпал с описанием (повреждён)');
  if (!verify(bytes, next.sig, keyB64)) throw new Error('подпись не сходится — файл не наш, не ставлю');
  fs.chmodSync(pkg, 0o700);
  return next.version;
}

if (require.main === module) {
  try { process.stdout.write(main(process.argv.slice(2))); }
  catch (e) { process.stderr.write(`Проверка обновления: ${e.message}\n`); process.exit(1); }
}
module.exports = { main };
