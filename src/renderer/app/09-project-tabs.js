/* ---------- 4.65: the project page — a short head, «Действия ▾», five figures and tabs instead of one long page ----------
   Every tab is built (the hidden ones too), so links, counters and the parts of other modules keep working; the chosen tab
   is remembered per project. «Обзор» — the stages and «Что мешает проекту», «Разделы» — the tree, «Стена» or «Матрица». */
const PT_TABS = [['over', 'Обзор'], ['sec', 'Разделы'], ['cust', 'Заказчик'], ['ird', 'Исходные данные'], ['asg', 'Задания'], ['exp', 'Экспертиза'], ['let', 'Письма'], ['money', 'Деньги'], ['people', 'Люди']];
let ptTabs = loadLocal('ptTabs', {}) || {};
let ptSec = { stage: '', view: 'table', ...(loadLocal('ptSec', {}) || {}) };
let ptFilter = ''; // 'late' | 'noexec' — only while the page is open
const ptTabOf = pid => (PT_TABS.some(([k]) => k === ptTabs[pid]) ? ptTabs[pid] : 'over');

/* ---------- the head: the essentials and «Действия ▾» ---------- */
function ptHeadHtml(p, { comp, canEdit }) {
  const code = p.code || '';
  const chat = A.canChat(state.me, p) ? (() => { const c = chatById(projectChatId(p.id)), n = c ? msgUnread(c).length : 0; return `<button class="btn sm" type="button" data-act="msg-project" data-id="${esc(p.id)}">Чат проекта${n ? ` <span class="cnt bad">${n}</span>` : ''}</button>`; })() : '';
  const item = (act, label, hint, extra = '') => `<button type="button" role="menuitem" data-act="${act}" data-id="${esc(p.id)}"${extra}><b>${label}</b>${hint ? `<span class="hint">${hint}</span>` : ''}</button>`;
  // 4.84: «Действия» — the four frequent ones; the rest under «Ещё» in the same menu.
  const frequent = canEdit ? [item('assign-board', 'Назначить исполнителей', 'кто какой раздел делает'), item('project-timeline', 'Сроки…', 'этапы и вехи проекта'),
    item('ask-customer', 'Запросить у заказчика…', 'ТУ, решения, согласования'), item('open-project', 'Изменить проект…', 'название, шифр, заказчик, сроки')] : [];
  const rest = [
    canEdit ? [comp ? item('autoplan', 'Предварительный график…', 'сроки по нормам, связи по техкарте') : '', item('project-links', 'Связи разделов…', 'как в MS Project'), item('open-project-tab', 'Состав проекта', 'разделы ПД и РД', ' data-tab="comp"')] : [],
    canEdit ? [item('pt-cust', 'Для заказчика', 'кабинет, этапы, документы, что показывать', ' data-v="cab"')] : [],
    [item('techcard', 'Техкарта', 'этапы, волны, задания смежникам'), item('project-brief', 'Справка по объекту', 'одна страница — напечатать или в PDF'), p.folder ? item('open-folder', 'Папка проекта', esc(p.folder)) : ''],
  ].map(g => g.filter(Boolean).join('')).filter(Boolean);
  const menu = frequent.length ? `${frequent.join('')}<details class="pt-more"><summary>Ещё</summary>${rest.join('<hr>')}</details>` : rest.join('<hr>');
  return `<div class="pt-top">${SOLO ? '' : '<button class="btn ghostbtn sm" type="button" data-act="project-back">← Все проекты</button>'}
    ${projIcon(p).replace('proj-ic', 'proj-ic big')}<h2>${esc(p.name)}</h2>${favStar('p', p.id)}${p.archived ? '<span class="chip tone-idle">в архиве</span>' : projectStageChip(p)}${code ? `<span class="pcode mono">${esc(code)}</span>` : ''}${p.client ? `<span class="meta">${esc(p.client)}</span>` : ''}${projectGip(p) ? `<span class="meta">ГИП: ${esc(projectGip(p).name)}</span>` : ''}
    <span class="spacer"></span>${winBtn('project', p.id)}${chat}
    ${SOLO ? '' : `<button class="btn ghostbtn sm" type="button" data-act="project-gantt" data-id="${esc(p.id)}" title="Диаграмма Ганта только этого проекта: сроки разделов, критический путь, базовый план">${icon('gantt')} Гант проекта</button><button class="btn ghostbtn sm" type="button" data-act="project-kanban" data-id="${esc(p.id)}" title="Канбан только этого проекта: разделы по статусам">${icon('kanban')} Канбан проекта</button>`}
    <span class="pt-acts"><button class="btn primary sm" type="button" data-act="pt-menu" aria-haspopup="menu" aria-expanded="false">Действия ▾</button><div class="pt-menu" role="menu" hidden>${menu}</div></span></div>`;
}

