/* ---------- 4.66: «Все карточки» — views, a line of conditions and three modes ----------
   Views: the ready and saved filters as tabs with their counts. Conditions: the filter fields (state.filters) as chips over
   one input — typing searches the text and offers conditions («сорв» → статус: Срок сорван). Modes: «Просмотр» (cards by
   project, a section's assignments inside it), «Правка» (cells edited in place, saved together by «Сохранить»),
   «Разбор» (what waits for a decision now, with its button). */

/* ---------- views ---------- */
function tlViewsHtml() {
  const on = presetOn(), empty = sameFilters(state.filters, EMPTY_FILTERS);
  const tab = (act, id, name, n, cur) => `<button class="lc-v${cur ? ' on' : ''}" type="button" role="tab" aria-selected="${cur}" data-act="${act}"${id ? ` data-id="${esc(id)}"` : ''}>${esc(name)}<i class="num">${n}</i></button>`;
  return `<div class="lc-views" role="tablist" aria-label="Виды карточек">${tab('preset-reset', '', 'Все', tasksArr().length, empty)}${viewPresets().map(p => tab('preset', p.id, p.name, filterTasks({ ...EMPTY_FILTERS, ...p.f }).length, on?.id === p.id)
    + (on?.id === p.id && !p.id.startsWith('b-') ? `<button class="lc-v-del" type="button" data-act="preset-del" data-id="${esc(p.id)}" title="Удалить этот вид" aria-label="Удалить вид">✕</button>` : '')).join('')}${empty || on ? '' : '<button class="lc-v add" type="button" data-act="preset-save" title="Сохранить текущие условия вкладкой">+ сохранить вид</button>'}</div>`;
}

/* ---------- conditions: chips over the search input ---------- */
const TL_KEYS = [['project', 'проект'], ['owner', 'ответственный'], ['contractor', 'исполнитель'], ['status', 'статус'], ['mark', 'раздел']];
const tlStatusOpts = () => [['overdue', 'Срок сорван'], ['active', 'Незавершённые'], ['grp:work', 'В работе и на доработке'], ['grp:idle', 'Не начато и пауза'], ['new', 'Новое для меня'], ['att:week', 'Сдача ≤ 7 дней'], ['att:milestones', 'Сорваны КТ'], ...(canMoney() ? [['att:pay', 'Пора платить']] : []), ['quiet', 'Тишина'], ...Object.entries(STATUSES).map(([k, s]) => [k, s.label])];
function tlOptions(key) {
  if (key === 'project') return liveProjects().map(p => [p.id, p.name]);
  if (key === 'owner') return isSpec() ? [] : [['me', 'мои карточки'], ...liveUsers().sort(byName).map(u => [u.id, u.name])];
  if (key === 'contractor') return [['__none', 'без исполнителя'], ...execStaff().map(u => ['u:' + u.id, u.name]), ...contractorsArr().map(c => [c.id, c.name])];
  if (key === 'status') return tlStatusOpts();
  return normalizeMarks(tasksArr().flatMap(sectionsOf)).map(m => [m, m]);
}
const tlLabel = (key, v) => tlOptions(key).find(o => o[0] === v)?.[1]
  || (key === 'project' ? state.projects.get(v)?.name || 'проект удалён' : key === 'owner' ? state.users.get(v)?.name || v : key === 'contractor' ? refName(v.startsWith('u:') ? v : 'c:' + v) || v : v);
let tlSugOff = false; // Esc: just search the text, no offers until the next key
function tlSuggest(q) {
  q = q.trim().toLowerCase();
  if (q.length < 2 || tlSugOff) return [];
  const out = [];
  for (const [k, kl] of TL_KEYS) {
    const keyHit = kl.startsWith(q);
    for (const [v, l] of tlOptions(k)) {
      if (state.filters[k] === v) continue;
      const i = l.toLowerCase().indexOf(q);
      if (keyHit || i >= 0) out.push({ k, kl, v, l, rank: i === 0 ? 0 : i > 0 ? 1 : 2 });
    }
  }
  return out.sort((a, b) => a.rank - b.rank).slice(0, 8);
}
function tlQueryHtml() {
  const f = state.filters, toks = TL_KEYS.filter(([k]) => f[k]), sug = tlSuggest(f.q || '');
  return `<div class="lc-q" role="search">${icon('find')}${toks.map(([k, kl]) => `<span class="lc-tok" data-tok="${k}" data-v="${esc(f[k])}"><b>${kl}:</b> ${esc(tlLabel(k, f[k]))}<button type="button" data-act="lc-tok-del" data-k="${k}" title="Убрать условие" aria-label="Убрать условие «${kl}»">✕</button></span>`).join('')}
    <input id="f-q" type="search" autocomplete="off" placeholder="${toks.length ? 'Ещё условие или текст…' : 'Поиск и условия: «сорв», фамилия, «ЭОМ», проект, договор…'}" value="${esc(f.q)}" aria-label="Поиск и условия"${sug.length ? ' aria-controls="lc-sug" aria-expanded="true"' : ''}>
    ${toks.length || f.q ? '<button class="linkbtn lc-q-x" type="button" data-act="preset-reset">Сбросить</button>' : ''}
    ${sug.length ? `<div class="lc-sug" id="lc-sug" role="listbox" aria-label="Условия">${sug.map((x, i) => `<button type="button" role="option" data-act="lc-tok" data-k="${x.k}" data-v="${esc(x.v)}"${i ? '' : ' class="on"'}><b>${x.kl}:</b> ${esc(x.l)}</button>`).join('')}<span class="hint">Enter — первое условие · ↓ — выбрать · Esc — просто искать текст</span></div>` : ''}</div>`;
}
function tlTokSet(k, v) {
  state.filters[k] = v;
  if (v) state.filters.q = '';
  tlSugOff = false;
  shownLimits.delete('tasks');
  renderNow();
  $('#f-q')?.focus();
}

