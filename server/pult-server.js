#!/usr/bin/env node
'use strict';
// «Сервер Пульта»: the shared base of the team. Node.js 20+, no dependencies.
// The data are the same as in a Пульт's own file; the same rules (src/core/handlers.js, chats.js, access.js) run
// here for the person who sent the request, so what someone may not see is never sent to their computer.
//   Accounts: login + password (scrypt); the GIP invites people (one-time code), turns them off.
//   Пульт / browser: GET /api/view — their part of the base; POST /api/rpc — every change; GET /api/wait — live updates.
//   Files: /api/files (attached to requests, cards, source data). Copies: every night, 30 days; the GIP downloads one any time.
//   The customer cabinet runs inside (server/cabinet-server.js) and is fed from this base (see cabinetOnBase).
// Run:  node pult-server.js      (config: config.json next to it, or env; see server/README.md)
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');

const VERSION = '1.36.0';
// The version of the exchange with Пульты (src/core/remote-client.js: PROTOCOL). MIN_CLIENT — the oldest one this
// server still accepts: raise it when old Пульты would write something the server no longer understands.
// 2 (4.22): remarks and letters are collections of their own — an older Пульт would edit the old copies inside projects.
const PROTOCOL = 3, MIN_CLIENT = 2; // 3 (4.26): the roles table; older Пульты still work (the server enforces it)
const UPDATE_MAX = 300 * 1024 * 1024;
const LIB = fs.existsSync(path.join(__dirname, 'lib')) ? path.join(__dirname, 'lib') : path.join(__dirname, '..', 'src');
const SC = require(path.join(LIB, 'core', 'store-core.js'));
const L = require(path.join(LIB, 'renderer', 'logic.js'));
const A = require(path.join(LIB, 'renderer', 'access.js'));
const Composition = require(path.join(LIB, 'renderer', 'composition.js'));
const JournalDiff = require(path.join(LIB, 'core', 'journal-diff.js'));
const createCore = require(path.join(LIB, 'core', 'handlers.js'));
const createChats = require(path.join(LIB, 'core', 'chats.js'));
const TOTP = require('./totp'); // 1.29: its QR code (for «Войти на телефоне»)
const Party = require(path.join(LIB, 'core', 'party.js'));
const SqliteBase = require('./sqlite-base.js'); // 4.34: the base in SQLite

/* ---------------- config ---------------- */
function loadConfig(overrides = {}) {
  const file = overrides.configFile || process.env.PULT_CONFIG || path.join(__dirname, 'config.json');
  let fromFile = {};
  if (fs.existsSync(file)) fromFile = JSON.parse(fs.readFileSync(file, 'utf8'));
  const env = process.env;
  return {
    port: Number(env.PULT_PORT || fromFile.port || 8090),
    host: env.PULT_HOST || fromFile.host || '127.0.0.1',
    dataDir: path.resolve(__dirname, env.PULT_DATA || fromFile.dataDir || 'data'),
    name: fromFile.name || 'Сервер Пульта',
    publicUrl: env.PULT_PUBLIC_URL || fromFile.publicUrl || '',
    cabinetUrl: env.PULT_CABINET_URL || fromFile.cabinetUrl || '',  // what customers open (shown in Пульт)
    cabinetPort: Number(env.PULT_CABINET_PORT || fromFile.cabinetPort || 0), // 0 — no built-in cabinet
    trustProxy: !!(env.PULT_TRUST_PROXY || fromFile.trustProxy),
    sessionDays: Number(fromFile.sessionDays || 60),
    backupDays: Number(fromFile.backupDays || 30),
    updateRepo: env.PULT_UPDATE_REPO || fromFile.updateRepo || '', // 4.42: where the signed releases are (owner/repo)
    updateFetch: null, // tests: a stand-in for fetch to GitHub
    updateKey: '',     // tests: their own public key
    linkFetch: null,   // tests: a stand-in for opening a page (link cards)
    pushSubject: fromFile.pushSubject || '', // 1.36: who sends the pushes (mailto:… or https://…); by default publicUrl
    webDir: fromFile.webDir || path.join(__dirname, 'web'),
    rendererDir: fromFile.rendererDir || path.join(LIB, 'renderer'),
    ...overrides,
  };
}

/* ---------------- small helpers ---------------- */
const token = (n = 24) => crypto.randomBytes(n).toString('base64url');
const sha = s => crypto.createHash('sha256').update(String(s)).digest('base64url');
function hashPassword(pw, salt = crypto.randomBytes(16)) {
  const hash = crypto.scryptSync(String(pw), salt, 32);
  return { salt: salt.toString('base64'), hash: hash.toString('base64') };
}
function checkPassword(pw, rec) {
  if (!rec?.salt || !rec?.hash) return false;
  const hash = crypto.scryptSync(String(pw), Buffer.from(rec.salt, 'base64'), 32);
  const want = Buffer.from(rec.hash, 'base64');
  return want.length === hash.length && crypto.timingSafeEqual(hash, want);
}
// Codes people type: no 0/O/1/l.
function newCode(len = 8) {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return [...crypto.randomBytes(len)].map(b => abc[b % abc.length]).join('');
}
function writeAtomic(file, text) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}
const readJson = (file, dflt) => { try { return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : dflt; } catch (e) { throw new Error(`Файл ${file} повреждён: ${e.message}`); } };
const today = () => L.todayStr();

/* ---------------- the base: data.sqlite (4.34; was data.json + journal.jsonl) + accounts.json ---------------- */
function openBase(dir) {
  fs.mkdirSync(path.join(dir, 'backups'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'attachments'), { recursive: true });
  const accFile = path.join(dir, 'accounts.json');
  const db = SqliteBase.openBase(dir, { collections: SC.COLLECTIONS });
  if (db.warning) console.error(db.warning);
  const raw = db.load();
  // Which records changed since the last write: only they go to the base (col \u0001 id → [col, id]).
  const changed = new Map();
  let full = false;
  const mark = op => changed.set(op.col + '\u0001' + op.id, [op.col, op.id]);
  const store = {
    data: raw ? SC.fromParsed(raw) : SC.emptyData(),
    // Starts from the clock, not 0: after a restart a Пульт's remembered number can never match by chance.
    rev: Date.now(),
    snapshot() { return SC.snapshot(this.data); },
    apply(op) { SC.applyOp(this.data, op); mark(op); this.save(); },
    applyAll(ops) { let n = 0; try { for (const op of ops) { SC.applyOp(this.data, op); mark(op); n++; } } finally { if (n) this.save(); } },
    replaceAll(data) { this.data = data; full = true; this.save(); },
    save() { this.rev++; dirty = true; if (!timer) timer = setTimeout(flush, 300); wake(); },
  };
  let dirty = false, timer = null;
  // At most 0.3 s after the first unsaved change (a steady stream of changes must not postpone it).
  function flush() {
    clearTimeout(timer); timer = null;
    if (!dirty) return;
    dirty = false;
    if (full) { full = false; changed.clear(); db.replace(store.data); return; }
    const puts = [], dels = [];
    for (const [col, id] of changed.values()) {
      const doc = store.data[col]?.[id];
      if (doc) puts.push([col, id, JSON.stringify(doc)]); else dels.push([col, id]);
    }
    changed.clear();
    db.write({ puts, dels });
  }
  const journal = {
    append(entries, meta) {
      if (!entries.length) return;
      db.journalAppend(JournalDiff.batchLines(entries, meta));
    },
    // Newest first, as the Rust journal_read does.
    async read({ since = '' } = {}) { return db.journalRead({ since, limit: 3000 }); },
  };
  // accounts: { byUser: { userId: { login, pw, disabled, createdAt } }, sessions: { sha(token): { userId, device, created, seen } },
  //             invites: { code: { userId, until, by } }, setupCode, grants }
  const acc = readJson(accFile, null) || { byUser: {}, sessions: {}, invites: {}, setupCode: newCode(10) };
  const saveAcc = () => writeAtomic(accFile, JSON.stringify(acc, null, 1));
  if (!fs.existsSync(accFile)) saveAcc();
  // Waiting clients (GET /api/wait): answered as soon as the base changes.
  const waiters = new Set(), listeners = new Set();
  function wake() { for (const w of waiters) w(); waiters.clear(); for (const l of listeners) l(); }
  return { store, journal, acc, saveAcc, flush, waiters, listeners, wake, dir, db };
}