/* ---------- five figures over the tabs; each opens where to deal with it ---------- */
function ptStripHtml(p, tasks, now, reqOpen) {
  const secs = tasks.filter(t => t.kind !== 'assign'), pr = L.progress(secs, state.today), x = totals(tasks);
  const one = (label, val, sub, tone, attrs) => `<button type="button" class="pt-sk${tone ? ' ' + tone : ''}" ${attrs}><small>${label}</small><b>${val}</b><span>${sub}</span></button>`;
  const go = v => `data-act="pt-go" data-id="${esc(p.id)}" data-v="${v}"`;
  const oldest = reqOpen.map(r => r.createdAt || r.date || '').filter(Boolean).sort()[0];
  return `<div class="pt-strip">${one('Готовность', `${String(pr.readyPct).replace('.', ',')}%`, pr.plan ? `по плану к сегодня ${String(pr.plan).replace('.', ',')}%` : 'план к сегодня — 0%', pr.lag >= 15 ? 'bad' : pr.lag >= 5 ? 'warn' : '', go('sec'))}
    ${one('Ближайшая веха', now.next ? `${now.daysToNext} дн.` : '—', now.next ? `«${esc(now.next.title)}» · ${fmtDate(now.next.date)}` : 'вехи не заданы', '', A.canManageCatalog(state.me) ? `data-act="project-timeline" data-id="${esc(p.id)}"` : go('over'))}
    ${one('Сорвано сроков', x.overdue, `из ${x.count} карточек`, x.overdue ? 'bad' : '', go('late'))}
    ${one('Ждём от заказчика', reqOpen.length, reqOpen.length ? (oldest ? `самое старое — ${Math.max(0, dayNum(state.today) - dayNum(String(oldest).slice(0, 10)))} дн.` : 'запросы открыты') : 'запросов нет', reqOpen.length ? 'warn' : '', `data-act="goto-req" data-id="${esc(p.id)}"`)}
    ${canMoney() ? one('Остаток к оплате', money(x.rest), x.total ? `из ${money(x.total)}` : 'бюджет не задан', '', go(costOn(p) ? 'money' : 'over')) : one('Сдано', `${x.done} из ${x.count}`, 'карточек принято', '', go('sec'))}</div>`;
}