/* ---------- modes ---------- */
let tlMode = loadLocal('tlMode', 'view');
const tlModesOk = () => canEditFields() && !isSpec();
const tlModeNow = () => (tlModesOk() && ['edit', 'triage'].includes(tlMode) ? tlMode : 'view');
function tlModesHtml() {
  if (!tlModesOk()) return '';
  const m = tlModeNow(), b = (k, l, t) => `<button class="btn sm${m === k ? ' on' : ''}" type="button" data-act="lc-mode" data-v="${k}" aria-pressed="${m === k}" title="${t}">${l}</button>`;
  return `<span class="seg lc-modes" role="group" aria-label="Режим таблицы">${b('view', 'Просмотр', 'По проектам; задания — внутри своего раздела')}${b('edit', `Правка${tlEd.size ? ` <b class="num lc-ed-n">${tlEd.size}</b>` : ''}`, tlEd.size ? `Не сохранено карточек: ${tlEd.size}` : 'Править прямо в ячейках и сохранить разом')}${b('triage', 'Разбор', 'Что ждёт решения: проверить, перенести срок, назначить')}</span>`;
}

/* ---------- «Просмотр»: projects with totals, assignments inside their section ---------- */
const tlFold = new Set(loadLocal('tlFold', []));
const tlOpen = new Map(); // section id → its assignments shown (unset: open while one of them is late or handed in)
const tlHeadOf = t => (t.kind === 'assign' && t.parentId && t.parentId !== t.id ? state.tasks.get(t.parentId) : null);
function tlTreeEntries(list) {
  const ids = new Set(list.map(t => t.id)), kidsOf = new Map(), tops = [], ctx = new Set();
  for (const t of list) {
    const h = tlHeadOf(t);
    if (h && !h.deletedAt && h.kind !== 'assign') { if (!kidsOf.has(h.id)) kidsOf.set(h.id, []); kidsOf.get(h.id).push(t); } else tops.push(t);
  }
  // A section outside the filter whose assignments are in it still comes, greyed, so they have their place.
  for (const hid of kidsOf.keys()) if (!ids.has(hid)) { tops.push(state.tasks.get(hid)); ctx.add(hid); }
  sortTasks(tops);
  const asgAll = new Map();
  for (const t of tasksArr()) { const h = tlHeadOf(t); if (h) { if (!asgAll.has(h.id)) asgAll.set(h.id, []); asgAll.get(h.id).push(t); } }
  const groups = new Map();
  for (const t of tops) { const k = t.projectId || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); }
  const out = [];
  for (const [pid, rows] of groups) {
    const fold = tlFold.has(pid);
    out.push({ head: pid, list: rows.flatMap(t => [t, ...(kidsOf.get(t.id) || [])]).filter(t => ids.has(t.id)), fold });
    if (fold) continue;
    for (const t of rows) {
      const kids = kidsOf.get(t.id) || [];
      const open = kids.length > 0 && (tlOpen.get(t.id) ?? kids.some(k => timing(k).overdue || k.status === 'review'));
      out.push({ t, ctx: ctx.has(t.id), kids, open, asg: asgAll.get(t.id) });
      if (open) for (const k of sortTasks(asgCompact(kids))) out.push({ t: k, depth: 1 });
    }
  }
  return out;
}
function tlHeadRow(x, span) {
  const p = state.projects.get(x.head), l = x.list, late = l.filter(t => timing(t).overdue).length, rev = l.filter(t => t.status === 'review').length;
  const rd = l.length ? Math.round(l.reduce((s, t) => s + L.readiness(t), 0) / l.length) : 0, tt = canMoney() ? totals(l) : null;
  return `<tr class="lc-gh" data-act="lc-fold" data-id="${esc(x.head)}"><td colspan="${span}"><span class="lc-tw" aria-hidden="true">${x.fold ? '▸' : '▾'}</span>${p?.code ? `<span class="num lc-code">${esc(p.code)}</span> ` : ''}<b>${esc(p?.name || '— без проекта —')}</b>
    <span class="lc-agg">${l.length} ${plural(l.length, 'карточка', 'карточки', 'карточек')}${late ? ` · <span class="bad">сорвано ${late}</span>` : ''}${rev ? ` · на проверке ${rev}` : ''} · средняя готовность ${rd}%${tt?.budget ? ` · бюджет ${money(tt.budget)}, остаток ${money(tt.rest)}` : ''}</span>${p ? `<button class="linkbtn lc-pgo" type="button" data-act="goto-project" data-id="${esc(p.id)}">страница проекта</button>` : ''}</td></tr>`;
}
const tlAsgChip = asg => { const late = asg.filter(t => timing(t).overdue).length; return `<span class="chip tone-idle lc-asg" title="Задания этого раздела смежникам">${asg.length} зад.${late ? ` · <b class="bad">${late} сорв.</b>` : ''}</span>`; };
// One-line cells: the real status (lateness stands by the date), readiness without «не задано» under it, icons for the extras.
function statusPlain(t) {
  const s = STATUSES[t.status] || STATUSES.not_started;
  return `<span class="chip tone-${s.tone}">${stIcon(STATUSES[t.status] ? t.status : 'not_started')}${esc(s.label)}</span>`;
}
function readyMini(t) {
  const r = L.readiness(t);
  if (L.readinessManual(t.status) && !t.readiness) return '<span class="hint" title="Готовность не задана: в работе её ставит главспец">—</span>';
  return `<span class="rd mini${r === 100 ? ' full' : ''}"><span class="rd-bar"><i style="width:${r}%"></i></span><b class="num">${r}%</b></span>`;
}
function dueMini(t) {
  const tm = timing(t);
  if (tm.overdue) return ` <span class="due-c bad" title="${esc(tm.text)}">сорван ${tm.late} дн</span>`;
  if (tm.cls !== 'warn') return '';
  return ` <span class="due-c warn" title="${esc(tm.text)}">${/старт/.test(tm.text) ? 'старт пропущен' : tm.diff === 0 ? 'сегодня' : `${tm.workdays} раб. дн.`}</span>`;
}
function finishMini(t) {
  const out = [], sh = L.shiftsOf(t);
  if (sh.count) out.push(`<span class="lc-ic" title="Срок переносился ${sh.count} раз(а), всего ${sh.days >= 0 ? '+' : ''}${sh.days} дн.">↻${sh.count}</span>`);
  const bl = t.group ? null : blCmp(t.projectId)?.rows.get(t.id);
  if (bl?.shift) out.push(`<span class="lc-ic${bl.shift > 0 ? ' bad' : ''}" title="Базовый план «${esc(blCmp(t.projectId).b.name)}»: ${fmtDate(bl.s)} → ${fmtDate(bl.f)}">баз. ${shiftText(bl.shift)}</span>`);
  const ms = L.milestonesOf(t, state.today);
  if (ms.overdue.length) out.push(`<span class="lc-ic bad" title="Сорвана контрольная точка «${esc(ms.overdue[0].title || 'без названия')}» ${fmtDate(ms.overdue[0].date)}">КТ</span>`);
  const issues = L.dependencyIssues(t, state.tasks, state.today);
  if (issues.length) out.push(`<span class="lc-ic bad" title="${esc(issues.map(i => i.text).join('; '))}">${icon('link')}</span>`);
  return out.join('');
}

