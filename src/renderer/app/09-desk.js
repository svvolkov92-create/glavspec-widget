/* ---------- 4.73: «Мой стол» — the blocks of «Мой день» and «Сводка» and the messages on one free layout: each person
   puts together, moves, resizes and hides what he looks at all day (the same tools as the blocks of «Сводка») ---------- */
const DESK_TITLES = { kpis: 'Счётчики', first: 'Сначала это', mine: 'Мои карточки', radar: 'Радар рисков', ai: 'Обзор ИИ на сегодня', pulse: 'Пульс', feed: 'Лента', projects: 'Проекты', progress: 'Выполнение', msgs: 'Сообщения' };
const DESK_DEFAULT_HIDDEN = ['kpis', 'radar', 'ai', 'progress', 'feed'];
let deskPrefs = { order: ['pulse', 'first', 'msgs', 'mine', 'projects'], hidden: [...DESK_DEFAULT_HIDDEN], wide: { pulse: true }, layout: {}, ...loadLocal('deskBlocks', {}) };
// 4.83: the blocks of «Мой стол» can be added to «Мой день»; they start hidden there (each brings back what he needs).
Object.assign(DAY_TITLES, { pulse: DESK_TITLES.pulse, feed: DESK_TITLES.feed, projects: DESK_TITLES.projects, progress: DESK_TITLES.progress, msgs: DESK_TITLES.msgs });
if (!dayPrefs.ext483) { dayPrefs = { ...dayPrefs, hidden: [...new Set([...dayPrefs.hidden, ...DAY_EXTRA])], ext483: true }; saveLocal('dayBlocks', dayPrefs); }
function setDeskPrefs(patch) { deskPrefs = { ...deskPrefs, ...patch }; saveLocal('deskBlocks', deskPrefs); renderNow(); }
BLK.desk = { prefs: () => deskPrefs, set: setDeskPrefs, titles: DESK_TITLES, fold: 'k:', reset: () => setDeskPrefs({ order: [], hidden: [...DESK_DEFAULT_HIDDEN], wide: { pulse: true }, layout: {} }), where: 'стола', defW: 6 };

// «Сообщения» on the desk: pinned chats first, then those with something unread.
function deskMsgsHtml() {
  const pins = msgPins(), seen = new Set(), rows = [];
  for (const k of pins) { const x = navChatItem(k); if (x) { rows.push({ k, ...x, pin: true }); seen.add(k); } }
  for (const c of chatsAll()) { if (seen.has(c.id) || c.kind === 'topic') continue; const n = msgUnread(c).length; if (n) rows.push({ k: c.id, title: chatTitle(c), n }); }
  const total = rows.reduce((s, r) => s + r.n, 0);
  return `<section class="panel desk-msgs"><div class="panel-h"><h3>Сообщения</h3>${total ? `<span class="meta">новых ${total}</span>` : ''}<span class="spacer"></span><button class="btn ghostbtn sm" type="button" data-act="msg-open">Все сообщения</button></div>
    ${rows.length ? `<div class="desk-list">${rows.slice(0, 10).map(r => `<button class="desk-row" type="button" data-act="ns-chat" data-id="${esc(r.k)}">${r.pin ? '<span class="hint" title="Закреплён">📌</span>' : ''}<span class="lbl">${esc(r.title)}</span>${r.n ? `<span class="ns-u">${r.n}</span>` : ''}</button>`).join('')}</div>`
      : '<p class="hint desk-empty">Непрочитанных нет. Закреплённые чаты (📌 в «Сообщениях») будут здесь всегда.</p>'}</section>`;
}
function viewDesk() {
  if (isEmpty()) return emptyState();
  const day = dayBlocks().html, list = tasksArr(), spec = isSpec();
  const html = {
    kpis: day.kpis, first: day.first, mine: day.mine, ai: day.ai, ...(day.radar ? { radar: day.radar } : {}),
    pulse: () => pulseBlock(), feed: () => fdBlock(), projects: () => projectsLights(),
    progress: () => (A.isGip(state.me) ? progressDashboard(list) : kpiStrip(list)), msgs: deskMsgsHtml,
  };
  if (spec) delete html.projects;
  const keys = Object.keys(html), hidden = deskPrefs.hidden.filter(k => keys.includes(k));
  const add = hidden.length ? `<span class="menu-wrap desk-add"><button class="btn sm" type="button" data-act="desk-add" aria-haspopup="menu" aria-expanded="${deskAddOpen}">＋ Добавить блок</button>
      ${deskAddOpen ? `<div class="menu" role="menu">${hidden.map(k => `<button role="menuitem" type="button" data-act="ov-show" data-scope="desk" data-id="${k}">${esc(DESK_TITLES[k] || k)}</button>`).join('')}</div>` : ''}</span>` : '';
  return `<div class="desk-bar"><h2>Мой стол</h2><span class="hint">Блоки переставляются за ⠿, меняют ширину и высоту за край, сворачиваются и скрываются.</span><span class="spacer"></span>${add}<button class="btn ghostbtn sm" type="button" data-act="desk-reset" title="Вернуть стол как при установке">Как было</button></div>
    ${blocksHtml('desk', keys, k => html[k]?.() || '', { wide: k => ['pulse', 'kpis', 'ai', 'progress'].includes(k), selfFold: k => k === 'projects', hiddenLine: '' })}`;
}
let deskAddOpen = false;
onAct({
  'desk-add': () => { deskAddOpen = !deskAddOpen; renderNow(); },
  'desk-reset': () => { deskAddOpen = false; BLK.desk.reset(); },
});
document.addEventListener('click', e => { if (deskAddOpen && !e.target.closest?.('.desk-add')) { deskAddOpen = false; if (state.tab === 'desk') renderNow(); } });