/* ---------- «Обзор»: the stages with today and «Что мешает проекту» ---------- */
function ptRoadHtml(p, now) {
  const ph = now.phases.filter(x => isDate(x.start) && isDate(x.finish));
  const ms = (p.milestones || []).filter(m => isDate(m.date));
  if (!ph.length && !ms.length) return `<section class="panel pt-road"><div class="panel-h"><h3>Стадии и вехи</h3></div><p class="hint">Этапы проекта не заданы.${A.canManageCatalog(state.me) ? ` <button class="linkbtn" type="button" data-act="project-timeline" data-id="${esc(p.id)}">Задать сроки…</button>` : ''}</p></section>`;
  const dates = [...ph.flatMap(x => [x.start, x.finish]), ...ms.map(m => m.date), state.today].sort();
  const from = dates[0], to = dates.at(-1), span = Math.max(1, dayNum(to) - dayNum(from) + 1);
  const X = d => ((dayNum(d) - dayNum(from)) / span) * 100;
  const tone = { late: 'bad', now: 'work', done: 'ok', next: 'idle' };
  const bars = ph.map((x, i) => { const l = X(x.start), w = Math.max(2, X(addDays(x.finish, 1)) - l), lag = x.state === 'late' ? dayNum(state.today) - dayNum(x.finish) : 0;
    return `<div class="pr-bar pb-${tone[x.state] || 'idle'}" style="left:${l}%;width:${w}%;top:${(i % 2) * 34 + 2}px" title="${esc(`${x.label}: ${fmtDate(x.start)} — ${fmtDate(x.finish)}${lag ? ` · отставание ${lag} дн.` : ''}`)}"><span>${esc(x.label)}${lag ? ` · −${lag} дн.` : ''}</span></div>`; }).join('');
  const marks = ms.map(m => `<div class="pr-ms${m.done ? ' done' : m.date < state.today ? ' late' : ''}" style="left:${X(m.date)}%" title="${esc(`${m.title || 'Веха'} — ${fmtDate(m.date)}${m.done ? ' · выполнена' : ''}`)}"><i></i><span>${esc(m.title || 'Веха')} · ${fmtDate(m.date).slice(0, 5)}</span></div>`).join('');
  return `<section class="panel pt-road"><div class="panel-h"><h3>Стадии и вехи</h3><span class="meta">${fmtDate(from)} — ${fmtDate(to)}</span><span class="spacer"></span>${A.canManageCatalog(state.me) ? `<button class="btn sm" type="button" data-act="project-timeline" data-id="${esc(p.id)}">Сроки…</button>` : ''}</div>
    <div class="pr-track" style="height:${(ph.length > 1 ? 68 : 34) + (ms.length ? 40 : 6)}px">${bars}${marks}<div class="pr-now" style="left:${X(state.today)}%" title="Сегодня ${fmtDate(state.today)}"><span>сегодня</span></div></div></section>`;
}
function ptProblems(p, tasks, now, reqOpen) {
  const out = [], canEdit = A.canManageCatalog(state.me), btn = (act, label, extra = '', pr = true) => `<button class="btn sm${pr ? ' primary' : ''}" type="button" data-act="${act}" data-id="${esc(p.id)}"${extra}>${label}</button>`;
  const secs = tasks.filter(t => t.kind !== 'assign' && !t.deletedAt);
  const late = secs.filter(t => timing(t).overdue).sort((a, b) => (timing(b).late || 0) - (timing(a).late || 0));
  if (late.length) out.push(['bad', `Сорвано сроков: ${late.length}`, `больше всего — ${late.slice(0, 4).map(t => `${marksText(t) || t.title} (${timing(t).late} дн.)`).join(', ')}${late.length > 4 ? ` и ещё ${late.length - 4}` : ''}`, btn('pt-go', 'Открыть сорванные', ' data-v="late"')]);
  const noexec = secs.filter(t => t.status !== 'done' && !executorOf(t));
  if (noexec.length) out.push(['bad', `Нет исполнителя: ${noexec.length}`, noexec.slice(0, 8).map(t => marksText(t) || t.title).join(', ') + (noexec.length > 8 ? '…' : ''), canEdit ? btn('assign-board', 'Назначить исполнителей') : btn('pt-go', 'Показать', ' data-v="noexec"')]);
  if (reqOpen.length) out.push(['warn', `Ждём от заказчика: ${reqOpen.length}`, reqOpen.slice(0, 3).map(r => r.title).join(', ') + (reqOpen.length > 3 ? '…' : ''), btn('goto-req', 'Открыть запросы')]);
  if (now.behind) out.push(['warn', `${now.current?.label || 'Этап'} отстаёт на ${now.behind} дн.`, `этап должен был закончиться ${fmtDate(now.phases.find(x => x.state === 'late')?.finish || '')}`, canEdit ? btn('project-timeline', 'Сроки…') : '']);
  const asgLateN = asgOf(p.id).filter(asgLate);
  if (asgLateN.length) out.push(['warn', `Задания смежникам не выданы в срок: ${asgLateN.length}`, asgLateN.slice(0, 4).map(a => a.title.replace(/^Задание\s*/, '')).join(', ') + (asgLateN.length > 4 ? '…' : ''), btn('pt-go', 'Открыть задания', ' data-v="asg"')]);
  const irdBad = (p.irdFiles || []).filter(f => irdStatus(f)[0] === 'bad').length;
  if (irdBad) out.push(['bad', `Исходные данные: срок истёк у ${irdBad}`, 'ГПЗУ, ТУ и другие документы с прошедшим сроком действия', btn('pt-go', 'Открыть исходные данные', ' data-v="ird"')]);
  const letWait = lettersOf(p.id).filter(l => l.dir === 'in' && l.status === 'answer').length;
  if (letWait) out.push(['warn', `Письма ждут ответа: ${letWait}`, 'входящие, на которые нужно ответить', btn('pt-go', 'Открыть письма', ' data-v="let"')]);
  return out;
}
function ptProblemsHtml(p, tasks, now, reqOpen) {
  const list = ptProblems(p, tasks, now, reqOpen);
  return `<section class="panel pt-probs"><div class="panel-h"><h3>Что мешает проекту</h3><span class="meta">${list.length || ''}</span><span class="spacer"></span><span class="hint">по важности</span></div>
    ${list.length ? list.map(([tone, title, sub, acts], i) => `<div class="pp-row"><b class="num hint">${i + 1}</b><div><b class="${tone === 'bad' ? 'neg' : 'warnv'}">${esc(title)}</b><div class="hint">${esc(sub)}</div></div><div class="pp-acts">${acts}</div></div>`).join('')
      : '<p class="hint pp-none">Сейчас ничего не мешает: сроки в порядке, исполнители назначены, от заказчика ничего не ждём.</p>'}</section>`;
}

