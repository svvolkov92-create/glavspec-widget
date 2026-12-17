/* ---------- «Настройки»: one window for everything about the look ---------- */
// 4.12: «О программе» — which version this is (and the server's, when working through «Сервер Пульта»).
async function openAbout() {
  document.querySelector('.about-modal')?.remove();
  const info = (await api.appInfo?.().catch(() => null)) || {};
  const srv = state.remote?.server;
  const row = (k, v) => (v ? `<div class="about-row"><span class="hint">${k}</span><b>${esc(v)}</b></div>` : '');
  const root = document.createElement('div');
  root.className = 'modal-back about-modal';
  root.innerHTML = `<div class="modal about" role="dialog" aria-modal="true" aria-labelledby="about-t"><div class="about-head">${appIconSvg(state.win?.appIcon || 1)}<div><h2 id="about-t">Пульт</h2><p class="hint">ПМ «Тандем» · управление проектами мастерской</p></div></div>
    ${row('Версия', info.web ? `веб-версия${srv?.version ? ` сервера ${srv.version}` : ''}` : info.version ? `${info.version}${info.platform ? ` (${info.platform})` : ''}` : '—')}
    ${srv ? row('Сервер Пульта', `${srv.name ? srv.name + ' · ' : ''}версия ${srv.version || '—'}`) : row('Данные', 'на этом компьютере')}
    ${state.remote?.url ? row('Адрес', state.remote.url) : ''}
    ${row('Пользователь', state.me ? `${state.me.name} — ${A.roleLabel(state.me) || ''}` : '')}
    <div class="modal-f"><button class="btn primary" type="button" data-m="close">Закрыть</button>${info.version || srv?.version ? '<button class="btn ghostbtn" type="button" data-m="copy">Скопировать</button>' : ''}</div></div>`;
  document.body.append(root);
  root.addEventListener('click', e => {
    if (e.target === root || e.target.dataset.m === 'close') root.remove();
    if (e.target.dataset.m === 'copy') navigator.clipboard?.writeText([...root.querySelectorAll('.about-row')].map(r => r.innerText.replace(/\s*\n\s*/, ': ')).join('\n')).then(() => toast('Скопировано'), () => {});
  });
  root.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); root.remove(); } });
  root.querySelector('[data-m="close"]').focus();
}
function openSettings(sec = '') {
  setViewMenu(false);
  let root = document.querySelector('.settings-modal');
  if (!root) {
    setQuery = ''; // a fresh window — no search left from last time
    root = document.createElement('div');
    root.className = 'modal-back settings-modal';
    root.innerHTML = `<div class="modal wide-modal settings" role="dialog" aria-modal="true" aria-labelledby="stitle"><h2 id="stitle">Настройки</h2><div class="set-wrap"><div class="set-side"><input id="set-q" type="search" placeholder="Найти настройку…" aria-label="Найти настройку" value="${esc(setQuery)}" autocomplete="off"><small class="hint set-qh" id="set-qh"></small><nav class="set-nav" id="set-nav" aria-label="Разделы настроек"></nav></div><div id="set-body"></div></div>
      <div class="modal-f"><button class="btn primary" type="button" data-m="close">Готово</button><button class="btn ghostbtn" type="button" data-act="about">О программе</button><span class="hint">Настройки вида хранятся на этом компьютере.</span></div></div>`;
    document.body.append(root);
    root.addEventListener('click', e => {
      if (e.target === root || e.target.dataset.m === 'close' || e.target.closest('[data-close-set]')) { root.remove(); return; } // 4.82: a drawer opens instead
      setTimeout(renderSettings, 30); // after the global handler applied the change
    });
    root.addEventListener('change', () => setTimeout(renderSettings, 30));
    root.addEventListener('keydown', e => {
      if (e.target.id === 'set-q') return setSearchKey(e);
      if (e.target.closest?.('#set-nav') && ['ArrowDown', 'ArrowUp'].includes(e.key)) return setNavKey(e);
      if (e.key === 'Escape') { e.stopPropagation(); root.remove(); }
    });
    setPage = !!sec;
    healthFetch();
  }
  if (sec) { setCat = setPageOf(sec); setFocusSec = sec; setPage = true; }
  api.appInfo?.().then(i => { setAbout = i || {}; renderSettings(); }).catch(() => {});
  renderSettings();
}
// 4.18: «Настройки» by categories — the list on the left, the chosen one on the right (remembered on this computer).
// 4.83: setCat is a page (setPageOf turns an old section id into its page); setFocusSec — the section to scroll to.
let setCat = setPageOf(loadLocal('setCat', 'look')), setAbout = {}, setFocusSec = '';
function aboutHtml() {
  const i = setAbout, srv = state.remote?.server;
  const row = (k, v) => (v ? `<div class="about-row"><span class="hint">${k}</span><b>${esc(v)}</b></div>` : '');
  return `<div class="about-head">${appIconSvg(state.win?.appIcon || 1)}<div><b>Пульт</b><p class="hint">ПМ «Тандем» · управление проектами мастерской</p></div></div>
    ${row('Версия', i.web ? `веб-версия${srv?.version ? ` сервера ${srv.version}` : ''}` : i.version ? `${i.version}${i.platform ? ` (${i.platform})` : ''}` : '—')}
    ${srv ? row('Сервер Пульта', `${srv.name ? srv.name + ' · ' : ''}версия ${srv.version || '—'}`) : row('Данные', 'на этом компьютере')}
    ${state.remote?.url ? row('Адрес', state.remote.url) : ''}${row('Пользователь', state.me ? `${state.me.name} — ${A.roleLabel(state.me) || ''}` : '')}`;
}
let setQuery = '', setFirstHit = '';
document.addEventListener('input', e => { if (e.target.id === 'set-q') { setQuery = e.target.value; renderSettings(); } });
// Enter opens the first section with hits, Esc clears the search (the window stays), ↓ goes to the menu.
function setSearchKey(e) {
  if (e.key === 'Escape' && setQuery) { e.preventDefault(); e.stopPropagation(); setQuery = e.target.value = ''; renderSettings(); }
  else if (e.key === 'Escape') { e.stopPropagation(); document.querySelector('.settings-modal')?.remove(); }
  else if (e.key === 'Enter') { if (setFirstHit) { e.preventDefault(); setCat = setFirstHit; setPage = true; renderSettings(); } }
  else if (e.key === 'ArrowDown') { e.preventDefault(); $('#set-nav .set-cat:not(.off)')?.focus(); }
}
function setNavKey(e) {
  e.preventDefault();
  const all = [...document.querySelectorAll('#set-nav .set-cat')], i = all.indexOf(document.activeElement), n = all[i + (e.key === 'ArrowDown' ? 1 : -1)];
  if (!n) { if (e.key === 'ArrowUp') $('#set-q')?.focus(); return; }
  setCat = n.dataset.v; saveLocal('setCat', setCat); renderSettings();
  document.querySelector(`#set-nav .set-cat[data-v="${CSS.escape(setCat)}"]`)?.focus();
}
function renderSettings() {
  const body = $('#set-body');
  if (!body) return;
  const top = body.scrollTop;
  const tabs = orderedTabs().filter(t => t.act ? !SOLO : visibleTabs().includes(t));
  body.innerHTML = `<section class="set-sec" data-sec-id="view" data-sec-label="Внешний вид"><h3>Внешний вид</h3>${viewSectionsHtml(true)}<p class="hint">Прозрачность, «поверх окон» и сквозные клики — в меню «Окно» в заголовке.</p></section>
    <section class="set-sec" data-sec-id="tabs" data-sec-label="Меню"><h3>Меню</h3><div class="vm-sec"><span class="vm-h">Где меню</span><div class="seg">${NAV_POS.map(([k, l]) => `<button class="btn sm ${nav.pos === k ? 'on' : ''}" type="button" data-act="nav-pos" data-v="${k}">${l}</button>`).join('')}</div>${nav.pos === 'left' ? `<label class="chk vm-mini"><input type="checkbox" data-act="nav-mini-chk"${nav.mini ? ' checked' : ''}> Только значки</label>` : ''}</div><p class="hint">Снимите галку — пункт уйдёт из меню (раздел останется доступен по ссылкам и через Ctrl+K). Порядок — стрелками или перетаскиванием прямо в меню. По умолчанию у каждой роли своё короткое меню; Канбан и Гант — виды раздела «Задачи».</p>${tabs.map((x, i) => `<div class="cols-row"><label class="chk"><input type="checkbox" data-act="tab-hide" data-id="${x.id}"${tabHidden(x.id) ? '' : ' checked'}> ${icon(x.act ? 'chat' : x.id)} ${esc(tabLabel(x))}${x.act ? ' <span class="hint">— мессенджер на всё окно</span>' : ''}</label><span class="spacer"></span><button class="btn ghostbtn sm" type="button" data-act="tab-move" data-id="${x.id}" data-dir="-1"${i ? '' : ' disabled'}>↑</button><button class="btn ghostbtn sm" type="button" data-act="tab-move" data-id="${x.id}" data-dir="1"${i < tabs.length - 1 ? '' : ' disabled'}>↓</button></div>`).join('')}
      <button class="btn ghostbtn sm" type="button" data-act="tabs-reset">Как для роли</button></section>
    ${isSpec() ? '' : `<section class="set-sec" data-sec-id="cols" data-sec-label="Столбцы таблиц"><h3>Столбцы в таблицах задач</h3>${colRowsHtml()}</section>`}
    <section class="set-sec" data-sec-id="tips" data-sec-label="Подсказки"><h3>Подсказки</h3>
      <label class="chk"><input type="checkbox" data-act="set-hints"${hintsOn ? ' checked' : ''}> Показывать подсказки: плашки с пояснениями и строки под полями</label>
      <label class="chk"><input type="checkbox" data-act="terms-on"${termsOn ? ' checked' : ''}> Подчёркивать термины пунктиром и объяснять при наведении</label>
      ${tipsClosed.size ? `<div class="cab-row"><span class="hint">Скрыто плашек: ${tipsClosed.size}.</span><button class="btn ghostbtn sm" type="button" data-act="tips-reset">Показать снова</button></div>` : ''}</section>
    <section class="set-sec" data-sec-id="ov" data-sec-label="Сводка"><h3>Панели сводки</h3>${ovRowsHtml()}</section>
    <section class="set-sec" data-sec-id="game" data-sec-label="Поощрения"><h3>Поощрения</h3><p class="hint">«Принято с первого раза», общая цель проекта и «Спасибо» в обсуждении. Считаются качество и общий результат, а не количество задач.</p>
      <div class="seg"><button class="btn sm ${game ? 'on' : ''}" type="button" data-act="set-game" data-v="1">Показывать</button><button class="btn sm ${game ? '' : 'on'}" type="button" data-act="set-game" data-v="0">Выключить</button></div></section>
    ${checksSectionHtml()}
    ${aiSectionHtml()}
    ${mcpSectionHtml()}
    ${pushSectionHtml()}
    ${rolesSectionHtml()}
    ${cab?.allowed ? `<section class="set-sec" data-sec-id="cab" data-sec-label="Кабинет заказчика"><h3>Кабинет заказчика</h3><p class="hint">${cab.local ? '' : cab.configured ? `Подключён: ${esc(cab.url)}${cab.lastSync ? ` · связь ${cabTime(cab.lastSync)}` : ''}${cab.lastError ? ` · <span class="neg">${esc(cab.lastError)}</span>` : ''}` : cab.keyLost ? `<span class="neg">Адрес сервера ${esc(cab.url)} сохранён, а ключ команды из прошлой версии не переносится — откройте настройку кабинета и введите ключ заново.</span>` : 'Не подключён. Заказчик сможет смотреть свой проект в браузере или на телефоне.'}</p>
      ${cab.local ? `<p class="hint">Работает на этом компьютере · для заказчиков в офисе: ${esc(cab.publicUrl)}</p><button class="btn sm" type="button" data-act="cab-local-stop">Остановить</button><button class="btn ghostbtn sm" type="button" data-act="cab-settings">Подключить к отдельному серверу…</button>`
        : cab.configured ? '<button class="btn sm" type="button" data-act="cab-settings">Изменить подключение…</button>'
        : '<button class="btn primary sm" type="button" data-act="cab-local-start">Запустить на этом компьютере</button><button class="btn ghostbtn sm" type="button" data-act="cab-settings">Подключить к отдельному серверу…</button>'}
      ${cab.configured ? '<div class="cab-row"><button class="btn ghostbtn sm" type="button" data-act="cab-legal">Согласие и политика…</button><span class="hint">галки «согласие на обработку данных» и «политика» при входе заказчика</span></div>' : ''}</section>` : ''}`;
  body.insertAdjacentHTML('beforeend', `${healthSectionHtml()}${dataSectionHtml()}<section class="set-sec" data-sec-id="about" data-sec-label="О программе"><h3>О программе</h3>${aboutHtml()}
    <div class="vm-sec"><span class="vm-h">Для разработчика</span><div class="cab-row"><button class="btn ghostbtn sm" type="button" data-act="usage" data-close-set>Статистика использования</button><span class="hint">что из программы вы реально используете</span></div><div class="cab-row"><button class="btn ghostbtn sm" type="button" data-fb="list" data-close-set>Пометки для разработчика…</button><span class="hint">список пометок и выгрузка одним файлом (Ctrl+Shift+F)</span></div></div></section>`);
  for (const [, , ids] of SET_PAGES) for (const id of ids) { const x = body.querySelector(`.set-sec[data-sec-id="${id}"]`); if (x) body.append(x); } // in the order of the pages
  const secs = [...body.querySelectorAll('.set-sec[data-sec-id]')];
  secs.forEach(x => { x.dataset.page = setPageOf(x.dataset.secId); });
  const pages = SET_PAGES.map(p => p[0]).filter(id => secs.some(x => x.dataset.page === id));
  if (!pages.includes(setCat)) setCat = 'look';
  // 4.30 → 4.70 → 4.83: «Найти настройку…» — every page stays in the menu with the number of hits; the open one stays
  // while it has hits, otherwise the first with hits opens; the words are marked on the page.
  const secHits = Object.fromEntries(secs.map(x => [x.dataset.secId, setHits(x)]));
  const hits = Object.fromEntries(pages.map(id => [id, secs.filter(x => x.dataset.page === id).reduce((n, x) => n + secHits[x.dataset.secId], 0)]));
  const q = setWords().length > 0;
  // A word people use («копии», «крупнее») points at its page first; otherwise the order of the menu.
  const firstHit = setFirstHit = setSyn().map(x => setPageOf(x[1])).find(id => hits[id]) || pages.find(id => hits[id]) || '';
  const cur = q && !hits[setCat] && firstHit ? firstHit : setCat;
  secs.forEach(x => { x.hidden = x.dataset.page !== cur; });
  const shown = secs.filter(x => !x.hidden);
  if (q) shown.forEach(x => { if (secHits[x.dataset.secId]) { setHighlight(x); x.querySelectorAll('details').forEach(d => { if (d.querySelector('.set-hit, mark')) d.open = true; }); } }); // marks first: the head quotes the query
  setPageHead(shown, pages, hits, cur);
  $('.settings .set-wrap')?.classList.toggle('show-page', setPage);
  const navEl = $('#set-nav');
  if (navEl) navEl.innerHTML = setNavHtml(pages, cur, hits);
  const qh = $('#set-qh');
  const nHit = Object.values(hits).filter(Boolean).length;
  if (qh) qh.textContent = q ? (firstHit ? `в ${nHit} ${plural(nHit, 'разделе', 'разделах', 'разделах')} · Enter — открыть первый` : 'Ничего не нашлось') : 'например: «крупнее», «копии», «права»';
  body.scrollTop = top;
  if (setFocusSec) { const f = body.querySelector(`.set-sec[data-sec-id="${CSS.escape(setFocusSec)}"]`); setFocusSec = ''; if (f && !f.hidden && f !== shown[0]) f.scrollIntoView({ block: 'start' }); }
  fillAiBox(); // 4.29: its state comes from the server
  fillMcpBox(); // 4.51
  fillPushBox(); // 4.90
}
// «⚙ Столбцы» opens right next to the table; headers can also be dragged to a new place.
let colsOpen = false;
// Header drag: drop a column onto another header to put it there.
let colDrag = null;
document.addEventListener('dragstart', e => {
  const th = e.target.closest?.('th[data-col]');
  if (!th) return;
  colDrag = th.dataset.col;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', 'col:' + colDrag);
  th.classList.add('dragging');
});
document.addEventListener('dragover', e => {
  if (!colDrag) return;
  const th = e.target.closest?.('th[data-col]');
  $$('th.drop-ok').forEach(x => { if (x !== th) x.classList.remove('drop-ok'); });
  if (!th || th.dataset.col === colDrag) return;
  e.preventDefault();
  th.classList.add('drop-ok');
});
document.addEventListener('drop', e => {
  if (!colDrag) return;
  const th = e.target.closest?.('th[data-col]'), from = colDrag;
  colDrag = null;
  if (!th || th.dataset.col === from) return;
  e.preventDefault();
  const all = colOrder().map(c => c.id), fi = all.indexOf(from), ti = all.indexOf(th.dataset.col);
  all.splice(fi, 1);
  all.splice(all.indexOf(th.dataset.col) + (fi < ti ? 1 : 0), 0, from);
  setColPrefs({ order: all });
});
document.addEventListener('dragend', () => { colDrag = null; $$('th.dragging, th.drop-ok').forEach(x => x.classList.remove('dragging', 'drop-ok')); });


