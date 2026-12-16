#!/usr/bin/env node
'use strict';
// «Кабинет заказчика»: a small web server without dependencies (Node.js 20+).
// The desktop app publishes what a customer may see (page models) and manages customer accounts
// through the team API (one secret key). Customers log in with a login and password, see their
// projects, answer requests, ask for a call back or send an urgent question — the desktop app
// collects those messages from the inbox.
//
// Run:  node cabinet-server.js            (config: config.json next to this file, or env, see README)
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const VERSION = '1.14.0';
// The key «Мой Тандем» for Android is signed with (the GitHub secret ANDROID_KEYSTORE_B64), see android/.
const ANDROID_APPS = [{ package: 'ru.tandem.kabinet', sha256: 'D6:FB:E3:83:91:06:6B:14:FC:D7:BF:DC:F2:FF:34:C9:26:65:B3:8D:A9:F3:A4:60:21:E6:92:DA:BB:CE:F1:94' }];
// Shared code: in the repository it lives in ../src, in the server package in ./lib.
const LIB = fs.existsSync(path.join(__dirname, 'lib')) ? path.join(__dirname, 'lib') : path.join(__dirname, '..', 'src');
const { renderPage, renderProjects, projectBrief, meetingIcs } = require(path.join(LIB, 'report', 'customer.js'));
const WebPush = require(path.join(__dirname, 'web-push.js'));
const Totp = require(path.join(__dirname, 'totp.js'));
const { phaseLabel } = require(path.join(LIB, 'renderer', 'logic.js'));
const { LEGAL_FIELDS, legalVersion, legalReady, cleanLegal, policyHtml, consentHtml } = require(path.join(LIB, 'report', 'legal.js'));
const ASSETS = {
  logo: path.join(LIB, 'renderer', 'brand', 'tandem-logo.svg'),
  golos: path.join(LIB, 'renderer', 'fonts', 'GolosText.ttf'),
  montserrat: path.join(LIB, 'renderer', 'fonts', 'Montserrat.ttf'),
};

/* ---------------- config ---------------- */
function loadConfig(overrides = {}) {
  const file = overrides.configFile || process.env.CABINET_CONFIG || path.join(__dirname, 'config.json');
  let fromFile = {};
  if (fs.existsSync(file)) fromFile = JSON.parse(fs.readFileSync(file, 'utf8'));
  const env = process.env;
  const cfg = {
    port: Number(env.CABINET_PORT || fromFile.port || 8080),
    host: env.CABINET_HOST || fromFile.host || '0.0.0.0',
    dataDir: path.resolve(__dirname, env.CABINET_DATA || fromFile.dataDir || 'data'),
    title: fromFile.title || 'Кабинет заказчика',
    font: fromFile.font === 'montserrat' ? 'montserrat' : 'golos',
    timeZone: env.CABINET_TZ || fromFile.timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone,
    tls: fromFile.tls || null, // { cert, key } — or put the server behind Caddy / nginx
    trustProxy: !!(env.CABINET_TRUST_PROXY || fromFile.trustProxy),
    sessionDays: Number(fromFile.sessionDays || 30),
    ...overrides,
  };
  return cfg;
}

/* ---------------- storage: one JSON file, written atomically ---------------- */
function openStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'cabinet.json');
  let data = { projects: {}, customers: {}, sessions: {}, inbox: [], seq: 0, sent: {}, secrets: {} };
  if (fs.existsSync(file)) data = { ...data, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
  let timer = null;
  const flush = () => {
    timer = null;
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, file);
  };
  return {
    get data() { return data; },
    save(now = false) { if (now) { clearTimeout(timer); flush(); } else if (!timer) timer = setTimeout(flush, 200); },
    flush() { if (timer) { clearTimeout(timer); flush(); } },
    file,
  };
}