/* ---------- «Разделы»: the tree («Таблица»), «Стена» of tiles, «Матрица» of steps ---------- */
const ptRing = (v, tone) => { const r = 17, c = 2 * Math.PI * r; return `<svg class="pw-ring pr-${tone}" width="44" height="44" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="${r}" class="bg"/><circle cx="22" cy="22" r="${r}" class="fg" stroke-dasharray="${((v / 100) * c).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 22 22)"/><text x="22" y="26" text-anchor="middle">${v}</text></svg>`; };
function ptWallHtml(list) {
  return `<div class="pt-wall">${list.map(t => { const tm = timing(t), rd = L.readiness(t), tone = t.status === 'done' ? 'ok' : tm.overdue ? 'bad' : 'work', ex = executorOf(t);
    return `<button type="button" class="pw-tile${tm.overdue ? ' late' : ''}" data-act="open-task" data-id="${esc(t.id)}">${ptRing(rd, tone)}<span class="pw-b"><span><b>${esc(marksText(t) || t.title || '—')}</b> ${statusChip(t)}</span><span class="hint">${ex ? esc(ex.name) : '<span class="neg">нет исполнителя</span>'} · ${t.finish ? `до ${fmtDate(t.finish)}` : 'срок не задан'}${tm.overdue ? ` · <span class="neg">−${tm.late} дн.</span>` : ''}</span></span></button>`; }).join('')}</div>`;
}
// The steps of a section: source data → assignments came → in work → chief's check → accepted.
function ptSteps(t) {
  const st = t.status, ird = irdWaitOf(t), inc = assignsOf(t).inc, tm = timing(t);
  const incLate = inc.some(a => a.status !== 'done' && timing(a).overdue), incWait = inc.some(a => a.status !== 'done');
  return [
    ird.length ? ['bad', 'ждём'] : ['ok', '✓'],
    !inc.length ? ['', '·'] : incLate ? ['bad', 'просрочены'] : incWait ? ['warn', 'ждём'] : ['ok', '✓'],
    ['done', 'review'].includes(st) ? ['ok', '✓'] : ['in_progress', 'revision', 'paused'].includes(st) ? [tm.overdue ? 'bad' : 'work', tm.overdue ? 'просрочено' : 'идёт'] : tm.overdue ? ['bad', 'не начат'] : ['', '·'],
    st === 'done' ? ['ok', '✓'] : st === 'review' ? ['review', 'идёт'] : st === 'revision' ? ['bad', 'замечания'] : ['', '·'],
    st === 'done' ? ['ok', fmtDate(L.acceptedOn(t)).slice(0, 5) || '✓'] : ['', '·'],
  ];
}
function ptMatrixHtml(list) {
  const cell = ([tone, v]) => (v === '✓' || (tone === 'ok' && v) ? `<td class="c okv"><b>${esc(v)}</b></td>` : v === '·' ? '<td class="c hint">·</td>' : `<td class="c"><span class="chip tone-${tone}">${esc(v)}</span></td>`);
  return `<div class="tablewrap"><table class="pt-matrix"><thead><tr><th>Раздел</th><th>Исполнитель</th><th class="c">Исходные данные</th><th class="c">Задания получены</th><th class="c">В работе</th><th class="c">Проверка главспеца</th><th class="c">Принят</th><th class="r">Готовность</th><th class="r">Срок</th></tr></thead><tbody>
    ${list.map(t => { const tm = timing(t); return `<tr class="row" data-act="open-task" data-id="${esc(t.id)}" tabindex="0"><td><b>${esc(marksText(t) || t.title || '—')}</b></td><td>${esc(executorOf(t)?.name || '—')}</td>${ptSteps(t).map(cell).join('')}<td class="r num">${L.readiness(t)}%</td><td class="r num${tm.overdue ? ' neg' : ''}">${t.finish ? fmtDate(t.finish) : '—'}</td></tr>`; }).join('')}</tbody></table></div>`;
}
function ptSecHtml(p, { pdHtml, rdHtml, otherHtml, pdList, rdList, other }) {
  const stages = [['pd', 'ПД', pdList], ['rd', 'РД', rdList], ['other', 'Прочие', other]].filter(([k, , l]) => k === 'other' || l.length);
  const stage = stages.some(([k]) => k === ptSec.stage) ? ptSec.stage : stages[0][0];
  const view = ['table', 'wall', 'matrix'].includes(ptSec.view) ? ptSec.view : 'table';
  const pool = stages.find(([k]) => k === stage)[2];
  const filtered = ptFilter === 'late' ? pool.filter(t => timing(t).overdue) : ptFilter === 'noexec' ? pool.filter(t => t.status !== 'done' && !executorOf(t)) : pool;
  const seg = (act, cur, opts) => `<span class="seg">${opts.map(([v, l]) => `<button class="btn sm${v === cur ? ' on' : ''}" type="button" data-act="${act}" data-id="${esc(p.id)}" data-v="${v}" aria-pressed="${v === cur}">${l}</button>`).join('')}</span>`;
  const tools = `<div class="pt-tools">${seg('pt-stage', stage, stages.map(([k, l, list]) => [k, `${l} · ${list.length}`]))}${seg('pt-view', view, [['table', 'Таблица'], ['wall', 'Стена'], ['matrix', 'Матрица']])}
    ${ptFilter ? `<span class="chip tone-work">${ptFilter === 'late' ? 'только сорванные' : 'только без исполнителя'} <button class="linkbtn" type="button" data-act="pt-filter" data-id="${esc(p.id)}" data-v="" aria-label="Снять фильтр">✕</button></span>` : ''}<span class="spacer"></span>
    <button class="btn sm${ptFilter === 'late' ? ' on' : ''}" type="button" data-act="pt-filter" data-id="${esc(p.id)}" data-v="late">Сорванные</button><button class="btn sm${ptFilter === 'noexec' ? ' on' : ''}" type="button" data-act="pt-filter" data-id="${esc(p.id)}" data-v="noexec">Без исполнителя</button></div>`;
  let body;
  if (ptFilter && !filtered.length) body = '<section class="panel"><p class="hint">Под фильтр ничего не попало.</p></section>';
  else if (view === 'wall') body = `<section class="panel">${ptWallHtml(filtered)}</section>`;
  else if (view === 'matrix') body = `<section class="panel">${ptMatrixHtml(filtered)}</section>`;
  else if (ptFilter) body = `<section class="panel">${taskTable(filtered, { showProject: false, empty: '' })}</section>`;
  // the tree of the stage; the other two stay in the page, hidden (their links and counters keep working)
  else body = [['pd', pdHtml], ['rd', rdHtml], ['other', otherHtml]].map(([k, html]) => (html ? `<div class="pt-stage"${k === stage ? '' : ' hidden'}>${html}</div>` : '')).join('');
  return tools + body;
}

