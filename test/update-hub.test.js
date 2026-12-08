'use strict';
// 4.42: automatic updates — the signed release (tools/sign-release.js) taken by the server from a stand-in GitHub.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { signRelease } = require('../tools/sign-release.js');
const createUpdateHub = require('../server/update-hub.js');
const { verify } = require('../server/update-key.js');
const { notesFor } = require('../tools/release-notes.js');

const pair = () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return { pem: privateKey.export({ type: 'pkcs8', format: 'pem' }), pub: publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64') };
};

// Builds a release folder: a fake installer («MZ» + noise) and a fake server installer, signed by `key`.
function makeRelease(root, key, pultVersion, serverVersion) {
  const src = fs.mkdtempSync(path.join(root, 'src-'));
  const exe = path.join(src, 'setup.exe'), sh = path.join(src, 'server.sh');
  fs.writeFileSync(exe, Buffer.concat([Buffer.from('MZ'), crypto.randomBytes(4000)]));
  fs.writeFileSync(sh, `#!/bin/bash\necho ${serverVersion}\n`);
  const out = fs.mkdtempSync(path.join(root, 'rel-'));
  signRelease({ key: key.pem, keyPub: key.pub, pult: exe, pultVersion, server: sh, serverVersion, out });
  return out;
}

// A stand-in GitHub: /releases/latest, assets by id with a redirect to «objects» (which must not get our token).
function fakeGithub() {
  const gh = { release: null, calls: [], tokenSeenByObjects: false, repoOk: true, tamper: null };
  gh.publish = (dir, tag) => {
    const names = fs.readdirSync(dir);
    gh.release = { tag_name: tag, body: `Что нового в ${tag}`, published_at: '2026-12-04T00:00:00Z', assets: names.map((n, i) => ({ id: i + 1, name: n, size: fs.statSync(path.join(dir, n)).size, url: `https://api.github.com/repos/o/r/releases/assets/${i + 1}`, file: path.join(dir, n) })) };
  };
  gh.fetch = async (url, opts = {}) => {
    gh.calls.push(url);
    const h = opts.headers || {};
    const u = new URL(url);
    const res = (status, body, headers = {}) => new Response(body, { status, headers });
    if (u.host === 'objects.example') {
      if (h.Authorization) gh.tokenSeenByObjects = true;
      const a = gh.release.assets.find(x => x.name === decodeURIComponent(u.pathname.slice(1)));
      let bytes = fs.readFileSync(a.file);
      if (gh.tamper === a.name) { bytes = Buffer.from(bytes); bytes[bytes.length - 1] ^= 1; }
      return res(200, bytes);
    }
    if (!/^Bearer /.test(h.Authorization || '')) return res(401, '{}');
    if (u.pathname === '/repos/o/r') return gh.repoOk ? res(200, '{}') : res(404, '{}');
    if (u.pathname === '/repos/o/r/releases/latest') return gh.release ? res(200, JSON.stringify(gh.release)) : res(404, '{}');
    const m = /^\/repos\/o\/r\/releases\/assets\/(\d+)$/.exec(u.pathname);
    if (m) {
      const a = gh.release.assets.find(x => x.id === Number(m[1]));
      assert.strictEqual(h.Accept, 'application/octet-stream');
      assert.strictEqual(opts.redirect, 'manual');
      return res(302, null, { Location: `https://objects.example/${encodeURIComponent(a.name)}` });
    }
    return res(404, '{}');
  };
  return gh;
}