// Cards whose responsible person has no direction for some of the marks (e.g. directions were changed later).
// Per responsible person whose directions don't cover the card's marks: [{ user, gaps, text }].
const gapsOf = t => A.ownersOf(t).map(id => state.users?.get(id)).filter(Boolean)
  .map(user => ({ user, gaps: A.profileGaps(user, t) })).filter(x => x.gaps.length)
  .map(x => ({ ...x, text: A.profileMessage(x.user, x.gaps) }));
// Confirmed («всё равно назначить») cards are not repeated as warnings in the overview.
const offProfile = list => list.filter(t => t.status !== 'done' && !t.profileOk && gapsOf(t).length);
const sideProfile = t => {
  const g = gapsOf(t)[0];
  return `<div class="due bad">${esc(g.gaps.map(x => x.mark).join(', '))} — не по профилю</div><div class="hint">${esc(g.user.name)}: нет «${esc([...new Set(g.gaps.map(x => x.direction.label))].join(', '))}»</div>`;
};
const sideMilestone = t => {
  const m = L.milestonesOf(t, state.today).overdue[0];
  return `<div class="due bad">КТ «${esc(m.title || 'без названия')}»</div><div class="num hint">сорвана на ${dayNum(state.today) - dayNum(m.date)} дн.</div>`;
};
const sidePay = t => {
  const pp = L.paymentPlan(t, state.today);
  const docs = [!t.invoiceReceived ? 'счёт не получен' : '', t.status === 'done' && !t.actSigned ? 'акт не подписан' : ''].filter(Boolean).join(' · ');
  return `<div class="due warn num">${money(pp.dueNow)}</div><div class="hint">${esc(docs || 'документы в порядке')}</div>`;
};
const sideNoAct = t => `<div class="due warn">акт не подписан</div><div class="num hint">принято ${fmtDate(L.reviewStats(t, state.today).accepted)}</div>`;
const lastSubmit = t => [...(t.comments || [])].reverse().find(c => c.kind === 'submit');
const sideReview = t => {
  const rs = L.reviewStats(t, state.today), rep = lastSubmit(t);
  return `<div class="due">на проверке${rs.stageSince ? ` ${dayNum(state.today) - dayNum(rs.stageSince)} дн.` : ''}</div><div class="num hint">${rs.rounds ? `круг замечаний ${rs.rounds + 1}` : 'первая сдача'}</div>`
    + (rep ? `<div class="hint rep-line" title="${esc(rep.text)}">${esc(rep.user)}: ${esc(rep.text)}</div>` : '');
};
const sideNew = t => {
  const c = (t.comments || []).at(-1);
  const fresh = c && c.ts > (t.seen?.[state.me?.id] || '') && c.userId !== state.me?.id;
  return fresh ? `<div class="due work">${c.kind === 'submit' ? 'сдано на проверку' : 'комментарий'}</div><div class="hint rep-line">${esc(c.user)}: ${esc(c.text)}</div>`
    : '<div class="due work">поручено вам</div><div class="hint">откройте задачу</div>';
};
const sideAbsence = t => {
  const h = absHits(t)[0];
  return `<div class="due ${h.onFinish ? 'bad' : 'warn'}">${h.onFinish ? 'финиш во время отсутствия' : 'отсутствие в период работы'}</div><div class="hint">${esc(A.absenceText(h))}</div>`;
};
const sideQuiet = t => {
  const d = dayNum(state.today) - dayNum(A.lastActivity(t).slice(0, 10));
  return `<div class="due warn">тишина ${days(d)}</div><div class="hint">последнее: ${fmtDate(A.lastActivity(t).slice(0, 10))}</div>`;
};
function quietSelect() {
  const opt = n => `<option value="${n}"${n === quietDays ? ' selected' : ''}>${n} дн.</option>`;
  return `<label class="hint quiet-sel">без изменений от <select id="quiet-days">${[3, 5, 7, 10, 14, 21].map(opt).join('')}</select></label>`;
}

