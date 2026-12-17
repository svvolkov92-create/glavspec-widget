'use strict';
// 1.36 (Пульт 4.90): push notifications from the Сервер Пульта to the phones and browsers of the team — when the
// web version is closed or in the background. What goes out is what the desktop Пульт shows in a Windows notification
// (29-focus-tour-notify.js, 12-messages.js): a personal message or an @-mention (or every chat message, if the person
// chose so), a task given to me, returned, waiting for my review, a new word in its discussion, a customer's message.
// Every person chooses the kinds; every device is turned on and off by itself (its subscription goes away).
// A subscription belongs to the session it was made in: signed out — no more pushes to that device.
// Kept in <data>/push.json: the server's VAPID keys, the subscriptions, the choices, the marks «pushed up to».
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const webPush = require('./web-push.js');

const KINDS = { chats: ['direct', 'all', 'off'] };
const DEFAULT_PREFS = { chats: 'direct', cust: true, tasks: true };
const MAX_SUBS = 10; // per person: a phone, a tablet, a couple of browsers
const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

module.exports = function pultPush({ dataDir, store, A, L = null, sessionAlive, sees = () => true, cabMessages = () => [], subject = 'mailto:noreply@pult.local', sendImpl = null, delayMs = 2500, log = console }) {
  const file = path.join(dataDir, 'push.json');
  let db = null;
  try { db = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* the first start */ }
  if (!db || !db.vapid?.publicKey) db = { vapid: webPush.makeVapidKeys(), subs: {}, prefs: {}, marks: {}, cabSeen: null };
  db.subs ||= {}; db.prefs ||= {}; db.marks ||= {};
  const save = () => {
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db));
    try { fs.chmodSync(tmp, 0o600); } catch { /* Windows */ }
    fs.renameSync(tmp, file);
  };
  if (!fs.existsSync(file)) save();
  // The customers' messages already there are not news: only those that come after the start.
  if (!Array.isArray(db.cabSeen)) { db.cabSeen = cabMessages().map(m => m.id).slice(-1000); save(); }

  const subId = endpoint => crypto.createHash('sha256').update(String(endpoint)).digest('hex').slice(0, 24);
  const prefsOf = uid => ({ ...DEFAULT_PREFS, ...(db.prefs[uid] || {}) });
  const subsOf = uid => Object.entries(db.subs).filter(([, s]) => s.userId === uid);
  const live = uid => { const u = store.data.users[uid]; return u && !u.deletedAt ? { ...u, id: uid } : null; };
  // The «new for you» marks of tasks are written by the Пульт that made the change — with its own clock, which may
  // be behind the server's. So a task is news when its mark for the person changed since the last look (kept in
  // memory; after a restart the marks of that moment are the starting point).
  const taskMarks = new Map(); // userId → Map(taskId → notify ts)
  const baseline = uid => { const m = new Map(); for (const [id, t] of Object.entries(store.data.tasks || {})) if (t.notify?.[uid]) m.set(id, t.notify[uid]); taskMarks.set(uid, m); };
  for (const uid of new Set(Object.values(db.subs).map(s => s.userId))) baseline(uid);

  /* ----- what the window calls ----- */
  function subscribe(me, sub, device) {
    const endpoint = String(sub?.endpoint || ''), keys = sub?.keys || {};
    if (!webPush.validEndpoint(endpoint)) return { ok: false, message: 'Браузер дал адрес уведомлений, которому сервер не доверяет.' };
    const p256dh = String(keys.p256dh || ''), auth = String(keys.auth || '');
    if (Buffer.from(p256dh, 'base64url').length !== 65 || Buffer.from(auth, 'base64url').length < 16) return { ok: false, message: 'Браузер дал неполную подписку на уведомления.' };
    const id = subId(endpoint);
    db.subs[id] = { userId: me.userId, session: me.sessionKey || '', endpoint, keys: { p256dh, auth }, device: clip(device, 80), at: db.subs[id]?.at || new Date().toISOString() };
    const mine = subsOf(me.userId).sort((a, b) => String(a[1].at).localeCompare(String(b[1].at)));
    while (mine.length > MAX_SUBS) delete db.subs[mine.shift()[0]];
    if (!db.marks[me.userId]) db.marks[me.userId] = new Date().toISOString();
    if (!taskMarks.has(me.userId)) baseline(me.userId);
    save();
    return { ok: true, prefs: prefsOf(me.userId) };
  }
  function unsubscribe(me, endpoint) {
    const id = subId(endpoint);
    if (db.subs[id]?.userId === me.userId) { delete db.subs[id]; save(); }
    return { ok: true };
  }
  function prefs(me, patch) {
    if (patch && typeof patch === 'object') {
      const cur = prefsOf(me.userId);
      if (KINDS.chats.includes(patch.chats)) cur.chats = patch.chats;
      if ('cust' in patch) cur.cust = !!patch.cust;
      if ('tasks' in patch) cur.tasks = !!patch.tasks;
      db.prefs[me.userId] = cur;
      save();
    }
    return { ok: true, prefs: prefsOf(me.userId), devices: subsOf(me.userId).map(([, s]) => ({ device: s.device, at: s.at })), key: db.vapid.publicKey };
  }
  async function test(me) {
    const subs = subsOf(me.userId);
    if (!subs.length) return { ok: false, message: 'На этом сервере нет ни одного вашего устройства с уведомлениями — включите их на телефоне.' };
    const n = await deliver(me.userId, [{ title: 'Пульт', body: 'Проверка: уведомления на это устройство приходят.', tag: 'test', target: 'day' }]);
    return n ? { ok: true, sent: n } : { ok: false, message: 'Сервис уведомлений не принял сообщение — попробуйте выключить и включить уведомления на устройстве.' };
  }

  /* ----- what is new for a person since the last look ----- */
  const voiceOrFile = m => { const f = (m.files || [])[0]; return f ? (f.dur ? '🎤 Голосовое' : `📎 ${f.name}`) : ''; };
  function chatEvents(user, mark, upTo, pref, projects) {
    if (pref === 'off') return [];
    const out = [];
    for (const [id, c] of Object.entries(store.data.chats || {})) {
      if (!A.canSeeChat(user, c, projects)) continue;
      const seen = c.seen?.[user.id] || '';
      const fresh = (c.messages || []).filter(m => m.userId !== user.id && m.ts > mark && m.ts <= upTo && m.ts > seen);
      if (!fresh.length) continue;
      const tome = fresh.filter(m => (m.mentions || []).includes(user.id));
      const hits = pref === 'all' || c.kind === 'direct' ? fresh : tome;
      if (!hits.length) continue;
      const last = hits.at(-1), text = clip(last.text || voiceOrFile(last), 150);
      const place = c.kind === 'direct' ? '' : c.kind === 'project' || c.kind === 'topic' ? (projects.find(p => p.id === c.projectId)?.name || 'Проект') + (c.kind === 'topic' && c.title ? ` · ${c.title}` : '') : c.title || 'Чат';
      out.push({ ts: last.ts, title: c.kind === 'direct' ? last.user || 'Сообщение' : `${tome.length ? '@ ' : ''}${place}`, body: c.kind === 'direct' ? text : `${last.user || ''}: ${text}`, n: hits.length, tag: 'chat:' + id, target: 'chat:' + id });
    }
    return out;
  }
  function taskEvents(user, projects, quiet) {
    const out = [], had = taskMarks.get(user.id) || new Map(), now = new Map();
    for (const [id, t] of Object.entries(store.data.tasks || {})) {
      const at = t.notify?.[user.id];
      if (!at) continue;
      now.set(id, at);
      if (quiet || had.get(id) === at || t.deletedAt || !A.isUnread(t, user.id)) continue;
      const last = (t.comments || []).at(-1);
      const why = t.status === 'review' ? 'ждёт вашей проверки' : t.status === 'revision' ? 'вернули на доработку'
        : last?.ts === at && last.userId !== user.id ? `${last.user || ''}: ${clip(last.text, 120)}` : 'назначено вам';
      const proj = projects.find(p => p.id === t.projectId)?.name || '';
      const marks = (L?.sectionsOf ? L.sectionsOf(t) : [t.section]).filter(Boolean).join(', ');
      out.push({ ts: at, title: clip(`${marks || 'Задача'}${t.title ? ' · ' + t.title : ''}`, 80), body: `${proj ? proj + ' — ' : ''}${why}`, n: 1, tag: 'task:' + id, target: 'task:' + id });
    }
    taskMarks.set(user.id, now);
    return out;
  }
  const CAB_KIND = { urgent: '🔥 Горящий вопрос', question: 'Вопрос', answer: 'Ответ на запрос', chat: '' };
  function custEvents(user, fresh, projects) {
    if (!A.canUseCabinet(user)) return [];
    const byProject = new Map();
    for (const m of fresh) {
      if (m.kind === 'ai' || !sees(user.id, m.projectId)) continue;
      if (!byProject.has(m.projectId)) byProject.set(m.projectId, []);
      byProject.get(m.projectId).push(m);
    }
    return [...byProject].map(([pid, list]) => {
      const last = list.at(-1), kind = list.some(m => m.kind === 'urgent') ? CAB_KIND.urgent : CAB_KIND[last.kind] || '';
      return { ts: last.ts, title: `Заказчик · ${projects.find(p => p.id === pid)?.name || last.projectName || 'проект'}`, body: `${kind ? kind + ' — ' : ''}${last.customerName || 'Заказчик'}: ${clip(last.text, 130)}`, n: list.length, tag: 'cust:' + pid, target: 'cust:' + pid };
    });
  }

  /* ----- sending: one notification per conversation (a newer one replaces it on the phone), at most four ----- */
  async function deliver(uid, events) {
    let sent = 0;
    const subs = subsOf(uid);
    if (!subs.length || !events.length) return 0;
    let list = events.sort((a, b) => String(b.ts).localeCompare(String(a.ts)));
    if (list.length > 4) {
      const rest = list.slice(3);
      list = [...list.slice(0, 3), { title: 'Пульт', body: `Ещё ${rest.length}: ${rest.slice(0, 3).map(e => e.title).join(', ')}${rest.length > 3 ? '…' : ''}`, tag: 'more', target: 'msgs' }];
    }
    for (const e of list) {
      const body = e.n > 1 ? `${e.body} (+${e.n - 1})` : e.body;
      const payload = { title: clip(e.title, 90), body: clip(body, 200), tag: e.tag, target: e.target };
      for (const [id, s] of subs) {
        if (!db.subs[id]) continue;
        const r = await webPush.send(s, payload, { vapid: db.vapid, subject, ...(sendImpl ? { fetchImpl: sendImpl } : {}) });
        if (r.ok) sent++;
        else if (r.gone) { delete db.subs[id]; save(); }
        else log.warn?.(`Пуш не ушёл (${s.device || 'устройство'}): ${r.status || r.error || ''}`);
      }
    }
    return sent;
  }

  let timer = null, running = false, again = false;
  async function scan() {
    if (running) { again = true; return; }
    running = true;
    try {
      const upTo = new Date().toISOString();
      // Gone sessions and people take their devices with them.
      let dirty = false;
      for (const [id, s] of Object.entries(db.subs)) if (!live(s.userId) || !sessionAlive(s.session, s.userId)) { delete db.subs[id]; dirty = true; }
      const cab = cabMessages(), seen = new Set(db.cabSeen);
      const freshCab = cab.filter(m => m?.id && !seen.has(m.id));
      if (freshCab.length) { db.cabSeen = [...db.cabSeen, ...freshCab.map(m => m.id)].slice(-1000); dirty = true; }
      const users = [...new Set(Object.values(db.subs).map(s => s.userId))];
      const projects = users.length ? store.snapshot().projects : [];
      const jobs = [];
      for (const uid of users) {
        const user = live(uid), mark = db.marks[uid] || upTo, pref = prefsOf(uid);
        const events = [...chatEvents(user, mark, upTo, pref.chats, projects), ...taskEvents(user, projects, !pref.tasks).filter(() => pref.tasks), ...(pref.cust ? custEvents(user, freshCab, projects) : [])];
        db.marks[uid] = upTo; dirty = true;
        if (events.length) jobs.push(deliver(uid, events));
      }
      if (dirty) save();
      await Promise.all(jobs);
    } catch (e) { log.error?.('Пуш-уведомления:', e); } finally {
      running = false;
      if (again) { again = false; soon(); }
    }
  }
  // A little after a change: a burst of changes (a message and its «seen») gives one look; a message read on the
  // desktop within these seconds is not pushed to the phone.
  function soon() { if (timer) return; timer = setTimeout(() => { timer = null; scan(); }, delayMs); timer.unref?.(); }

  return { publicKey: () => db.vapid.publicKey, subscribe, unsubscribe, prefs, test, soon, scan, stop: () => clearTimeout(timer), _db: () => db };
};
