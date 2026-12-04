'use strict';
// 4.42: automatic updates. The Сервер Пульта takes the signed releases from GitHub by itself (outgoing requests
// only — like the AI node) and hands them on:
//   • the new Пульт for Windows — first to the GIP («pult-next»), to everyone after «Выпустить для всех»
//     (or at once, when «выпускать сразу» is on); the previous one is kept for «Откатить»;
//   • the new server — put aside for the root updater (server/pult-update.sh), which installs it at night or when
//     the GIP asks, after a copy of the base, and goes back to the old one when the new one does not start.
// Every file is checked by the Ed25519 signature of the release (server/update-key.js) — a file that came from
// anywhere else (a broken download, a changed release) is never handed on.
//
//   <data>/update.json                 { token, repo, autoRelease, autoServer, lastCheck, lastError, latest } (0600)
//   <data>/updates/pult.json           the Пульт for everyone (also written by the GIP's manual «Положить на сервер»)
//   <data>/updates/pult-next.json      the Пульт the GIP sees first
//   <data>/updates/pult-prev.json      the one before — for «Откатить»
//   <data>/updates/server/next.json    the server waiting for the root updater (+ the file)
//   <data>/updates/server-request.json the GIP's «Обновить сервер сейчас» — the root updater watches it
//   <data>/updates/server-status.json  what the root updater did last time (it writes it)
const fs = require('node:fs');
const path = require('node:path');
const { verify, sha256, PUBLIC_KEY } = require('./update-key.js');

const DEFAULT_REPO = 'svvolkov92-create/glavspec-widget';
const VER = /^\d{1,3}\.\d{1,3}\.\d{1,4}$/;
const MAX_FILE = 300 * 1024 * 1024;

function cmpVersion(a, b) {
  const x = String(a || '0').split('.').map(Number), y = String(b || '0').split('.').map(Number);
  for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
}