test('a signed release: the server takes it, the GIP first, then everyone; rollback', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-'));
  const key = pair(), gh = fakeGithub();
  let changes = 0;
  const hub = createUpdateHub({ dataDir: path.join(root, 'data'), serverVersion: '1.14.2', repo: 'o/r', fetchImpl: gh.fetch, keyB64: key.pub, onChange: () => changes++ });

  // No token — GitHub is not asked at all.
  await hub.check();
  assert.strictEqual(gh.calls.length, 0);
  assert.strictEqual((await hub.setToken('short')).ok, false);
  gh.repoOk = false;
  assert.match((await hub.setToken('github_pat_' + 'x'.repeat(30))).message, /доступ к репозиторию/);
  gh.repoOk = true;
  assert.strictEqual((await hub.setToken('github_pat_' + 'x'.repeat(30))).ok, true);
  await hub.check(); // the check the token started (no release yet)

  gh.publish(makeRelease(root, key, '4.42.0', '1.15.0'), 'v4.42.0');
  let st = await hub.check();
  assert.strictEqual(st.lastError, '', st.lastError);
  assert.strictEqual(st.next.version, '4.42.0', 'the GIP sees it first');
  assert.strictEqual(st.released, null, 'not yet for everyone');
  assert.ok(st.next.sig && st.next.sha256);
  assert.strictEqual(st.server.next.version, '1.15.0');
  assert.strictEqual(st.latest.tag, 'v4.42.0');
  assert.strictEqual(gh.tokenSeenByObjects, false, 'the file storage never gets the token');
  assert.ok(changes >= 1);
  const f = hub.file('next');
  assert.ok(verify(fs.readFileSync(f.path), st.next.sig, key.pub), 'the file on the server is the signed one');

  // «Выпустить для всех»
  assert.strictEqual(hub.releaseNext().version, '4.42.0');
  st = hub.status();
  assert.strictEqual(st.released.version, '4.42.0');
  assert.strictEqual(st.next, null);

  // Nothing new — nothing downloaded again.
  const before = gh.calls.length;
  await hub.check();
  assert.ok(!gh.calls.slice(before).some(u => /x64-setup|install-pult-server/.test(decodeURIComponent(u))), 'only the description is read');

  // 4.43, released; then «Откатить» → 4.42 for everyone, 4.43 back to «ждёт выпуска».
  gh.publish(makeRelease(root, key, '4.43.0', '1.15.0'), 'v4.43.0');
  await hub.check();
  hub.releaseNext();
  assert.strictEqual(hub.status().prev.version, '4.42.0');
  assert.strictEqual(hub.rollback().version, '4.42.0');
  st = hub.status();
  assert.strictEqual(st.released.version, '4.42.0');
  assert.strictEqual(st.next.version, '4.43.0');
  assert.strictEqual(hub.rollback().ok, false, 'one step back only');

  // «Обновить сервер сейчас» — a request file for the root updater.
  assert.strictEqual(hub.serverNow('u1').version, '1.15.0');
  assert.strictEqual(hub.status().server.request.version, '1.15.0');

  // The automatic release puts a new version straight for everyone.
  hub.setAuto({ release: true });
  gh.publish(makeRelease(root, key, '4.44.0', '1.15.0'), 'v4.44.0');
  await hub.check();
  st = hub.status();
  assert.strictEqual(st.released.version, '4.44.0');
  assert.strictEqual(st.next, null);
  // Only the referred files stay in updates/.
  const exes = fs.readdirSync(path.join(root, 'data', 'updates')).filter(n => n.endsWith('.exe')).sort();
  assert.deepStrictEqual(exes, ['pult-4.43.0.exe', 'pult-4.44.0.exe']);
  // The token stays out of the base: only in update.json, readable by the owner only.
  const mode = fs.statSync(path.join(root, 'data', 'update.json')).mode & 0o777;
  if (process.platform !== 'win32') assert.strictEqual(mode, 0o600);
});

test('a changed or foreign release is never handed on', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-'));
  const key = pair(), other = pair(), gh = fakeGithub();
  const hub = createUpdateHub({ dataDir: path.join(root, 'data'), serverVersion: '1.14.2', repo: 'o/r', fetchImpl: gh.fetch, keyB64: key.pub });
  await hub.setToken('ghp_' + 'y'.repeat(36)); await hub.check();

  // A file changed after signing: the size/SHA still agree with nothing → refused.
  gh.publish(makeRelease(root, key, '4.42.0', '1.15.0'), 'v4.42.0');
  gh.tamper = 'Pult.TANDEM_4.42.0_x64-setup.exe';
  let st = await hub.check();
  assert.match(st.lastError, /не совпал|подпись/);
  assert.strictEqual(st.next, null);
  gh.tamper = null;

  // A release signed by another key (the manifest's signature does not agree) → refused.
  gh.publish(makeRelease(root, other, '4.45.0', '1.16.0'), 'v4.45.0');
  st = await hub.check();
  assert.match(st.lastError, /Подпись описания выпуска/);
  assert.strictEqual(st.next, null);
  assert.strictEqual(st.server.next, null);

  // A server not newer than this one is not taken.
  const hub2 = createUpdateHub({ dataDir: path.join(root, 'data2'), serverVersion: '1.15.0', repo: 'o/r', fetchImpl: gh.fetch, keyB64: key.pub });
  await hub2.setToken('ghp_' + 'y'.repeat(36)); await hub2.check();
  gh.publish(makeRelease(root, key, '4.42.0', '1.15.0'), 'v4.42.0');
  st = await hub2.check();
  assert.strictEqual(st.server.next, null);
  assert.strictEqual(st.next.version, '4.42.0');
  assert.strictEqual(hub2.serverNow('u').ok, false);
});

test('the manual installer of the GIP is released at once; the one before kept', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-'));
  const hub = createUpdateHub({ dataDir: root, serverVersion: '1.15.0', repo: 'o/r', fetchImpl: async () => { throw new Error('no network'); } });
  const dir = path.join(root, 'updates');
  fs.mkdirSync(dir, { recursive: true });
  for (const v of ['4.40.0', '4.41.0']) {
    fs.writeFileSync(path.join(dir, `pult-${v}.exe`), 'MZ' + v);
    hub.putManual({ version: v, file: `pult-${v}.exe`, size: 8, sha256: 'x', at: 'now', by: 'u' });
  }
  assert.strictEqual(hub.released().version, '4.41.0');
  assert.strictEqual(hub.released().sig, '', 'no signature — the Пульт asks before installing');
  assert.strictEqual(hub.status().prev.version, '4.40.0');
});