/* ---------- 4.84: «Заказчик» — the customer's side of the project in four blocks; «Изменить…» opens its part ---------- */
function ptCustHtml(p, now, reqOpen) {
  const kv = rows => `<div class="pc-kv">${rows.filter(r => r[1] !== '' && r[1] != null).map(([k, v]) => `<span class="hint">${k}</span><span>${v}</span>`).join('')}</div>`;
  const blk = (title, rows, v, label) => `<section class="panel"><div class="panel-h"><h3>${title}</h3></div>${kv(rows)}<div class="pc-acts"><button class="btn sm" type="button" data-act="pt-cust" data-id="${esc(p.id)}" data-v="${v}">${label}</button></div></section>`;
  const cabOn = !!(cab?.configured || cab?.local), show = p.show || {}, shown = ['plan', 'sections', 'advice', 'revisions', 'ird', 'meetings', 'team', 'finance'].filter(k => show[k]).length + (show.passport !== false ? 1 : 0);
  const docs = (p.docs || []).filter(d => isDate(d.until)), late = docs.filter(d => d.until < state.today).length, soon = docs.filter(d => d.until >= state.today && dayNum(d.until) - dayNum(state.today) <= (d.remind ?? 60)).length;
  const ird = (p.irdFiles || []).filter(f => irdStatus(f)[0] === 'bad').length;
  const pass = Object.values(p.passport || {}).filter(v => String(v || '').trim()).length;
  return `<div class="pt-cust-grid">
    ${blk('Доступ', [['Кабинет заказчика', cabOn ? 'подключён' : '<span class="warnv">не запущен — «Настройки → Заказчики»</span>'], ['Заказчик', esc(p.client || '—')]], 'cab', 'Кто видит проект и вход…')}
    ${blk('Этапы и запросы', [['Сейчас', now.planned ? `${esc(now.current?.label || '—')}${now.behind ? ` · <span class="neg">отставание ${now.behind} дн.</span>` : ' · по графику'}` : 'этапы не заданы'], ['Ближайшая веха', now.next ? `«${esc(now.next.title)}» · ${fmtDate(now.next.date)}` : '—'], ['Ждём от заказчика', reqOpen.length ? `<span class="warnv">${reqOpen.length}</span>` : 'ничего'], ['Исходные данные', ird ? `<span class="neg">срок истёк у ${ird}</span>` : 'в порядке']], 'flow', 'Этапы, вехи, запросы…')}
    ${blk('Документы и договор', [['Сроки документов', docs.length ? `${docs.length}${late ? ` · <span class="neg">истекли ${late}</span>` : ''}${soon ? ` · <span class="warnv">скоро ${soon}</span>` : ''}` : 'не заданы'], ...(A.seesProjectMoney(state.me, p) ? [['Договор', p.contract?.no ? `№ ${esc(p.contract.no)}${isDate(p.contract.date) ? ` от ${fmtDate(p.contract.date)}` : ''}` : 'не заполнен']] : [])], 'docs', 'Документы и договор…')}
    ${blk('Что показывать', [['Заказчику видно', `${shown} ${plural(shown, 'пункт', 'пункта', 'пунктов')}`], ['Паспорт объекта', pass ? `заполнено полей: ${pass}` : 'не заполнен']], 'show', 'Что показывать…')}</div>`;
}