const sideBlocked = t => {
  const i = L.dependencyIssues(t, state.tasks, state.today)[0];
  return `<div class="due bad">ждёт ${esc(sectionsOf(i.pred).join(', '))}</div><div class="hint">${i.kind === 'overdue' ? 'смежник сорвал срок' : `смежник до ${fmtDate(i.pred.finish)}`}</div>`;
};
// The attention lists feed the header counters, the overview and filters — compute once per data/date change.
let attCache = null;
const attention = () => {
  if (attCache && attCache.tasks === state.tasks && attCache.projects === state.projects && attCache.today === state.today) return attCache.v;
  attCache = { tasks: state.tasks, projects: state.projects, today: state.today, v: L.attention(tasksArr(), state.today) };
  return attCache.v;
};

/* ---------- buttons and links of this part: data-act → handler (dispatched in 38-events.js) ---------- */
onAct({
  'about': () => { if (document.querySelector('.settings-modal')) { setCat = 'about'; setPage = true; renderSettings(); } else openAbout(); },
  'set-hints': ({ el }) => { hintsOn = !!el.checked; saveLocal('hintsOn', hintsOn); applyHints(); renderNow(); },
  'set-cat': ({ el }) => { setCat = setPageOf(el.dataset.v); if (el.dataset.v !== setCat) setFocusSec = el.dataset.v; setPage = true; saveLocal('setCat', setCat); const b = $('#set-body'); if (b) b.scrollTop = 0; renderSettings(); },
  'tips-reset': () => { tipsClosed.clear(); saveLocal('tipsClosed', []); tipDays = {}; saveLocal('tipDays', {}); renderNow(); },
  'cols-pop': ({ el }) => { colsOpen = !colsOpen; el.closest('.cols-wrap').querySelector('.cols-menu').hidden = !colsOpen; },
  'settings': ({ el }) => { closeCardMenu(); openSettings(el.dataset.sec); },
  'set-backdrop': ({ el }) => { api.setBackdrop?.(el.dataset.v).then(ok => { if (ok === false) toast('Этот фон Windows здесь недоступен — осталась своя прозрачность.', true); }); },
  'nav-pos': ({ el }) => { setNav({ pos: el.dataset.v }); },
  'nav-mini': () => { setNav({ mini: !nav.mini }); },
  'nav-mini-chk': ({ el }) => { setNav({ mini: el.checked }); },
  'set-theme': ({ el }) => { api.setTheme(el.dataset.v); },
});