/* ---------- «Правка»: cells edited in place, nothing goes to the server before «Сохранить» ---------- */
const tlEd = new Map(); // card id → the staged fields: owner, exec, start, finish, status, ready
const tlPick = new Set();
let tlShown = [], tlDirty = false;
const tlOrig = (t, k) => (k === 'owner' ? t.ownerId || '' : k === 'exec' ? execRefOf(t) : k === 'start' ? t.start || '' : k === 'finish' ? t.finish || '' : k === 'status' ? t.status : k === 'ready' ? (t.readiness ? String(t.readiness) : '') : '');
const tlVal = (t, k) => { const e = tlEd.get(t.id); return e && k in e ? e[k] : tlOrig(t, k); };
function tlStage(id, k, v) {
  const t = state.tasks.get(id);
  if (!t) return;
  const e = { ...(tlEd.get(id) || {}) };
  if (v === tlOrig(t, k)) delete e[k]; else e[k] = v;
  if (Object.keys(e).length) tlEd.set(id, e); else tlEd.delete(id);
}
// The card as it will be after «Сохранить» (for the lateness preview and «уйдёт из вида»).
function tlClone(t) {
  const e = tlEd.get(t.id);
  if (!e) return t;
  const x = { ...t };
  if (e.owner) x.ownerId = e.owner;
  if ('exec' in e) Object.assign(x, execPatch(t, e.exec));
  for (const k of ['start', 'finish', 'status']) if (k in e) x[k] = e[k];
  if ('ready' in e) x.readiness = Number(e.ready) || 0;
  return x;
}
function tlErr(t) {
  const e = tlEd.get(t.id);
  if (!e) return {};
  const x = tlClone(t), out = {};
  if (('start' in e || 'finish' in e) && isDate(x.start) && isDate(x.finish) && x.finish < x.start) out.finish = 'Финиш раньше старта';
  if ('status' in e && e.status !== t.status) {
    const q = quickFor(t.status, e.status);
    if (!q) out.status = `Из «${STATUSES[t.status]?.label}» сразу в «${STATUSES[e.status]?.label}» нельзя`;
    else if (q === 'submit' && selfCheckBlocks(t)) out.status = 'У раздела есть самопроверка — сдайте из карточки';
  }
  if ('ready' in e && e.ready !== '' && L.readinessManual(x.status)) {
    const n = Number(e.ready);
    if (!Number.isInteger(n) || n < L.READY_MIN || n > L.READY_MAX) out.ready = `Готовность в работе — от ${L.READY_MIN} до ${L.READY_MAX} %`;
  }
  return out;
}
const tlLeaves = t => tlEd.has(t.id) && !state.filters.status.startsWith('att:') && !taskMatch(tlClone(t), state.filters);
function tlExecOpts() {
  const staff = A.assignableOwners(state.me, liveUsers()).sort(byName);
  return `<option value="">— без исполнителя —</option><optgroup label="Штатные">${staff.map(u => `<option value="u:${esc(u.id)}">${esc(u.name)}</option>`).join('')}</optgroup><optgroup label="Внештатные">${contractorsArr().map(c => `<option value="c:${esc(c.id)}">${esc(c.name)}</option>`).join('')}</optgroup>`;
}
const tlSel = (opts, v) => { const k = `value="${esc(v)}"`; return opts.includes(k + '>') ? opts.replace(k + '>', k + ' selected>') : `<option ${k} selected>${esc(refName(v) || '(нет в списке)')}</option>${opts}`; };
function tlEditRow(t, i, execOpts) {
  const e = tlEd.get(t.id), x = tlClone(t), err = tlErr(t), id = esc(t.id);
  const td = (k, inner) => `<td class="lc-c${e && k in e ? (err[k] ? ' lc-bad' : ' lc-chg') : err[k] ? ' lc-bad' : ''}"${err[k] ? ` title="${esc(err[k])}"` : ''}>${inner}</td>`;
  const own = tlVal(t, 'owner');
  return `<tr class="lc-er${tlPick.has(t.id) ? ' picked' : ''}${e ? ' lc-changed' : ''}" data-id="${id}">
    <td class="bulk-c"><input type="checkbox" data-lcpick="${id}"${tlPick.has(t.id) ? ' checked' : ''} aria-label="Отметить"></td>
    <td class="lc-n">${e ? `<button class="lc-tw" type="button" data-act="lc-undo" data-id="${id}" title="Вернуть строку как было" aria-label="Вернуть строку">↺</button>` : i + 1}</td>
    <td><div class="sec">${marksHtml(t)}${t.title ? `<span class="t" title="${esc(t.title)}">${esc(t.title)}</span>` : ''}<button class="linkbtn lc-open" type="button" data-act="open-task" data-id="${id}" title="Открыть карточку" aria-label="Открыть карточку">↗</button>${tlLeaves(t) ? '<span class="chip tone-idle" title="После сохранения карточка выйдет из этого отбора">уйдёт из вида</span>' : ''}</div></td>
    <td class="hint lc-p">${esc(projectOf(t)?.name || '')}</td>
    ${td('owner', `<select data-ed="${id}|owner" aria-label="Ответственный">${own ? '' : '<option value="" selected>— не назначен —</option>'}${ownerOptions(own, sectionsOf(t))}</select>`)}
    ${td('exec', `<select data-ed="${id}|exec" aria-label="Исполнитель">${tlSel(execOpts, tlVal(t, 'exec'))}</select>`)}
    ${td('start', `<input type="date" data-ed="${id}|start" value="${esc(tlVal(t, 'start'))}" aria-label="Старт">`)}
    ${td('finish', `<input type="date" data-ed="${id}|finish" value="${esc(tlVal(t, 'finish'))}" aria-label="Финиш">`)}
    <td class="lc-due">${dueMini(x) || (x.status === 'review' ? '<span class="hint">сдан</span>' : '')}</td>
    ${td('status', `<select data-ed="${id}|status" aria-label="Статус">${[t.status, ...quickKeys(t.status).map(k => QUICK[k].to)].filter((s, k, a) => a.indexOf(s) === k).map(s => `<option value="${s}"${s === x.status ? ' selected' : ''}>${s === t.status ? '' : '→ '}${esc(STATUSES[s]?.label || s)}</option>`).join('')}</select>`)}
    ${td('ready', L.readinessManual(x.status) ? `<input type="number" data-ed="${id}|ready" min="${L.READY_MIN}" max="${L.READY_MAX}" step="5" value="${esc(tlVal(t, 'ready'))}" placeholder="—" aria-label="Готовность, %">` : `<span class="num">${L.readiness(x)}%</span>`)}</tr>`;
}
function tlEditHtml(list) {
  const rows = sortTasks(list.slice()), lim = limitOf('tasks-ed', 100), shown = rows.slice(0, lim), execOpts = tlExecOpts();
  tlShown = shown.map(t => t.id);
  const cells = [...tlEd.values()].reduce((s, e) => s + Object.keys(e).length, 0);
  const errs = [...tlEd.keys()].filter(id => state.tasks.get(id) && Object.keys(tlErr(state.tasks.get(id))).length).length;
  const out = [...tlEd.keys()].filter(id => !rows.some(t => t.id === id)).length, leave = rows.filter(tlLeaves).length;
  const bar = tlEd.size
    ? `<div class="lc-ebar"><span class="chip tone-warn">изменено полей: ${cells} в ${tlEd.size} ${plural(tlEd.size, 'карточке', 'карточках', 'карточках')}</span>${errs ? `<span class="chip tone-bad">с ошибками: ${errs} — наведите на красную ячейку</span>` : ''}${leave ? `<span class="hint">после сохранения из вида выйдут: ${leave}</span>` : ''}${out ? `<span class="hint">ещё ${out} изменённых — вне этого вида, сохранятся тоже</span>` : ''}<span class="spacer"></span><button class="btn primary sm" type="button" data-act="lc-save"${errs ? ' disabled title="Сначала исправьте красные ячейки"' : ''}>Сохранить</button><button class="btn ghostbtn sm" type="button" data-act="lc-drop">Отменить всё</button></div>`
    : '<div class="lc-ebar hint">Правьте прямо в ячейках: изменённое подсветится и уйдёт на сервер только по «Сохранить». Enter — вниз по столбцу. Галка в заголовке — отметить все строки; снизу появятся действия для отмеченных.</div>';
  if (!rows.length) return `${bar}<div class="empty-mini">${EMPTY_IC}<span class="em-t">Под эти условия карточек нет.</span></div>`;
  const all = shown.every(t => tlPick.has(t.id));
  const head = `<tr><th class="bulk-c"><input type="checkbox" data-lcpick="*"${all ? ' checked' : ''} aria-label="Отметить все показанные"></th><th class="lc-n">#</th>${sortTh('marks', 'Разделы')}${sortTh('project', 'Проект')}${sortTh('owner', 'Ответственный')}${sortTh('contractor', 'Исполнитель')}${sortTh('start', 'Старт')}${sortTh('finish', 'Финиш')}<th>Срок</th>${sortTh('status', 'Статус')}${sortTh('ready', 'Готовность')}</tr>`;
  const more = moreBtn('tasks-ed', rows.length, shown.length, 100);
  return `${bar}<div class="tablewrap tall lc-edit"><table><thead>${head}</thead><tbody>${shown.map((t, i) => tlEditRow(t, i, execOpts)).join('')}</tbody></table>${more ? `<div class="more-row">${more}</div>` : ''}</div>${tlPick.size ? tlBulkHtml(execOpts) : ''}`;
}
function tlBulkHtml(execOpts) {
  const owners = A.assignableOwners(state.me, liveUsers()).sort(byName);
  return `<div class="lc-bulk" role="group" aria-label="Действия для отмеченных"><b>Отмечено: ${tlPick.size}</b>
    <select data-lcbulk="owner" aria-label="Ответственный отмеченным"><option value="">Ответственный…</option>${owners.map(u => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join('')}</select>
    <select data-lcbulk="exec" aria-label="Исполнитель отмеченным"><option value="" selected>Исполнитель…</option>${execOpts.replace('<option value="">— без исполнителя —</option>', '<option value="-">— снять исполнителя —</option>')}</select>
    <span class="lc-bg">Финиш <button class="btn sm" type="button" data-act="lc-shift" data-v="7">+7 дн</button><button class="btn sm" type="button" data-act="lc-shift" data-v="14">+14 дн</button><input type="date" id="lc-bfin" aria-label="Финиш для отмеченных"><button class="btn sm" type="button" data-act="lc-setfin">Поставить</button></span>
    <select data-lcbulk="status" aria-label="Статус отмеченным"><option value="">Статус…</option>${Object.entries(STATUSES).map(([k, s]) => `<option value="${k}">${esc(s.label)}</option>`).join('')}</select>
    <span class="spacer"></span><button class="btn ghostbtn sm" type="button" data-act="lc-unpick">Снять отметки</button></div>`;
}
function tlBulk(kind, v) {
  const list = [...tlPick].map(id => state.tasks.get(id)).filter(Boolean);
  let skip = 0;
  for (const t of list) {
    if (kind === 'owner') tlStage(t.id, 'owner', v);
    else if (kind === 'exec') tlStage(t.id, 'exec', v === '-' ? '' : v);
    else if (kind === 'status') { if (v === t.status || quickFor(t.status, v)) tlStage(t.id, 'status', v); else skip++; }
    else if (kind === 'finish') tlStage(t.id, 'finish', v);
    else if (kind === 'shift') { const f = tlVal(t, 'finish'); if (isDate(f)) tlStage(t.id, 'finish', addDays(f, Number(v))); else skip++; }
  }
  if (skip) toast(kind === 'status' ? `В «${STATUSES[v]?.label}» нельзя сразу перевести: ${skip} (их статус не тронут)` : `Без финиша — не сдвинуты: ${skip}`, true);
  renderNow();
}
async function tlSave() {
  const items = [...tlEd].map(([id, e]) => ({ t: state.tasks.get(id), e })).filter(x => x.t && !x.t.deletedAt);
  if (items.some(x => Object.keys(tlErr(x.t)).length)) return toast('Сначала исправьте красные ячейки — наведите на них, там написано, что не так.', true);
  const mis = [];
  for (const { t, e } of items) {
    if (e.owner && e.owner !== (t.ownerId || '') && misfitText(t, 'staff', e.owner)) mis.push(`${marksText(t)} — ${state.users.get(e.owner)?.name || ''}`);
    if ('exec' in e && e.exec !== execRefOf(t)) {
      const u = refUser(e.exec), c = refContractor(e.exec);
      if (u ? A.profileGaps(u, t).length : c && misfitText(t, 'contractor', c.id)) mis.push(`${marksText(t)} — ${u?.name || c?.name}`);
    }
  }
  if (mis.length && !(await confirmBox(`Не по профилю: ${mis.join('; ')}. Всё равно сохранить?`, 'Сохранить'))) return;
  // One reason for all the moved deadlines, as in the bulk shift; every card keeps it in its history.
  const moved = items.filter(({ t, e }) => isDate(e.finish) && isDate(t.finish) && e.finish !== t.finish);
  let r = { reason: '', note: '' };
  if (moved.length) { r = await askShiftReason(moved[0].t, moved[0].t.finish, moved[0].e.finish); if (!r) return; }
  const now = new Date(), stamp = { ts: now.toISOString(), date: todayStr(now) }, ops = [], accepted = [];
  for (const { t, e } of items) {
    const data = {}, hist = [];
    if (e.owner && e.owner !== (t.ownerId || '')) { data.ownerId = e.owner; if (misfitText(t, 'staff', e.owner)) data.profileOk = true; }
    if ('exec' in e && e.exec !== execRefOf(t)) Object.assign(data, execPatch(t, e.exec));
    if ('start' in e && e.start !== (t.start || '')) data.start = e.start;
    if ('finish' in e && e.finish !== (t.finish || '')) {
      data.finish = e.finish;
      if (isDate(t.finish) && isDate(e.finish)) hist.push({ ...stamp, type: 'finish', from: t.finish, to: e.finish, reason: r.reason, note: r.note ? `${r.note} (правка таблицей)` : 'правка таблицей' });
    }
    const st = e.status && e.status !== t.status ? e.status : t.status;
    if (st !== t.status) { data.status = st; hist.push({ ...stamp, type: 'status', from: t.status, to: st, note: 'правка таблицей' }); if (st === 'done') accepted.push(t.id); }
    if (e.ready && L.readinessManual(st)) data.readiness = Number(e.ready);
    if (hist.length) data.history = [...(Array.isArray(t.history) ? t.history : []), ...hist];
    if (Object.keys(data).length) ops.push(op.update('tasks', t.id, data));
  }
  if (!ops.length) { tlEd.clear(); return renderNow(); }
  if (!(await write(ops, `Сохранено карточек: ${ops.length}`))) return;
  tlEd.clear(); tlPick.clear();
  renderNow();
  if (accepted.length) celebrateAccept(accepted[0]);
  for (const id of accepted) afterAccept(id);
}