/* ---------------- passwords and tokens ---------------- */
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 };
function hashPassword(pw, salt = crypto.randomBytes(16)) {
  const hash = crypto.scryptSync(String(pw), salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return { salt: salt.toString('base64'), hash: hash.toString('base64') };
}
function checkPassword(pw, rec) {
  if (!rec?.salt || !rec?.hash) { hashPassword(pw); return false; } // same work for unknown logins
  const got = crypto.scryptSync(String(pw), Buffer.from(rec.salt, 'base64'), SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  const want = Buffer.from(rec.hash, 'base64');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
const token = (bytes = 24) => crypto.randomBytes(bytes).toString('base64url');
// Readable generated passwords: no 0/O, 1/l/I.
function newPassword(len = 10) {
  const abc = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = crypto.randomBytes(len);
  return Array.from(b, x => abc[x % abc.length]).join('');
}
const safeEqual = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

/* ---------------- request helpers ---------------- */
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(Object.assign(new Error('too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
const parseForm = s => Object.fromEntries(new URLSearchParams(s));
function parseCookies(h = '') {
  const out = {};
  for (const part of h.split(';')) { const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); }
  return out;
}
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const str = (v, max) => String(v ?? '').trim().slice(0, max);

/* ---------------- the server ---------------- */
function createServer(cfgIn = {}) {
  const cfg = loadConfig(cfgIn);
  const store = openStore(cfg.dataDir);
  const D = () => store.data;
  // Secrets are generated on first start and kept with the data.
  if (!D().secrets.teamKey) { D().secrets.teamKey = cfg.teamKey || token(32); store.save(true); }
  if (cfg.teamKey && D().secrets.teamKey !== cfg.teamKey) { D().secrets.teamKey = cfg.teamKey; store.save(true); }

  // 4.32: the keys for Web Push (VAPID), made once.
  if (!D().secrets.vapid) { D().secrets.vapid = WebPush.makeVapidKeys(); store.save(true); }
  const pushSubject = () => cfg.pushSubject || (D().legal?.email ? `mailto:${D().legal.email}` : 'mailto:push@pult.local');
  // What the customers of a project are told after a publication: new replies of the team in the chat, new requests.
  function pushNews(id, before, after) {
    if (!before) return; // the first publication: nothing is «new» for the customer yet
    const chatOld = new Set((before.chat || []).map(x => x.id)), reqOld = new Set((before.project?.requests || []).map(x => x.id));
    const chat = (after.chat || []).filter(x => x.id && !chatOld.has(x.id) && x.text);
    const reqs = (after.project?.requests || []).filter(x => x.id && !reqOld.has(x.id) && x.title && !x.done);
    if (!chat.length && !reqs.length) return;
    const name = after.project?.name || 'Проект';
    for (const c of Object.values(D().customers)) {
      if (c.disabled || !(c.projectIds || []).includes(id)) continue;
      const hide = hideOf(c.hide);
      const msg = chat.length && !hide.includes('chat') ? { title: `${name}: ответ команды`, body: `${chat.at(-1).user ? chat.at(-1).user + ': ' : ''}${String(chat.at(-1).text).slice(0, 140)}`, url: `/p/${encodeURIComponent(id)}#chat` }
        : reqs.length && !hide.includes('q') ? { title: `${name}: нужно от вас`, body: reqs.map(r => r.title).join('; ').slice(0, 160), url: `/p/${encodeURIComponent(id)}#home` } : null;
      if (msg) pushTo(c.id, msg);
    }
  }
  async function pushTo(customerId, msg) {
    const subs = (D().push ||= {})[customerId] || [];
    for (const sub of [...subs]) {
      const r = await WebPush.send(sub, msg, { vapid: D().secrets.vapid, subject: pushSubject(), ...(cfg.pushFetch ? { fetchImpl: cfg.pushFetch } : {}) });
      if (r.gone) { D().push[customerId] = (D().push[customerId] || []).filter(x => x.endpoint !== sub.endpoint); store.save(); }
    }
  }
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: cfg.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const logoSvg = fs.existsSync(ASSETS.logo) ? fs.readFileSync(ASSETS.logo, 'utf8') : '';
  const fontFile = cfg.font === 'montserrat' ? ASSETS.montserrat : ASSETS.golos;
  const fontName = cfg.font === 'montserrat' ? 'Montserrat' : 'Golos Text';

  // Login throttling: per address and per login, failures in a sliding window.
  const fails = new Map();
  const WINDOW = 15 * 60 * 1000;
  const throttled = key => { const list = (fails.get(key) || []).filter(t => Date.now() - t < WINDOW); fails.set(key, list); return list.length; };
  const fail = key => fails.set(key, [...(fails.get(key) || []), Date.now()]);

  function headers(res, extra = {}) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; script-src 'self'; manifest-src 'self'; worker-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
    if (cfg.tls) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
  }
  const send = (res, status, body, type = 'text/html; charset=utf-8', extra = {}) => { headers(res, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra }); res.statusCode = status; res.end(body); };
  const json = (res, status, obj) => send(res, status, JSON.stringify(obj), 'application/json; charset=utf-8');
  const redirect = (res, to, extra = {}) => { headers(res, { Location: to, 'Cache-Control': 'no-store', ...extra }); res.statusCode = 303; res.end(); };
  // The last X-Forwarded-For entry is the one the proxy (Caddy) added; earlier ones are written by the client.
  const clientIp = req => (cfg.trustProxy && req.headers['x-forwarded-for'] ? String(req.headers['x-forwarded-for']).split(',').pop().trim() : req.socket.remoteAddress) || '?';
  const secure = req => !!cfg.tls || (cfg.trustProxy && req.headers['x-forwarded-proto'] === 'https');

  /* ----- sessions ----- */
  function sessionOf(req) {
    const sid = parseCookies(req.headers.cookie).cab;
    const s = sid && D().sessions[sid];
    if (!s) return null;
    const c = D().customers[s.customerId];
    if (!c || c.disabled || s.exp < Date.now() || s.pwAt !== c.pwAt) { delete D().sessions[sid]; store.save(); return null; }
    return { sid, ...s, customer: c };
  }
  function startSession(res, req, customerId) {
    const sid = token(32), c = D().customers[customerId];
    // Old sessions of expired dates are pruned on each login.
    for (const [k, v] of Object.entries(D().sessions)) if (v.exp < Date.now()) delete D().sessions[k];
    D().sessions[sid] = { customerId, exp: Date.now() + cfg.sessionDays * 864e5, csrf: token(18), pwAt: c.pwAt };
    store.save();
    return `cab=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${cfg.sessionDays * 86400}${secure(req) ? '; Secure' : ''}`;
  }
  // Forms must come from this site: the Origin (when sent) matches the Host, and the session's CSRF token is present.
  const sameOrigin = req => { const o = req.headers.origin; if (!o || o === 'null') return true; try { return new URL(o).host === req.headers.host; } catch { return false; } };

  /* ----- pages ----- */
  const shell = (title, body) => `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#F26A1F"><link rel="icon" href="/icon.svg"><script src="/sw-register.js" defer></script>
<style>@font-face{font-family:"${fontName}";src:url(/font.ttf) format("truetype");font-weight:300 900}
*{box-sizing:border-box}body{margin:0;background:#F2F4F7;color:#1D1E21;font:15px/1.45 "${fontName}","Segoe UI",Arial,sans-serif}
.wrap{max-width:460px;margin:0 auto;padding:40px 18px}.logo svg{height:36px;display:block;margin-bottom:22px}
.card{background:#fff;border:1px solid #DFE4EA;border-radius:4px;padding:22px}h1{font-size:21px;margin:0 0 14px}
label{display:block;font-size:12px;color:#5E6673;margin:12px 0 4px;text-transform:uppercase;letter-spacing:.06em;font-weight:700}
input{width:100%;border:1px solid #DFE4EA;border-radius:3px;padding:10px;font:inherit}button{margin-top:16px;width:100%;background:#F26A1F;color:#fff;border:0;border-radius:3px;padding:11px;font:inherit;font-weight:700;cursor:pointer}
.err{color:#B3261E;margin:10px 0 0}.ok{color:#1E7A45;font-weight:600}.qr{display:flex;justify-content:center;margin:10px 0}.qr svg{max-width:100%;height:auto}.key{font-family:Consolas,monospace;letter-spacing:.04em;word-break:break-all}button.sec{background:#fff;color:#B3261E;border:1px solid #B3261E}.mu{color:#5E6673;font-size:13px}a.pr{display:block;background:#fff;border:1px solid #DFE4EA;border-radius:4px;padding:14px 16px;margin-bottom:10px;text-decoration:none;color:inherit}
a.pr b{display:block;font-size:16px}.wrap:has(.doc){max-width:760px}.doc h2{font-size:16px;margin:18px 0 6px}.doc p{margin:0 0 8px}
.cons .txt{max-height:46vh;overflow:auto;border:1px solid #DFE4EA;border-radius:3px;padding:12px 14px;margin:6px 0 14px;font-size:14px}.cons .txt h1{font-size:17px}
.ck{display:flex;gap:10px;align-items:flex-start;margin:10px 0;font-size:14px;text-transform:none;letter-spacing:0;font-weight:400;color:#1D1E21}.ck input{width:20px;height:20px;flex:none;margin:1px 0 0;accent-color:#F26A1F}
.foot{margin-top:14px;font-size:13px;color:#5E6673}.foot a{color:inherit}.top{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}.top form button{width:auto;margin:0;background:#fff;color:#1D1E21;border:1px solid #DFE4EA;padding:6px 12px}
</style></head><body><div class="wrap"><div class="logo">${logoSvg}</div>${body}</div></body></html>`;
  // 4.32: «Получать уведомления» — shown by /push.js only where the browser can, and until it is on.
  const pushBar = (s, html) => html.replace('</body>', `<button id="push-on" type="button" hidden data-key="${esc(D().secrets.vapid.publicKey)}" data-csrf="${esc(s.csrf)}" style="position:fixed;left:16px;bottom:84px;z-index:50;border:1px solid #F26A1F;background:#fff;color:#1D1E21;padding:10px 14px;font:inherit;font-weight:600;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.12)">🔔 Получать уведомления</button><script src="/push.js" defer></script></body>`);
  const loginPage = (err = '', login = '') => shell(cfg.title, `<form class="card" method="post" action="/login"><h1>${esc(cfg.title)}</h1>
    <label for="l">Логин</label><input id="l" name="login" autocomplete="username" required maxlength="80" value="${esc(login)}" autofocus>
    <label for="p">Пароль</label><input id="p" name="password" type="password" autocomplete="current-password" required maxlength="200">
    <button type="submit">Войти</button>${err ? `<p class="err">${esc(err)}</p>` : ''}<p class="mu">Логин и пароль выдаёт главный инженер проекта.</p></form>
    ${legalReady(D().legal) ? '<p class="foot"><a href="/policy">Политика обработки персональных данных</a></p>' : ''}`);
  // 4.48: the second step of the login — the code of the authenticator app (when the person turned it on).
  const codePage = (t, err = '') => shell(cfg.title, `<form class="card" method="post" action="/login/code"><h1>Код из приложения</h1>
    <input type="hidden" name="t" value="${esc(t)}"><p class="mu">Откройте приложение-аутентификатор (Яндекс Ключ, Google Authenticator и т. п.) и введите 6 цифр для «${esc(cfg.title)}».</p>
    <label for="c">Код</label><input id="c" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required autofocus>
    <button type="submit">Войти</button>${err ? `<p class="err">${esc(err)}</p>` : ''}<p class="mu">Потеряли телефон? Попросите ГИПа сбросить вход по коду.</p></form>`);
  // Passed the password, waits for the code: token → { customerId, exp, tries } (in memory: a restart asks the password again).
  const pendingLogins = new Map();
  const PENDING_MS = 5 * 60 * 1000;
  // «Вход по коду»: on — the date and «Выключить» (with a code); off — set up: the QR code and the key, then a code.
  const securityPage = (s, err = '', flash = '') => {
    const c = s.customer, csrf = `<input type="hidden" name="csrf" value="${esc(s.csrf)}">`;
    const back = '<p class="foot"><a href="/">← В кабинет</a></p>';
    if (c.totp?.on) return shell(cfg.title, `<div class="card"><h1>Вход по коду</h1>${flash ? `<p class="ok">${esc(flash)}</p>` : ''}
      <p>Включён${c.totp.at ? ' с ' + esc(new Date(c.totp.at).toLocaleDateString('ru-RU')) : ''}: после пароля кабинет спрашивает 6 цифр из приложения.</p>
      <form method="post" action="/c/totp-off">${csrf}<label for="c">Чтобы выключить — код из приложения</label><input id="c" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required>
      <button type="submit" class="sec">Выключить вход по коду</button></form>${err ? `<p class="err">${esc(err)}</p>` : ''}</div>${back}`);
    const fresh = c.totpNew && c.totpNew.exp > Date.now() ? c.totpNew : null;
    if (!fresh) return shell(cfg.title, `<div class="card"><h1>Вход по коду</h1>${flash ? `<p class="ok">${esc(flash)}</p>` : ''}
      <p>Защитите кабинет вторым шагом: после пароля — 6 цифр из приложения на вашем телефоне. Подойдёт Яндекс Ключ, Google Authenticator, Microsoft Authenticator и другие.</p>
      <form method="post" action="/c/totp-start">${csrf}<button type="submit">Настроить</button></form>${err ? `<p class="err">${esc(err)}</p>` : ''}</div>${back}`);
    const uri = Totp.otpauthUri(cfg.title, c.login, fresh.secret);
    return shell(cfg.title, `<div class="card"><h1>Настройка входа по коду</h1>
      <p>1. В приложении-аутентификаторе добавьте аккаунт — отсканируйте код:</p><div class="qr">${Totp.qrSvg(uri, { px: 5, label: 'QR-код для приложения-аутентификатора' })}</div>
      <p class="mu">Или введите ключ вручную: <b class="key">${esc(Totp.keyGroups(fresh.secret))}</b> (по времени, 6 цифр).</p>
      <form method="post" action="/c/totp-on">${csrf}<label for="c">2. Введите код, который показало приложение</label><input id="c" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required autofocus>
      <button type="submit">Включить</button></form>${err ? `<p class="err">${esc(err)}</p>` : ''}<p class="mu">Ключ действует 15 минут — потом начните заново.</p></div>${back}`);
  };
  // 4.27: the consent with two ticks — asked after the login while it was not given to the current wording.
  const needsConsent = c => legalReady(D().legal) && c.consent?.version !== legalVersion(D().legal);
  const consentPage = (s, err = '') => shell(cfg.title, `<form class="card cons" method="post" action="/c/consent"><input type="hidden" name="csrf" value="${esc(s.csrf)}">
    <h1>${s.customer.consent ? 'Условия обновились' : 'Перед входом'}</h1><p class="mu">${s.customer.consent ? 'Оператор изменил сведения о себе или условия обработки — подтвердите согласие ещё раз.' : 'Кабинет хранит ваше имя, контакты и сообщения по проекту. Для этого нужно ваше согласие.'}</p>
    <div class="txt">${consentHtml(D().legal, s.customer.name)}</div>
    <label class="ck"><input type="checkbox" name="pd" value="1" required> <span>Даю согласие на обработку моих персональных данных на условиях, изложенных выше</span></label>
    <label class="ck"><input type="checkbox" name="policy" value="1" required> <span>Ознакомлен(а) с <a href="/policy" target="_blank" rel="noopener">Политикой обработки персональных данных</a></span></label>
    <button type="submit">Продолжить</button>${err ? `<p class="err">${esc(err)}</p>` : ''}</form>
    <form method="post" action="/logout" class="foot"><input type="hidden" name="csrf" value="${esc(s.csrf)}">Не согласны? <button type="submit" style="width:auto;margin:0;padding:0;background:none;color:inherit;text-decoration:underline;font-weight:400">Выйти</button> — данные не будут обрабатываться, доступ к кабинету останется закрыт.</form>`);
  const visibleProjects = c => (c.projectIds || []).map(id => D().projects[id]).filter(Boolean);

  /* ----- team API (desktop app) ----- */
  function teamAuth(req) {
    const h = String(req.headers.authorization || '');
    return h.startsWith('Bearer ') && safeEqual(h.slice(7), D().secrets.teamKey);
  }
  // 4.25: a customer's person may see less: «hide» — sections closed to him (the GIP sets it when opening the login).
  const HIDE_KEYS = ['docs', 'q', 'chat', 'finance'];
  const hideOf = v => (Array.isArray(v) ? HIDE_KEYS.filter(k => v.includes(k)) : []);
  const publicCustomer = c => ({ id: c.id, name: c.name, login: c.login, role: c.role || '', hide: hideOf(c.hide), projectIds: c.projectIds || [], disabled: !!c.disabled, createdAt: c.createdAt, lastLoginAt: c.lastLoginAt || null, totp: !!c.totp?.on,
    consent: c.consent ? { at: c.consent.at, current: c.consent.version === legalVersion(D().legal) } : null, push: (D().push?.[c.id] || []).length });
  function validModel(id, m) {
    if (!m || typeof m !== 'object' || !m.project || m.project.id !== id) return 'Данные проекта повреждены.';
    if (JSON.stringify(m).length > 1_500_000) return 'Слишком большой проект.';
    if (!Array.isArray(m.sections) || m.sections.length > 600) return 'Разделы проекта повреждены.';
    return null;
  }
  // Files attached to requests: <data>/files/<project>/<file id>, the names in data.files[project][file id].
  const FILE_MAX = 30 * 1024 * 1024;
  const safeId = v => /^[A-Za-z0-9_-]{1,64}$/.test(String(v)) ? String(v) : null;
  const filesDir = pid => path.join(cfg.dataDir, 'files', pid);
  function dropProjectFiles(pid) {
    try { fs.rmSync(filesDir(pid), { recursive: true, force: true }); } catch { /* nothing to drop */ }
    if (D().files) delete D().files[pid];
  }
  async function team(req, res, url) {
    if (!teamAuth(req)) return json(res, 401, { ok: false, message: 'Неверный ключ команды.' });
    const parts = url.pathname.split('/').filter(Boolean).slice(2); // after /api/team
    if (parts[0] === 'projects' && parts[2] === 'files' && parts[3]) {
      const pid = safeId(decodeURIComponent(parts[1])), fid = safeId(decodeURIComponent(parts[3]));
      if (!pid || !fid) return json(res, 400, { ok: false, message: 'Неверный файл.' });
      const meta = ((D().files ||= {})[pid] ||= {});
      if (req.method === 'PUT') {
        const b = JSON.parse((await readBody(req, Math.ceil(FILE_MAX * 1.4) + 4096)) || '{}');
        const bytes = Buffer.from(String(b.data || ''), 'base64');
        if (!bytes.length || bytes.length > FILE_MAX) return json(res, 400, { ok: false, message: 'Файл пустой или больше 30 МБ.' });
        fs.mkdirSync(filesDir(pid), { recursive: true });
        fs.writeFileSync(path.join(filesDir(pid), fid), bytes);
        meta[fid] = { name: str(b.name, 200) || 'файл', type: str(b.type, 100) || 'application/octet-stream', size: bytes.length, at: new Date().toISOString() };
        store.save();
        return json(res, 200, { ok: true });
      }
      if (req.method === 'DELETE') {
        try { fs.unlinkSync(path.join(filesDir(pid), fid)); } catch { /* already gone */ }
        delete meta[fid];
        store.save();
        return json(res, 200, { ok: true });
      }
    }
    const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? JSON.parse((await readBody(req, 2_000_000)) || '{}') : null;
    if (parts[0] === 'ping') return json(res, 200, { ok: true, version: VERSION, projects: Object.keys(D().projects).length, customers: Object.keys(D().customers).length });
    if (parts[0] === 'projects' && parts[1]) {
      const id = decodeURIComponent(parts[1]);
      if (req.method === 'PUT') {
        const err = validModel(id, body?.model);
        if (err) return json(res, 400, { ok: false, message: err });
        const before = D().projects[id];
        D().projects[id] = { ...body.model, receivedAt: new Date().toISOString() };
        store.save();
        pushNews(id, before, body.model);
        bump(id);
        return json(res, 200, { ok: true });
      }
      if (req.method === 'DELETE') { delete D().projects[id]; dropProjectFiles(safeId(id) || '_'); store.save(); bump(id); return json(res, 200, { ok: true }); }
    }
    if (parts[0] === 'customers') {
      const id = parts[1] && decodeURIComponent(parts[1]);
      if (req.method === 'GET' && !id) return json(res, 200, { ok: true, customers: Object.values(D().customers).map(publicCustomer) });
      if (req.method === 'POST' && !id) {
        const login = str(body?.login, 80).toLowerCase(), name = str(body?.name, 120);
        if (!login || !name) return json(res, 400, { ok: false, message: 'Укажите имя и логин заказчика.' });
        if (Object.values(D().customers).some(c => c.login === login)) return json(res, 409, { ok: false, message: 'Такой логин уже есть.' });
        const password = newPassword(), cid = token(9);
        D().customers[cid] = { id: cid, name, login, projectIds: (body.projectIds || []).map(x => str(x, 60)).slice(0, 200), role: str(body.role, 60), hide: hideOf(body.hide), ...hashPassword(password), pwAt: Date.now(), createdAt: new Date().toISOString() };
        store.save();
        return json(res, 200, { ok: true, customer: publicCustomer(D().customers[cid]), password });
      }
      const c = id && D().customers[id];
      if (!c) return json(res, 404, { ok: false, message: 'Заказчик не найден.' });
      if (req.method === 'PATCH') {
        const had = [...(c.projectIds || [])];
        if (body.name !== undefined) c.name = str(body.name, 120) || c.name;
        if (Array.isArray(body.projectIds)) c.projectIds = body.projectIds.map(x => str(x, 60)).slice(0, 200);
        if (body.disabled !== undefined) c.disabled = !!body.disabled;
        if (body.role !== undefined) c.role = str(body.role, 60);
        if (body.hide !== undefined) c.hide = hideOf(body.hide);
        let password;
        if (body.resetPassword) { password = newPassword(); Object.assign(c, hashPassword(password), { pwAt: Date.now() }); } // ends all sessions
        // 4.48: the phone with the authenticator app is lost — the GIP turns the code off; the person sets it up again.
        if (body.resetTotp) { delete c.totp; delete c.totpNew; }
        store.save();
        bump(...new Set([...had, ...(c.projectIds || [])])); // what the person sees, and who is in «Команда», changed
        return json(res, 200, { ok: true, customer: publicCustomer(c), ...(password ? { password } : {}) });
      }
      if (req.method === 'DELETE') {
        bump(...(c.projectIds || []));
        delete D().customers[id];
        for (const [k, s] of Object.entries(D().sessions)) if (s.customerId === id) delete D().sessions[k];
        store.save();
        return json(res, 200, { ok: true });
      }
    }
    // 4.27: the operator's requisites for the consent and the policy.
    if (parts[0] === 'legal') {
      if (req.method === 'PUT') { D().legal = cleanLegal(body?.legal, D().legal || {}); store.save(); }
      else if (req.method !== 'GET') return json(res, 405, { ok: false, message: 'Нет такого действия.' });
      const L = D().legal || {};
      return json(res, 200, { ok: true, legal: L, ready: legalReady(L), version: legalVersion(L), fields: Object.entries(LEGAL_FIELDS).map(([key, f]) => ({ key, ...f })) });
    }
    if (parts[0] === 'inbox' && req.method === 'GET') {
      const after = Number(url.searchParams.get('after') || 0);
      return json(res, 200, { ok: true, messages: D().inbox.filter(m => m.seq > after).slice(0, 500), seq: D().seq });
    }
    return json(res, 404, { ok: false, message: 'Нет такого адреса.' });
  }

  /* ----- customer side ----- */
  // 4.29: the assistant (cfg.ai = { available(), ask(messages) } — the Сервер Пульта gives it; a cabinet on its own has none).
  const RAG = cfg.ai ? require(path.join(LIB, 'core', 'ai-rag.js')) : null;
  const aiOf = pid => ((D().aiq ||= {})[pid] ||= []);
  function aiAsk(s, pid, item) {
    const m = forCustomer(D().projects[pid], s.customer);
    // The chat as the customer sees it: the team's replies (in the model) and the messages of the customer's people.
    const chat = [...(m.chat || []), ...D().inbox.filter(x => x.projectId === pid && (x.kind === 'chat' || x.viaChat)).map(x => ({ ts: x.ts, text: x.text, who: 'customer' }))]
      .sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
    const pieces = RAG.search(RAG.chunksFromModel({ ...m, chat }, today()), item.q);
    const toGip = note => {
      item.status = 'gip'; item.note = note;
      addMessage(s, pid, 'question', item.q, null, { to: m.contact?.name || '', viaAi: true, aiNote: note });
    };
    cfg.ai.ask(RAG.customerPrompt({ company: cfg.aiCompany || 'проектной мастерской', pieces, question: item.q, today: today() }))
      .then(text => {
        const a = RAG.cleanAnswer(text);
        if (!a) return toGip('ИИ не нашёл ответа в данных проекта — вопрос передан ГИПу');
        item.a = a; item.status = 'done'; item.src = RAG.sourceLinks(pieces.slice(1));
        addMessage(s, pid, 'ai', `Вопрос: ${item.q}\nОтвет ИИ: ${a}`, null, { aiId: item.id });
      })
      .catch(() => toGip('ИИ не смог ответить — вопрос передан ГИПу'))
      .finally(() => { store.save(); bump(pid); });
  }
  const KINDS = { answer: 'Ответ на запрос', call: 'Просьба перезвонить', urgent: 'Горящий вопрос', question: 'Вопрос', meeting: 'Перенос встречи', reopen: 'Просьба открыть проект снова', chat: 'Сообщение в чате', extend: 'Просьба продлить срок', invite: 'Пригласить коллегу', ai: 'Ответ ИИ заказчику' };
  // 4.25: a model without what is closed to this person (the page is built from it, so nothing closed leaks into it).
  function forCustomer(m, c) {
    const hide = hideOf(c.hide);
    if (!hide.length) return m;
    return { ...m, finance: hide.includes('finance') ? null : m.finance, sections: hide.includes('docs') ? [] : m.sections,
      project: { ...m.project, requests: hide.includes('q') ? [] : m.project.requests } };
  }
  function addMessage(s, projectId, kind, text, request, extra = {}) {
    const m = D().projects[projectId];
    D().seq += 1;
    D().inbox.push({ seq: D().seq, id: token(9), projectId, kind, text, requestId: request?.id || '', requestTitle: request?.title || '', ...extra,
      customerId: s.customerId, customerName: s.customer.name, projectName: m?.project?.name || '', ts: new Date().toISOString() });
    if (D().inbox.length > 5000) D().inbox.splice(0, D().inbox.length - 5000);
    store.save();
    bump(projectId);
    // 1.14: the Сервер Пульта takes it at once (not at its next round in two minutes).
    try { cfg.onInbox?.(); } catch (e) { console.error('onInbox:', e.message); }
  }

  // 1.14: live pages. Every change a customer may see raises the version of its project; an open page waits on
  // /c/wait and loads the new content as soon as its version moved (or after 25 s with the same one).
  const BOOT = Date.now();
  let verSeq = BOOT;
  const vers = new Map(), waiters = new Set();
  const pageVer = pids => Math.max(BOOT, ...pids.map(id => vers.get(id) || 0));
  function bump(...pids) {
    for (const id of pids) if (id) vers.set(String(id), ++verSeq);
    for (const w of [...waiters]) if (pageVer(w.pids) !== w.v) w.finish();
  }
  const WAIT_MS = cfg.waitMs || 25_000, WAIT_MAX = 2000, WAIT_PER_SESSION = 4;
  function wait(req, res, s, url) {
    const pid = str(url.searchParams.get('p'), 60);
    const mine = s.customer.projectIds || [];
    const pids = pid && mine.includes(pid) ? [pid] : mine.map(String);
    const v = pageVer(pids), since = Number(url.searchParams.get('v'));
    if (since !== v) return json(res, 200, { v });
    // One person with many tabs, or many people: the oldest waits are answered first (they ask again).
    const ofSession = [...waiters].filter(w => w.sid === s.sid);
    if (ofSession.length >= WAIT_PER_SESSION) ofSession[0].finish();
    if (waiters.size >= WAIT_MAX) [...waiters][0].finish();
    const w = { sid: s.sid, pids, v, finish: null };
    let done = false;
    const end = () => { done = true; waiters.delete(w); clearTimeout(t); };
    w.finish = () => { if (done) return; end(); json(res, 200, { v: pageVer(pids) }); };
    const t = setTimeout(w.finish, WAIT_MS);
    waiters.add(w);
    req.on('close', end);
  }
  const liveTag = (s, pid) => { const mine = (s.customer.projectIds || []).map(String); return `<meta name="cab-live" data-p="${esc(pid || '')}" data-v="${pageVer(pid ? [pid] : mine)}"><script src="/live.js" defer></script>`; };

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    try {
      if (p.startsWith('/api/team/')) return await team(req, res, url);
      // static
      if (p === '/font.ttf' && fs.existsSync(fontFile)) return send(res, 200, fs.readFileSync(fontFile), 'font/ttf', { 'Cache-Control': 'public, max-age=604800' });
      if (p === '/logo.svg' || p === '/icon.svg') return send(res, 200, p === '/logo.svg' ? logoSvg : ICON, 'image/svg+xml', { 'Cache-Control': 'public, max-age=86400' });
      if (p === '/manifest.webmanifest') return send(res, 200, JSON.stringify({ name: cfg.title, short_name: 'Кабинет', start_url: '/', display: 'standalone', background_color: '#F2F4F7', theme_color: '#F26A1F', lang: 'ru', icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }] }), 'application/manifest+json');
      if (p === '/sw.js') return send(res, 200, SW, 'text/javascript; charset=utf-8', { 'Service-Worker-Allowed': '/' });
      if (p === '/push.js') return send(res, 200, PUSH_JS, 'text/javascript; charset=utf-8', { 'Cache-Control': 'no-cache' });
      if (p === '/live.js') return send(res, 200, LIVE_JS, 'text/javascript; charset=utf-8', { 'Cache-Control': 'no-cache' });
      if (p === '/sw-register.js') return send(res, 200, "if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});", 'text/javascript; charset=utf-8');
      if (p === '/health') return json(res, 200, { ok: true });
      // 1.31: the Android app «Мой Тандем» (android/) is ours: Chrome opens the cabinet in it full screen, without
      // the address bar. Another app (a workshop's own build) — cfg.androidApps = [{ package, sha256 }].
      if (p === '/.well-known/assetlinks.json') return json(res, 200, (cfg.androidApps || ANDROID_APPS).map(a => ({ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: a.package, sha256_cert_fingerprints: [a.sha256] } })));

      if (p === '/login' && req.method === 'GET') return send(res, 200, loginPage());
      if ((p === '/policy' || p === '/consent') && req.method === 'GET') {
        if (!legalReady(D().legal)) return send(res, 404, shell(cfg.title, '<div class="card"><p>Документ ещё не заполнен оператором.</p></div>'));
        return send(res, 200, shell(cfg.title, `<div class="card doc">${p === '/policy' ? policyHtml(D().legal, req.headers.host || '') : consentHtml(D().legal)}</div><p class="foot"><a href="/">← В кабинет</a></p>`));
      }
      if (p === '/login' && req.method === 'POST') {
        if (!sameOrigin(req)) return send(res, 403, loginPage('Форма отправлена не с этого сайта.'));
        const f = parseForm(await readBody(req, 8_000));
        const login = str(f.login, 80).toLowerCase(), ip = clientIp(req);
        if (throttled('ip:' + ip) >= 20 || throttled('login:' + login) >= 8) return send(res, 429, loginPage('Слишком много попыток. Подождите 15 минут.', login));
        const c = Object.values(D().customers).find(x => x.login === login && !x.disabled);
        if (!checkPassword(f.password || '', c)) { fail('ip:' + ip); fail('login:' + login); return send(res, 401, loginPage('Неверный логин или пароль.', login)); }
        if (c.totp?.on) {
          for (const [k, v] of pendingLogins) if (v.exp < Date.now()) pendingLogins.delete(k);
          const t = token(24);
          pendingLogins.set(t, { customerId: c.id, exp: Date.now() + PENDING_MS, tries: 0 });
          return send(res, 200, codePage(t));
        }
        c.lastLoginAt = new Date().toISOString();
        return redirect(res, '/', { 'Set-Cookie': startSession(res, req, c.id) });
      }
      if (p === '/login/code' && req.method === 'POST') {
        if (!sameOrigin(req)) return send(res, 403, loginPage('Форма отправлена не с этого сайта.'));
        const f = parseForm(await readBody(req, 4_000)), ip = clientIp(req);
        const pend = pendingLogins.get(String(f.t || ''));
        const c = pend && pend.exp > Date.now() ? D().customers[pend.customerId] : null;
        if (!c || c.disabled || !c.totp?.on) { pendingLogins.delete(String(f.t || '')); return send(res, 401, loginPage('Время ввода кода вышло — войдите снова.')); }
        if (throttled('ip:' + ip) >= 20 || throttled('login:' + c.login) >= 8) { pendingLogins.delete(f.t); return send(res, 429, loginPage('Слишком много попыток. Подождите 15 минут.', c.login)); }
        const st = Totp.verify(c.totp.secret, f.code, { after: c.totp.last ?? -1 });
        if (st < 0) {
          fail('ip:' + ip); fail('login:' + c.login);
          if (++pend.tries >= 5) { pendingLogins.delete(f.t); return send(res, 401, loginPage('Неверный код. Войдите снова.', c.login)); }
          return send(res, 401, codePage(f.t, 'Неверный код. Проверьте время на телефоне и введите новый.'));
        }
        pendingLogins.delete(f.t);
        c.totp.last = st;
        c.lastLoginAt = new Date().toISOString();
        return redirect(res, '/', { 'Set-Cookie': startSession(res, req, c.id) });
      }
      const s = sessionOf(req);
      if (p === '/c/wait' && req.method === 'GET') return s ? wait(req, res, s, url) : json(res, 401, { ok: false, login: true });
      if (!s) return req.method === 'GET' ? redirect(res, '/login') : send(res, 401, loginPage('Сессия закончилась, войдите снова.'));
      if (req.method === 'POST') {
        if (!sameOrigin(req)) return send(res, 403, 'Форма отправлена не с этого сайта.', 'text/plain; charset=utf-8');
        const f = parseForm(await readBody(req, 16_000));
        if (!safeEqual(f.csrf || '', s.csrf)) return send(res, 403, 'Устаревшая форма — обновите страницу.', 'text/plain; charset=utf-8');
        if (p === '/logout') { delete D().sessions[s.sid]; store.save(); return redirect(res, '/login', { 'Set-Cookie': 'cab=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' }); }
        if (p === '/c/consent') {
          if (!legalReady(D().legal)) return redirect(res, '/');
          if (f.pd !== '1' || f.policy !== '1') return send(res, 400, consentPage(s, 'Отметьте обе галки — без согласия кабинет не откроется.'));
          const at = new Date().toISOString(), version = legalVersion(D().legal), ip = clientIp(req);
          s.customer.consent = { version, at, ip };
          (D().consentLog ||= []).push({ customerId: s.customerId, login: s.customer.login, name: s.customer.name, version, at, ip, ua: str(req.headers['user-agent'], 200) });
          if (D().consentLog.length > 5000) D().consentLog.splice(0, D().consentLog.length - 5000);
          store.save();
          return redirect(res, '/');
        }
        if (needsConsent(s.customer)) return redirect(res, '/');
        // 4.48: «Вход по коду» — set up (a new key for 15 minutes), turn on with a code, turn off with a code.
        if (p === '/c/totp-start') {
          if (s.customer.totp?.on) return redirect(res, '/security');
          s.customer.totpNew = { secret: Totp.newSecret(), exp: Date.now() + 15 * 60 * 1000 };
          store.save();
          return redirect(res, '/security');
        }
        if (p === '/c/totp-on' || p === '/c/totp-off') {
          const c = s.customer, ip = clientIp(req);
          if (throttled('ip:' + ip) >= 20 || throttled('login:' + c.login) >= 8) return send(res, 429, securityPage(s, 'Слишком много попыток. Подождите 15 минут.'));
          if (p === '/c/totp-on') {
            const fresh = c.totpNew && c.totpNew.exp > Date.now() ? c.totpNew : null;
            if (c.totp?.on || !fresh) return redirect(res, '/security');
            const st = Totp.verify(fresh.secret, f.code);
            if (st < 0) { fail('login:' + c.login); return send(res, 400, securityPage(s, 'Код не подошёл. Проверьте, что на телефоне верное время, и введите новый код.')); }
            c.totp = { secret: fresh.secret, on: true, at: new Date().toISOString(), last: st };
            delete c.totpNew;
            store.save();
            return send(res, 200, securityPage(s, '', 'Вход по коду включён. В следующий раз после пароля кабинет спросит код.'));
          }
          if (!c.totp?.on) return redirect(res, '/security');
          const st = Totp.verify(c.totp.secret, f.code, { after: c.totp.last ?? -1 });
          if (st < 0) { fail('login:' + c.login); return send(res, 400, securityPage(s, 'Код не подошёл — вход по коду остался включён.')); }
          delete c.totp;
          store.save();
          return send(res, 200, securityPage(s, '', 'Вход по коду выключен.'));
        }
        // 4.32: the browser's push subscription (from /push.js); up to 5 devices per person.
        if (p === '/c/push') {
          const endpoint = str(f.endpoint, 1000), p256dh = str(f.p256dh, 200), auth = str(f.auth, 100);
          if (!WebPush.validEndpoint(endpoint) || !p256dh || !auth) return json(res, 400, { ok: false });
          const list = ((D().push ||= {})[s.customerId] ||= []).filter(x => x.endpoint !== endpoint);
          list.push({ endpoint, keys: { p256dh, auth }, at: new Date().toISOString() });
          D().push[s.customerId] = list.slice(-5);
          store.save();
          return json(res, 200, { ok: true });
        }
        const pid = str(f.project, 60), m = D().projects[pid];
        if (!m || !(s.customer.projectIds || []).includes(pid)) return send(res, 404, 'Проект не найден.', 'text/plain; charset=utf-8');
        const text = str(f.text, 2000);
        const back = (flash, hash = '') => redirect(res, `/p/${encodeURIComponent(pid)}?ok=${flash}${hash}`);
        // 4.11: a finished project is read-only; only the request to open it again is taken.
        if (m.project?.closed) {
          if (p !== '/c/reopen') return back('closed');
          const dayAgo = new Date(Date.now() - 24 * 3600e3).toISOString(); // one request a day is enough
          if (D().inbox.some(x => x.projectId === pid && x.kind === 'reopen' && x.customerId === s.customerId && x.ts > dayAgo)) return back('reopen');
          addMessage(s, pid, 'reopen', text || 'Просим открыть проект снова.');
          return back('reopen');
        }
        const hidden = hideOf(s.customer.hide);
        if ((hidden.includes('q') && ['/c/answer', '/c/question', '/c/extend', '/c/ai', '/c/ai-fb'].includes(p)) || (hidden.includes('chat') && p === '/c/chat')) return back('noaccess');
        // 4.25: «Нужно время» — a request to move the deadline of something sent to the customer.
        if (p === '/c/extend') {
          const r = (m.project.requests || []).find(x => x.id === f.request);
          const until = /^\d{4}-\d{2}-\d{2}$/.test(f.until || '') && f.until > today() ? f.until : '';
          if (!r || !until) return back('nodate', '#dec');
          addMessage(s, pid, 'extend', `Просим продлить срок до ${until.split('-').reverse().join('.')}${text ? '. ' + text : ''}`, r, { until });
          return back('extend', '#dec');
        }
        // 4.25: «Пригласить коллегу» — the GIP opens the login (and decides what the colleague sees).
        if (p === '/c/invite') {
          const name = str(f.name, 120), see = HIDE_KEYS.filter(k => f['see_' + k] === '1');
          if (!name) return back('noname', '#team');
          const dayAgo = new Date(Date.now() - 24 * 3600e3).toISOString();
          if (D().inbox.filter(x => x.customerId === s.customerId && x.kind === 'invite' && x.ts > dayAgo).length >= 5) return back('slow', '#team');
          const invite = { name, contact: str(f.contact, 120), role: str(f.role, 60), see };
          addMessage(s, pid, 'invite', `Пригласить: ${name}${invite.role ? ', ' + invite.role : ''}${invite.contact ? ' · ' + invite.contact : ''}`, null, { invite });
          return back('invite', '#team');
        }
        if (p === '/c/answer') {
          const r = (m.project.requests || []).find(x => x.id === f.request);
          // Files sent for approval: «Согласовано» needs no text, remarks do.
          const decision = r?.files?.length && ['approve', 'remarks'].includes(f.decision) ? f.decision : '';
          const said = decision === 'approve' ? (text || 'Согласовано') : text;
          if (!r || !said) return back('empty');
          addMessage(s, pid, 'answer', said, r, decision ? { decision } : {});
          ((D().sent[s.customerId] ||= {})[pid] ||= {})[r.id] = (decision === 'remarks' ? 'Есть замечания: ' : '') + said.slice(0, 200);
          store.save();
          return back('answer', '#q');
        }
        // 4.24: the project chat. «На контроль» makes it a question with an owner (it stays in the chat too).
        if (p === '/c/chat') {
          if (!text) return back('empty', '#chat');
          const minuteAgo = new Date(Date.now() - 60e3).toISOString();
          if (D().inbox.filter(x => x.customerId === s.customerId && x.ts > minuteAgo).length >= 10) return back('slow', '#chat');
          if (f.control === '1') addMessage(s, pid, 'question', text, null, { to: m.contact?.name || '', viaChat: true });
          else addMessage(s, pid, 'chat', text);
          return back(f.control === '1' ? 'control' : 'chat', '#chat');
        }
        // 4.29: a question to the assistant; without it (the node is off) — straight to the GIP.
        if (p === '/c/ai') {
          if (!cfg.ai) return back('noaccess');
          if (!text) return back('empty', '#ai');
          const hourAgo = new Date(Date.now() - 3600e3).toISOString();
          if (aiOf(pid).filter(x => x.customerId === s.customerId && x.ts > hourAgo).length >= 15) return back('slow', '#ai');
          const item = { id: token(9), customerId: s.customerId, name: s.customer.name, q: text.slice(0, 1500), a: '', status: 'wait', ts: new Date().toISOString() };
          aiOf(pid).push(item);
          if (aiOf(pid).length > 300) aiOf(pid).splice(0, aiOf(pid).length - 300);
          if (!cfg.ai.available()) {
            item.status = 'gip'; item.note = 'Помощник сейчас недоступен — вопрос передан ГИПу';
            addMessage(s, pid, 'question', item.q, null, { to: m.contact?.name || '', viaAi: true, aiNote: item.note });
            return back('aigip', '#ai');
          }
          store.save();
          aiAsk(s, pid, item);
          return back('aiwait', '#ai');
        }
        if (p === '/c/ai-fb') {
          const item = aiOf(pid).find(x => x.id === f.id && x.customerId === s.customerId);
          if (!item || item.status !== 'done' || item.fb) return back('', '#ai');
          item.fb = f.v === 'ok' ? 'ok' : 'no';
          if (item.fb === 'no') {
            item.status = 'gip'; item.note = 'Ответ ИИ не помог — вопрос передан ГИПу';
            addMessage(s, pid, 'question', `${item.q}\n\n(Ответ ИИ не помог: «${item.a.slice(0, 600)}»)`, null, { to: m.contact?.name || '', viaAi: true });
          } else store.save();
          return back(item.fb === 'no' ? 'aigip' : 'aiok', '#ai');
        }
        // 4.49: the rating of a finished stage — once per stage and person; the GIP sees it with the messages.
        if (p === '/c/rate') {
          const ph = (m.project.phases || []).find(x => x.key === f.phase && x.key !== 'contract' && /^\d{4}-\d{2}-\d{2}$/.test(x.done || '') && x.done <= today());
          const score = Number(f.score);
          if (!ph || !Number.isInteger(score) || score < 1 || score > 5) return back('norate');
          const rated = (((D().rated ||= {})[s.customerId] ||= {})[pid] ||= {});
          if (rated[ph.key]) return back('rated');
          rated[ph.key] = score;
          addMessage(s, pid, 'rating', `Оценка этапа «${phaseLabel(ph.key)}»: ${score} из 5${text ? '. ' + text : ''}`, null, { phase: ph.key, score });
          return back('rated');
        }
        if (p === '/c/call') { addMessage(s, pid, 'call', text || 'Перезвоните, пожалуйста'); return back('call'); }
        if (p === '/c/urgent') { if (!text) return back('empty'); addMessage(s, pid, 'urgent', text); return back('urgent', '#q'); }
        // A question to someone of the project team (names come from the published model).
        if (p === '/c/question') {
          if (!text) return back('empty', '#q');
          const names = [m.contact?.name, ...(m.team || []).map(t => t.name)].filter(Boolean);
          const to = names.includes(f.to) ? f.to : (m.contact?.name || '');
          addMessage(s, pid, 'question', text, null, { to });
          return back('question', '#q');
        }
        if (p === '/c/meeting') {
          const mt = (m.project.meetings || []).find(x => x.id === f.meeting);
          if (!mt || !text) return back('empty', '#meet');
          addMessage(s, pid, 'meeting', text, null, { meetingTitle: `${mt.title || 'Встреча'} ${mt.date}` });
          return back('meeting', '#meet');
        }
        return send(res, 404, 'Нет такого адреса.', 'text/plain; charset=utf-8');
      }
      if (needsConsent(s.customer)) return send(res, 200, consentPage(s));
      if (p === '/security') return send(res, 200, securityPage(s));
      const list = visibleProjects(s.customer);
      if (p === '/') {
        if (list.length === 1) return redirect(res, `/p/${encodeURIComponent(list[0].project.id)}`);
        // 4.25: «Мои проекты» by stage of life, with what waits for the customer on each.
        const items = list.map(x => ({ m: forCustomer(x, s.customer), sent: D().sent[s.customerId]?.[x.project.id] || {} }));
        return send(res, 200, pushBar(s, renderProjects(items, { today: today(), logoSvg, fontName, fontUrl: '/font.ttf', cabinet: { csrf: s.csrf, base: '', customerName: s.customer.name, title: cfg.title === 'Кабинет заказчика' ? 'Мой Тандем' : cfg.title } })
          .replace('</head>', `<link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#F26A1F"><link rel="icon" href="/icon.svg"><script src="/sw-register.js" defer></script>${liveTag(s, '')}</head>`)));
      }
      // A file attached to a request of a project this customer sees.
      const fm = p.match(/^\/p\/([^/]+)\/f\/([^/]+)$/);
      if (fm) {
        const pid = safeId(decodeURIComponent(fm[1])), fid = safeId(decodeURIComponent(fm[2]));
        const m = pid && D().projects[pid];
        // 4.50: a file of a request, or of the last issue of a section the person sees (the «docs» closed — no sections).
        const shown = m && forCustomer(m, s.customer);
        const listed = m && (s.customer.projectIds || []).includes(pid) && ((m.project.requests || []).some(r => (r.files || []).some(x => x.id === fid))
          || (shown.sections || []).some(sec => (sec.issue?.files || []).some(x => x.id === fid)));
        const meta = listed && D().files?.[pid]?.[fid];
        const file = meta && path.join(filesDir(pid), fid);
        if (!file || !fs.existsSync(file)) return send(res, 404, 'Файл не найден — возможно, ГИП ещё не отправил его.', 'text/plain; charset=utf-8');
        // 4.28: «смотреть» — a PDF or a picture inline, only when the bytes really are one (never HTML or SVG inline).
        if (url.searchParams.get('view') === '1') {
          const bytes = fs.readFileSync(file), kind = sniffViewable(bytes);
          if (kind) {
            res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'same-origin'); res.setHeader('X-Frame-Options', 'DENY');
            // The browser's PDF viewer does not work under «default-src 'none'»: a PDF gets no page policy, a picture keeps it.
            if (kind !== 'application/pdf') res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'");
            res.setHeader('Content-Type', kind); res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(meta.name)}`); res.setHeader('Cache-Control', 'private, no-store');
            res.statusCode = 200; return res.end(bytes);
          }
        }
        const ascii = meta.name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
        return send(res, 200, fs.readFileSync(file), meta.type, { 'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(meta.name)}`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
      }
      const ics = p.match(/^\/p\/([^/]+)\/meeting\/([^/]+)\.ics$/);
      if (ics) {
        const pid = decodeURIComponent(ics[1]), m = D().projects[pid];
        const mt = m && (s.customer.projectIds || []).includes(pid) && (m.project.meetings || []).find(x => x.id === decodeURIComponent(ics[2]));
        if (!mt) return send(res, 404, 'Встреча не найдена.', 'text/plain; charset=utf-8');
        return send(res, 200, meetingIcs(m, mt), 'text/calendar; charset=utf-8', { 'Content-Disposition': 'attachment; filename="meeting.ics"' });
      }
      const mm = p.match(/^\/p\/([^/]+)$/);
      if (mm) {
        const pid = decodeURIComponent(mm[1]), m = D().projects[pid];
        if (!m || !(s.customer.projectIds || []).includes(pid)) return send(res, 404, shell(cfg.title, '<div class="card"><p>Проект не найден.</p><p><a href="/">← Мои проекты</a></p></div>'));
        const flash = { answer: 'Ответ отправлен главному инженеру проекта.', call: 'Просьба перезвонить отправлена.', urgent: 'Вопрос отправлен — ГИП увидит его сразу.', question: 'Вопрос отправлен.', meeting: 'Просьба перенести встречу отправлена.', empty: 'Напишите текст сообщения.', reopen: 'Запрос отправлен ГИПу — он ответит.', closed: 'Проект завершён: писать по нему нельзя, можно запросить повторное открытие.', extend: 'Просьба продлить срок отправлена ГИПу.', nodate: 'Укажите новую дату — позже сегодняшней.', invite: 'Приглашение отправлено ГИПу: он откроет вход и передаст коллеге логин и пароль.', noname: 'Укажите имя коллеги.', noaccess: 'Этот раздел вам закрыт — его открывает ГИП.', chat: 'Сообщение отправлено.', control: 'Сообщение отправлено и поставлено на контроль — появится в «Вопросах».', slow: 'Слишком много сообщений подряд — подождите минуту.', aiwait: 'Вопрос задан — ИИ отвечает.', aigip: 'Вопрос передан ГИПу — он ответит в «Вопросах» или в чате.', aiok: 'Спасибо! Отмечено, что ответ помог.', rated: 'Спасибо за оценку! Её увидит главный инженер проекта.', norate: 'Выберите оценку от 1 до 5.' }[url.searchParams.get('ok')] || '';
        // What this customer sent on this project: shown in «Вопросы» (newest first).
        const messages = D().inbox.filter(x => x.customerId === s.customerId && x.projectId === pid).slice(-40).reverse().map(x => ({ kind: x.kind, text: x.text, to: x.to || '', requestTitle: x.requestTitle || '', decision: x.decision || '', ts: x.ts }));
        // 4.24: the project chat of all the customer's people (the team's replies come in the published model) and the decisions made.
        const ofProject = D().inbox.filter(x => x.projectId === pid);
        const chat = ofProject.filter(x => x.kind === 'chat' || x.viaChat).slice(-100).map(x => ({ text: x.text, ts: x.ts, name: x.customerName || '', mine: x.customerId === s.customerId, control: x.kind === 'question' }));
        const decisions = ofProject.filter(x => x.kind === 'answer' && x.decision === 'approve').slice(-60).reverse().map(x => ({ title: x.requestTitle || '', ts: x.ts, name: x.customerName || '' }));
        // 4.25: «Нужно время» already asked; the customer's people and the invitations waiting for the GIP.
        const extend = Object.fromEntries(ofProject.filter(x => x.kind === 'extend' && x.customerId === s.customerId).map(x => [x.requestId, x.until]));
        const people = Object.values(D().customers).filter(c => !c.disabled && (c.projectIds || []).includes(pid)).map(c => ({ name: c.name, role: c.role || '', me: c.id === s.customerId, hide: hideOf(c.hide) }));
        const monthAgo = new Date(Date.now() - 30 * 864e5).toISOString();
        const invites = ofProject.filter(x => x.kind === 'invite' && x.ts > monthAgo && x.invite && !people.some(c => c.name === x.invite.name)).map(x => ({ name: x.invite.name, role: x.invite.role || '', by: x.customerName || '' }));
        const hidden = hideOf(s.customer.hide);
        const aiItems = cfg.ai && !hidden.includes('q') ? aiOf(pid).filter(x => x.customerId === s.customerId).slice(-8).reverse() : [];
        const aiThinking = aiItems.some(x => x.status === 'wait');
        const html = renderPage(forCustomer(m, s.customer), { today: today(), logoSvg, fontName, fontUrl: '/font.ttf', cabinet: { csrf: s.csrf, base: '', flash, sent: D().sent[s.customerId]?.[pid] || {}, rated: D().rated?.[s.customerId]?.[pid] || {}, customerName: s.customer.name, projects: list.length, switch: list.length > 1 ? list.map(x => projectBrief({ m: forCustomer(x, s.customer), sent: D().sent[s.customerId]?.[x.project.id] || {} }, today())) : null, messages, chat: hidden.includes('chat') ? null : chat, decisions, extend, people, invites, hide: hidden, ai: cfg.ai && !hidden.includes('q') ? { on: cfg.ai.available(), items: aiItems } : null, title: cfg.title === 'Кабинет заказчика' ? 'Мой Тандем' : cfg.title } })
          .replace('</head>', `<link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#F26A1F"><link rel="icon" href="/icon.svg"><script src="/sw-register.js" defer></script>${liveTag(s, pid)}${aiThinking ? `<meta http-equiv="refresh" content="4;url=/p/${encodeURIComponent(pid)}#ai">` : ''}</head>`);
        return send(res, 200, pushBar(s, html));
      }
      return send(res, 404, shell(cfg.title, '<div class="card"><p>Страница не найдена.</p><p><a href="/">← Мои проекты</a></p></div>'));
    } catch (e) {
      if (e.status === 413) return send(res, 413, 'Слишком большой запрос.', 'text/plain; charset=utf-8');
      if (e instanceof SyntaxError) return json(res, 400, { ok: false, message: 'Неверный формат запроса.' });
      console.error(e);
      return send(res, 500, 'Ошибка сервера.', 'text/plain; charset=utf-8');
    }
  }

  const server = cfg.tls ? https.createServer({ cert: fs.readFileSync(cfg.tls.cert), key: fs.readFileSync(cfg.tls.key) }, handle) : http.createServer(handle);
  server.headersTimeout = 20_000;
  server.requestTimeout = 30_000;
  return { server, cfg, store, KINDS, teamKey: () => D().secrets.teamKey };
}