/* ---------------- nightly copies: backups/data-YYYY-MM-DD.json (the base as JSON — readable by any Пульт), kept N days ---------------- */
function backupNow(base, days) {
  base.flush();
  const dir = path.join(base.dir, 'backups'), d = today();
  const file = path.join(dir, `data-${d}.json`);
  writeAtomic(file, base.db.exportJson());
  // 4.44: the journal of changes and the logins of people go with it. A disk lost with the base alone means inviting
  // everyone again and an empty «Журнал». The logins hold password hashes: readable by the service only.
  writeAtomic(path.join(dir, `journal-${d}.jsonl.gz`), zlib.gzipSync(base.db.journalText()));
  const accFile = path.join(base.dir, 'accounts.json');
  if (fs.existsSync(accFile)) {
    const copy = path.join(dir, `accounts-${d}.json`);
    writeAtomic(copy, fs.readFileSync(accFile));
    fs.chmodSync(copy, 0o600);
  }
  base.db.checkpoint();
  const keep = Date.now() - days * 864e5;
  for (const name of fs.readdirSync(dir)) {
    const m = /^(?:data|accounts)-(\d{4}-\d{2}-\d{2})\.json$|^journal-(\d{4}-\d{2}-\d{2})\.jsonl\.gz$/.exec(name);
    const day = m && (m[1] || m[2]);
    if (day && Date.parse(day) < keep) fs.rmSync(path.join(dir, name), { force: true });
  }
  return file;
}