/* ---------- «Разбор»: every card that waits for a decision, in the first basket it fits, with the button for it ---------- */
let tlRestOpen = false;
function tlTriageHtml(list) {
  const act = list.filter(t => t.status !== 'done'), week = new Set(attention().week.map(t => t.id)), used = new Set(), execOpts = tlExecOpts();
  const B = [
    ['review', 'Ждут проверки', 'примите или верните с замечаниями', t => t.status === 'review'],
    ['late', 'Срок сорван', 'поставьте новый срок (Пульт спросит причину) или напишите', t => timing(t).overdue],
    ['noexec', 'Нет исполнителя', 'кто будет делать', t => !executorOf(t)],
    ['profile', 'Не по профилю — не подтверждено', 'оставить человека или заменить', t => !t.profileOk && gapsOf(t).length > 0],
    ['week', 'Сдача на этой неделе', 'напомните заранее', t => week.has(t.id)],
  ];
  const parts = B.map(([k, title, hint, fits]) => {
    const l = sortTasks(act.filter(t => !used.has(t.id) && fits(t)));
    l.forEach(t => used.add(t.id));
    if (!l.length) return '';
    const lim = limitOf('tr:' + k, 30);
    return `<section class="lc-bk lc-bk-${k}"><h4><b class="num">${l.length}</b> ${title} <span class="hint">— ${hint}</span></h4>${l.slice(0, lim).map(t => tlTriRow(t, k, execOpts)).join('')}${moreBtn('tr:' + k, l.length, Math.min(lim, l.length), 30)}</section>`;
  }).join('');
  const rest = list.filter(t => !used.has(t.id));
  return `<div class="lc-tri"><div class="lc-tri-h"><b>Разобрать: ${used.size}</b><span class="hint">Каждая карточка — в первой подходящей корзине сверху. Сделали — она уходит из корзины сама.</span></div>
    ${parts || `<div class="empty-mini">${EMPTY_IC}<span class="em-t">Разбирать нечего: всё идёт по плану.</span></div>`}
    <section class="lc-bk lc-bk-rest"><h4><button class="linkbtn" type="button" data-act="lc-rest" aria-expanded="${tlRestOpen}"><b class="num">${rest.length}</b> идут по плану или приняты — ${tlRestOpen ? 'свернуть' : 'показать'}</button></h4>${tlRestOpen ? rest.slice(0, 80).map(t => tlTriRow(t, '', '')).join('') : ''}</section></div>`;
}
function tlTriRow(t, k, execOpts) {
  const id = esc(t.id), p = projectOf(t), o = ownerOf(t), ex = executorOf(t);
  const btn = (act, label, cls = '') => `<button class="btn sm ${cls}" type="button" data-act="${act}" data-id="${id}">${label}</button>`;
  const acts = k === 'review' ? btn('lc-accept', 'Принять', 'okbtn') + btn('open-task', 'Замечания…', 'warnbtn')
    : k === 'late' ? `<label class="lc-nd" title="Выберите дату и нажмите Enter или щёлкните мимо — Пульт спросит причину переноса">Новый срок <input type="date" data-lcfin="${id}" value="${esc(t.finish || '')}" aria-label="Новый срок"></label>${btn('lc-chat', 'Написать', 'ghostbtn')}`
    : k === 'noexec' ? `<select data-lcexec="${id}" aria-label="Назначить исполнителя"><option value="">Назначить…</option>${execOpts.replace('<option value="">— без исполнителя —</option>', '')}</select>`
    : k === 'profile' ? btn('lc-profok', 'Оставить') + btn('open-task', 'Заменить…', 'ghostbtn')
    : k === 'week' ? btn('lc-chat', 'Написать', 'ghostbtn') : '';
  return `<div class="lc-tr" data-act="open-task" data-id="${id}"><span class="lc-tr-t">${marksHtml(t)}${t.title ? `<span class="t">${esc(t.title)}</span>` : ''}<span class="hint">${esc(p?.name || '')}${o ? ' · ' + esc(o.name) : ''}${ex ? ' → ' + esc(ex.name) : ''}</span></span>${dueMini(t) || `<span class="num hint">${fmtDate(t.finish)}</span>`}${acts ? `<span class="lc-tr-a" data-act="lc-noop">${acts}</span>` : statusPlain(t)}</div>`;
}
// The new deadline goes when the date is complete: on leaving the field or Enter (a half-typed year is not a date yet).
async function tlTriFinish(el) {
  const t = state.tasks.get(el.dataset.lcfin), v = el.value;
  if (!t || !isDate(v) || v === t.finish || v < '2000-01-01') return;
  el.disabled = true;
  await commitDates(t.id, { finish: v });
}