/* ---------- the whole page ---------- */
function ptPageHtml(p, parts) {
  const { tasks, now, reqOpen, comp, canEdit, summary, people, noComp } = parts;
  const tab = ptTabOf(p.id), money = costOn(p);
  const n = {
    sec: (parts.pdList.length + parts.rdList.length) || '',
    ird: (p.irdFiles || []).filter(f => irdStatus(f)[0] === 'bad').length || '',
    asg: asgOf(p.id).filter(asgLate).length || '',
    let: lettersOf(p.id).filter(l => l.dir === 'in' && l.status === 'answer').length || '',
    people: memberIds(p).length || '',
  };
  const red = { ird: 1, asg: 1, let: 1 };
  const tabs = PT_TABS.filter(([k]) => (k !== 'money' || money) && (k !== 'cust' || canEdit));
  const over = ptRoadHtml(p, now) + blocksHtml('pt', ['problems', 'sum'], k => (k === 'problems' ? ptProblemsHtml(p, tasks, now, reqOpen) : summary), { wide: () => false }) + noComp;
  const pane = (k, html) => `<div class="pt-pane" data-pane="${k}"${k === tab ? '' : ' hidden'}>${html || '<section class="panel"><p class="hint">Здесь пока пусто.</p></section>'}</div>`;
  return `<div class="pt-page" data-pid="${esc(p.id)}">${ptHeadHtml(p, { comp, canEdit })}${ptStripHtml(p, tasks, now, reqOpen)}
    <div class="pt-tabs" role="tablist">${tabs.map(([k, l]) => `<button class="pt-tab${k === tab ? ' on' : ''}" type="button" role="tab" aria-selected="${k === tab}" data-act="pt-tab" data-id="${esc(p.id)}" data-v="${k}">${l}${n[k] ? `<i class="${red[k] ? 'bad' : ''}">${n[k]}</i>` : ''}</button>`).join('')}</div>
    ${pane('over', over)}${pane('sec', ptSecHtml(p, parts))}${canEdit ? pane('cust', ptCustHtml(p, now, reqOpen)) : ''}${pane('ird', irdBlock(p) + surveysBlock(p))}${pane('asg', assignmentsBlock(p))}${pane('exp', expertiseBlock(p))}${pane('let', lettersBlock(p))}${money ? pane('money', costBlock(p)) : ''}${pane('people', people)}</div>`;
}
// A tab without redrawing the page: the panes are there, only shown or hidden.
function ptShowTab(pid, v) {
  ptTabs = { ...ptTabs, [pid]: v }; saveLocal('ptTabs', ptTabs);
  const page = document.querySelector(`.pt-page[data-pid="${CSS.escape(pid)}"]`);
  if (!page) return render();
  page.querySelectorAll('.pt-pane').forEach(x => { x.hidden = x.dataset.pane !== v; });
  page.querySelectorAll('.pt-tab').forEach(x => { const on = x.dataset.v === v; x.classList.toggle('on', on); x.setAttribute('aria-selected', on); });
  if (v === 'over') layoutBlocks(); // the blocks of «Обзор» take their places once they can be measured
}

