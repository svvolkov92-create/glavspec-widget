// One row in an attention list; `side` overrides the default deadline text on the right.
function attItem(t, side) {
  const p = projectOf(t), c = executorOf(t), tm = timing(t);
  const right = side ? side(t) : `<div class="due ${tm.cls}">${esc(tm.text)}</div><div class="num hint">${fmtDate(t.finish)}</div>`;
  return `<div class="att-item" data-act="open-task" data-id="${esc(t.id)}" role="button" tabindex="0">
    ${marksHtml(t)}
    <span class="main">${unread(t) ? '<span class="new-dot" title="Новое для вас"></span>' : ''}${esc(p?.name || '—')}${t.title ? ' · ' + esc(t.title) : ''}</span>
    <span class="side">${right}</span>
    <span class="who">${ownerOf(t) ? `<span class="who-o" title="Ответственный в команде">${esc(ownerOf(t).name)}${coOwnersOf(t).length ? ' +' + coOwnersOf(t).length : ''}</span> · ` : ''}${c ? esc(c.name) + (c.phone ? ' · ' + esc(c.phone) : '') : 'исполнитель не назначен'}</span>
  </div>`;
}
// One «Требует внимания» button instead of a row of counters; the list opens under it.
function counters() {
  if (!state.loaded || isEmpty()) return '';
  const a = attention();
  const items = [
    ['new', tasksArr().filter(unread).length, 'work', 'Новое для вас', 'поручено, комментарии и сдачи, которые вы ещё не открыли'],
    ['review', a.review.length, 'review', 'Ждут вашей проверки', 'сданы на проверку'],
    ['overdue', a.overdue.length, 'bad', 'Срок сорван', 'финиш прошёл, работа не сдана'],
    ['att:week', a.week.length, 'warn', 'Сдача в течение 7 дней', ''],
    ['att:milestones', a.milestones.length, 'bad', 'Сорваны контрольные точки', ''],
    ...(canMoney() ? [['att:pay', a.pay.length, 'work', 'Пора платить', 'подрядчикам по графику']] : []),
  ].filter(x => x[1]);
  const total = items.reduce((s, x) => s + x[1], 0);
  const worst = items.some(x => x[2] === 'bad') ? 'bad' : items.length ? 'warn' : 'ok';
  // 4.83: not a fourth list of the same signals — the button opens «Мой день», where «Сначала это» has them all.
  return `<button type="button" class="att-btn tone-${worst}" data-act="att-day" title="${total ? esc(items.map(x => `${x[3]}: ${x[1]}`).join(' · ')) + ' — открыть «Мой день»' : 'Открыть «Мой день»'}">
      ${total ? `Требует внимания <b class="num">${total}</b>` : 'Всё по плану'}</button>
    <div class="menu att-menu" role="menu"${attOpen ? '' : ' hidden'}>${items.length ? items.map(([f, n, tone, label, sub]) => `<button role="menuitem" type="button" class="ccount" data-act="counter" data-f="${f}"><span class="att-n tone-${tone} num">${n}</span><span><b>${label}</b>${sub ? `<small>${sub}</small>` : ''}</span></button>`).join('')
      : '<div class="none">Просрочек, проверок и платежей нет.</div>'}</div>`;
}
function setAttMenu(open) { attOpen = open; const w = $('#att-wrap'); if (w) w.innerHTML = counters(); }
// 4.76: the side panel scrolls (overflow), so a menu opening beside it was cut off and never seen.
// There such a menu is placed in the window, next to its button.
function placeNavMenu(menu, btn) {
  for (const k of ['position', 'left', 'top', 'bottom', 'maxHeight', 'overflowY']) menu.style[k] = '';
  if (menu.hidden || !btn.closest('.nav-left .nav')) return;
  const r = btn.getBoundingClientRect();
  Object.assign(menu.style, { position: 'fixed', left: `${Math.round(r.right + 14)}px`, top: 'auto',
    bottom: `${Math.max(8, Math.round(innerHeight - r.bottom))}px`, maxHeight: `${Math.round(r.bottom - 8)}px`, overflowY: 'auto' });
}
function setCreateMenu(open) {
  $('#create-menu').hidden = !open;
  $('#btn-create').setAttribute('aria-expanded', String(open));
  placeNavMenu($('#create-menu'), $('#btn-create'));
}
// The footer: the hint and the search (4.82: the search only when the status line is off — it has its own).
function footer() {
  const hasDemo = !isSpec() && [...state.projects.values(), ...state.contractors.values(), ...state.tasks.values(), ...liveUsers()].some(x => x.demo);
  return `<div class="foot">
    ${tip('foot', 'Срок сорван — финиш прошёл, а работа не сдана на проверку и не принята. «Осталось» — в рабочих днях по производственному календарю.')}
    <span class="spacer"></span>
    ${statusBar ? '' : '<button class="btn ghostbtn sm" data-act="open-search" type="button" title="Ctrl+K — поиск · Ctrl+N — новая карточка · Ctrl+Z — отменить · Alt+1…7 — вкладки · двойной щелчок по ячейке — правка">Поиск Ctrl+K</button>'}
    ${hasDemo ? '<button class="btn ghostbtn sm" data-act="clear-demo" type="button">Удалить примеры</button>' : ''}
  </div>`;
}
// 4.83: «Карточки» — the list, the Kanban and the Gantt are views of one section: the switch on top of each.
function cardViewsBar() {
  if (!CARD_VIEWS.includes(state.tab)) return '';
  const L = { tasks: 'Список', kanban: 'Канбан', gantt: 'Гант' };
  return `<div class="cv-bar"><div class="seg" role="tablist" aria-label="Вид карточек">${CARD_VIEWS.map(id => `<button class="btn sm${state.tab === id ? ' on' : ''}" type="button" role="tab" data-act="tab" data-id="${id}" aria-selected="${state.tab === id}">${icon(id)}<span>${L[id]}</span></button>`).join('')}</div></div>`;
}
const SKELETON = '<div class="skel" aria-label="Загружаем данные…" role="status"><i class="w3"></i><div class="sk-row"><i></i><i></i><i></i><i></i></div><i class="w9"></i><i class="w7"></i><i class="w9"></i><i class="w5"></i><i class="w7"></i></div>';
function render() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; renderNow(); });
}
let lastWrapKey = ''; // 4.66: tab+mode of the last render, so a tall table keeps its scroll only on the same screen
function renderNow() {
  state.today = todayStr();
  // 4.23: the web version on a phone has its own screens (37-phone.js).
  const phone = phoneOn();
  document.documentElement.classList.toggle('phone', phone);
  if (phone) {
    renderPhone();
    if (state.loaded && state.me) { needsMeNotify(); chatToastNotify(); }
    renderMsg(); msgNotify(); renderFocus();
    if (state.drawer?.kind === 'task' && state.drawer.id) { renderPayments(); renderEcon(); renderPlanPreview(); renderTalk(); if (state.drawer.tab === 'log') loadTaskLog(state.drawer.id); }
    return;
  }
  $('#phone')?.remove();
  $('#att-wrap').innerHTML = counters();
  const overdueCount = state.loaded ? attention().overdue.length : 0;
  const title = !SOLO ? A.titleFor(state.me) : SOLO.kind === 'project' ? (state.projects.get(SOLO.id)?.name || 'Проект') : SOLO.kind === 'links' ? `Связи · ${state.projects.get(linksPage?.pid || SOLO.id)?.name || 'проект'}` : threadTitle(SOLO.id);
  $('#app-title').textContent = title;
  document.title = title;
  $('#user-name').textContent = state.me ? `${state.me.name}${A.directionLabels(state.me).length ? ' · ' + A.directionLabels(state.me).join(', ') : ''}` : '—';
  document.querySelectorAll('[data-role-hide]').forEach(el => { el.hidden = !roleAllows(el.dataset.roleHide); });
  const mt = msgInMenu() ? msgTotals() : null;
  $('#tabs').innerHTML = menuItems().map(t => t.act ? `<button class="tab tab-act" type="button" data-act="${t.act}" data-id="${t.id}" title="${t.label} — чаты на всё окно">${icon('chat')}<span class="lbl">${t.label}</span>${mt?.n ? `<span class="cnt">${mt.n}</span>` : ''}${mt?.at ? `<span class="cnt bad" title="Вас упомянули">@${mt.at}</span>` : ''}</button>` : `<button class="tab" role="tab" type="button" data-act="tab" data-id="${t.id}" aria-selected="${tabOn(t.id)}" title="${tabLabel(t)} — перетащите, чтобы поменять порядок вкладок">${icon(t.id)}<span class="lbl">${tabLabel(t)}</span>${
    t.id === 'tasks' ? `<span class="cnt">${tasksArr().length}</span>` : t.id === 'overview' && overdueCount ? `<span class="cnt bad">${overdueCount}</span>` : ''}</button>`).join('');

  renderSide(); renderStatusBar(); applyWidgetBtn(); // 4.71: «Мои проекты» and pinned chats; the status line
  const app = $('#app');
  if (!state.loaded) { app.innerHTML = SKELETON; return; } // 4.58 (37): the frame of the screen while the data comes
  const active = document.activeElement?.id, caret = document.activeElement?.selectionStart;
  // 4.66: a re-render keeps the focused cell of «Правка» and the scroll of a tall table (same tab and mode).
  const ae = document.activeElement?.dataset || {}, keepSel = ae.ed ? `[data-ed="${CSS.escape(ae.ed)}"]` : ae.lcpick ? `[data-lcpick="${CSS.escape(ae.lcpick)}"]` : '';
  const wrapKey = state.tab + (state.tab === 'tasks' ? tlModeNow() : ''), wrapTop = wrapKey === lastWrapKey ? app.querySelector('.tablewrap.tall')?.scrollTop || 0 : 0;
  lastWrapKey = wrapKey;
  if (SOLO?.kind === 'tray') { app.innerHTML = viewTrayPanel(); return; }
  if (SOLO?.kind === 'links') { renderLinksPage(); return; } // 4.63: «Связи проекта» in its own window
  if (!SOLO && state.me) api.setBadge?.(badgeCount()); // 4.1.1 (34): the number over the taskbar icon
  if (!SOLO && state.me) { needsMeNotify(); chatToastNotify(); }
  if (!SOLO && state.me && !tour) maybeStartTour();
  if (state.win.compact) { app.innerHTML = viewCompact(); renderMsg(); renderFocus(); return; }
  if (state.tab === 'team') { state.tab = 'people'; peopleMode = 'tree'; } // «Команда» merged into «Исполнители» in 2.5
  const view = { day: viewDay, desk: viewDesk, overview: viewOverview, projects: viewProjects, people: viewPeople, orgs: viewOrgs, gantt: viewGantt, kanban: viewKanban, tasks: viewTasks }[state.tab] || viewOverview;
  const flip = flipBefore();
  app.innerHTML = navBarHtml() + docTabsHtml() + cardViewsBar() + view() + footer();
  layoutBlocks(); // 4.36: «Мой день» and «Сводка» — blocks in their places
  renderMsg(); msgNotify(); renderFocus();
  if (active === 'f-q') { const el = $('#f-q'); el?.focus(); try { el.setSelectionRange(caret, caret); } catch { /* not a text input any more */ } }
  if (wrapTop) { const w = app.querySelector('.tablewrap.tall'); if (w) w.scrollTop = wrapTop; }
  if (keepSel) app.querySelector(keepSel)?.focus({ preventScroll: true });
  if (state.tab === 'gantt') drawGanttLinks();
  if (state.tab === 'kanban') fitKanban();
  if (state.drawer?.kind === 'task' && state.drawer.id) { renderPayments(); renderEcon(); renderPlanPreview(); renderTalk(); if (state.drawer.tab === 'log') loadTaskLog(state.drawer.id); }
  navNote();
  kbMark(false); // 4.57: the keyboard highlight survives a re-render
  lassoMark();
  flipAfter(flip);
  placeGMenus(); // 4.58.1: an open Gantt menu stays over the window after a re-render
}

/* ---------- buttons and links of this part: data-act → handler (dispatched in 38-events.js) ---------- */
onAct({
  'att-menu': () => { setAttMenu(!attOpen); },
  'att-day': () => { ACTIONS.get('tab')({ e: {}, id: 'day' }); },
  'create-menu': () => { setCreateMenu($('#create-menu').hidden); },
  'att-go': ({ el }) => { state.tab = 'tasks'; state.filters.status = el.dataset.v; renderNow(); },
});