// 4.28: what a file shown inline may be — by its first bytes, not by its name or the type it was sent with.
function sniffViewable(b) {
  if (b.length > 4 && b.toString('latin1', 0, 5) === '%PDF-') return 'application/pdf';
  if (b.length > 8 && b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG') return 'image/png';
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 6 && /^GIF8[79]a$/.test(b.toString('latin1', 0, 6))) return 'image/gif';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return '';
}

// 4.10 (69): «Т из Ганта», variant №1 — the same icon as the Пульт (tools/make-icons.js).
const ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#F26A1F"/><rect x="12" y="14" width="40" height="9" rx="2" fill="#FFFFFF"/><rect x="25" y="27" width="12" height="7" rx="2" fill="#FFFFFF"/><rect x="29" y="38" width="12" height="7" rx="2" fill="#FFFFFF" opacity=".85"/><rect x="25" y="49" width="12" height="5" rx="2" fill="#FFFFFF" opacity=".7"/></svg>';
// Network-first service worker: makes the cabinet installable on a phone; nothing is cached for offline use.
const SW = "self.addEventListener('install', e => self.skipWaiting()); self.addEventListener('activate', e => self.clients.claim()); self.addEventListener('fetch', () => {});"
  // 4.32: a push message → a notification; a click opens the page it is about.
  + "self.addEventListener('push', e => { let d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data && e.data.text() }; } e.waitUntil(self.registration.showNotification(d.title || 'Мой Тандем', { body: d.body || '', icon: '/icon.svg', badge: '/icon.svg', data: { url: d.url || '/' } })); });"
  + "self.addEventListener('notificationclick', e => { e.notification.close(); const url = (e.notification.data && e.notification.data.url) || '/'; e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => { for (const c of list) if ('focus' in c) { c.navigate(url); return c.focus(); } return self.clients.openWindow(url); })); });";
