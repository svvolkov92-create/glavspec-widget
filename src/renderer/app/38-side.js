/* ---------- 4.71: the side panel — «Мои проекты» and pinned chats under the menu (fold, scroll after five);
   the status line at the bottom of the window; who sees the compact widget button ---------- */
let navFold = (v => (v && typeof v === 'object' ? v : {}))(loadLocal('navFold', {}));
let statusBar = loadLocal('statusBar', true) !== false;
let widgetBtn = !!loadLocal('widgetBtn', false);
let appVer = '';
api.appInfo?.().then(i => { appVer = i?.version || ''; renderStatusBar(); }).catch(() => {});

// «Мои проекты»: the starred ones (☆ in «Проекты»); without stars — the projects I am in; otherwise all.
function navProjects() {
  const live = liveProjects(), me = state.me?.id;
  const starred = live.filter(p => projStars.includes(p.id));
  if (starred.length) return { list: starred, from: 'stars' };
  const mine = live.filter(p => memberIds(p).includes(me) || p.gipId === me || p.ownerId === me);
  return { list: mine.length ? mine : live, from: mine.length ? 'member' : 'all' };
}
// A pinned thread: a chat, a card's discussion («t:<id>») or a customer's messages («c:<project>»).
function navChatItem(key) {
  if (key.startsWith('t:')) { const t = state.tasks.get(key.slice(2)); return t ? { title: `${marksText(t) || t.title || 'Карточка'} · ${projectOf(t)?.name || ''}`, n: taskUnreadN(t) } : null; }
  if (key.startsWith('c:')) { const pid = key.slice(2), list = (cab?.messages || []).filter(m => m.projectId === pid); return list.length || state.projects.has(pid) ? { title: `Заказчик · ${state.projects.get(pid)?.name || 'проект'}`, n: list.filter(m => !m.read).length } : null; }
  const c = chatById(key);
  return c ? { title: chatTitle(c), n: msgUnread(c).length } : null;
}
function navSec(key, label, count, body, hint = '') {
  const open = !navFold[key];
  return `<section class="ns${open ? '' : ' folded'}"><button class="ns-h" type="button" data-act="ns-fold" data-k="${key}" aria-expanded="${open}"${hint ? ` title="${esc(hint)}"` : ''}>
      <svg class="ico ns-tg" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg><span class="lbl">${label}</span>${count ? `<span class="ns-n">${count}</span>` : ''}</button>
    ${open ? `<div class="ns-list">${body}</div>` : ''}</section>`;
}
function renderSide() {
  const el = $('#nav-extra');
  if (!el) return;
  if (SOLO || !state.loaded || !state.me || isEmpty()) { el.innerHTML = ''; return; }
  const { list, from } = navProjects(), all = tasksArr(), byP = new Map();
  for (const t of all) { if (!byP.has(t.projectId)) byP.set(t.projectId, []); byP.get(t.projectId).push(t); }
  const cur = state.tab === 'projects' ? state.openProjectId : '';
  const proj = list.map(p => { const lt = projLight(p, byP.get(p.id) || []);
    return `<button class="ns-i${p.id === cur ? ' on' : ''}" type="button" data-act="project-page" data-id="${esc(p.id)}" title="${esc(p.name)}${p.code ? ' · ' + esc(p.code) : ''}"><span class="lt-lamp tone-${lt.light}"></span><span class="lbl">${esc(p.name)}</span></button>`; }).join('')
    || '<p class="hint ns-empty">Проектов пока нет.</p>';
  const pins = [...msgPins()].map(k => [k, navChatItem(k)]).filter(([, x]) => x);
  const chats = pins.map(([k, x]) => `<button class="ns-i" type="button" data-act="ns-chat" data-id="${esc(k)}" title="${esc(x.title)}"><span class="ns-dot"></span><span class="lbl">${esc(x.title)}</span>${x.n ? `<span class="ns-u">${x.n}</span>` : ''}</button>`).join('');
  // 4.82: no pinned chats — no empty block (a chat is pinned with 📌 in «Сообщениях»).
  el.innerHTML = navSec('proj', 'Мои проекты', list.length, proj, from === 'stars' ? 'Отмеченные ☆ в «Проектах»' : 'Отметьте ☆ в «Проектах» — здесь останутся только они')
    + (pins.length ? navSec('chat', 'Закреплённые чаты', pins.length, chats) : '');
}

/* The status line: the server and what waits to be sent, the health of the connections, the search, the version. */
function renderStatusBar() {
  const el = $('#sbar');
  if (!el) return;
  const on = statusBar && !SOLO && state.loaded && !state.win.compact && !phoneOn?.();
  el.hidden = !on;
  $('#shell')?.classList.toggle('has-sbar', on);
  if (!on) return;
  const r = state.remote, wait = r?.pending || 0;
  const old = r?.outdated ? (r.outdated.who === 'server' ? 'Сервер устарел' : 'Обновите Пульт') : '';
  const tone = !r ? 'ok' : r.authLost || old || !r.online ? 'bad' : wait ? 'warn' : 'ok';
  const srv = !r ? 'Данные на этом компьютере' : r.authLost ? 'Войдите заново' : old || (!r.online ? 'Нет связи с Сервером Пульта' : `Сервер Пульта${r.savedAt ? ` · сохранено ${savedAgo(r.savedAt)}` : ''}`);
  const hc = healthCards().find(c => c.st === 'bad' || c.st === 'warn'), hw = hc?.st;
  el.innerHTML = `<button class="sb-i" type="button" data-act="${r ? 'srv-chip' : 'server'}" title="${r ? 'Сервер Пульта: связь и очередь отправки' : 'Подключить Сервер Пульта'}"><span class="lt-lamp tone-${tone}"></span>${esc(srv)}</button>
    ${wait ? `<button class="sb-i" type="button" data-act="srv-chip">ждут отправки: <b class="num">${wait}</b></button>` : ''}
    ${hw === 'bad' || hw === 'warn' ? `<button class="sb-i" type="button" data-act="settings" data-sec="health" title="Настройки → Подключения и здоровье"><span class="lt-lamp tone-${hw}"></span>${esc(hc.name)}: ${hw === 'bad' ? 'нужно действие' : 'проверьте'}</button>` : ''}
    <span class="spacer"></span>
    <button class="sb-i" type="button" data-act="open-search">Ctrl+K — поиск</button>
    ${appVer ? `<span class="sb-i hint">${esc(appVer)}</span>` : ''}`;
}
function applyWidgetBtn() { const b = $('#btn-compact'); if (b) b.hidden = !widgetBtn && !state.win?.compact; }

onAct({
  'ns-fold': ({ el }) => { const k = el.dataset.k; navFold = { ...navFold, [k]: !navFold[k] }; saveLocal('navFold', navFold); renderSide(); },
  'ns-chat': ({ id }) => { msgOpen(id); },
  'set-sbar': ({ el }) => { statusBar = !!el.checked; saveLocal('statusBar', statusBar); renderStatusBar(); },
  'set-widget': ({ el }) => { widgetBtn = !!el.checked; saveLocal('widgetBtn', widgetBtn); applyWidgetBtn(); },
});
// «сохранено N с назад» stays true while nothing else redraws the window.
setInterval(() => { if (!document.hidden) renderStatusBar(); }, 30000);