/* ---------- «Справка по объекту»: one page to print or save as PDF ---------- */
function projectBrief(p) {
  const tasks = [...state.tasks.values()].filter(t => t.projectId === p.id && !t.deletedAt), now = L.projectNow(p, state.today);
  const reqOpen = (p.requests || []).filter(r => !r.done), pr = L.progress(tasks.filter(t => t.kind !== 'assign'), state.today), x = totals(tasks);
  const pass = p.passport || {}, rows = [['Тип объекта', L.objTypeLabel?.(p.objType) || ''], ['Адрес', pass.address || ''], ['Площадь', pass.built || pass.area || ''], ['Заказчик', p.client || ''], ['ГИП', projectGip(p)?.name || ''], ['Шифр', p.code || '']].filter(r => r[1]);
  const risks = ptProblems(p, tasks, now, reqOpen).slice(0, 3);
  const ms = (p.milestones || []).filter(m => isDate(m.date) && !m.done && m.date >= state.today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 3);
  const html = `<div class="brief"><div class="br-head"><div><span class="hint">Справка по объекту · на ${fmtDate(state.today)}</span><h2>${esc(p.name)}</h2></div></div>
    <div class="br-cols"><div><h4>Объект</h4><table class="br-kv">${rows.map(([a, b]) => `<tr><td class="hint">${a}</td><td>${esc(b)}</td></tr>`).join('') || '<tr><td class="hint">Паспорт объекта не заполнен</td></tr>'}</table></div>
      <div><h4>Сроки и готовность</h4>${now.phases.filter(ph => isDate(ph.start) && isDate(ph.finish)).map(ph => `<div class="br-ph"><b>${esc(ph.label)}</b><span class="hint">${fmtDate(ph.start)} — ${fmtDate(ph.finish)}${ph.state === 'late' ? ` · <span class="neg">отставание ${dayNum(state.today) - dayNum(ph.finish)} дн.</span>` : ph.state === 'done' ? ' · завершён' : ph.state === 'now' ? ' · идёт' : ''}</span></div>`).join('') || '<p class="hint">Этапы не заданы.</p>'}
        <p>Готовность разделов: <b>${String(pr.readyPct).replace('.', ',')}%</b> при плане к сегодня ${String(pr.plan).replace('.', ',')}%. Сдано карточек: ${x.done} из ${x.count}, сорвано сроков: ${x.overdue}.</p></div></div>
    <h4>Главные риски</h4>${risks.length ? `<ol>${risks.map(([, a, b]) => `<li><b>${esc(a)}</b> — ${esc(b)}</li>`).join('')}</ol>` : '<p>Существенных рисков не видно.</p>'}
    <h4>Ближайшие вехи</h4>${ms.length ? `<ul>${ms.map(m => `<li><b>${esc(m.title || 'Веха')}</b> — ${fmtDate(m.date)}, через ${dayNum(m.date) - dayNum(state.today)} дн.</li>`).join('')}</ul>` : '<p class="hint">Вехи не заданы.</p>'}</div>`;
  const { root, close } = openModal(`<div class="modal brief-modal" role="dialog" aria-modal="true" aria-label="Справка по объекту">${html}
    <div class="modal-f"><button class="btn primary" type="button" data-br="print">Напечатать или сохранить PDF</button><button class="btn" type="button" data-br="copy">Скопировать текст</button><button class="btn" type="button" data-m="close">Закрыть</button></div></div>`);
  root.addEventListener('click', async e => {
    const k = e.target.closest('[data-br]')?.dataset.br;
    if (k === 'copy') { const ok = await copyText(root.querySelector('.brief').innerText); toast(ok ? 'Текст справки скопирован' : 'Не скопировалось — выделите текст', !ok); }
    if (k === 'print') {
      document.body.classList.add('print-brief');
      const done = () => { document.body.classList.remove('print-brief'); window.removeEventListener('afterprint', done); };
      window.addEventListener('afterprint', done);
      setTimeout(() => { try { window.print(); } finally { setTimeout(done, 1500); } }, 60);
    }
    if (k) return;
    if (e.target.dataset?.m) close();
  });
}