module.exports = function createUpdateHub({ dataDir, serverVersion, repo, fetchImpl = (...a) => globalThis.fetch(...a), keyB64 = PUBLIC_KEY, now = () => Date.now(), onChange = () => {} }) {
  const confFile = path.join(dataDir, 'update.json');
  const dir = path.join(dataDir, 'updates');
  const srvDir = path.join(dir, 'server');
  const at = f => path.join(dir, f);

  const readJson = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
  const writeJson = (f, v, mode) => {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + '.tmp', JSON.stringify(v, null, 1));
    fs.renameSync(f + '.tmp', f);
    if (mode) try { fs.chmodSync(f, mode); } catch { /* Windows */ }
  };
  const writeFile = (f, bytes) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', bytes); fs.renameSync(f + '.tmp', f); };

  let conf = { token: '', repo: repo || DEFAULT_REPO, autoRelease: false, autoServer: false, lastCheck: '', lastError: '', latest: null, ...readJson(confFile, {}) };
  if (repo) conf.repo = repo;
  const saveConf = () => writeJson(confFile, conf, 0o600);

  // An entry of pult*.json, only when its file is there.
  const pultInfo = name => {
    const i = readJson(at(name));
    return i && VER.test(i.version) && fs.existsSync(at(i.file)) ? i : null;
  };
  const pub = i => (i ? { version: i.version, size: i.size, sha256: i.sha256, sig: i.sig || '', at: i.at, notes: i.notes || '', source: i.source || 'manual' } : null);
  const released = () => pub(pultInfo('pult.json'));
  const next = () => {
    const n = pultInfo('pult-next.json'), r = pultInfo('pult.json');
    return n && (!r || cmpVersion(n.version, r.version) > 0) ? pub(n) : null;
  };
  const prev = () => pub(pultInfo('pult-prev.json'));
  const serverNext = () => {
    const i = readJson(path.join(srvDir, 'next.json'));
    return i && VER.test(i.version) && cmpVersion(i.version, serverVersion) > 0 && fs.existsSync(path.join(srvDir, i.file)) ? i : null;
  };

  // Only the files still referred to stay: the released, the next and the previous Пульт.
  function tidy() {
    const keep = new Set(['pult.json', 'pult-next.json', 'pult-prev.json'].map(n => readJson(at(n))?.file).filter(Boolean));
    try { for (const f of fs.readdirSync(dir)) if (/^pult-.*\.exe$/.test(f) && !keep.has(f)) fs.rmSync(at(f), { force: true }); } catch { /* no folder yet */ }
  }

  /* ---------- GitHub ---------- */
  const gh = (url, extra = {}) => fetchImpl(url, {
    redirect: 'manual',
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'pult-server', 'X-GitHub-Api-Version': '2022-11-28', ...(conf.token ? { Authorization: `Bearer ${conf.token}` } : {}), ...extra },
    signal: AbortSignal.timeout(extra.Accept === 'application/octet-stream' ? 600_000 : 30_000),
  });
  const ghError = (r, what) => {
    if (r.status === 401) return 'GitHub не принял токен (неверный или истёк). Введите новый.';
    if (r.status === 403 || r.status === 429) return 'GitHub временно ограничил запросы — попробую позже.';
    if (r.status === 404) return `На GitHub не найдено: ${what}. Проверьте, что у токена есть доступ к репозиторию ${conf.repo} (Contents: read).`;
    return `GitHub ответил ${r.status} (${what}).`;
  };
  // An asset: GitHub answers with a redirect to its file storage — followed without our token.
  async function asset(a) {
    if (!a) throw new Error('В выпуске нет нужного файла.');
    if (a.size > MAX_FILE) throw new Error(`Файл ${a.name} больше 300 МБ.`);
    let r = await gh(a.url, { Accept: 'application/octet-stream' });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) r = await fetchImpl(r.headers.get('location'), { signal: AbortSignal.timeout(600_000) });
    if (!r.ok) throw new Error(ghError(r, a.name));
    return Buffer.from(await r.arrayBuffer());
  }
  async function latestRelease() {
    const r = await gh(`https://api.github.com/repos/${conf.repo}/releases/latest`);
    if (r.status === 404) return null; // no releases yet
    if (!r.ok) throw new Error(ghError(r, 'последний выпуск'));
    return r.json();
  }

  // A file of the manifest: the size, the SHA-256 and the signature must all agree.
  function checked(entry, bytes, what) {
    if (!entry || !VER.test(entry.version)) throw new Error(`В описании выпуска нет ${what}.`);
    if (bytes.length !== entry.size || sha256(bytes) !== entry.sha256) throw new Error(`${what}: файл не совпал с описанием выпуска (повреждён при загрузке).`);
    if (!verify(bytes, entry.sig, keyB64)) throw new Error(`${what}: подпись не сходится — файл не наш, не ставлю.`);
    return bytes;
  }

  let running = null;
  /** Looks at GitHub; downloads and checks what is newer. Never throws: the error is kept in lastError. */
  function check() {
    if (running) return running;
    running = (async () => {
      if (!conf.token) return status();
      try {
        const rel = await latestRelease();
        conf.lastCheck = new Date(now()).toISOString();
        if (!rel) { conf.latest = null; conf.lastError = ''; saveConf(); return status(); }
        const find = n => (rel.assets || []).find(a => a.name === n);
        const mBytes = await asset(find('manifest.json'));
        const mSig = (await asset(find('manifest.json.sig'))).toString('utf8').trim();
        if (!verify(mBytes, mSig, keyB64)) throw new Error('Подпись описания выпуска не сходится — выпуск не наш, не беру.');
        const m = JSON.parse(mBytes.toString('utf8'));
        const notes = String(rel.body || '').slice(0, 4000);
        conf.latest = { tag: String(rel.tag_name || ''), pult: m.pult?.version || '', server: m.server?.version || '', notes, at: rel.published_at || '' };
        let changed = false;
        // The Пульт: newer than both the released and the one waiting for the GIP.
        const top = [released()?.version, pultInfo('pult-next.json')?.version].filter(Boolean).sort(cmpVersion).pop();
        if (m.pult && VER.test(m.pult.version) && (!top || cmpVersion(m.pult.version, top) > 0)) {
          const bytes = checked(m.pult, await asset(find(m.pult.file)), `Пульт ${m.pult.version}`);
          const file = `pult-${m.pult.version}.exe`;
          writeFile(at(file), bytes);
          const info = { version: m.pult.version, file, size: bytes.length, sha256: m.pult.sha256, sig: m.pult.sig, at: new Date(now()).toISOString(), by: 'github', source: 'github', notes };
          writeJson(at('pult-next.json'), info);
          if (conf.autoRelease) releaseNext();
          changed = true;
        }
        // The server: newer than this one and than the one already waiting.
        const waitingSrv = serverNext();
        if (m.server && VER.test(m.server.version) && cmpVersion(m.server.version, serverVersion) > 0 && (!waitingSrv || cmpVersion(m.server.version, waitingSrv.version) > 0)) {
          const bytes = checked(m.server, await asset(find(m.server.file)), `Сервер ${m.server.version}`);
          const file = `install-pult-server-${m.server.version}.sh`;
          writeFile(path.join(srvDir, file), bytes);
          for (const f of fs.readdirSync(srvDir)) if (/^install-pult-server-.*\.sh$/.test(f) && f !== file) fs.rmSync(path.join(srvDir, f), { force: true });
          writeJson(path.join(srvDir, 'next.json'), { version: m.server.version, file, size: bytes.length, sha256: m.server.sha256, sig: m.server.sig, at: new Date(now()).toISOString(), notes });
          changed = true;
        }
        conf.lastError = '';
        saveConf();
        tidy();
        if (changed) onChange();
      } catch (e) {
        conf.lastCheck = new Date(now()).toISOString();
        conf.lastError = String(e?.name === 'TimeoutError' ? 'GitHub не ответил вовремя — попробую позже.' : e?.message || e);
        saveConf();
      }
      return status();
    })().finally(() => { running = null; });
    return running;
  }

  /* ---------- the GIP's buttons ---------- */
  function releaseNext() {
    const n = pultInfo('pult-next.json');
    if (!n) return { ok: false, message: 'Новой версии, ждущей выпуска, нет.' };
    const cur = readJson(at('pult.json'));
    if (cur && fs.existsSync(at(cur.file))) writeJson(at('pult-prev.json'), cur);
    writeJson(at('pult.json'), { ...n, releasedAt: new Date(now()).toISOString() });
    fs.rmSync(at('pult-next.json'), { force: true });
    tidy();
    return { ok: true, version: n.version };
  }
  function rollback() {
    const p = pultInfo('pult-prev.json'), cur = readJson(at('pult.json'));
    if (!p) return { ok: false, message: 'Прежней версии на сервере нет.' };
    // The withdrawn version goes back to «ждёт выпуска» for the GIP — it can be released again after a fix.
    if (cur && fs.existsSync(at(cur.file))) writeJson(at('pult-next.json'), { ...cur, withdrawnAt: new Date(now()).toISOString() });
    writeJson(at('pult.json'), { ...p, releasedAt: new Date(now()).toISOString() });
    fs.rmSync(at('pult-prev.json'), { force: true });
    tidy();
    return { ok: true, version: p.version };
  }
  // The GIP's manual «Положить новую версию на сервер» (no signature): released at once, the old one kept for «Откатить».
  function putManual(info) {
    const cur = readJson(at('pult.json'));
    if (cur && fs.existsSync(at(cur.file)) && cur.file !== info.file) writeJson(at('pult-prev.json'), cur);
    writeJson(at('pult.json'), { ...info, source: 'manual' });
    const n = readJson(at('pult-next.json'));
    if (n && cmpVersion(n.version, info.version) <= 0) fs.rmSync(at('pult-next.json'), { force: true });
    tidy();
  }
  async function setToken(token) {
    const t = String(token || '').trim();
    if (!t) { conf.token = ''; conf.lastError = ''; saveConf(); return { ok: true, ...status() }; }
    if (!/^[\w-]{20,255}$/.test(t)) return { ok: false, message: 'Это не похоже на токен GitHub (github_pat_… или ghp_…).' };
    const old = conf.token;
    conf.token = t;
    try {
      const r = await gh(`https://api.github.com/repos/${conf.repo}`);
      if (!r.ok) { conf.token = old; return { ok: false, message: ghError(r, `репозиторий ${conf.repo}`) }; }
    } catch (e) { conf.token = old; return { ok: false, message: `GitHub недоступен с сервера: ${e.message}` }; }
    conf.lastError = '';
    saveConf();
    check(); // in the background
    return { ok: true, ...status() };
  }
  function setAuto({ release, server } = {}) {
    if (typeof release === 'boolean') conf.autoRelease = release;
    if (typeof server === 'boolean') conf.autoServer = server;
    saveConf();
    if (conf.autoRelease && pultInfo('pult-next.json')) releaseNext();
    return { ok: true, ...status() };
  }
  // «Обновить сервер сейчас»: the root updater (a systemd path unit) sees this file within seconds.
  function serverNow(by) {
    const n = serverNext();
    if (!n) return { ok: false, message: 'Новой версии сервера нет.' };
    writeJson(path.join(dir, 'server-request.json'), { version: n.version, at: new Date(now()).toISOString(), by });
    return { ok: true, version: n.version };
  }

  function status() {
    const req = readJson(path.join(dir, 'server-request.json'));
    const sn = serverNext();
    return {
      repo: conf.repo, token: !!conf.token, autoRelease: !!conf.autoRelease, autoServer: !!conf.autoServer,
      lastCheck: conf.lastCheck || '', lastError: conf.lastError || '', latest: conf.latest || null,
      released: released(), next: next(), prev: prev(),
      server: { version: serverVersion, next: sn ? { version: sn.version, at: sn.at, notes: sn.notes || '' } : null, request: req && sn && req.version === sn.version ? req : null, last: readJson(path.join(dir, 'server-status.json')) },
    };
  }
  // The file a Пульт downloads: «next» only for the GIP (the caller checks who asks).
  function file(which = 'released') {
    const i = pultInfo(which === 'next' ? 'pult-next.json' : 'pult.json');
    return i ? { path: at(i.file), version: i.version } : null;
  }

  return { check, status, released, next, releaseNext, rollback, putManual, setToken, setAuto, serverNow, file, cmpVersion, get autoServer() { return !!conf.autoServer; } };
};
module.exports.cmpVersion = cmpVersion;
module.exports.DEFAULT_REPO = DEFAULT_REPO;
