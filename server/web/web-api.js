// The web version of Пульт (a browser, a phone): the same interface (src/renderer) on top of «Сервер Пульта».
// window.api is what the desktop bridge gives the window, here over src/core/remote-client.js; what only the
// desktop can do (window levels, Windows folders, Word/Excel reports) says so instead of failing silently.
(function () {
  'use strict';
  const LS = { get: k => { try { return JSON.parse(localStorage.getItem('pult.' + k)); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem('pult.' + k, JSON.stringify(v)); return true; } catch { return false; /* private mode, or full */ } } };
  const URL0 = location.origin;
  const MCP_FNS = new Set(['mcpTokens', 'mcpTokenNew', 'mcpTokenDel', 'mcpSwitch', 'aiProposalDecide']); // 4.51
  document.documentElement.classList.add('web');
  const phone = () => window.matchMedia('(max-width: 700px)').matches;

  /* ---------- signing in ---------- */
  let resolveReady;
  const readyP = new Promise(r => { resolveReady = r; });
  let remote = null, me = null, authShown = false;
  const dataListeners = [], cabListeners = [];
  function startRemote(token) {
    remote = window.createRemote({
      url: URL0, token,
      // A big base may not fit the browser's storage: then at least the changes waiting to be sent are kept.
      // The copy belongs to the login it was taken with (another person signing in here does not get it).
      storage: { load: () => { const c = LS.get('cache'); return c && c.login === LS.get('login') ? c : null; },
        save: v => { const login = LS.get('login'); if (!LS.set('cache', { ...v, login })) LS.set('cache', { queue: v.queue, rev: 0, server: v.server, view: null, login }); } },
      onChanged: () => { const v = remote.view(); if (v) { me = v.me; for (const cb of dataListeners) cb(v); } },
      // Once: later refusals (the window still calls) must not redraw the form the person is typing in.
      // The cache stays: changes not sent yet go out after signing in again.
      onAuthLost: () => { if (authShown) return; authShown = true; LS.set('token', null); signInScreen('Сеанс закончился — войдите снова.'); },
    });
    remote.start();
    const first = () => (remote.view() ? resolveReady() : setTimeout(first, 100));
    first();
  }
  function signInScreen(note = '') {
    const join = (/#join=([A-Za-z0-9]+)/.exec(location.hash) || [])[1] || '';
    let box = document.getElementById('web-login');
    if (!box) { box = document.createElement('div'); box.id = 'web-login'; document.body.append(box); }
    box.innerHTML = `<form class="wl-card" novalidate><img src="brand/tandem-logo.svg" alt="" class="wl-logo"><h1>Пульт</h1>
      <p class="wl-sub">${join ? 'Приглашение в общую базу: придумайте логин и пароль.' : 'Вход в общую базу команды'}</p>
      ${note ? `<p class="wl-note">${note}</p>` : ''}
      ${join ? `<label>Код приглашения<input name="code" value="${join}" autocomplete="off"></label>` : ''}
      <label>Логин${join ? ' <small>(можно не заполнять — возьмём из фамилии)</small>' : ''}<input name="login" autocomplete="username" autocapitalize="none" spellcheck="false"${join ? '' : ' required'}></label>
      <label>Пароль${join ? ' (не короче 8 знаков)' : ''}<input name="password" type="password" autocomplete="${join ? 'new-password' : 'current-password'}" required></label>
      <p class="wl-err" hidden></p>
      <button type="submit">${join ? 'Войти впервые' : 'Войти'}</button>
      ${join ? '' : '<p class="wl-hint">Нет логина? Попросите ГИПа прислать приглашение.</p>'}</form>`;
    box.hidden = false;
    const f = box.querySelector('form');
    f.login.focus();
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const err = box.querySelector('.wl-err');
      const b = f.querySelector('button'); b.disabled = true;
      const device = `${phone() ? 'Телефон' : 'Браузер'} (${navigator.platform || 'веб'})`;
      const r = f.code ? await window.RemoteSignIn.join(URL0, f.code.value.trim().toUpperCase(), f.login.value.trim(), f.password.value, device)
        : await window.RemoteSignIn.login(URL0, f.login.value.trim(), f.password.value, device);
      b.disabled = false;
      if (!r?.ok) { err.textContent = r?.message || 'Не получилось.'; err.hidden = false; return; }
      LS.set('token', r.token); LS.set('login', r.login || f.login.value.trim());
      if (join) history.replaceState(null, '', location.pathname);
      box.hidden = true;
      if (remote) location.reload(); else startRemote(r.token);
    });
  }

  /* ---------- the window's state: a browser has no window levels ---------- */
  const winState = () => ({ compact: false, maximized: true, opacity: 1, theme: LS.get('theme') || 'system', zoom: LS.get('zoom') || 1, level: 'normal', alwaysOnTop: false,
    clickThrough: false, autostart: false, web: true, phone: phone(), backdrops: ['none'], backdrop: 'none' });
  const winListeners = [];
  const pushWin = () => { const s = winState(); for (const cb of winListeners) cb(s); };
  const desktopOnly = what => async () => ({ ok: false, message: `${what} — в Пульте на компьютере.` });

  // Files: picked in the browser, sent to the server; opened by download.
  const pickFile = (accept = '') => new Promise(res => { const i = document.createElement('input'); i.type = 'file'; if (accept) i.accept = accept; i.onchange = () => res(i.files?.[0] || null); i.click(); });
  const saveBlob = (bytes, name, type = 'application/octet-stream') => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([bytes], { type })); a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  };
  const refs = pid => {
    const v = remote.view() || {};
    if (String(pid).startsWith('c~')) return ((v.chats || []).find(c => c.id === pid.slice(2))?.messages || []).flatMap(m => m.files || []); // 4.43: a chat's files
    const p = (v.projects || []).find(x => x.id === pid) || {};
    return [...(p.requests || []).flatMap(r => r.files || []), ...(p.irdFiles || []), ...(p.letters || []).flatMap(l => l.files || []), ...(v.tasks || []).filter(t => t.projectId === pid).flatMap(t => t.files || [])];
  };
  const up = async (pid, name, bytes, type) => {
    if (bytes.length > (String(pid).startsWith('c~') ? 50 : 30) * 1024 * 1024) return { ok: false, message: `Файл больше ${String(pid).startsWith('c~') ? 50 : 30} МБ.` };
    try { return await remote.upload(pid, name, type || 'application/octet-stream', bytes); } catch (e) { return { ok: false, message: e.message }; }
  };
  const C = (fn, ...a) => readyP.then(() => remote.call(fn, ...a));

  const known = {
    appInfo: async () => ({ web: true }), // 4.12: «О программе» — the version is the server's
    getData: async () => { await readyP; return { data: remote.view(), warning: null, remote: { ...remote.status(), login: LS.get('login'), web: true } }; },
    onData: cb => { dataListeners.push(cb); return () => dataListeners.splice(dataListeners.indexOf(cb), 1); },
    write: (ops, meta) => C('write', ops, meta),
    switchUser: async () => ({ ok: false, message: 'На сервере каждый входит своим логином.' }),
    taskSeen: id => C('taskSeen', id), addComment: (id, t) => C('addComment', id, t), thankComment: (id, c) => C('thankComment', id, c), reactComment: (id, c, k) => C('reactComment', id, c, k), chatReact: (a, b, c) => C('chatReact', a, b, c),
    editComment: (id, c, t) => C('editComment', id, c, t), clearDemo: () => C('clearDemo'), getJournal: since => C('getJournal', since || ''),
    linkPreview: url => C('linkPreview', url).catch(() => null), chatSend: (a, b, c, d) => C('chatSend', a, b, c, d), chatEdit: (a, b, c) => C('chatEdit', a, b, c), chatSeen: a => C('chatSeen', a), chatDirect: a => C('chatDirect', a),
    chatCreate: a => C('chatCreate', a), chatUpdate: (a, b) => C('chatUpdate', a, b), chatLeave: a => C('chatLeave', a), chatSeedDemo: () => C('chatSeedDemo'),
    // The customer cabinet (on the server).
    cabinetGet: () => C('cabinet', 'view'), onCabinet: cb => { cabListeners.push(cb); return () => {}; },
    cabinetSync: () => C('cabinet', 'sync'), cabinetPublish: id => C('cabinet', 'publish', id), cabinetUnpublish: id => C('cabinet', 'unpublish', id),
    cabinetCustomers: () => C('cabinet', 'customers'), cabinetCustomerCreate: c => C('cabinet', 'customerCreate', c), cabinetCustomerUpdate: (id, p) => C('cabinet', 'customerUpdate', id, p),
    cabinetCustomerDelete: id => C('cabinet', 'customerDelete', id), cabinetLegal: () => C('cabinet', 'legal'), cabinetLegalSave: l => C('cabinet', 'legalSave', l), cabinetRead: async (ids, r) => { const x = await C('cabinet', 'read', ids, r); const v = await C('cabinet', 'view'); for (const cb of cabListeners) cb(v); return x; },
    cabinetOpen: async pid => { const v = await C('cabinet', 'view'); if (v?.publicUrl) window.open(pid ? `${v.publicUrl}/p/${encodeURIComponent(pid)}` : v.publicUrl, '_blank', 'noopener'); return { ok: !!v?.publicUrl }; },
    cabinetConfigure: desktopOnly('Кабинет работает на сервере — настраивать ничего не нужно'),
    // Files
    attachAdd: async pid => { const f = await pickFile(); if (!f) return { canceled: true }; return up(pid, f.name.slice(0, 200), new Uint8Array(await f.arrayBuffer()), f.type); },
    attachBytes: (pid, name, bytes) => up(pid, String(name || 'файл').slice(0, 200), bytes instanceof Uint8Array ? bytes : Uint8Array.from(Object.values(bytes || {}))),
    attachRead: async (pid, fid) => {
      const f = refs(pid).find(x => x.id === fid);
      if (!f) return { ok: false, message: 'Файл не найден.' };
      try { return { ok: true, name: f.name, type: f.type || '', data: new Uint8Array(await remote.download(pid, fid)) }; } catch (e) { return { ok: false, message: e.message }; }
    },
    attachOpen: async (pid, fid) => {
      const f = refs(pid).find(x => x.id === fid);
      try { const bytes = await remote.download(pid, fid); saveBlob(bytes, f?.name || 'файл', f?.type); return { ok: true }; } catch (e) { return { ok: false, message: e.message }; }
    },
    backupSave: async () => { const r = await C('backupGet'); if (!r?.ok) return r; saveBlob(JSON.stringify(r.data), `Пульт-сервер-копия-${new Date().toISOString().slice(0, 10)}.json`, 'application/json'); return { ok: true }; },
    backupRestore: async () => {
      const f = await pickFile('.json,application/json'); if (!f) return { canceled: true };
      let data; try { data = JSON.parse(await f.text()); } catch { return { ok: false, message: 'Это не копия Пульта.' }; }
      if (!confirm('Заменить всю общую базу этой копией? Изменения команды после неё пропадут (нынешняя база сохранится в копиях на сервере).')) return { canceled: true };
      return C('backupRestore', data);
    },
    // «Сервер Пульта»
    serverInfo: async () => { await readyP; return { mode: 'server', ...remote.status(), login: LS.get('login'), web: true, conflicts: remote.state.conflicts.map((x, i) => ({ i, at: x.at, list: x.list })) }; },
    partyLookup: async inns => { await readyP; return remote.party(inns); },
    // 4.29: the neural network — status, the cabinet's assistant, a check; the node itself runs only in the Windows Пульт.
    aiInfo: async () => { await readyP; const s = await remote.call('aiStatus'); return { ...s, canNode: false }; },
    aiCustomer: async on => { await readyP; return remote.call('aiCustomer', !!on); },
    mcpCall: async (fn, ...args) => { await readyP; return MCP_FNS.has(fn) ? remote.call(fn, ...args) : { ok: false, message: 'Неизвестная команда.' }; }, // 4.51
    aiTest: async text => { await readyP; return remote.aiTest(text); },
    aiDraft: async (pid, text, customer) => { await readyP; return remote.aiDraft(pid, text, customer); },
    aiBrief: async facts => { await readyP; return remote.aiBrief(facts); },
    serverCall: async (fn, ...args) => (['accounts', 'inviteCreate', 'accountDisable', 'accountReset', 'passwordChange', 'signOutOthers', 'partyKeySet', 'presence'].includes(fn) ? C(fn, ...args) : { ok: false, message: 'Неизвестная команда.' }),
    serverResolve: (i, keep) => readyP.then(() => remote.resolve(i, keep)),
    serverDisconnect: async () => { LS.set('token', null); LS.set('cache', null); location.reload(); return { ok: true }; },
    // The window
    getWindowState: async () => winState(), onWindowState: cb => { winListeners.push(cb); return () => {}; }, onWindowMain: () => () => {}, onOpenTask: () => () => {},
    setTheme: async t => { LS.set('theme', t); pushWin(); }, setZoom: async z => { LS.set('zoom', z); document.body.style.zoom = String(z); pushWin(); },
    setOpacity: async () => {}, setAlwaysOnTop: async () => {}, setClickThrough: async () => {}, setLevel: async () => {}, setCompact: async () => {}, setSize: async () => {},
    setMaximized: async () => {}, minimize: async () => {}, hide: async () => {}, hoverUnlock: async () => {}, reloadWindow: async () => { location.reload(); },
    setBadge: async n => { try { if (n) await navigator.setAppBadge?.(n); else await navigator.clearAppBadge?.(); } catch { /* not supported */ } },
    notifyMe: async (text, target) => {
      if (document.visibilityState === 'visible' || typeof Notification === 'undefined') return false;
      if (LS.get('pushActive') === true && LS.get('pushOff') !== true) return false; // 4.90: the server's push tells instead (no second one)
      if (Notification.permission !== 'granted') return false;
      const n = new Notification('Пульт', { body: text, icon: 'brand/tandem-logo.svg', tag: target || 'pult' });
      n.onclick = () => { window.focus(); window.AppBridge?.openTarget?.(target); };
      return true;
    },
    setQuiet: () => [],
    exportReport: desktopOnly('Отчёты Excel и Word'), exportComposition: desktopOnly('Состав в Excel и Word'), exportExpertise: desktopOnly('Ответы экспертизе в Word'), customerPage: desktopOnly('Страница заказчика файлом'),
    openTemplates: desktopOnly('Шаблоны Word'), openProjectFolder: desktopOnly('Папка проекта'), openTaskFolder: desktopOnly('Папка задачи'), pickFolder: desktopOnly('Выбор папки'),
    openDataFolder: desktopOnly('Папка с данными'), importPick: desktopOnly('Импорт из Excel'), autoBackupGet: async () => ({ dir: '', web: true }), autoBackupSet: desktopOnly('Автокопия в папку'),
    openLastReport: desktopOnly('Последний отчёт'), docDefaults: async () => ({}), mailOpen: async req => { if (req?.mailto) location.href = req.mailto; return { ok: !!req?.mailto }; },
    openContact: async req => { if (req?.url) window.open(req.url, '_blank', 'noopener'); return { ok: !!req?.url }; },
    windowOpen: desktopOnly('Отдельные окна'), windowDock: async () => {},
    // 4.90: the desktop's own updates are not the browser's business (the proxy below would answer «on the computer»).
    updatePending: undefined, updateFetch: undefined, updateApply: undefined,
    // 4.90: push notifications on this device (see the part below).
    pushState: () => pushState(), pushSet: on => (on ? pushOn() : pushOffNow()), pushPrefs: patch => C('pushPrefs', patch || null), pushTest: () => C('pushTest'),
  };
  window.api = new Proxy(known, {
    get(t, k) {
      if (k in t) return t[k];
      if (typeof k === 'string' && k.startsWith('on')) return () => () => {};
      return desktopOnly('Эта функция');
    },
  });

  // 4.75: «Войти на телефоне» — the QR code on the computer opens /pair/<one-time code>: a session without typing.
  async function pairFromLink() {
    const t = (/#pair=([A-Za-z0-9_-]+)/.exec(location.hash) || [])[1];
    if (!t) return false;
    history.replaceState(null, '', location.pathname);
    const r = await window.RemoteSignIn.pair(URL0, t, `${phone() ? 'Телефон' : 'Браузер'} (${navigator.platform || 'веб'}) · по QR`);
    if (!r?.ok) { signInScreen(r?.message || 'Не получилось войти по QR-коду.'); return true; }
    LS.set('token', r.token); LS.set('login', r.login || '');
    startRemote(r.token);
    return true;
  }
  const token = LS.get('token');
  const begin = async () => { if (/#pair=/.test(location.hash) && await pairFromLink()) return; if (token) startRemote(token); else signInScreen(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', begin); else begin();
  // A phone: install to the home screen (the service worker only makes it installable; nothing is cached).
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

  /* ---------- 4.90: push notifications from the server — on at once, turned off in «Настройки → Уведомления» ---------- */
  function pushOk() { return 'serviceWorker' in navigator && 'PushManager' in window && typeof Notification !== 'undefined' && window.isSecureContext; }
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = () => !!(window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true);
  const deviceName = () => `${phone() ? 'Телефон' : 'Браузер'} (${navigator.platform || 'веб'})`;
  const keyBytes = b64 => { const s = String(b64).replace(/-/g, '+').replace(/_/g, '/'); return Uint8Array.from(atob(s + '='.repeat((4 - (s.length % 4)) % 4)), c => c.charCodeAt(0)); };
  const sameKey = (buf, b64) => { if (!buf) return false; const a = new Uint8Array(buf), b = keyBytes(b64); return a.length === b.length && a.every((x, i) => x === b[i]); };
  // The subscription of this browser for this server's key (a subscription for another key is replaced).
  async function pushSub(create) {
    const r = await C('pushKey');
    if (!r?.key) throw new Error(r?.message || 'сервер не дал ключ уведомлений — обновите сервер');
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (sub && !sameKey(sub.options?.applicationServerKey, r.key)) { await sub.unsubscribe().catch(() => {}); sub = null; }
    if (!sub && create) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(r.key) });
    return sub;
  }
  const iosHint = 'На iPhone уведомления работают, когда Пульт добавлен на экран «Домой»: «Поделиться» → «На экран Домой», затем откройте Пульт оттуда.';
  async function pushOn() {
    if (!pushOk()) return { ok: false, message: ios && !standalone() ? iosHint : !window.isSecureContext ? 'Уведомления работают только по защищённому адресу (https).' : 'Этот браузер не умеет пуш-уведомления.' };
    if (Notification.permission === 'denied') return { ok: false, message: 'Уведомления для этого сайта запрещены в браузере — разрешите их в настройках сайта и попробуйте снова.' };
    if (Notification.permission !== 'granted' && await Notification.requestPermission().catch(() => 'denied') !== 'granted') return { ok: false, message: 'Браузер не дал разрешения на уведомления.' };
    try {
      const sub = await pushSub(true);
      const r = await C('pushSubscribe', sub.toJSON(), deviceName());
      if (r?.ok) { LS.set('pushOff', false); LS.set('pushActive', true); }
      return r;
    } catch (e) { return { ok: false, message: `Не получилось включить уведомления: ${e.message}` }; }
  }
  async function pushOffNow() {
    LS.set('pushOff', true); LS.set('pushActive', false);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) { await C('pushUnsubscribe', sub.endpoint).catch(() => {}); await sub.unsubscribe().catch(() => {}); }
    } catch { /* nothing to undo */ }
    return { ok: true };
  }
  async function pushState() {
    const st = { supported: pushOk(), permission: typeof Notification !== 'undefined' ? Notification.permission : 'unsupported', off: LS.get('pushOff') === true, ios, standalone: standalone(), on: false, hint: ios && !standalone() ? iosHint : '' };
    if (st.supported) {
      try { const reg = await navigator.serviceWorker.getRegistration(); const sub = await reg?.pushManager.getSubscription(); st.on = !!sub && !st.off && st.permission === 'granted'; } catch { /* unknown */ }
    }
    return st;
  }
  // On at once: an allowed browser renews its subscription at every start (it follows the session); the first tap
  // after signing in asks for the permission (a browser asks only from a tap). «Выключить» is remembered on the device.
  readyP.then(async () => {
    if (!pushOk() || LS.get('pushOff') === true) return;
    if (Notification.permission === 'granted') { pushOn().catch(() => {}); return; }
    if (Notification.permission !== 'default' || LS.get('askedNotify') === true) return;
    document.addEventListener('click', () => {
      LS.set('askedNotify', true);
      Notification.requestPermission().then(p => { if (p === 'granted') pushOn(); }).catch(() => {});
    }, { once: true });
  });
  // A tap on a notification: the conversation or the task opens (a new window gets it in the address).
  function openFromPush(target) { const go = () => (window.AppBridge?.state?.loaded ? window.AppBridge.openTarget(target) : setTimeout(go, 200)); go(); }
  navigator.serviceWorker?.addEventListener?.('message', e => { if (typeof e.data?.pultOpen === 'string') openFromPush(e.data.pultOpen); });
  const opened = (/#open=([^&]+)/.exec(location.hash) || [])[1];
  if (opened) { history.replaceState(null, '', location.pathname); readyP.then(() => openFromPush(decodeURIComponent(opened))); }
})();