/* ---------- events ---------- */
document.addEventListener('keydown', e => {
  const el = e.target;
  if (el.id === 'f-q') {
    const first = document.querySelector('#lc-sug [data-act="lc-tok"]');
    if (e.key === 'Enter' && first) { e.preventDefault(); tlTokSet(first.dataset.k, first.dataset.v); return; }
    if (e.key === 'ArrowDown' && first) { e.preventDefault(); first.focus(); return; }
    if (e.key === 'Escape' && first) { e.preventDefault(); e.stopPropagation(); tlSugOff = true; renderNow(); return; }
    if (e.key === 'Backspace' && !el.value) { const k = [...TL_KEYS].reverse().find(([x]) => state.filters[x]); if (k) { e.preventDefault(); tlTokSet(k[0], ''); } }
    return;
  }
  if (el.closest?.('#lc-sug') && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault();
    const all = $$('#lc-sug [data-act="lc-tok"]'), i = all.indexOf(el), n = all[i + (e.key === 'ArrowDown' ? 1 : -1)];
    if (n) n.focus(); else $('#f-q')?.focus();
    return;
  }
  if (e.key === 'Enter' && el.dataset?.lcfin) { e.preventDefault(); tlTriFinish(el); return; }
  // «Правка»: Enter goes down the column, Shift+Enter — up.
  if (e.key === 'Enter' && el.dataset?.ed && el.tagName === 'INPUT') {
    e.preventDefault();
    const k = el.dataset.ed.split('|')[1], all = $$(`#app [data-ed$="|${k}"]`), n = all[all.indexOf(el) + (e.shiftKey ? -1 : 1)];
    if (n) { n.focus(); n.select?.(); } else el.blur();
  }
}, true);
document.addEventListener('input', e => { if (e.target.id === 'f-q') tlSugOff = false; });
document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset?.ed) {
    const [id, k] = el.dataset.ed.split('|');
    tlStage(id, k, el.value);
    if (el.tagName === 'SELECT') renderNow(); else tlDirty = true; // a typed date redraws when the field is left
    return;
  }
  if (el.dataset?.lcpick) {
    const ids = el.dataset.lcpick === '*' ? tlShown : [el.dataset.lcpick];
    for (const id of ids) { if (el.checked) tlPick.add(id); else tlPick.delete(id); }
    renderNow(); return;
  }
  if (el.dataset?.lcbulk) { if (el.value) tlBulk(el.dataset.lcbulk, el.value); return; }
  if (el.dataset?.lcexec && el.value) { commitCell(el.dataset.lcexec, 'contractor', el.value); }
});
document.addEventListener('focusout', e => {
  const el = e.target;
  if (el.dataset?.lcfin) { tlTriFinish(el); return; }
  if (!tlDirty || !el.dataset?.ed) return;
  if (e.relatedTarget?.closest?.('button')) return; // a pressed button («Сохранить») must get its click; it redraws itself
  tlDirty = false;
  setTimeout(renderNow);
});