/* ---------- the menu «Действия» ---------- */
function ptMenuClose() { document.querySelectorAll('.pt-menu:not([hidden])').forEach(m => { m.hidden = true; m.previousElementSibling?.setAttribute('aria-expanded', 'false'); }); }
document.addEventListener('pointerdown', e => { if (!e.target.closest?.('.pt-acts')) ptMenuClose(); }, true);
document.addEventListener('click', e => { if (e.target.closest?.('.pt-menu [data-act]')) setTimeout(ptMenuClose, 0); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.querySelector('.pt-menu:not([hidden])')) { ptMenuClose(); e.stopPropagation(); } }, true);

onAct({
  'pt-menu': ({ el }) => { const m = el.nextElementSibling, open = m.hidden; ptMenuClose(); m.hidden = !open; el.setAttribute('aria-expanded', open); if (open) m.querySelector('button')?.focus(); },
  'pt-tab': ({ id, el }) => { ptShowTab(id, el.dataset.v); },
  // the figures and «Что мешает»: a tab, and in «Разделы» a filter
  'pt-go': ({ id, el }) => {
    const v = el.dataset.v;
    if (v === 'late' || v === 'noexec') { ptFilter = v; ptTabs = { ...ptTabs, [id]: 'sec' }; saveLocal('ptTabs', ptTabs); render(); return; }
    if (v === 'sec') { ptFilter = ''; ptTabs = { ...ptTabs, [id]: 'sec' }; saveLocal('ptTabs', ptTabs); render(); return; }
    ptShowTab(id, v);
  },
  'pt-stage': ({ el }) => { ptSec = { ...ptSec, stage: el.dataset.v }; saveLocal('ptSec', ptSec); render(); },
  'pt-view': ({ el }) => { ptSec = { ...ptSec, view: el.dataset.v }; saveLocal('ptSec', ptSec); render(); },
  'pt-filter': ({ el }) => { ptFilter = ptFilter === el.dataset.v ? '' : el.dataset.v; render(); },
  'project-brief': ({ id }) => { const p = state.projects.get(id); if (p) projectBrief(p); },
  'pt-cust': ({ id, el }) => { custSec = el.dataset.v || 'cab'; saveLocal('custSec', custSec); openProject(id, 'cust'); },
  'project-links': ({ id }) => { openProjectLinks(id); },
  // 4.65: the Kanban of this project only (the filter «Проект» over the board)
  'project-kanban': ({ id }) => { if (!state.projects.has(id)) return; state.kanban.project = id; ACTIONS.get('tab')({ e: {}, id: 'kanban' }); },
});