// 4.32: the button «Получать уведомления»: asks the browser, subscribes, gives the subscription to the cabinet.
const PUSH_JS = `(() => {
  const b = document.getElementById('push-on');
  if (!b || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window) || Notification.permission === 'denied') return;
  const toBytes = s => { const t = (s + '='.repeat((4 - s.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(t), c => c.charCodeAt(0)); };
  const save = sub => { const j = sub.toJSON(); return fetch('/c/push', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ csrf: b.dataset.csrf, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth }) }); };
  navigator.serviceWorker.ready.then(async reg => {
    const had = await reg.pushManager.getSubscription();
    if (had && Notification.permission === 'granted') { save(had).catch(() => {}); return; }
    b.hidden = false;
    b.addEventListener('click', async () => {
      b.disabled = true;
      try {
        if (await Notification.requestPermission() !== 'granted') { b.textContent = 'Уведомления запрещены в браузере'; return; }
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(b.dataset.key) });
        await save(sub);
        b.textContent = '🔔 Уведомления включены';
        setTimeout(() => { b.hidden = true; }, 2500);
      } catch (e) { b.textContent = 'Не удалось включить уведомления'; b.disabled = false; }
    });
  });
})();`;

// 1.14: a live page. Waits on /c/wait; when the version of the page moved, loads it again and puts the new content in
// place: the scroll, open blocks and what the person has typed stay. While the person types in a field, nothing is
// swapped — a bar «Есть новое» waits for the field to be left (or for a click on it).
const LIVE_JS = `(() => {
  const meta = document.querySelector('meta[name="cab-live"]');
  if (!meta || !window.fetch || !window.DOMParser) return;
  const pid = meta.dataset.p || '';
  let v = meta.dataset.v, delay = 3000, ctl = null, stale = false, bar = null, loading = false;
  const FIELDS = 'textarea, select, input:not([type=hidden]):not([type=submit]):not([type=button])';
  const typing = () => { const a = document.activeElement; return !!a && a.matches && a.matches('textarea, input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button]), select'); };
  const keyOf = (el, i) => (el.form ? el.form.getAttribute('action') || '' : '') + '|' + (el.name || '') + '|' + i;
  const kept = root => {
    const out = new Map(), seen = {};
    for (const el of root.querySelectorAll(FIELDS)) {
      const k0 = keyOf(el, 0); seen[k0] = (seen[k0] || 0) + 1;
      const dirty = el.type === 'checkbox' || el.type === 'radio' ? el.checked !== el.defaultChecked
        : el.tagName === 'SELECT' ? [...el.options].some(o => o.selected !== o.defaultSelected) : el.value !== el.defaultValue;
      if (dirty) out.set(keyOf(el, seen[k0]), el.type === 'checkbox' || el.type === 'radio' ? { checked: el.checked } : { value: el.value });
    }
    return out;
  };
  const restore = (root, map) => {
    const seen = {};
    for (const el of root.querySelectorAll(FIELDS)) {
      const k0 = keyOf(el, 0); seen[k0] = (seen[k0] || 0) + 1;
      const x = map.get(keyOf(el, seen[k0]));
      if (!x) continue;
      if ('checked' in x) el.checked = x.checked; else el.value = x.value;
    }
  };
  const swappable = el => el.nodeType === 1 && el.tagName !== 'SCRIPT' && el.id !== 'push-on' && el.id !== 'cab-live-bar';
  async function apply() {
    if (loading) return;
    loading = true;
    try {
      const r = await fetch(location.pathname + location.search, { credentials: 'same-origin', cache: 'no-store' });
      if (r.redirected || !r.ok) { location.reload(); return; }
      const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
      const m2 = doc.querySelector('meta[name="cab-live"]');
      if (!m2) { location.reload(); return; }
      const fields = kept(document.body);
      const a = typing() ? document.activeElement : null;
      const focusKey = a ? [...document.body.querySelectorAll(FIELDS)].filter(e => keyOf(e, 0) === keyOf(a, 0)).indexOf(a) : -1;
      const focus = a ? { k0: keyOf(a, 0), i: focusKey, s: a.selectionStart, e: a.selectionEnd } : null;
      const opened = new Set([...document.querySelectorAll('details[open] > summary')].map(x => x.textContent.trim()));
      const scrolls = ['.cl', '.side'].map(sel => [...document.querySelectorAll(sel)].map(e => e.scrollTop));
      const y = window.scrollY;
      const first = [...document.body.children].find(e => e.tagName === 'SCRIPT' || e.id === 'push-on') || null;
      for (const el of [...document.body.children]) if (swappable(el)) el.remove();
      for (const el of [...doc.body.children]) if (swappable(el)) document.body.insertBefore(document.adoptNode(el), first);
      // Blocks switch by :target, and a new element is not the target: point the address at it again (no history entry).
      const h = location.hash;
      if (h.length > 1) { const u = location.pathname + location.search; history.replaceState(history.state, '', u); location.replace(u + h); }
      restore(document.body, fields);
      for (const d of document.querySelectorAll('details')) { const sm = d.querySelector(':scope > summary'); if (sm && opened.has(sm.textContent.trim())) d.open = true; }
      ['.cl', '.side'].forEach((sel, i) => [...document.querySelectorAll(sel)].forEach((e, j) => { if (scrolls[i][j] != null) e.scrollTop = scrolls[i][j]; }));
      window.scrollTo(0, y);
      if (focus) {
        const el = [...document.body.querySelectorAll(FIELDS)].filter(e => keyOf(e, 0) === focus.k0)[focus.i];
        if (el) { el.focus({ preventScroll: true }); try { if (focus.s != null) el.setSelectionRange(focus.s, focus.e); } catch (x) { /* not a text field */ } }
      }
      v = m2.dataset.v;
      stale = false;
      if (bar) { bar.remove(); bar = null; }
    } catch (e) { /* the next wait tries again */ } finally { loading = false; }
  }
  function news() {
    if (!typing()) return apply();
    stale = true;
    if (bar) return;
    bar = document.createElement('button');
    bar.type = 'button'; bar.id = 'cab-live-bar';
    bar.textContent = 'Есть новое — показать';
    bar.setAttribute('style', 'position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:60;border:0;background:#F26A1F;color:#fff;padding:9px 16px;font:inherit;font-weight:700;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.18)');
    bar.addEventListener('mousedown', e => e.preventDefault()); // the field keeps the text and the focus
    bar.addEventListener('click', () => apply());
    document.body.appendChild(bar);
  }
  document.addEventListener('focusout', () => setTimeout(() => { if (stale && !typing()) apply(); }, 150));
  async function loop() {
    for (;;) {
      ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 40000);
      try {
        const r = await fetch('/c/wait?p=' + encodeURIComponent(pid) + '&v=' + encodeURIComponent(v), { credentials: 'same-origin', cache: 'no-store', signal: ctl.signal });
        if (r.status === 401) { location.reload(); return; }
        const j = r.ok ? await r.json() : null;
        if (!j || j.v == null) throw new Error('bad');
        delay = 3000;
        if (String(j.v) !== String(v)) { v = String(j.v); await news(); }
      } catch (e) {
        if (!(e && e.name === 'AbortError')) { await new Promise(res => setTimeout(res, delay)); delay = Math.min(delay * 2, 30000); }
      } finally { clearTimeout(t); }
    }
  }
  // Back to the tab (a phone woke up): ask at once instead of waiting out a wait the system may have frozen.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && ctl) ctl.abort(); });
  loop();
})();`;

module.exports = { createServer, hashPassword, checkPassword, newPassword, VERSION };

if (require.main === module) {
  if (process.argv.includes('--new-key')) {
    // Replaces the team key: the old one stops working, every «Пульт» needs the new one.
    const cfg = loadConfig();
    const store = openStore(cfg.dataDir);
    store.data.secrets.teamKey = token(32);
    store.save(true);
    console.log(`Новый ключ команды: ${store.data.secrets.teamKey}`);
    process.exit(0);
  }
  const { server, cfg, store, teamKey } = createServer();
  server.listen(cfg.port, cfg.host, () => {
    console.log(`Кабинет заказчика ${VERSION}: ${cfg.tls ? 'https' : 'http'}://${cfg.host}:${cfg.port}`);
    console.log(`Данные: ${store.file}`);
    console.log(`Ключ команды (вставьте в «Пульт» → Настройки → Кабинет заказчика): ${teamKey()}`);
  });
  const stop = () => { store.flush(); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 2000).unref(); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