onAct({
  'lc-mode': ({ el }) => { tlMode = el.dataset.v; saveLocal('tlMode', tlMode); state.bulk = null; renderNow(); },
  'lc-tok': ({ el }) => { tlTokSet(el.dataset.k, el.dataset.v); },
  'lc-tok-del': ({ el }) => { tlTokSet(el.dataset.k, ''); },
  'lc-sec': ({ el, id }) => { tlOpen.set(id, el.getAttribute('aria-expanded') !== 'true'); renderNow(); },
  'lc-fold': ({ id }) => { if (tlFold.has(id)) tlFold.delete(id); else tlFold.add(id); saveLocal('tlFold', [...tlFold]); renderNow(); },
  'lc-undo': ({ id }) => { tlEd.delete(id); renderNow(); },
  'lc-drop': async () => { if (tlEd.size > 1 && !(await confirmBox(`Отменить правки в ${tlEd.size} карточках? Они ещё не сохранены.`, 'Отменить правки', 'Оставить'))) return; tlEd.clear(); toast('Правки отменены'); renderNow(); },
  'lc-save': () => { tlSave(); },
  'lc-shift': ({ el }) => { tlBulk('shift', el.dataset.v); },
  'lc-setfin': () => { const v = $('#lc-bfin')?.value; if (!isDate(v)) return pageErr('Выберите дату финиша.', '#lc-bfin'); tlBulk('finish', v); },
  'lc-unpick': () => { tlPick.clear(); renderNow(); },
  'lc-accept': ({ id }) => { changeStatus(id, 'done', 'принято в «Разборе»'); },
  'lc-chat': ({ id }) => { const t = state.tasks.get(id); if (t) cardMenuAct('cm-chat', t, null); },
  'lc-profok': ({ id }) => { const t = state.tasks.get(id); if (t) write(op.update('tasks', id, { profileOk: true }), `${marksText(t)}: не по профилю — оставлено`); },
  'lc-rest': () => { tlRestOpen = !tlRestOpen; renderNow(); },
  'lc-noop': () => {},
});
