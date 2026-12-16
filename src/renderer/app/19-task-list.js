// 4.58 (38): an empty list says what will be here and offers the next step, with a small drawing.
const EMPTY_IC = '<svg class="em-ic" viewBox="0 0 48 40" aria-hidden="true"><rect x="4" y="8" width="30" height="24" rx="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M10 16h18M10 22h12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><rect x="18" y="4" width="26" height="20" rx="3" fill="var(--surface)" stroke="var(--accent)" stroke-width="2"/><path d="M24 12h14M24 17h9" stroke="var(--accent)" stroke-width="2" stroke-linecap="round"/></svg>';
// `tree` (4.66, «Все задачи» → «Просмотр»): cards by project under a header with totals, a section's assignments inside it,
// one line per card; the money columns step aside when every card shown has none.
function taskTable(list, { showProject = true, showContractor = true, empty = 'Задач пока нет.', emptyActs = '', tall = false, limitKey = 'table', select = false, tree = false } = {}) {
  // 4.36: assignments of one section to one direction — one row
  const src = list, entries = tree ? tlTreeEntries(list) : sortTasks(asgCompact(list)).map(t => ({ t }));
  list = entries.filter(x => x.t && !x.ctx).map(x => x.t); // the cards on screen (a folded project's are not)
  const noMoney = tree && !src.some(t => budgetOf(t) || paidOf(t));
  const showMoney = canMoney() && !noMoney, edit = canEditFields(), showOwner = !isSpec();
  const cols = colOrder().filter(c => !colPrefs.hidden.includes(c.id) || c.fixed)
    .filter(c => (c.id !== 'project' || (showProject && !tree)) && (c.id !== 'contractor' || showContractor) && (c.id !== 'owner' || showOwner) && (!c.money || showMoney));
  // 4.30: an editable cell shows «✎» on hover — one click edits it (a double click on the cell does too).
  const cell = (field, cls, inner) => (edit || field === 'status' ? `<td class="${cls}" data-edit="${field}" title="${EDIT_HINT}">${inner}<button class="ced" type="button" tabindex="-1" aria-label="Изменить"></button></td>` : `<td class="${cls}">${inner}</td>`);
  const HEAD = { project: () => sortTh('project', 'Проект'), marks: () => sortTh('marks', 'Разделы'), owner: () => sortTh('owner', 'Ответственный'),
    contractor: () => sortTh('contractor', 'Исполнитель'), start: () => sortTh('start', 'Старт'), finish: () => sortTh('finish', 'Финиш'),
    status: () => sortTh('status', 'Статус'), ready: () => sortTh('ready', 'Готовность'), budget: () => sortTh('budget', 'Бюджет', 'r'), paid: () => sortTh('paid', 'Оплачено', 'r'), rest: () => sortTh('rest', 'Остаток', 'r') };
  const CELL = {
    project: t => `<td>${esc(projectOf(t)?.name || '— проект удалён —')}</td>`,
    marks: t => `<td><div class="sec">${unread(t) ? '<span class="new-dot" title="Новое для вас"></span>' : ''}${marksHtml(t)}${t.title ? `<span class="t">${esc(t.title)}</span>` : ''}</div></td>`,
    owner: t => { const o = ownerOf(t); return cell('owner', '', o ? `${esc(o.name)}${coOwnersOf(t).length ? ` <span class="chip tone-idle" title="Соисполнители: ${esc(coOwnersOf(t).map(u => u.name).join(', '))}">+${coOwnersOf(t).length}</span>` : ''}<div class="hint role-hint">${esc(A.roleLabel(o) || '')}</div>${absHits(t).length ? `<div class="due warn" title="${esc(absHits(t).map(A.absenceText).join('; '))}">отпуск/больничный</div>` : ''}${gapsOf(t).length ? `<div class="due ${t.profileOk ? 'warn' : 'bad'}" title="${esc(gapsOf(t).map(x => x.text).join(' '))}">${t.profileOk ? 'не по профилю (подтверждено)' : 'не по профилю'}</div>` : ''}` : '<span class="hint">не назначен</span>'); },
    contractor: t => { const e = executorOf(t); return cell('contractor', '', e ? execLine(t) : '<span class="hint">не назначен</span>'); },
    start: t => cell('start', 'num', fmtDate(t.start)),
    finish: t => { const tm = timing(t); return cell('finish', '', `<div class="num">${fmtDate(t.finish)}</div><div class="due ${tm.cls}">${esc(tm.text)}</div>${finishExtras(t)}`); },
    status: t => cell('status', '', statusChip(t)),
    ready: t => (canEditFields() && L.readinessManual(t.status) ? cell('ready', '', tree ? readyMini(t) : readyHtml(t)) : `<td>${tree ? readyMini(t) : readyHtml(t)}</td>`),
    budget: t => cell('budget', 'r num', money(budgetOf(t))),
    paid: t => `<td class="r"><div class="num">${money(paidOf(t))}</div>${payBar(t)}</td>`,
    rest: t => { const rest = restOf(t), due = L.paymentPlan(t, state.today).dueNow; return `<td class="r"><div class="num ${rest < 0 ? 'neg' : ''}">${money(rest)}</div>${due > 0 ? `<div class="due warn">пора платить ${money(due)}</div>` : ''}</td>`; },
  };
  if (tree) Object.assign(CELL, {
    marks: (t, x) => `<td><div class="sec lc-sec${x.depth ? ' lc-kid' : ''}">${x.kids?.length ? `<button class="lc-tw" type="button" data-act="lc-sec" data-id="${esc(t.id)}" aria-expanded="${!!x.open}" title="${x.open ? 'Свернуть' : 'Показать'} задания раздела">${x.open ? '▾' : '▸'}</button>` : x.depth ? '' : '<span class="lc-tw"></span>'}${unread(t) ? '<span class="new-dot" title="Новое для вас"></span>' : ''}${marksHtml(t)}${t.title ? `<span class="t" title="${esc(t.title)}">${esc(t.title)}</span>` : ''}${x.asg ? tlAsgChip(x.asg) : ''}${x.ctx ? '<span class="hint lc-ctx-h">раздел — для порядка</span>' : ''}</div></td>`,
    owner: t => { const o = ownerOf(t), g = gapsOf(t), ab = absHits(t); return cell('owner', '', o ? `${esc(o.name)}${coOwnersOf(t).length ? ` <span class="chip tone-idle" title="Соисполнители: ${esc(coOwnersOf(t).map(u => u.name).join(', '))}">+${coOwnersOf(t).length}</span>` : ''}${ab.length ? ` <span class="lc-ic warn" title="${esc(ab.map(A.absenceText).join('; '))}">отп.</span>` : ''}${g.length ? ` <span class="lc-ic ${t.profileOk ? 'warn' : 'bad'}" title="${esc((t.profileOk ? 'Не по профилю — подтверждено. ' : 'Не по профилю. ') + g.map(x => x.text).join(' '))}">⚑</span>` : ''}` : '<span class="hint">не назначен</span>'); },
    finish: t => cell('finish', '', `<span class="num">${fmtDate(t.finish)}</span>${dueMini(t)}${finishMini(t)}`),
    status: t => cell('status', '', statusPlain(t)),
  });
  const lim = limitOf(limitKey, tall ? 150 : 15), shownE = entries.slice(0, lim), shown = shownE.filter(x => x.t && !x.ctx).map(x => x.t);
  const pick = select && state.bulk;
  const allOn = pick && shown.length && shown.every(t => state.bulk.has(t.id));
  // 4.58 (17): the width of a column — by dragging the border of its head (double click — back to auto); remembered.
  const colW = id => (colPrefs.w?.[id] ? ` style="width:${colPrefs.w[id]}px"` : '');
  const head = `<tr>${pick ? `<th class="bulk-c"><input type="checkbox" data-act="bulk-all" aria-label="Выбрать все показанные"${allOn ? ' checked' : ''} data-ids="${esc(shown.map(t => t.id).join(' '))}"></th>` : ''}${cols.map(c => HEAD[c.id]().replace('<th', `<th draggable="true" data-col="${c.id}"${colW(c.id)}`).replace(/<\/th>$/, `<span class="col-rs" data-col-rs="${c.id}" title="Потяните — ширина столбца; двойной щелчок — по содержимому"></span></th>`)).join('')}<th class="more-c" aria-label="Действия"></th></tr>`;
  // 4.58 (27): «Итого» under the money columns.
  const sumOf = f => shown.reduce((a, t) => a + L.cents(f(t)), 0) / 100;
  const SUM = { budget: () => money(sumOf(budgetOf)), paid: () => money(sumOf(paidOf)), rest: () => money(sumOf(restOf)) };
  const foot = showMoney && shown.length > 1 && cols.some(c => SUM[c.id]) ? `<tfoot><tr class="tot">${pick ? '<td></td>' : ''}${cols.map((c, i) => `<td class="${SUM[c.id] ? 'r num' : ''}">${SUM[c.id] ? SUM[c.id]() : i === 0 ? `Итого${list.length > shown.length ? ` <span class="hint">(показано ${shown.length})</span>` : ''}` : ''}</td>`).join('')}<td></td></tr></tfoot>` : '';
  const span = cols.length + 1 + (pick ? 1 : 0);
  const rows = src.length ? shownE.map(x => { const t = x.t;
    if (x.head !== undefined) return tlHeadRow(x, span);
    return `<tr class="row${pick && state.bulk.has(t.id) ? ' picked' : ''}${x.depth ? ' lc-kid-r' : ''}${x.ctx ? ' lc-ctx' : ''}" data-act="open-task" data-id="${esc(t.id)}">${pick ? `<td class="bulk-c">${x.ctx ? '' : `<input type="checkbox" data-act="bulk-pick" data-id="${esc(t.id)}"${state.bulk.has(t.id) ? ' checked' : ''} aria-label="Выбрать">`}</td>` : ''}${cols.map(c => CELL[c.id](t, x)).join('')}<td class="more-c"><button class="card-more" type="button" data-act="card-more" data-id="${esc(t.id)}" title="Действия с задачей (или правый щелчок)" aria-label="Действия с задачей"></button></td></tr>`; }).join('')
    : `<tr class="empty-row"><td colspan="${cols.length + 1 + (pick ? 1 : 0)}"><div class="empty-mini">${EMPTY_IC}<span class="em-t">${esc(empty)}</span>${emptyActs ? `<span class="empty-acts">${emptyActs}</span>` : ''}</div></td></tr>`;
  const more = moreBtn(limitKey, entries.length, shownE.length, tall ? 300 : 100);
  return `<div class="tablewrap${tall ? ' tall sticky1' : ''}${tree ? ' lc-tree' : ''}"><table><thead>${head}</thead><tbody>${rows}</tbody>${list.length ? foot : ''}</table>${more ? `<div class="more-row">${more}</div>` : ''}</div>${noMoney && canMoney() && src.length ? '<div class="hint lc-note">Столбцы денег скрыты: у показанных задач бюджета и оплат нет.</div>' : ''}`;
}
// 4.58 (17): dragging a column border.
let colRs = null;
document.addEventListener('pointerdown', e => {
  const h = e.target.closest?.('.col-rs[data-col-rs]');
  if (!h) return;
  e.preventDefault(); e.stopPropagation();
  const th = h.closest('th');
  colRs = { id: h.dataset.colRs, th, x: e.clientX, w: th.getBoundingClientRect().width };
  document.body.classList.add('col-resizing');
}, true);
document.addEventListener('pointermove', e => { if (colRs) colRs.th.style.width = `${Math.max(48, Math.round(colRs.w + e.clientX - colRs.x))}px`; });
document.addEventListener('pointerup', () => {
  if (!colRs) return;
  const w = Math.round(colRs.th.getBoundingClientRect().width), store = colRs.th.closest('[data-col-store]')?.dataset.colStore;
  // 4.86: «Люди → Список» keeps its own widths
  if (store === 'ppl') { pplColW = { ...pplColW, [colRs.id]: w }; saveLocal('pplCols', pplColW); } else { colPrefs.w = { ...(colPrefs.w || {}), [colRs.id]: w }; saveLocal('cols', colPrefs); }
  colRs = null;
  setTimeout(() => document.body.classList.remove('col-resizing'), 0); // the click after the drag does not sort
});
document.addEventListener('dblclick', e => {
  const h = e.target.closest?.('.col-rs[data-col-rs]'); if (!h) return;
  e.preventDefault(); e.stopPropagation();
  if (h.closest('[data-col-store]')?.dataset.colStore === 'ppl') { pplColW = { ...pplColW }; delete pplColW[h.dataset.colRs]; saveLocal('pplCols', pplColW); renderNow(); return; }
  const w = { ...(colPrefs.w || {}) }; delete w[h.dataset.colRs]; setColPrefs({ w });
}, true);
document.addEventListener('dragstart', e => { if (e.target.closest?.('.col-rs') || document.body.classList.contains('col-resizing')) e.preventDefault(); }, true);
// The filter of «Все задачи»: `f` — the filter fields, `att` — the ids of an «att:…» list (the header counters).
// 4.66: also counts the views and tells which edited card would leave the view.
function taskMatch(t, f, att = null) {
  if (f.project && t.projectId !== f.project) return false;
  if (!execMatch(t, f.contractor)) return false;
  if (att && !att.has(t.id)) return false;
  const st = f.status;
  if (st.startsWith('att:') ? false : st === 'active' ? !ACTIVE.has(t.status) : st === 'grp:work' ? !['in_progress', 'revision'].includes(t.status) : st === 'grp:idle' ? !['not_started', 'paused'].includes(t.status) : st === 'overdue' ? !timing(t).overdue : st === 'new' ? !unread(t) : st === 'quiet' ? !quietList([t]).length : (st && t.status !== st)) return false;
  if (f.owner && !hasOwner(t, f.owner === 'me' ? state.me?.id : f.owner)) return false;
  if (f.mark && !sectionsOf(t).includes(f.mark)) return false;
  const q = (f.q || '').trim().toLowerCase();
  if (q && ![sectionsOf(t).join(' '), t.title, t.note, t.contractNo, projectOf(t)?.name, contractorOf(t)?.name].join(' ').toLowerCase().includes(q)) return false;
  return true;
}
// «att:…» statuses come from the header counters: the same lists the overview shows.
const attOf = f => (f.status.startsWith('att:') ? new Set((attention()[f.status.slice(4)] || []).map(t => t.id)) : null);
function filterTasks(f = state.filters) {
  const att = attOf(f);
  return tasksArr().filter(t => taskMatch(t, f, att)).sort(sortByDeadline);
}
function viewTasks() {
  if (isEmpty()) return emptyState();
  const list = filterTasks(), tt = totals(list), mode = tlModeNow();
  return `${tlViewsHtml()}${tlQueryHtml()}
    <section class="panel lc-panel"><div class="panel-h"><h3>Задачи</h3><span class="meta">${tt.count}${canMoney() ? ` · бюджет ${money(tt.budget)} · оплачено ${money(tt.paid)} · остаток ${money(tt.rest)}` : ''}</span>${tlModesHtml()}<span class="spacer"></span>${mode === 'view' ? `${canEditFields() ? `<button class="btn ghostbtn sm${state.bulk ? ' on' : ''}" type="button" data-act="bulk-toggle" title="Отметить несколько задач и изменить их разом">${state.bulk ? 'Готово' : 'Выбрать несколько'}</button>` : ''}${colsMenu()}` : ''}</div>
    ${mode === 'edit' ? tlEditHtml(list) : mode === 'triage' ? tlTriageHtml(list)
    : `${state.bulk ? bulkBar() : ''}${taskTable(list, list.length ? { tall: true, limitKey: 'tasks', select: canEditFields(), tree: true } : tasksEmpty())}`}</section>`;
}
// Compact widget: one line per card, grouped by what to do; the header says how many wait for you.
function compactRow(t, side = '') {
  const tm = timing(t), p = projectOf(t);
  return `<button class="cw-row" type="button" data-act="open-task" data-id="${esc(t.id)}">${marksHtml(t)}<span class="cw-p">${esc(p?.name || '—')}</span><span class="cw-d due ${tm.cls}">${side || esc(tm.text)}</span></button>`;
}
function viewCompact() {
  if (isEmpty()) return `<div class="none">Данных пока нет. Разверните окно, чтобы добавить проекты и задачи.</div>`;
  const a = attention(), fresh = tasksArr().filter(unread);
  const mine = [...new Map([...a.review, ...fresh].map(t => [t.id, t])).values()];
  const group = (title, items, tone, side) => items.length ? `<section class="cw-g"><h4 class="tone-${tone}">${title} <b class="num">${items.length}</b></h4>${items.slice(0, 6).map(t => compactRow(t, side?.(t))).join('')}${items.length > 6 ? `<div class="hint cw-more">и ещё ${items.length - 6}</div>` : ''}</section>` : '';
  const waits = mine.length + a.overdue.length;
  const goals = liveProjects().map(p => ({ p, g: L.projectGoal(tasksArr().filter(t => t.projectId === p.id)) })).filter(x => x.g.total).slice(0, 4);
  const html = `<div class="cw-head"><b>${waits ? `Ждут вас: <span class="num">${waits}</span>` : 'Всё по плану'}</b><span class="hint">${fmtDate(state.today)}</span></div>`
    + group('Проверить и прочитать', mine, 'review', t => (t.status === 'review' ? 'на проверке' : 'новое'))
    + group('Срок сорван', a.overdue, 'bad')
    + group('Сдача за 7 дней', a.week, 'warn')
    + group('Сорваны КТ', a.milestones, 'bad', t => esc(L.milestonesOf(t, state.today).overdue[0]?.title || 'КТ'))
    + (canMoney() ? group('Пора платить', a.pay, 'work', t => money(L.paymentPlan(t, state.today).dueNow)) : '')
    + (goals.length ? `<section class="cw-g"><h4>Проекты</h4>${goals.map(({ p, g }) => `<button class="cw-row cw-goal" type="button" data-act="goto-project" data-id="${esc(p.id)}"><span class="cw-p"><b>${esc(p.name)}</b></span>${goalHtml(tasksArr().filter(t => t.projectId === p.id), true)}</button>`).join('')}</section>` : '');
  return `<div class="cw">${html}</div>`;
}