test('sign-release refuses a key from another pair; release notes come from the README', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-'));
  const a = pair(), b = pair();
  const exe = path.join(root, 's.exe'); fs.writeFileSync(exe, 'MZ1234');
  assert.throws(() => signRelease({ key: a.pem, keyPub: b.pub, pult: exe, pultVersion: '4.42.0', out: path.join(root, 'o') }), /другой пары/);
  const readme = 'x\nЧТО НОВОГО В 4.42 — АВТООБНОВЛЕНИЕ\n- пункт\n\nЧТО НОВОГО В 4.41 — …\n- старое\n';
  assert.strictEqual(notesFor(readme, '4.42.0'), 'ЧТО НОВОГО В 4.42 — АВТООБНОВЛЕНИЕ\n- пункт');
  assert.strictEqual(createUpdateHub.cmpVersion('4.10.0', '4.9.9'), 1);
});

test('the root updater checks the new server again by itself (verify-update.js)', async () => {
  const { main } = require('../server/verify-update.js');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-'));
  const key = pair(), gh = fakeGithub();
  const data = path.join(root, 'data');
  const hub = createUpdateHub({ dataDir: data, serverVersion: '1.14.2', repo: 'o/r', fetchImpl: gh.fetch, keyB64: key.pub });
  await hub.setToken('ghp_' + 'z'.repeat(36)); await hub.check();
  gh.publish(makeRelease(root, key, '4.42.0', '1.15.0'), 'v4.42.0');
  await hub.check();
  const work = path.join(root, 'work');
  assert.strictEqual(main([path.join(data, 'updates'), work, '1.14.2'], key.pub), '1.15.0');
  assert.ok(fs.existsSync(path.join(work, 'pkg.sh')));
  assert.throws(() => main([path.join(data, 'updates'), work, '1.15.0'], key.pub), /не новее/);
  assert.throws(() => main([path.join(data, 'updates'), work, '1.14.2']), /подпись/, 'the built-in key does not accept a test release');
  // The file changed by the `pult` user after the server checked it — refused.
  const next = JSON.parse(fs.readFileSync(path.join(data, 'updates', 'server', 'next.json'), 'utf8'));
  fs.appendFileSync(path.join(data, 'updates', 'server', next.file), '\nrm -rf /\n');
  assert.throws(() => main([path.join(data, 'updates'), work, '1.14.2'], key.pub), /не совпал/);
  // A path in the description — refused before anything is read.
  fs.writeFileSync(path.join(data, 'updates', 'server', 'next.json'), JSON.stringify({ ...next, file: '../../../etc/shadow' }));
  assert.throws(() => main([path.join(data, 'updates'), work, '1.14.2'], key.pub), /испорчено/);
  // 4.45: links put by the service instead of the files — not followed, and the text of the target never shows.
  // (The root updater runs on the Linux server only; Windows has no O_NOFOLLOW.)
  if (process.platform === 'win32') return;
  const secret = path.join(root, 'root-only.txt');
  fs.writeFileSync(secret, 'root:$6$SECRETHASH:19000:0:99999:7:::\n');
  const nj = path.join(data, 'updates', 'server', 'next.json');
  fs.rmSync(nj); fs.symlinkSync(secret, nj);
  assert.throws(() => main([path.join(data, 'updates'), work, '1.14.2'], key.pub), e => /ссылка/.test(e.message) && !/SECRET/.test(e.message));
  fs.rmSync(nj); fs.writeFileSync(nj, 'root:$6$SECRETHASH');
  assert.throws(() => main([path.join(data, 'updates'), work, '1.14.2'], key.pub), e => /испорчено/.test(e.message) && !/SECRET/.test(e.message), 'a broken description is not echoed');
  fs.writeFileSync(nj, JSON.stringify(next));
  const pkgFile = path.join(data, 'updates', 'server', next.file);
  fs.rmSync(pkgFile); fs.symlinkSync(secret, pkgFile);
  assert.throws(() => main([path.join(data, 'updates'), work, '1.14.2'], key.pub), /ссылка/);
});

// 4.53: the secret pasted with spaces instead of line breaks (as the first real run had it) still signs.
test('sign-release: the private key is read however it was pasted', () => {
  const c = require('node:crypto');
  const { privateKeyOf } = require('../tools/sign-release.js');
  const { privateKey } = c.generateKeyPairSync('ed25519');
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const pub = k => c.createPublicKey(k).export({ type: 'spki', format: 'der' }).toString('hex');
  for (const v of [pem, pem.replace(/\n/g, ' '), pem.replace(/\n/g, '\r\n'), `"${pem}"`, pem.split('\n').slice(1, -2).join('')]) assert.equal(pub(privateKeyOf(v)), pub(privateKey));
  assert.throws(() => privateKeyOf('github_pat_xxx'), /не читается/);
});