/* ---------------- HTTP plumbing ---------------- */
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > limit) { reject(Object.assign(new Error('too big'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
// The desktop app's window has its own origin (tauri://localhost, http://tauri.localhost): it may call the API
// with its token. Browsers on other sites may not.
const ALLOWED_ORIGINS = new Set(['tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost']);
function cors(req, res, cfg) {
  const o = req.headers.origin;
  if (!o) return;
  if (ALLOWED_ORIGINS.has(o) || (cfg.publicUrl && o === new URL(cfg.publicUrl).origin) || cfg.devOrigins?.includes(o)) {
    res.setHeader('Access-Control-Allow-Origin', o);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-File-Name, X-File-Type, X-File-Id, X-Pult-Protocol, X-Update-Version');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '600');
  }
}
const SEC_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' };
function json(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SEC_HEADERS });
  res.end(body);
}
function send(res, status, body, type = 'text/html; charset=utf-8', extra = {}) {
  res.writeHead(status, { 'Content-Type': type, ...SEC_HEADERS, ...extra });
  res.end(body);
}

/* ---------------- the server ---------------- */
function createServer(cfgIn = {}) {
  const cfg = loadConfig(cfgIn);
  const base = openBase(cfg.dataDir);
  const { store, journal, acc, saveAcc } = base;

  // The rules run for one person at a time: `actor` is who sent the request being answered.
  let actor = null;
  const settings = { get: k => (k === 'userId' ? actor : undefined), set: () => {} };
  const core = createCore({ store, journal, settings, A, L, Composition, diffBatch: JournalDiff.diffBatch, StoreError: SC.StoreError });
  // 4.22: remarks and letters out of the project records (a copy, once; see handlers.js migrateDocs).
  try { const n = core.migrateDocs(); if (n) console.log(`Замечания экспертизы и письма перенесены в свои коллекции: ${n} записей.`); }
  catch (e) { console.error('Перенос замечаний и писем не удался:', e); }
  const chats = createChats({ store, A, currentUser: () => core.currentUser() });
  // One request's rules at a time (some are async, e.g. the journal and the cabinet): no mixing of actors.
  let queue = Promise.resolve();
  // The shared rules fall back to «the first GIP» when the current user is unknown — on a server that must never
  // happen, so a person who is gone (deleted, or no such id) gets an error instead.
  function asUser(userId, fn) {
    const run = queue.then(async () => {
      const u = store.data.users[userId];
      if (!u || u.deletedAt) throw Object.assign(new Error('gone'), { status: 401 });
      actor = userId;
      try { return await fn(); } finally { actor = null; }
    });
    queue = run.catch(() => {});
    return run;
  }

  // Inside a request's turn: a part of it as another person (the customer page is always built as the GIP sees it).
  async function inTurnAs(userId, fn) {
    const was = actor;
    actor = userId;
    try { return await fn(); } finally { actor = was; }
  }

  // 4.9.2: requisites by INN from DaData. The key is the team's, entered by the GIP, kept here only (party.json, not in
  // the base and its copies); cfg.dadataKey (config.json) works too. Lookups run outside the queue of rules.
  const partyFile = path.join(cfg.dataDir, 'party.json');
  let partyKey = String(readJson(partyFile, {})?.key || cfg.dadataKey || '');
  const party = Party.createParty({
    key: {
      get: async () => partyKey,
      set: async k => { partyKey = k; writeAtomic(partyFile, JSON.stringify({ key: k })); try { fs.chmodSync(partyFile, 0o600); } catch { /* Windows */ } },
    },
    http: async req => {
      const r = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body, signal: AbortSignal.timeout(15_000) });
      return { status: r.status, body: await r.text() };
    },
  });

  // 4.29: the team's own neural network (a local model on an office computer), reached through an «AI node».
  const ai = require('./ai-hub.js')({ dataDir: cfg.dataDir });

  // 65: the Пульт installer for everyone (version, size, SHA-256 and, from GitHub, the signature — the Пульт checks
  // the file by them). 4.42: the server takes the signed releases from GitHub by itself (server/update-hub.js).
  const updDir = path.join(cfg.dataDir, 'updates');
  const updates = require('./update-hub.js')({ dataDir: cfg.dataDir, serverVersion: VERSION, repo: cfg.updateRepo || undefined, ...(cfg.updateFetch ? { fetchImpl: cfg.updateFetch } : {}), ...(cfg.updateKey ? { keyB64: cfg.updateKey } : {}), onChange: () => store.save() });
  const pultUpdate = () => updates.released();
  // 4.43: cards of links in chats (title and site of the page; inner addresses never opened).
  const links = require('./link-preview.js').createLinkPreview(cfg.linkFetch ? { fetchPage: cfg.linkFetch } : {});

  /* ----- who is asking ----- */
  const sessionDays = cfg.sessionDays;
  function whoIs(req) {
    const h = String(req.headers.authorization || '');
    const t = h.startsWith('Bearer ') ? h.slice(7) : '';
    if (!t) return null;
    const s = acc.sessions[sha(t)];
    if (!s) return null;
    if (Date.now() - Date.parse(s.seen) > sessionDays * 864e5) { delete acc.sessions[sha(t)]; saveAcc(); return null; }
    const a = acc.byUser[s.userId], u = store.data.users[s.userId];
    if (!a || a.disabled || !u || u.deletedAt) return null;
    // «Last seen» is written at most once an hour.
    if (Date.now() - Date.parse(s.seen) > 3600e3) { s.seen = new Date().toISOString(); saveAcc(); }
    return { userId: s.userId, user: { ...u, id: s.userId }, sessionKey: sha(t) };
  }
  const LAT = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' };
  function autoLogin(name, userId) {
    let base = [...String(name || '').trim().split(/\s+/)[0].toLowerCase()].map(ch => LAT[ch] ?? (/[a-z0-9]/.test(ch) ? ch : '')).join('').slice(0, 24);
    if (base.length < 3) base += 'pult'; // the login rule wants three or more
    for (let i = 1; i < 100; i++) { const l = i === 1 ? base : base + i; if (!loginTaken(l, userId)) return l; }
    return base + crypto.randomBytes(2).toString('hex');
  }
  // 1.29: «Войти на телефоне» — one-time links for 3 minutes, kept in memory (a restart simply makes them stale).
  const pairs = new Map(); // sha(token) → { userId, until }
  function openSession(userId, device) {
    const t = token(32), now = new Date().toISOString();
    acc.sessions[sha(t)] = { userId, device: String(device || '').slice(0, 80), created: now, seen: now };
    saveAcc();
    return t;
  }
  // Brute force: 10 wrong passwords from one address → 10 minutes of «подождите».
  const fails = new Map();
  // Behind Caddy the LAST X-Forwarded-For entry is the address Caddy saw; earlier ones are whatever the client wrote
  // (4.9.3 — the first one let anyone pick a new «address» for every guess).
  const clientIp = req => (cfg.trustProxy ? String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() : '') || req.socket.remoteAddress || '';
  // Keys: an address («1.2.3.4») or a login («login:volkov»). A login gets 10 wrong passwords in 10 minutes from any
  // number of addresses (4.9.3): guessing one person's password from many machines stops too.
  function tooMany(ip) { const f = fails.get(ip); return f && f.n >= 10 && Date.now() - f.at < 10 * 60e3; }
  function failed(ip) {
    if (fails.size > 10000) for (const [k, f] of fails) if (Date.now() - f.at > 10 * 60e3) fails.delete(k);
    const f = fails.get(ip) || { n: 0, at: 0 }; if (Date.now() - f.at > 10 * 60e3) f.n = 0; f.n++; f.at = Date.now(); fails.set(ip, f); }

  const LOGIN_RE = /^[A-Za-z0-9._@-]{3,60}$/;
  const loginTaken = (login, except = '') => Object.entries(acc.byUser).some(([uid, a]) => uid !== except && a.login.toLowerCase() === String(login).toLowerCase());
  function checkNewAccount(login, password) {
    if (!LOGIN_RE.test(String(login || ''))) return 'Логин — от 3 знаков: латинские буквы, цифры, точка, дефис, @.';
    if (String(password || '').length < 8) return 'Пароль — не короче 8 знаков.';
    return null;
  }

  /* ----- the view of one person, with the rights the GIP gave ----- */
  // Called inside asUser (actor already set to the same person).
  function viewOf(userId) {
    const was = actor;
    actor = userId;
    try { return core.userView(); } finally { actor = was; }
  }

  /* ----- conflicts: two people changed the same field (offline, or at the same moment) ----- */
  // The client sends, for an update, the values it saw before its change (`prev`). A field that someone else
  // changed meanwhile — and that this change would overwrite with something else — is a conflict: the person chooses.
  const NO_CONFLICT = new Set(['notify', 'seen', 'updatedAt', 'history', 'comments']);
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  function conflictsOf(ops, prev) {
    const out = [];
    if (!prev || typeof prev !== 'object') return out;
    for (const o of ops) {
      if (o?.type !== 'update' || !o.data) continue;
      const had = prev[`${o.col}/${o.id}`];
      const cur = store.data[o.col]?.[o.id];
      if (!had || !cur) continue;
      for (const [k, mine] of Object.entries(o.data)) {
        if (NO_CONFLICT.has(k) || !(k in had)) continue;
        if (!same(cur[k], had[k]) && !same(cur[k], mine)) out.push({ col: o.col, id: o.id, field: k, mine, theirs: cur[k], was: had[k] });
      }
    }
    return out;
  }
  // History is a log: what others added meanwhile stays, the client's new items go after it.
  function mergeLogs(ops, prev) {
    for (const o of ops) {
      if (o?.type !== 'update' || !o.data) continue;
      const had = prev?.[`${o.col}/${o.id}`], cur = store.data[o.col]?.[o.id];
      for (const k of ['history', 'comments']) {
        if (!Array.isArray(o.data[k]) || !Array.isArray(had?.[k]) || !Array.isArray(cur?.[k]) || same(cur[k], had[k])) continue;
        const added = o.data[k].slice(had[k].length);
        o.data[k] = [...cur[k], ...added];
      }
    }
  }
  // A «set» of an existing record by someone who does not see all of it keeps what was hidden from them.
  function keepHidden(ops, me) {
    for (const o of ops) {
      if (o?.type !== 'set' || !o.data) continue;
      const cur = store.data[o.col]?.[o.id];
      if (!cur) continue;
      if (o.col === 'tasks' && !A.canSeeTaskMoney(me, cur, store.data.projects)) for (const f of A.MONEY_FIELDS) if (f in cur && !(f in o.data)) o.data[f] = cur[f];
      // 4.54: the share of the customer's contract is the project GIP's; the rates and their history are the cost.
      if (o.col === 'tasks' && !A.seesProjectCost(me, cur.projectId && store.data.projects[cur.projectId] && { ...store.data.projects[cur.projectId], id: cur.projectId })) for (const f of A.COST_FIELDS) if (f in cur && !(f in o.data)) o.data[f] = cur[f];
      if (o.col === 'users' && !A.canSeeCost(me)) for (const f of ['rate', 'rates']) if (f in cur && !(f in o.data)) o.data[f] = cur[f];
      if (o.col === 'projects' && !A.seesProjectMoney(me, cur)) for (const f of ['contract', 'payments', 'bills']) if (f in cur && !(f in o.data)) o.data[f] = cur[f];
      if (o.col === 'contractors') for (const f of ['requisites']) if (f in cur && !(f in o.data)) o.data[f] = cur[f];
      if (o.col === 'orgs' && !A.isGip(me)) for (const f of Object.keys(cur)) if (!(f in o.data)) o.data[f] = cur[f]; // a non-GIP sees a part of a counterparty
    }
  }

  // 4.57: who has which card open right now — kept in memory only; a mark lives 45 s unless renewed.
  const presence = new Map(); // userId → { taskId, editing, ts }
  const PRESENCE_TTL = 45 * 1000;
  function presenceNote(me, taskId, editing) {
    const now = Date.now();
    for (const [k, v] of presence) if (now - v.ts > PRESENCE_TTL) presence.delete(k);
    const id = typeof taskId === 'string' ? taskId.slice(0, 80) : '';
    const t = id ? store.data.tasks[id] : null;
    if (!t || t.deletedAt || !A.canSeeTask(me.user, t, store.snapshot().users, null, store.data.projects)) { presence.delete(me.user.id); return { ok: true, others: [] }; }
    presence.set(me.user.id, { taskId: id, editing: !!editing, ts: now });
    const others = [...presence].filter(([uid, v]) => uid !== me.user.id && v.taskId === id)
      .map(([uid, v]) => ({ userId: uid, name: store.data.users[uid]?.name || '', editing: v.editing, ts: new Date(v.ts).toISOString() }))
      .filter(x => x.name);
    return { ok: true, others };
  }

  /* ----- what a Пульт may call (POST /api/rpc { fn, args }) ----- */
  const RPC = {
    presence: (me, taskId, editing) => presenceNote(me, taskId, editing),
    write: (me, ops, meta, prev) => {
      const list = Array.isArray(ops) ? ops : [ops];
      if (list.length > 500) return { ok: false, message: 'Слишком много изменений за раз.' };
      if (!(meta && meta.force)) {
        const c = conflictsOf(list, prev);
        if (c.length) return { ok: false, conflict: c, message: 'Пока вы правили, это же поле изменил другой человек.' };
      }
      mergeLogs(list, prev);
      keepHidden(list, me.user);
      return core.write(list, { action: meta?.action, undo: meta?.undo });
    },
    taskSeen: (me, id) => core.taskSeen(id),
    addComment: (me, id, text) => core.taskComment(id, text),
    editComment: (me, id, cid, text) => core.taskCommentEdit(id, cid, text),
    thankComment: (me, id, cid) => core.taskThank(id, cid),
    reactComment: (me, id, cid, kind) => core.taskReact(id, cid, kind),
    clearDemo: me => core.demoClear(),
    getJournal: (me, since) => core.journalGet({ since }),
    chatSend: (me, chatId, text, projectId, files) => chats.send(chatId, text, projectId, files),
    chatEdit: (me, chatId, msgId, text) => chats.edit(chatId, msgId, text),
    chatSeen: (me, chatId) => chats.seen(chatId),
    chatReact: (me, chatId, msgId, kind) => chats.react(chatId, msgId, kind),
    chatDirect: (me, uid) => chats.direct(uid),
    chatCreate: (me, input) => chats.create(input),
    chatUpdate: (me, chatId, input) => chats.update(chatId, input),
    chatLeave: (me, chatId) => chats.leave(chatId),
    chatSeedDemo: me => chats.seedDemo(),
    // 1.36: push notifications to the phones and browsers of the team (server/pult-push.js).
    pushKey: () => ({ ok: true, key: push.publicKey() }),
    pushSubscribe: (me, sub, device) => push.subscribe(me, sub, device),
    pushUnsubscribe: (me, endpoint) => push.unsubscribe(me, endpoint),
    pushPrefs: (me, patch) => push.prefs(me, patch),
    // Accounts — the GIP: who has a login, invitations, turning off, the devices someone is signed in on.
    accounts: me => {
      if (!A.canManageUsers(me.user)) return { ok: false, message: 'Входом в Пульт управляет ГИП.' };
      const list = Object.values(store.data.users).length ? store.snapshot().users.filter(u => !u.deletedAt).map(u => {
        const a = acc.byUser[u.id];
        const inv = Object.entries(acc.invites).find(([, i]) => i.userId === u.id && Date.parse(i.until) > Date.now());
        const devices = Object.values(acc.sessions).filter(s => s.userId === u.id).map(s => ({ device: s.device, seen: s.seen }));
        return { userId: u.id, name: u.name, role: u.role, login: a?.login || '', disabled: !!a?.disabled, invite: inv ? { code: inv[0], until: inv[1].until } : null, devices };
      }) : [];
      return { ok: true, accounts: list, server: { name: cfg.name, version: VERSION, publicUrl: cfg.publicUrl } };
    },
    inviteCreate: (me, userId) => {
      if (!A.canManageUsers(me.user)) return { ok: false, message: 'Приглашает ГИП.' };
      const u = store.data.users[userId];
      if (!u || u.deletedAt) return { ok: false, message: 'Человек не найден.' };
      for (const [c, i] of Object.entries(acc.invites)) if (i.userId === userId) delete acc.invites[c];
      const code = newCode(8);
      acc.invites[code] = { userId, until: new Date(Date.now() + 7 * 864e5).toISOString(), by: me.userId };
      saveAcc();
      return { ok: true, code, until: acc.invites[code].until, link: cfg.publicUrl ? `${cfg.publicUrl.replace(/\/$/, '')}/join/${code}` : '' };
    },
    accountDisable: (me, userId, off) => {
      if (!A.canManageUsers(me.user)) return { ok: false, message: 'Отключает ГИП.' };
      if (userId === me.userId) return { ok: false, message: 'Себя отключить нельзя.' };
      const a = acc.byUser[userId];
      if (!a) return { ok: false, message: 'У человека ещё нет входа.' };
      a.disabled = off !== false;
      if (a.disabled) for (const [k, s] of Object.entries(acc.sessions)) if (s.userId === userId) delete acc.sessions[k];
      saveAcc();
      return { ok: true };
    },
    // A new password through a new invitation: the old login stays, the person sets the password again.
    accountReset: (me, userId) => {
      if (!A.canManageUsers(me.user)) return { ok: false, message: 'Сбрасывает ГИП.' };
      const a = acc.byUser[userId];
      if (a) { a.pw = null; for (const [k, s] of Object.entries(acc.sessions)) if (s.userId === userId) delete acc.sessions[k]; }
      saveAcc();
      return RPC.inviteCreate(me, userId);
    },
    // 4.29: the AI node. Status for everyone; turning on / off and the cabinet's assistant — the GIP.
    aiStatus: () => ({ ok: true, ...ai.status() }),
    aiNodeOn: me => {
      if (!A.isGip(store.data.users[me.userId])) return { ok: false, message: 'ИИ-узел включает ГИП.' };
      return { ok: true, key: ai.newKey() };
    },
    aiNodeOff: me => {
      if (!A.isGip(store.data.users[me.userId])) return { ok: false, message: 'ИИ-узел отключает ГИП.' };
      ai.dropKey();
      return { ok: true };
    },
    aiCustomer: (me, on) => {
      if (!A.isGip(store.data.users[me.userId])) return { ok: false, message: 'Помощника в кабинете включает ГИП.' };
      ai.setCustomer(on);
      return { ok: true, ...ai.status() };
    },
    // 4.42: automatic updates — the GIP (or the director) sees and steers them.
    updStatus: me => (A.isGip(store.data.users[me.userId]) ? { ok: true, ...updates.status() } : { ok: false, message: 'Обновлениями управляет ГИП.' }),
    updAuto: (me, opts) => (A.isGip(store.data.users[me.userId]) ? updates.setAuto(opts || {}) : { ok: false, message: 'Обновлениями управляет ГИП.' }),
    updRelease: me => {
      if (!A.isGip(store.data.users[me.userId])) return { ok: false, message: 'Выпускает ГИП.' };
      const r = updates.releaseNext();
      if (r.ok) store.save(); // every Пульт sees the new version in /api/view
      return r;
    },
    updRollback: me => {
      if (!A.isGip(store.data.users[me.userId])) return { ok: false, message: 'Откатывает ГИП.' };
      const r = updates.rollback();
      if (r.ok) store.save();
      return r;
    },
    updServerNow: me => (A.isGip(store.data.users[me.userId]) ? updates.serverNow(me.userId) : { ok: false, message: 'Сервер обновляет ГИП.' }),
    partyKeySet: async (me, k) => {
      if (!A.isGip(store.data.users[me.userId])) return { ok: false, message: 'Ключ DaData вводит ГИП.' };
      const r = await party.setKey(k);
      if (r.ok) store.save(); // every Пульт gets the news in /api/view (server.party)
      return r;
    },
    // 1.29: a QR code on the computer where the person is signed in; the phone that opens it gets its own session.
    pairCreate: (me, base) => {
      const a = acc.byUser[me.userId];
      if (!a || a.disabled) return { ok: false, message: 'Вход отключён ГИПом.' };
      let origin = cfg.publicUrl ? String(cfg.publicUrl).replace(/\/+$/, '') : '';
      if (!origin) { try { const u = new URL(String(base || '')); if (u.protocol === 'https:' || u.protocol === 'http:') origin = u.origin; } catch { /* no address */ } }
      if (!origin) return { ok: false, message: 'Не знаю адрес сервера для телефона.' };
      const now = Date.now();
      for (const [k, x] of pairs) if (x.userId === me.userId || x.until < now) pairs.delete(k);
      const t = token(24), until = now + 3 * 60e3, link = `${origin}/pair/${t}`;
      pairs.set(sha(t), { userId: me.userId, until });
      return { ok: true, link, until: new Date(until).toISOString(), svg: TOTP.qrSvg(link, { px: 5, label: 'QR-код: вход в Пульт на телефоне' }) };
    },
    signOutOthers: me => {
      for (const [k, s] of Object.entries(acc.sessions)) if (s.userId === me.userId && k !== me.sessionKey) delete acc.sessions[k];
      saveAcc();
      return { ok: true };
    },
    // 4.9.3: guessing the current password with a stolen token counts like wrong logins; a new password signs out
    // every other device (a stolen token dies with the old password).
    passwordChange: (me, oldPw, newPw) => {
      const a = acc.byUser[me.userId], key = 'login:' + String(a?.login || '').toLowerCase();
      if (tooMany(key)) return { ok: false, message: 'Слишком много попыток. Подождите 10 минут.' };
      if (!a || !checkPassword(oldPw, a.pw)) { failed(key); return { ok: false, message: 'Текущий пароль неверный.' }; }
      if (String(newPw || '').length < 8) return { ok: false, message: 'Новый пароль — не короче 8 знаков.' };
      a.pw = hashPassword(newPw);
      for (const k of Object.keys(acc.sessions)) if (acc.sessions[k].userId === me.userId && k !== me.sessionKey) delete acc.sessions[k];
      saveAcc();
      return { ok: true, signedOut: true };
    },
    // The whole base for the GIP's own copy (the «second place» of the backups).
    backupGet: me => {
      if (!A.canUseDataTools(me.user)) return { ok: false, message: 'Копию базы скачивает ГИП.' };
      return { ok: true, data: { version: 1, ...store.data }, at: new Date().toISOString() };
    },
    // Restore from a copy (GIP): the whole base is replaced; the current one is kept in backups first.
    backupRestore: (me, data) => {
      if (!A.canUseDataTools(me.user)) return { ok: false, message: 'Восстанавливает ГИП.' };
      let parsed;
      try { parsed = SC.fromBackup(data); } catch (e) { return { ok: false, message: e.message }; }
      if (!parsed.data.users[me.userId]) return { ok: false, message: 'В копии нет вашей учётной записи — восстановление заблокировало бы вход.' };
      base.flush();
      writeAtomic(path.join(base.dir, 'backups', `before-restore-${Date.now()}.json`), base.db.exportJson());
      store.replaceAll(parsed.data);
      core.migrateDocs(); // an older copy: remarks and letters inside projects
      journal.append([{ col: 'users', id: me.userId, kind: 'update', title: 'база', changes: [{ f: 'restore', label: 'Восстановление из копии', to: `${parsed.count} записей` }] }], { action: 'Восстановление из копии', user: me.user.name });
      return { ok: true, count: parsed.count };
    },
  };

  // 4.44: commands that wait for the internet (a page for a link card, GitHub). They never run in the queue of
  // rules: a slow site would hold every other person's request. The rights are checked by the command itself
  // (the person is known and not deleted — whoIs); none of them changes the base.
  const NET_RPC = {
    linkPreview: (me, url) => links.preview(url, me.userId),
    updToken: (me, token) => (A.isGip(store.data.users[me.userId]) ? updates.setToken(token) : { ok: false, message: 'Токен GitHub вводит ГИП.' }),
    updCheck: async me => (A.isGip(store.data.users[me.userId]) ? { ok: true, ...(await updates.check()) } : { ok: false, message: 'Обновлениями управляет ГИП.' }),
    pushTest: me => push.test(me), // 1.36: a test push to my own devices
  };

  /* ----- files: <data>/attachments/<project>/<file id> — the same layout as on a Пульт's computer ----- */
  const ATTACH_MAX = 30 * 1024 * 1024;
  const safeId = id => String(id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  const attachDir = pid => path.join(cfg.dataDir, 'attachments', safeId(pid));
  const projectVisible = (userId, pid) => viewOf(userId).projects.some(p => p.id === pid);

  /* ----- the customer cabinet on this base ----- */
  // 1.34: new customers' messages raise cabRev — the Пульты waiting on /api/wait?cab= take them at once.
  let cabRev = Date.now();
  let push = null;
  const cabinet = cfg.cabinetPort ? require('./cabinet-on-base.js')({ cfg, store, core, asUser, inTurnAs, A, L, LIB, attachDir, acc, ai,
    onBaseChange: fn => base.listeners.add(fn), onFresh: () => { cabRev++; for (const w of base.waiters) w(); base.waiters.clear(); push?.soon(); } }) : null;
  // 1.36: push notifications — looked at a little after every change of the base and every new customer's message.
  push = require('./pult-push.js')({ dataDir: cfg.dataDir, store, A, L,
    sessionAlive: (key, uid) => acc.sessions[key]?.userId === uid && !!acc.byUser[uid] && !acc.byUser[uid].disabled,
    sees: (uid, pid) => projectVisible(uid, pid), cabMessages: () => cabinet?.client?.state?.messages || [],
    subject: cfg.pushSubject || (cfg.publicUrl && /^https:/.test(cfg.publicUrl) ? cfg.publicUrl : 'mailto:noreply@pult.local'),
    ...(cfg.pushSend ? { sendImpl: cfg.pushSend } : {}), ...(cfg.pushDelay != null ? { delayMs: cfg.pushDelay } : {}) });
  base.listeners.add(() => push.soon());
  RPC.cabinet = cabinet ? (me, fn, ...args) => cabinet.call(me, fn, args) : () => ({ ok: false, allowed: false, message: 'Кабинет заказчика на этом сервере не включён.' });

  /* ----- 4.51: MCP — the team's neural network reads with a person's rights and proposes; the project's GIP decides ----- */
  const mcp = require('./mcp.js').createMcp({ dataDir: cfg.dataDir, acc, saveAcc, store, A, L, asUser, view: viewOf, write: (ops, meta) => core.write(ops, meta), comment: (id, text) => core.taskComment(id, text), version: VERSION, writeAtomic });
  RPC.mcpTokens = me => ({ ok: true, on: mcp.on(), url: cfg.publicUrl ? `${cfg.publicUrl.replace(/\/$/, '')}/mcp` : '', tokens: mcp.tokensOf(me.userId), ...(A.isGip(me.user) ? { all: mcp.tokensOf().map(t => ({ ...t, who: store.data.users[t.userId]?.name || '' })) } : {}) });
  RPC.mcpTokenNew = (me, name) => (mcp.on() ? mcp.tokenNew(me.userId, name) : { ok: false, message: 'MCP на этом сервере не включён — его включает ГИП.' });
  RPC.mcpTokenDel = (me, id) => mcp.tokenDel(me, id);
  RPC.mcpSwitch = (me, on) => {
    if (!A.isGip(me.user)) return { ok: false, message: 'MCP включает и выключает ГИП.' };
    mcp.setOn(on !== false);
    store.save(); // every Пульт sees the news in /api/view
    return { ok: true, on: mcp.on() };
  };
  RPC.aiProposalDecide = (me, id, accept) => mcp.decide(me, String(id || ''), !!accept);

  /* ----- web client ----- */
  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
  function staticFile(res, root, rel) {
    const file = path.resolve(root, '.' + path.posix.normalize('/' + rel));
    if (!file.startsWith(path.resolve(root) + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return false;
    send(res, 200, fs.readFileSync(file), MIME[path.extname(file)] || 'application/octet-stream', { 'Cache-Control': 'no-cache' });
    return true;
  }

  // The page of the web version: the interface of Пульт with the browser bridge (server/web/web-api.js) in front.
  let webIndexCache = null;
  // 1.29: the page of an invitation's link on a computer.
  function joinPage(code, origin) {
    const e = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const app = `pult://join/${encodeURIComponent(code)}${origin ? `?server=${encodeURIComponent(origin)}` : ''}`;
    return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self'"><title>Приглашение в Пульт</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#F2F4F7;font:15px/1.5 "Segoe UI",system-ui,sans-serif;color:#1D1E21}
main{background:#fff;border:1px solid #DFE4EA;border-radius:14px;padding:28px 30px;max-width:460px;box-shadow:0 10px 30px rgba(0,0,0,.08)}
h1{margin:0 0 6px;font-size:22px}p{margin:0 0 14px;color:#5E6673}a.b{display:block;text-align:center;text-decoration:none;border-radius:10px;padding:12px 16px;font-weight:600;margin:0 0 10px}
a.p{background:#F26A1F;color:#fff}a.s{border:1px solid #DFE4EA;color:#1D1E21}code{background:#F2F4F7;border-radius:6px;padding:2px 8px;font-size:16px;letter-spacing:.08em}small{color:#5E6673}</style></head>
<body><main><h1>Приглашение в Пульт</h1><p>Код приглашения: <code>${e(code)}</code></p>
<a class="b p" href="${e(app)}">Открыть в Пульте на этом компьютере</a><a class="b s" href="/app/#join=${e(encodeURIComponent(code))}">Войти в браузере</a>
<small>Пульт откроет окно входа с уже вписанными адресом и кодом — останется придумать пароль. Пульта на компьютере нет — попросите у ГИПа установщик; на телефоне откройте эту ссылку там.</small></main></body></html>`;
  }
  function webIndex() {
    if (webIndexCache && !cfg.devOrigins) return webIndexCache;
    let html = fs.readFileSync(path.join(cfg.rendererDir, 'index.html'), 'utf8');
    html = html.replace(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/,
      `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src blob:; frame-src blob:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'">`);
    html = html.replace('<link rel="stylesheet" href="styles.css">', '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#F26A1F"><link rel="manifest" href="manifest.webmanifest"><link rel="icon" href="icon.svg"><link rel="apple-touch-icon" href="icon-192.png"><link rel="stylesheet" href="styles.css"><link rel="stylesheet" href="web.css">');
    html = html.replace('<script src="calendar.js"></script>', '<script src="core/store-core.js"></script>\n<script src="core/remote-client.js"></script>\n<script src="web-api.js"></script>\n<script src="calendar.js"></script>');
    html = html.replace('<script src="feedback-ui.js"></script>', '');
    webIndexCache = html;
    return html;
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    cors(req, res, cfg);
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    try {
      if (p === '/healthz') return json(res, 200, { ok: true, version: VERSION });
      if (await ai.route(req, res, p, { json, readBody })) return; // 4.29: the AI node (its own key, not a person's session)
      if (p === '/mcp') return await mcp.route(req, res, { json, readBody }); // 4.51: its own personal keys, not a session
      // An old Пульт (no header — the first version of the exchange) is told to update instead of writing.
      if (p.startsWith('/api/') && p !== '/api/hello' && Number(req.headers['x-pult-protocol'] ?? 1) < MIN_CLIENT) {
        return json(res, 426, { ok: false, outdated: true, message: `Пульт устарел для сервера ${VERSION} — обновите Пульт.` });
      }
      if (p === '/api/hello') return json(res, 200, { ok: true, name: cfg.name, version: VERSION, protocol: PROTOCOL, minProtocol: MIN_CLIENT, setup: !Object.keys(acc.byUser).length, cabinetUrl: cfg.cabinetUrl || '' });

      /* --- first start: the GIP moves the base from their Пульт (code from the installation) --- */
      if (p === '/api/setup' && req.method === 'POST') {
        if (Object.keys(acc.byUser).length) return json(res, 409, { ok: false, message: 'Сервер уже настроен. Войдите своим логином.' });
        const ip = clientIp(req);
        if (tooMany(ip)) return json(res, 429, { ok: false, message: 'Слишком много попыток. Подождите 10 минут.' });
        const b = JSON.parse((await readBody(req, 64 * 1024 * 1024)).toString('utf8')) || {};
        if (String(b.code || '').trim().toUpperCase() !== acc.setupCode) { failed(ip); return json(res, 403, { ok: false, message: 'Код установки неверный — он показан при установке сервера.' }); }
        const err = checkNewAccount(b.login, b.password);
        if (err) return json(res, 400, { ok: false, message: err });
        let parsed;
        try { parsed = SC.fromBackup(b.data || {}); } catch (e) { return json(res, 400, { ok: false, message: e.message }); }
        const gip = parsed.data.users[b.userId];
        if (!gip || gip.deletedAt || !A.isGip(gip)) return json(res, 400, { ok: false, message: 'Переносить базу должен ГИП: выберите себя пользователем в Пульте.' });
        store.replaceAll(parsed.data);
        core.migrateDocs();
        if (typeof b.journal === 'string' && b.journal.length < 32 * 1024 * 1024) base.db.journalReplace(b.journal);
        acc.byUser[b.userId] = { login: b.login, pw: hashPassword(b.password), createdAt: new Date().toISOString() };
        acc.setupCode = null;
        saveAcc();
        journal.append([{ col: 'users', id: b.userId, kind: 'update', title: gip.name, changes: [{ f: 'server', label: 'База перенесена на сервер', to: `${parsed.count} записей` }] }], { action: 'Перенос базы на сервер', user: gip.name });
        return json(res, 200, { ok: true, token: openSession(b.userId, b.device), count: parsed.count });
      }

      if (p === '/api/login' && req.method === 'POST') {
        const ip = clientIp(req);
        if (tooMany(ip)) return json(res, 429, { ok: false, message: 'Слишком много попыток входа. Подождите 10 минут.' });
        const b = JSON.parse((await readBody(req, 8 * 1024)).toString('utf8')) || {};
        const lkey = 'login:' + String(b.login || '').trim().toLowerCase().slice(0, 60);
        if (tooMany(lkey)) return json(res, 429, { ok: false, message: 'Слишком много неверных паролей для этого логина. Подождите 10 минут.' });
        const hit = Object.entries(acc.byUser).find(([, a]) => a.login.toLowerCase() === String(b.login || '').trim().toLowerCase());
        const ok = hit && hit[1].pw && !hit[1].disabled && checkPassword(b.password, hit[1].pw) && store.data.users[hit[0]] && !store.data.users[hit[0]].deletedAt;
        if (!ok) { failed(ip); if (hit) failed(lkey); return json(res, 401, { ok: false, message: hit?.[1]?.disabled ? 'Вход отключён ГИПом.' : 'Неверный логин или пароль.' }); }
        const u = store.data.users[hit[0]];
        return json(res, 200, { ok: true, token: openSession(hit[0], b.device), me: { id: hit[0], name: u.name, role: u.role } });
      }

      // An invitation: the person sets their login and password once.
      if (p === '/api/join' && req.method === 'POST') {
        const ip = clientIp(req);
        if (tooMany(ip)) return json(res, 429, { ok: false, message: 'Слишком много попыток. Подождите 10 минут.' });
        const b = JSON.parse((await readBody(req, 8 * 1024)).toString('utf8')) || {};
        const code = String(b.code || '').trim().toUpperCase();
        const inv = acc.invites[code];
        if (!inv || Date.parse(inv.until) < Date.now()) { failed(ip); return json(res, 403, { ok: false, message: 'Приглашение не найдено или истекло — попросите ГИПа прислать новое.' }); }
        const u = store.data.users[inv.userId];
        if (!u || u.deletedAt) return json(res, 403, { ok: false, message: 'Этого человека уже нет в команде.' });
        const had = acc.byUser[inv.userId];
        // 1.29: no login typed — one from the surname (Белова → belova, belova2 if taken).
        const login = had?.login || String(b.login || '').trim() || autoLogin(u.name, inv.userId);
        const err = checkNewAccount(login, b.password);
        if (err) return json(res, 400, { ok: false, message: err });
        if (!had && loginTaken(login, inv.userId)) return json(res, 400, { ok: false, message: 'Такой логин уже занят — придумайте другой.' });
        acc.byUser[inv.userId] = { ...(had || {}), login, pw: hashPassword(b.password), disabled: false, createdAt: had?.createdAt || new Date().toISOString() };
        delete acc.invites[code];
        saveAcc();
        return json(res, 200, { ok: true, token: openSession(inv.userId, b.device), login, me: { id: inv.userId, name: u.name, role: u.role } });
      }
      // 1.29: the phone that opened the QR code of «Войти на телефоне» — its own session, nothing to type.
      if (p === '/api/pair' && req.method === 'POST') {
        const ip = clientIp(req);
        if (tooMany(ip)) return json(res, 429, { ok: false, message: 'Слишком много попыток. Подождите 10 минут.' });
        const b = JSON.parse((await readBody(req, 8 * 1024)).toString('utf8')) || {};
        const k = sha(String(b.token || '')), x = pairs.get(k);
        if (!x || x.until < Date.now()) { failed(ip); return json(res, 403, { ok: false, message: 'Ссылка для входа устарела — покажите QR-код на компьютере ещё раз.' }); }
        pairs.delete(k); // one phone per code
        const a = acc.byUser[x.userId], u = store.data.users[x.userId];
        if (!a || a.disabled || !u || u.deletedAt) return json(res, 403, { ok: false, message: 'Вход отключён ГИПом.' });
        return json(res, 200, { ok: true, token: openSession(x.userId, b.device), login: a.login, me: { id: x.userId, name: u.name, role: u.role } });
      }
      if (p.startsWith('/pair/')) {
        res.writeHead(302, { Location: `/app/#pair=${encodeURIComponent(p.slice(6))}` });
        return res.end();
      }
      if (p.startsWith('/join/')) {
        // The link from the invitation. A phone goes straight to the web version with the code filled in; a computer
        // gets a page with «Открыть в Пульте» (pult://, 1.29) and «Войти в браузере».
        const code = decodeURIComponent(p.slice(6)).replace(/[^A-Za-z0-9]/g, '').slice(0, 20);
        if (/Android|iPhone|iPad|iPod|Mobile/i.test(String(req.headers['user-agent'] || ''))) {
          res.writeHead(302, { Location: `/app/#join=${encodeURIComponent(code)}` });
          return res.end();
        }
        const host = String(req.headers.host || '');
        const origin = cfg.publicUrl ? String(cfg.publicUrl).replace(/\/+$/, '') : /^[a-z0-9.:-]+$/i.test(host) ? `https://${host}` : '';
        return send(res, 200, joinPage(code, origin), 'text/html; charset=utf-8', { 'Cache-Control': 'no-store' });
      }

      /* --- the web version (also on a phone) --- */
      if (p === '/' || p === '/app') { res.writeHead(302, { Location: '/app/' }); return res.end(); }
      if (p.startsWith('/app/')) {
        const rel = p.slice(5) || 'index.html';
        if (rel === 'index.html' || rel === '') return send(res, 200, webIndex(), 'text/html; charset=utf-8', { 'Cache-Control': 'no-cache' });
        if (staticFile(res, cfg.webDir, rel) || staticFile(res, cfg.rendererDir, rel) || (rel.startsWith('core/') && staticFile(res, path.join(LIB, 'core'), rel.slice(5)))) return;
        return send(res, 404, 'Не найдено.', 'text/plain; charset=utf-8');
      }

      if (!p.startsWith('/api/')) return send(res, 404, 'Не найдено.', 'text/plain; charset=utf-8');
      const me = whoIs(req);
      if (!me) return json(res, 401, { ok: false, auth: false, message: 'Войдите заново: сеанс закончился или вход отключён.' });

      if (p === '/api/view') {
        const data = await asUser(me.userId, () => core.userView());
        const isGipNow = A.isGip(store.data.users[me.userId]);
        return json(res, 200, { ok: true, rev: store.rev, data, server: { name: cfg.name, version: VERSION, protocol: PROTOCOL, cabinetUrl: cfg.cabinetUrl || '', pult: pultUpdate(), ...(isGipNow ? { pultNext: updates.next() } : {}), party: !!partyKey, ai: { online: ai.online(), customer: ai.customerOn() }, mcp: { on: mcp.on(), proposals: mcp.proposalsFor(me) } } });
      }

      /* --- 4.9.2: requisites by INN (up to 50 at a time) for those who work with counterparties --- */
      if (p === '/api/party' && req.method === 'POST') {
        if (!A.canSeeOrgs(store.data.users[me.userId])) return json(res, 403, { ok: false, message: 'Реквизиты по ИНН — для тех, кому открыты контрагенты.' });
        const b = JSON.parse((await readBody(req, 64 * 1024)).toString('utf8') || '{}') || {};
        const inns = Array.isArray(b.inns) ? b.inns.map(String).filter(x => /^\d{10}$|^\d{12}$/.test(x)) : [];
        if (!inns.length || inns.length > 50) return json(res, 400, { ok: false, message: 'Нужно от 1 до 50 ИНН за раз.' });
        return json(res, 200, { ok: true, results: await party.findMany(inns) });
      }

      /* --- 4.29: «Проверить ИИ» — one question straight to the model, outside the queue of rules (it waits) --- */
      if (p === '/api/ai/test' && req.method === 'POST') {
        if (!A.isGip(store.data.users[me.userId])) return json(res, 403, { ok: false, message: 'Проверяет ГИП.' });
        const b = JSON.parse((await readBody(req, 16 * 1024)).toString('utf8') || '{}') || {};
        try {
          const a = await ai.ask([{ role: 'user', content: `${String(b.text || 'Ответь одним предложением: ты на связи?').slice(0, 500)} /no_think` }], { timeout: 90_000, maxTokens: 200 });
          return json(res, 200, { ok: true, text: a.replace(/<think>[\s\S]*?<\/think>/gi, '').trim() });
        } catch (e) { return json(res, 200, { ok: false, message: e.message }); }
      }

      /* --- 4.31: a draft of the reply to a customer (from the customer's own page and chat) and the GIP's brief --- */
      if ((p === '/api/ai/draft' || p === '/api/ai/brief') && req.method === 'POST') {
        const RAG = require(path.join(LIB, 'core', 'ai-rag.js'));
        const user = store.data.users[me.userId];
        const b = JSON.parse((await readBody(req, 128 * 1024)).toString('utf8') || '{}') || {};
        const today = L.todayStr();
        let messages;
        if (p === '/api/ai/brief') {
          if (!A.isGip(user)) return json(res, 403, { ok: false, message: 'Обзор ИИ — для ГИПа.' });
          const facts = (Array.isArray(b.facts) ? b.facts : []).map(String).filter(Boolean).slice(0, 60);
          if (!facts.length) return json(res, 200, { ok: true, text: '' });
          messages = RAG.briefPrompt({ facts, today });
        } else {
          if (!cabinet) return json(res, 200, { ok: false, message: 'Кабинет заказчика на этом сервере не включён.' });
          if (!A.canUseCabinet(user)) return json(res, 403, { ok: false, message: 'Отвечают заказчикам ГИП и главспецы.' });
          const pid = safeId(b.projectId);
          const m = pid && await asUser(me.userId, () => (projectVisible(me.userId, pid) ? cabinet.rules.model(pid) : null));
          if (!m) return json(res, 404, { ok: false, message: 'Проект не найден.' });
          const inbox = cabinet.inner.store.data.inbox.filter(x => x.projectId === pid && ['chat', 'question', 'answer', 'urgent'].includes(x.kind)).map(x => ({ ts: x.ts, text: x.text, who: 'customer' }));
          const chat = [...(m.chat || []), ...inbox].sort((x, y) => String(x.ts).localeCompare(String(y.ts)));
          const text = String(b.text || '').slice(0, 2000);
          const pieces = RAG.search(RAG.chunksFromModel({ ...m, chat }, today), text, 8);
          messages = RAG.draftPrompt({ company: cfg.aiCompany || 'проектной мастерской', pieces, message: text, customer: String(b.customer || '').slice(0, 120), today });
        }
        try {
          const a = await ai.ask(messages, { timeout: 120_000, maxTokens: 600 });
          return json(res, 200, { ok: true, text: a.replace(/<think>[\s\S]*?<\/think>/gi, '').trim() });
        } catch (e) { return json(res, 200, { ok: false, message: e.message }); }
      }

      /* --- 65: the new Пульт for Windows, put here by the GIP; every Пульт offers «Обновить» --- */
      if (p === '/api/update' && req.method === 'POST') {
        if (!A.isGip(store.data.users[me.userId])) return json(res, 403, { ok: false, message: 'Обновление Пульта кладёт на сервер ГИП.' });
        const version = String(req.headers['x-update-version'] || '').trim();
        if (!/^\d{1,3}\.\d{1,3}\.\d{1,4}$/.test(version)) return json(res, 400, { ok: false, message: 'Укажите номер версии вида 4.8.0.' });
        const bytes = await readBody(req, UPDATE_MAX + 1024);
        if (bytes.length > UPDATE_MAX) return json(res, 413, { ok: false, message: 'Файл больше 300 МБ — это не установщик Пульта.' });
        // A Windows program starts with «MZ»: a wrong file (a zip, the portable folder) is refused here, not on every computer.
        if (bytes.length < 1024 || bytes[0] !== 0x4d || bytes[1] !== 0x5a) return json(res, 400, { ok: false, message: 'Это не установщик Windows (нужен установщик Пульта …_x64-setup.exe).' });
        fs.mkdirSync(updDir, { recursive: true });
        const file = `pult-${version}.exe`;
        fs.writeFileSync(path.join(updDir, file + '.tmp'), bytes);
        fs.renameSync(path.join(updDir, file + '.tmp'), path.join(updDir, file));
        const info = { version, file, size: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), at: new Date().toISOString(), by: me.userId };
        updates.putManual(info); // released at once; the one before is kept for «Откатить»
        store.save(); // every connected Пульт takes a fresh copy — and sees the update
        return json(res, 200, { ok: true, update: pultUpdate() });
      }
      if (p === '/api/update/file') {
        // 4.42: ?which=next — the version waiting for «Выпустить для всех», only for the GIP (he tries it first).
        const which = url.searchParams.get('which') === 'next' ? 'next' : 'released';
        if (which === 'next' && !A.isGip(store.data.users[me.userId])) return json(res, 403, { ok: false, message: 'Эту версию ещё не выпустили.' });
        const f = updates.file(which);
        if (!f || !fs.existsSync(f.path)) return json(res, 404, { ok: false, message: 'Обновления на сервере нет.' });
        return send(res, 200, fs.readFileSync(f.path), 'application/octet-stream', { 'Content-Disposition': `attachment; filename="Pult.TANDEM_${f.version}_x64-setup.exe"` });
      }
      // Live updates: answers when the base changes (or after 25 s with the same number).
      if (p === '/api/wait') {
        const since = Number(url.searchParams.get('rev'));
        // 1.34: «cab» — the number of the customers' messages; a Пульт that does not send it gets the answer as before.
        const cabSince = url.searchParams.has('cab') ? Number(url.searchParams.get('cab')) : null;
        const answer = () => (cabinet ? { rev: store.rev, cab: cabRev } : { rev: store.rev });
        if (since !== store.rev || (cabinet && cabSince !== null && cabSince !== cabRev)) return json(res, 200, answer());
        let done = false;
        const finish = () => { if (done) return; done = true; base.waiters.delete(finish); clearTimeout(t); json(res, 200, answer()); };
        const t = setTimeout(finish, 25_000);
        base.waiters.add(finish);
        req.on('close', () => { done = true; base.waiters.delete(finish); clearTimeout(t); });
        return;
      }
      if (p === '/api/rpc' && req.method === 'POST') {
        const b = JSON.parse((await readBody(req, 64 * 1024 * 1024)).toString('utf8')) || {};
        const net = Object.prototype.hasOwnProperty.call(NET_RPC, b.fn) ? NET_RPC[b.fn] : null;
        const fn = net || (Object.prototype.hasOwnProperty.call(RPC, b.fn) ? RPC[b.fn] : null);
        if (!fn) return json(res, 400, { ok: false, message: `Неизвестная команда: ${b.fn}` });
        const args = Array.isArray(b.args) ? b.args : [];
        let r;
        try { r = net ? await net(me, ...args) : await asUser(me.userId, () => fn(me, ...args)); }
        catch (e) {
          if (e.status === 401) throw e;
          // A broken change is refused, not «server error»: a Пульт would keep it in its queue and retry forever.
          console.error(`rpc ${b.fn}:`, e);
          r = { ok: false, message: `Сервер не смог выполнить действие: ${e.message}` };
        }
        return json(res, 200, { rev: store.rev, ...(r && typeof r === 'object' && !Array.isArray(r) ? r : { result: r }) });
      }
      // Upload: raw bytes, the name in X-File-Name (URI-encoded). X-File-Id: the id the file already has in the base
      // (moving files from a Пульт to the server) — only if that id is referenced and the file is not here yet.
      if (p === '/api/files' && req.method === 'POST') {
        const pid = safeId(url.searchParams.get('project'));
        if (!store.data.projects[pid] || !(await asUser(me.userId, () => projectVisible(me.userId, pid)))) return json(res, 404, { ok: false, message: 'Проект не найден.' });
        const bytes = await readBody(req, ATTACH_MAX + 1024);
        if (!bytes.length) return json(res, 400, { ok: false, message: 'Пустой файл.' });
        if (bytes.length > ATTACH_MAX) return json(res, 413, { ok: false, message: 'Файл больше 30 МБ.' });
        let id = safeId(req.headers['x-file-id']);
        const dir = attachDir(pid);
        fs.mkdirSync(dir, { recursive: true });
        if (id) { if (fs.existsSync(path.join(dir, id))) return json(res, 200, { ok: true, existed: true, file: { id } }); }
        else id = 'f' + Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
        fs.writeFileSync(path.join(dir, id), bytes);
        const name = decodeURIComponent(String(req.headers['x-file-name'] || 'файл')).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 200) || 'файл';
        return json(res, 200, { ok: true, file: { id, name, size: bytes.length, type: String(req.headers['x-file-type'] || 'application/octet-stream').slice(0, 100), at: new Date().toISOString(), by: me.userId } });
      }
      // 4.43: files of chat messages — only the people of the chat put and get them (also a project chat with no
      // messages yet: it is made by its first message, the file goes first).
      if (p === '/api/chatfiles' && req.method === 'POST') {
        const cid = safeId(url.searchParams.get('chat'));
        if (!cid || !(await asUser(me.userId, () => chats.canAttach(cid, store.data.users[me.userId] && { ...store.data.users[me.userId], id: me.userId })))) return json(res, 404, { ok: false, message: 'Чат не найден.' });
        const bytes = await readBody(req, chats.CHAT_FILE_MAX + 1024);
        if (!bytes.length) return json(res, 400, { ok: false, message: 'Пустой файл.' });
        if (bytes.length > chats.CHAT_FILE_MAX) return json(res, 413, { ok: false, message: 'Файл больше 50 МБ.' });
        const id = 'f' + Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
        const dir = path.join(cfg.dataDir, 'attachments', 'chats', cid);
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, id), bytes);
        const name = decodeURIComponent(String(req.headers['x-file-name'] || 'файл')).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 200) || 'файл';
        return json(res, 200, { ok: true, file: { id, name, size: bytes.length, type: String(req.headers['x-file-type'] || 'application/octet-stream').slice(0, 100), at: new Date().toISOString(), by: me.userId } });
      }
      const cf = /^\/api\/chatfiles\/([A-Za-z0-9_-]{1,64})\/([A-Za-z0-9_-]{1,64})$/.exec(p);
      if (cf) {
        const [, cid, fid] = cf;
        const u = store.data.users[me.userId];
        const f = u && (await asUser(me.userId, () => chats.fileOf(cid, fid, { ...u, id: me.userId })));
        const file = path.join(cfg.dataDir, 'attachments', 'chats', cid, fid);
        if (!f || !fs.existsSync(file)) return json(res, 404, { ok: false, message: 'Файл не найден.' });
        return send(res, 200, fs.readFileSync(file), 'application/octet-stream', { 'Cache-Control': 'private, max-age=3600' });
      }
      const fm = /^\/api\/files\/([A-Za-z0-9_-]{1,64})\/([A-Za-z0-9_-]{1,64})$/.exec(p);
      if (fm) {
        const [, pid, fid] = fm;
        if (!(await asUser(me.userId, () => projectVisible(me.userId, pid)))) return json(res, 404, { ok: false, message: 'Файл не найден.' });
        const f = path.join(attachDir(pid), fid);
        if (!fs.existsSync(f)) return json(res, 404, { ok: false, message: 'Файла нет на сервере — его ещё не перенесли с компьютера, где приложили.' });
        return send(res, 200, fs.readFileSync(f), 'application/octet-stream', { 'Cache-Control': 'private, max-age=3600' });
      }
      return json(res, 404, { ok: false, message: 'Не найдено.' });
    } catch (e) {
      if (e.status === 413) return json(res, 413, { ok: false, message: 'Слишком большой запрос.' });
      if (e.status === 401) return json(res, 401, { ok: false, auth: false, message: 'Войдите заново: вас нет в команде.' });
      if (e instanceof SyntaxError) return json(res, 400, { ok: false, message: 'Неверный формат запроса.' });
      console.error(e);
      return json(res, 500, { ok: false, message: 'Ошибка сервера.' });
    }
  }

  const server = http.createServer(handle);
  server.headersTimeout = 20_000;
  server.requestTimeout = 120_000;
  // Nightly copy at about 03:00 server time, and once at start if there is none for today.
  let lastBackup = '';
  const tick = () => {
    try {
      if (!Object.keys(acc.byUser).length) return;
      const d = today();
      // Once a day after 03:00; today's copy is never overwritten (a restart in the afternoon keeps the night's state).
      const has = fs.existsSync(path.join(cfg.dataDir, 'backups', `data-${d}.json`));
      if (d !== lastBackup && !has && new Date().getHours() >= 3) { backupNow(base, cfg.backupDays); lastBackup = d; }
      else if (has) lastBackup = d;
      const gip = Object.keys(acc.byUser).find(id => A.isGip(store.data.users[id]) && !store.data.users[id]?.deletedAt);
      if (gip) asUser(gip, () => core.purgeTrash()).catch(e => console.error('Корзина:', e.message));
    } catch (e) { console.error('Копия базы:', e); }
  };
  const timers = [setInterval(tick, 30 * 60e3), setTimeout(tick, 5e3)];
  // 4.42: GitHub — once an hour (and a minute after the start); nothing is asked without the GIP's token.
  if (!cfg.updateFetch) timers.push(setInterval(() => updates.check(), 60 * 60e3), setTimeout(() => updates.check(), 60e3));
  for (const t of timers) t.unref?.();
  return { server, cfg, base, store, acc, core, cabinet, updates, close: () => { for (const t of timers) clearInterval(t); push?.stop(); base.flush(); base.db.close(); cabinet?.stop(); } };
}

module.exports = { createServer, loadConfig, hashPassword, checkPassword, backupNow, VERSION, PROTOCOL, MIN_CLIENT };

if (require.main === module) {
  const app = createServer();
  const { server, cfg, acc } = app;
  server.listen(cfg.port, cfg.host, () => {
    console.log(`Сервер Пульта ${VERSION}: http://${cfg.host}:${cfg.port}  данные: ${cfg.dataDir}`);
    if (acc.setupCode) console.log(`Код установки (введите в Пульте ГИПа → «Перенести мою базу на сервер»): ${acc.setupCode}`);
  });
  const stop = () => { app.close(); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 2000).unref(); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
