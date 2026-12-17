/* ---------- 4.23: Пульт on a phone (item 64) — its own screens for the web version on a narrow screen ---------- */
// Not the desktop squeezed: what a GIP does away from the desk — what needs me now, accept or return work, the
// tasks, a project's critical path and a moved deadline, messages. The same data, rights and actions as the
// desktop screens (changeStatus, commitDates, reassign, the messenger, the card form). «Полная версия» in «Ещё»
// switches back to the desktop screens on the phone (remembered), the user menu brings this back.
// 4.90: the look of the phone prototype (17.12) — a dark header, compact rows with the section's colour, four
// figures in a row on «Мой день», the tasks as a filtered list, a task screen of its own, «Сообщения» as one flow
// with filters (people are found by the search too) and two numbers on the menu: blue — the team, orange — customers.
const PHONE_MQ = window.matchMedia?.('(max-width: 700px)');
const phoneOn = () => !SOLO && !!PHONE_MQ?.matches && document.documentElement.classList.contains('web') && !loadLocal('phoneOff', false);
PHONE_MQ?.addEventListener?.('change', () => render());
let ph = { v: 'day', pid: '', tid: '', rq: 0, cpAll: false, scroll: {}, tf: '', tq: '', mf: 'all', mq: '' };
const PH_TABS = [['day', 'Мой день'], ['cards', 'Задачи'], ['msgs', 'Сообщения'], ['projs', 'Проекты'], ['more', 'Ещё']];
const PH_PARENT = { review: 'day', list: 'day', proj: 'projs', letters: 'more', people: 'more' };
const PH_ICON = {
  day: '<path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z"/>',
  cards: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8 12 3 3 5-6"/>',
  msgs: '<path d="M4 5h16v11H9l-5 4z"/>',
  projs: '<path d="M3 7h7l2 2h9v11H3z"/>',
  more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  back: '<path d="M15 5l-7 7 7 7"/>', plus: '<path d="M12 5v14M5 12h14"/>', bell: '<path d="M6 16V11a6 6 0 0112 0v5l2 2H4z"/><path d="M10 20a2 2 0 004 0"/>',
  fire: '<path d="M12 3c1 4 5 5 5 10a5 5 0 01-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-6 1-9z"/>', ok: '<path d="M5 12l4 4 10-10"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  doc: '<path d="M7 3h7l5 5v13H7z"/>', exp: '<path d="M7 3h7l5 5v13H7z"/><path d="M10 13l2 2 4-4"/>', arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>', mail: '<rect x="3" y="5" width="18" height="14"/><path d="M3 7l9 6 9-6"/>',
  people: '<circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0112 0"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14a5 5 0 015 5"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>',
  desk: '<rect x="3" y="4" width="18" height="12"/><path d="M8 20h8M12 16v4"/>', chev: '<path d="M9 6l6 6-6 6"/>', find: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0116 0"/>', send: '<path d="M4 12 20 4l-6 16-3-7z"/>', undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/>',
  play: '<path d="M8 5v14l11-7z"/>',
};
const phI = (k, cls = '') => `<svg class="ph-i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${PH_ICON[k] || ''}</svg>`;
const phCnt = (n, cls = '') => (n ? `<span class="ph-bdg ${cls}">${n > 99 ? '99+' : n}</span>` : '');
const phDays = iso => (isDate(iso) ? dayNum(iso) - dayNum(state.today) : null);
// Who does a task: the executor, else the one responsible in the team.
const phWho = t => executorOf(t)?.name || ownerOf(t)?.name || 'нет исполнителя';
const phCustUnread = () => (cab?.allowed ? cab.messages.filter(m => !m.read).length : 0);
// The team's unread (chats and task discussions) without the customers' — those have their own orange number.
const phIntUnread = () => msgThreads().reduce((a, t) => a + (!t.nested && t.sec !== 'cust' ? t.unread : 0), 0);
const phChev = () => `<span class="ph-chev">${phI('chev')}</span>`;
// The section of a task as a coloured badge: the volume of the composition (ИОС1.1) or the code (АР, ВК).
function phMark(t) {
  const code = sectionsOf(t)[0] || '', k = A.markKind(code), place = t?.id && placeIndex().get(t.id);
  const text = place?.short || code || '—';
  return `<span class="ph-mk${k ? ' k-' + k : ''}" title="${esc(marksText(t))}">${esc(text.length > 7 ? text.slice(0, 7) : text)}</span>`;
}
const phDue = t => { const tm = timing(t); return `<span class="ph-due ${tm.cls}">${t.status === 'done' ? 'принято' : esc(tm.overdue ? `сорван ${tm.late} дн.` : tm.text)}</span>`; };
// One task as a row: the badge, what and where, status and term; `right` — a button instead of the arrow.
function phTaskRow(t, right = '') {
  const crit = t.status !== 'done' && cpOf(t.projectId).critical.has(t.id);
  return `<div class="ph-r" role="button" tabindex="0" data-act="ph-go" data-v="task" data-id="${esc(t.id)}">${phMark(t)}<span class="mn"><b>${esc(t.title || marksText(t) || 'Задача')}</b><small>${esc(projectOf(t)?.name || '')} · ${esc(phWho(t))}</small>
    <span class="ph-meta">${statusChip(t)}${phDue(t)}${crit ? '<span class="chip tone-bad">крит. путь</span>' : ''}</span></span>${right || phChev()}</div>`;
}
// The «first» row: an icon, what, where, a figure on the right; `act` is the data-act with its data.
const phFirst = (tone, ico, title, sub, side, act) => `<button class="ph-r ph-first ${tone}" type="button" ${act}><span class="ph-ic">${phI(ico)}</span><span class="mn"><b>${title}</b><small>${sub}</small></span>${side ? `<span class="tm">${side}</span>` : phChev()}</button>`;
const phEmpty = (emo, text) => `<div class="ph-empty"><b>${emo}</b>${text}</div>`;

/* ---- Мой день ---- */
function phDay() {
  const a = attention(), spec = isSpec(), me = state.me, mine = myCards();
  const review = spec ? [] : a.review, overdue = spec ? mine.filter(t => timing(t).overdue) : a.overdue;
  const soon = (spec ? mine : tasksArr().filter(t => ACTIVE.has(t.status))).filter(t => !timing(t).overdue && isDate(t.finish) && phDays(t.finish) <= 1);
  const intN = phIntUnread(), cust = phCustUnread();
  const hour = new Date().getHours(), hello = hour < 12 ? 'Доброе утро' : hour < 18 ? 'Добрый день' : 'Добрый вечер';
  const name = me?.name ? me.name.split(' ').slice(1).join(' ') || me.name : '';
  const kpi = (n, label, cls, act) => `<button class="ph-kpi ${n ? cls : ''}" type="button" ${act}>${typeof n === 'string' ? n : `<b>${n}</b>`}<span>${label}</span></button>`;
  const msgsKpi = kpi(cust ? `<span class="two"><b>${intN}</b><b class="cu">${cust}</b></span>` : intN, cust ? 'свои · <i class="cu">заказч.</i>' : 'сообщений', '', 'data-act="ph-go" data-v="msgs"');
  const kpis = (spec
    ? kpi(mine.length, 'мои задачи', '', 'data-act="ph-go" data-v="cards" data-f="mine"')
    : kpi(review.length, 'проверить', 'o', 'data-act="ph-go" data-v="review"'))
    + kpi(overdue.length, 'сорвано', 'r', 'data-act="ph-go" data-v="list" data-id="overdue"') + kpi(soon.length, 'сдать скоро', '', 'data-act="ph-go" data-v="list" data-id="soon"') + msgsKpi;
  const first = [];
  // A burning question of a customer first: the GIP answers it within the hour.
  if (cab?.allowed) for (const m of cab.messages.filter(x => !x.read && x.kind === 'urgent').slice(0, 3)) {
    const mins = Math.max(0, Math.round((Date.now() - Date.parse(m.ts)) / 60000));
    first.push(phFirst('cu', 'fire', 'Горящий вопрос заказчика', `${esc(state.projects.get(m.projectId)?.name || m.projectName || '')}${m.text ? ' · «' + esc(m.text.slice(0, 60)) + '»' : ''}`, mins < 600 ? `${mins} мин` : '', `data-act="ph-chat" data-id="c:${esc(m.projectId)}"`));
  }
  for (const t of review.slice(0, 2)) first.push(phFirst('rv', 'eye', `Проверить: ${esc(marksText(t))}${t.title ? ' · ' + esc(t.title) : ''}`, `${esc(phWho(t))} · ${esc(projectOf(t)?.name || '')}`, '', 'data-act="ph-go" data-v="review"'));
  if (review.length > 2) first.push(`<button class="ph-more" type="button" data-act="ph-go" data-v="review">ещё ${review.length - 2} на проверке →</button>`);
  for (const t of overdue.slice(0, 4)) first.push(phTaskRow(t));
  const asgIn = tasksArr().filter(t => t.kind === 'assign' && t.status === 'review' && asgTo(t).some(x => hasOwner(x, me?.id)));
  for (const t of asgCompact(asgIn).slice(0, 3)) first.push(phFirst('b', 'arrow', t.group ? `Вам выданы задания: ${esc(t.group.label)} · ${t.group.n}` : `Вам выдано задание: ${esc(t.note || t.title)}`, `${esc(projectOf(t)?.name || '')} · примите или верните`, '', `data-act="ph-go" data-v="proj" data-id="${esc(t.projectId)}"`));
  const asgLateMine = asgToGive(me?.id).filter(asgLate);
  for (const t of asgCompact(asgLateMine).slice(0, 3)) first.push(phFirst('r', 'arrow', t.group ? `Задания не выданы: ${esc(t.group.label)} · ${t.group.n}` : `Задание не выдано: ${esc(t.note || t.title)}`, `${esc(projectOf(t)?.name || '')} · ждут ${esc(asgTo(t).map(x => marksText(x)).join(', '))}`, `−${dayNum(state.today) - dayNum(t.finish)} дн`, `data-act="ph-go" data-v="proj" data-id="${esc(t.projectId)}"`));
  if (!spec) for (const { p, d, left } of dayDocs().slice(0, 3)) first.push(phFirst(left < 0 ? 'r' : 'b', 'doc', `${esc(d.title || d.kind || 'Документ')} ${left < 0 ? 'истёк' : `истекает через ${left} дн.`}`, esc(p.name), `${left} д`, `data-act="ph-go" data-v="proj" data-id="${esc(p.id)}"`));
  const work = mine.filter(t => ['in_progress', 'revision', 'not_started'].includes(t.status) && !overdue.includes(t)).sort(sortByDeadline).slice(0, 6);
  const workBtn = t => (t.status === 'not_started' ? `<button class="ph-btn sm pri" type="button" data-act="ph-quick" data-q="start" data-id="${esc(t.id)}">Начать</button>`
    : `<button class="ph-btn sm" type="button" data-act="${focus?.taskId === t.id ? 'focus-stop' : 'focus-start'}" data-id="${esc(t.id)}">${focus?.taskId === t.id ? 'Стоп' : 'Фокус'}</button>`);
  const idle = spec ? [] : idlePeople();
  return { title: 'Пульт', sub: '', root: true, body: `
    <div class="ph-h1">${hello}${name ? `, <em>${esc(name)}</em>` : ''}</div><div class="ph-sub">${esc(new Date(state.today + 'T12:00').toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' }))}</div>
    <div class="ph-kpis">${kpis}</div>
    <div class="ph-h3">Сначала это</div><div class="ph-list">${first.join('') || phEmpty('✨', 'Срочного нет — всё по плану')}</div>
    ${work.length ? `<div class="ph-h3">Мои задачи <button class="ph-a" type="button" data-act="ph-go" data-v="cards" data-f="mine">все ${mine.length}</button></div><div class="ph-list">${work.map(t => phTaskRow(t, workBtn(t))).join('')}</div>` : ''}
    ${idle.length ? `<div class="ph-h3">Свободны или без задач <button class="ph-a" type="button" data-act="ph-go" data-v="people">все люди</button></div><div class="ph-people">${idle.slice(0, 12).map(u => `<button class="ph-pp" type="button" data-act="ph-assign" data-id="${esc(u.id)}">${avatarHtml(u, 'sm')}<b>${esc(surnameOf(u.name))}</b><small>${esc(A.directionLabels(u).join(', ') || A.roleLabel(u) || '')}</small></button>`).join('')}</div>` : ''}` };
}

/* ---- Проверка: one task after another, accept or return with a remark ---- */
function phReview() {
  const ids = attention().review.map(t => t.id);
  if (!ids.length) return { title: 'Проверка', sub: 'очередь пуста', body: phEmpty('✅', 'Очередь пуста — всё, что сдали на проверку, разобрано.') };
  ph.rq = Math.max(0, Math.min(ph.rq, ids.length - 1));
  const t = state.tasks.get(ids[ph.rq]), p = projectOf(t);
  const sub = [...(t.history || [])].reverse().find(h => h.type === 'status' && h.to === 'review');
  const files = [...(t.files || []), ...[...(t.history || [])].reverse().flatMap(h => h.files || [])].slice(0, 4);
  const who = executorOf(t)?.u || ownerOf(t);
  return { title: 'Проверка', sub: `${ph.rq + 1} из ${ids.length}`, body: `
    <div class="ph-prog">${ids.map((_, i) => `<i class="${i < ph.rq ? 'ok' : i === ph.rq ? 'on' : ''}"></i>`).join('')}</div>
    <div class="ph-card"><div class="ph-row0">${phMark(t)}<span class="chip tone-review">на проверке</span><span class="ph-xs">${sub ? 'сдано ' + fmtDate(sub.date || String(sub.ts).slice(0, 10)) : ''}</span></div>
      <div class="ph-big">${esc(t.title || marksText(t))}</div><div class="ph-xs">${esc(p?.name || '')} · срок ${fmtDate(t.finish)}</div>
      <div class="ph-who">${who ? avatarHtml(who, 'sm') : ''}<span><b>${esc(phWho(t))}</b></span></div>
      ${sub?.note ? `<div class="ph-note">«${esc(sub.note)}»</div>` : ''}
      ${files.length ? `<div class="ph-files">${files.map(f => `<span class="ph-file"><span class="ext">${esc(String(f.name || f).split('.').pop().slice(0, 4).toUpperCase())}</span>${esc(f.name || f)}</span>`).join('')}</div>` : ''}
      <button class="ph-link" type="button" data-act="ph-go" data-v="task" data-id="${esc(t.id)}">Открыть задачу</button></div>
    <textarea id="ph-rq-note" class="ph-ta" rows="2" maxlength="1500" placeholder="Замечание — обязательно, если вернуть"></textarea>
    <div class="ph-act2"><button class="ph-btn back" type="button" data-act="ph-rq" data-v="back">${phI('undo')}Вернуть</button><button class="ph-btn ok" type="button" data-act="ph-rq" data-v="ok">${phI('ok')}Принять</button></div>
    ${ids.length > 1 ? `<div class="ph-act2 thin"><button class="ph-btn ghost" type="button" data-act="ph-rq" data-v="prev"${ph.rq ? '' : ' disabled'}>← Назад</button><button class="ph-btn ghost" type="button" data-act="ph-rq" data-v="next"${ph.rq < ids.length - 1 ? '' : ' disabled'}>Пропустить →</button></div>` : ''}` };
}
async function phRq(v) {
  const ids = attention().review.map(t => t.id), id = ids[ph.rq];
  if (v === 'prev') { ph.rq--; return renderNow(); }
  if (v === 'next') { ph.rq++; return renderNow(); }
  if (!id) return;
  if (v === 'ok') return changeStatus(id, QUICK.accept.to, 'принято с телефона');
  const ta = $('#ph-rq-note'), note = ta?.value.trim();
  if (!note) { ta?.classList.add('field-bad'); ta?.focus(); return toast('Напишите, что исправить, — без замечания вернуть нельзя.', true); }
  return changeStatus(id, QUICK.remarks.to, note);
}

/* ---- a plain list from «Мой день»: overdue, due today–tomorrow ---- */
function phList() {
  const spec = isSpec(), mine = myCards(), a = attention();
  const lists = {
    overdue: ['Срок сорван', spec ? mine.filter(t => timing(t).overdue) : a.overdue],
    soon: ['Сдать сегодня–завтра', (spec ? mine : tasksArr().filter(t => ACTIVE.has(t.status))).filter(t => !timing(t).overdue && isDate(t.finish) && phDays(t.finish) <= 1)],
  };
  const [title, list] = lists[ph.pid] || lists.overdue;
  return { title, sub: `${list.length} ${plural(list.length, 'задача', 'задачи', 'задач')}`, body: list.length ? `<div class="ph-list">${list.sort(sortByDeadline).map(t => phTaskRow(t)).join('')}</div>` : phEmpty('🎉', 'Здесь пусто.') };
}

/* ---- Задачи: a list with filters and a search ---- */
function phTaskFilters() {
  const me = state.me?.id, base = isSpec() ? tasksArr().filter(t => hasOwner(t, me) || executorOf(t)?.u?.id === me || t.ownerId === me) : tasksArr();
  const work = base.filter(t => t.kind !== 'assign');
  const mine = myCards().filter(t => t.kind !== 'assign');
  const f = [['mine', 'Мои', mine]];
  if (!isSpec()) f.push(['all', 'Все', work.filter(t => t.status !== 'done')], ['review', 'На проверке', work.filter(t => t.status === 'review')]);
  f.push(['late', 'Просрочено', work.filter(t => timing(t).overdue)], ['soon', 'Скоро', work.filter(t => t.status !== 'done' && !timing(t).overdue && isDate(t.finish) && phDays(t.finish) <= 3)], ['done', 'Сделано', work.filter(t => t.status === 'done').sort((a, b) => String(b.finish || '').localeCompare(String(a.finish || ''))).slice(0, 40)]);
  return f;
}
function phCards() {
  const F = phTaskFilters();
  if (!F.some(x => x[0] === ph.tf)) ph.tf = 'mine';
  let list = F.find(x => x[0] === ph.tf)[2];
  const q = ph.tq.trim().toLowerCase().replace(/ё/g, 'е');
  if (q) list = list.filter(t => `${marksText(t)} ${t.title || ''} ${projectOf(t)?.name || ''} ${phWho(t)}`.toLowerCase().replace(/ё/g, 'е').includes(q));
  if (ph.tf !== 'done') list = [...list].sort(sortByDeadline);
  return { title: isSpec() ? 'Мои задачи' : 'Задачи', sub: '', fab: A.canCreateTasks?.(state.me), body: `<div class="ph-search">${phI('find')}<input id="ph-tq" type="search" placeholder="Раздел, проект, человек" value="${esc(ph.tq)}" autocomplete="off" aria-label="Найти задачу"></div>
    <div class="ph-chips">${F.map(([k, l, arr]) => `<button type="button" class="${ph.tf === k ? 'on' : ''}" data-act="ph-tf" data-id="${k}">${l}${arr.length && k !== 'done' ? `<span class="ph-n${k === 'late' ? ' bad' : ''}">${arr.length}</span>` : ''}</button>`).join('')}</div>
    <div class="ph-list" id="ph-tl">${list.slice(0, 80).map(t => phTaskRow(t)).join('') || phEmpty('🎉', q ? 'Ничего не нашлось' : 'Здесь пусто')}</div>${list.length > 80 ? `<p class="ph-hint">Показаны первые 80 из ${list.length} — уточните поиск</p>` : ''}` };
}

/* ---- Задача: what changes every day — status, term, readiness, the discussion, the next step ---- */
function phTask() {
  const t = state.tasks.get(ph.tid);
  if (!t) { ph.v = 'cards'; return phCards(); }
  const p = projectOf(t), tm = timing(t), r = L.readiness(t), crit = t.status !== 'done' && cpOf(t.projectId).critical.has(t.id);
  const who = executorOf(t)?.u || ownerOf(t);
  const keys = quickKeys(t.status).filter(k => k !== 'pause' && k !== 'remarks');
  const mineOrLead = !isSpec() || hasOwner(t, state.me?.id) || executorOf(t)?.u?.id === state.me?.id;
  let act = '';
  if (t.status === 'review' && !isSpec()) act = `<textarea id="ph-rq-note" class="ph-ta" rows="2" maxlength="1500" placeholder="Замечание — обязательно, если вернуть"></textarea><div class="ph-act2"><button class="ph-btn back" type="button" data-act="ph-quick" data-q="remarks" data-id="${esc(t.id)}">${phI('undo')}Вернуть</button><button class="ph-btn ok" type="button" data-act="ph-quick" data-q="accept" data-id="${esc(t.id)}">${phI('ok')}Принять</button></div>`;
  else if (mineOrLead && keys.length) act = keys.map(k => `<button class="ph-btn ${k === 'reopen' ? 'ghost' : 'pri'}" type="button" data-act="ph-quick" data-q="${k}" data-id="${esc(t.id)}">${phI(k === 'submit' ? 'send' : k === 'reopen' ? 'undo' : 'play')}${esc(QUICK[k].label)}</button>`).join('');
  else if (t.status === 'review') act = '<p class="ph-hint">Ждёт проверки</p>';
  const com = (t.comments || []).slice(-6);
  return { title: `${marksText(t)}${t.title ? ' · ' + t.title : ''}`, sub: p?.name || '', body: `
    <div class="ph-row0">${phMark(t)}${statusChip(t)}${crit ? '<span class="chip tone-bad">критический путь</span>' : ''}</div>
    <div class="ph-big">${esc(t.title || marksText(t))}</div><div class="ph-xs">${esc(p?.name || '')}${p?.code ? ' · ' + esc(p.code) : ''}</div>
    <div class="ph-card ph-kv">
      <span>Исполнитель</span><b class="ph-who">${who ? avatarHtml(who, 'xs') : ''}${esc(phWho(t))}</b>
      <span>Срок</span><b><span class="ph-due ${tm.cls}">${isDate(t.finish) ? fmtDate(t.finish) : 'не задан'}</span> <small class="ph-xs">${t.status === 'done' ? '' : esc(tm.text)}</small></b>
      <span>Готовность</span><b class="ph-rd"><i><s style="width:${r}%"></s></i>${r}%</b></div>
    <div class="ph-h3">Обсуждение · ${(t.comments || []).length}</div>
    <div class="ph-card ph-talk">${com.map(c => `<div class="ph-cmt">${state.users.get(c.userId) ? avatarHtml(state.users.get(c.userId), 'xs') : `<span class="ava xs">${esc(initials(c.user || '?'))}</span>`}<div><b>${esc(c.user || '—')}</b> <small>${esc(fmtDate(localTs(c.ts).slice(0, 10)).slice(0, 5))} ${esc(localTs(c.ts).slice(11, 16))}</small><p>${esc(c.text)}</p></div></div>`).join('') || '<p class="ph-hint">Пока тихо</p>'}
      <div class="ph-cin"><input id="ph-cm" placeholder="Написать в обсуждение…" maxlength="2000" autocomplete="off"><button class="ph-cb pri" type="button" data-act="ph-comment" data-id="${esc(t.id)}" aria-label="Отправить">${phI('send')}</button></div></div>
    <div class="ph-acts">${act}</div>
    <button class="ph-btn ghost" type="button" data-act="open-task" data-id="${esc(t.id)}">${phI('desk')}Задача целиком — все поля</button>` };
}
async function phQuick(id, q) {
  const t = state.tasks.get(id);
  if (!t || !QUICK[q]) return;
  if (q === 'submit' && isSpec()) return openTask(t.id); // a specialist describes what was done
  if (q === 'remarks') {
    const ta = $('#ph-rq-note'), note = ta?.value.trim();
    if (!note) { ta?.classList.add('field-bad'); ta?.focus(); return toast('Напишите, что исправить, — без замечания вернуть нельзя.', true); }
    return changeStatus(id, QUICK.remarks.to, note);
  }
  await changeStatus(id, QUICK[q].to, 'с телефона');
}
async function phComment(id) {
  const inp = $('#ph-cm'), text = inp?.value.trim();
  if (!text) return inp?.focus();
  const r = await api.addComment(id, text);
  if (!r?.ok) return toast(r?.message || 'Не отправлено', true);
  await refresh(); toast('Отправлено в обсуждение');
}

/* ---- Сообщения: one flow by time, filters, and people found by the search ---- */
const phThreadHit = (th, q) => !q || th.title.toLowerCase().replace(/ё/g, 'е').includes(q);
function phMsgs() {
  const q = ph.mq.trim().toLowerCase().replace(/ё/g, 'е');
  const all = msgThreads().filter(t => !t.nested);
  const hasCust = all.some(t => t.sec === 'cust');
  const F = [['all', 'Все', 0], ['unread', 'Непрочитанные', all.filter(t => t.unread).length], ['at', '@мне', all.filter(t => t.at).length], ...(hasCust ? [['cust', 'Заказчики', all.filter(t => t.sec === 'cust' && t.unread).length]] : []), ['proj', 'Проекты', 0]];
  if (!F.some(x => x[0] === ph.mf)) ph.mf = 'all';
  const list = all.filter(t => phThreadHit(t, q) && (ph.mf === 'all' || (ph.mf === 'unread' && t.unread) || (ph.mf === 'at' && t.at) || (ph.mf === 'cust' && t.sec === 'cust') || (ph.mf === 'proj' && t.sec === 'proj')))
    .sort((a, b) => (b.urgent && b.unread ? 1 : 0) - (a.urgent && a.unread ? 1 : 0) || String(b.last).localeCompare(String(a.last)) || a.title.localeCompare(b.title, 'ru'));
  // 4.90: a colleague by name — the personal chat opens at once, even with no messages before.
  const shown = new Set(list.map(t => t.key));
  const people = q ? liveUsers().filter(u => u.id !== state.me?.id && !shown.has(directWith(u.id)) && `${u.name} ${u.position || ''} ${A.roleLabel(u) || ''}`.toLowerCase().replace(/ё/g, 'е').includes(q)).sort(byName).slice(0, 10) : [];
  const row = t => `<button class="ph-r ph-th${t.sec === 'cust' ? ' cu' : ''}${t.unread ? ' un' : ''}" type="button" data-act="ph-chat" data-id="${esc(t.key)}" data-proj="${t.sec === 'proj' ? 1 : ''}">${t.icon}<span class="mn"><b>${esc(t.title)}${t.sec === 'cust' ? ' <span class="chip tone-cust">заказчик</span>' : ''}</b><small>${t.prev}</small>${t.urgent && t.unread ? '<span class="ph-meta"><span class="chip tone-bad">горящий вопрос</span></span>' : ''}</span>
    <span class="ph-side">${t.last ? `<small>${timeOf(localTs(t.last))}</small>` : ''}<span>${t.at ? '<span class="ph-n at">@</span>' : ''}${t.unread ? `<span class="ph-n${t.sec === 'cust' ? ' cu' : ''}">${t.unread}</span>` : ''}</span></span></button>`;
  const person = u => `<button class="ph-r" type="button" data-act="msg-direct" data-id="${esc(u.id)}">${avatarHtml(u, 'sm')}<span class="mn"><b>${esc(u.name)}</b><small>${esc(u.position || A.roleLabel(u) || '')}</small></span><span class="ph-side"><small class="ph-go">написать</small></span></button>`;
  return { title: 'Сообщения', sub: '', root: true, plus: 'msg-new', body: `<div class="ph-search">${phI('find')}<input id="ph-mq" type="search" placeholder="Чат, человек или проект" value="${esc(ph.mq)}" autocomplete="off" aria-label="Найти чат или человека"></div>
    <div class="ph-chips">${F.map(([k, l, n]) => `<button type="button" class="${ph.mf === k ? 'on' : ''}" data-act="ph-mf" data-id="${k}">${l}${n ? `<span class="ph-n${k === 'cust' ? ' cu' : k === 'at' ? ' at' : ''}">${n}</span>` : ''}</button>`).join('')}</div>
    <div id="ph-ml">${people.length ? `<div class="ph-h3">Люди · ${people.length}</div><div class="ph-list">${people.map(person).join('')}</div>${list.length ? '<div class="ph-h3">Чаты</div>' : ''}` : ''}
    <div class="ph-list">${list.map(row).join('') || (people.length ? '' : phEmpty('📭', q ? `Нет ни чатов, ни людей с «${esc(ph.mq)}»` : 'Здесь пусто'))}</div></div>` };
}
// A thread opens in the messenger over the whole screen; «←» there brings back this list.
function phChat(key, proj) {
  if (msg.mode === 'pill' || msg.mode === 'full') { msg.mode = 'side'; msg.enter = true; }
  if (proj) { const c = chatById(key); if (c?.projectId) return msgOpenProject(c.projectId); }
  msg.proj = '';
  msgOpen(key);
}

/* ---- Проекты: the portfolio, then a project — critical path, moving a deadline, what it waits for ---- */
function phProjRisk(p) {
  const cp = cpOf(p.id), dl = projDeadline(p), ts = tasksArr().filter(t => t.projectId === p.id && t.kind !== 'assign');
  const late = ts.filter(t => timing(t).overdue).length;
  if (cp.end && dl && cp.end > dl) return ['bad', `риск +${dayNum(cp.end) - dayNum(dl)} дн`];
  if (late) return ['warn', `сорвано ${late}`];
  return ts.some(t => t.status !== 'done') ? ['ok', 'по графику'] : ['idle', 'нет работ'];
}
function phLane(p) {
  const [tone, label] = phProjRisk(p);
  const ph0 = (p.phases || []).filter(x => isDate(x.start) && isDate(x.finish));
  let bar = '';
  if (ph0.length) {
    const s = Math.min(...ph0.map(x => dayNum(x.start))), e = Math.max(...ph0.map(x => dayNum(x.finish))), w = Math.max(1, e - s), now = dayNum(state.today);
    bar = `<span class="ph-tl">${ph0.map(x => `<i class="${dayNum(x.finish) < now ? 'done' : dayNum(x.start) <= now ? 'cur' : ''}" style="left:${((dayNum(x.start) - s) / w) * 100}%;width:${Math.max(2, ((dayNum(x.finish) - dayNum(x.start)) / w) * 100)}%"></i>`).join('')}${now >= s && now <= e ? `<span class="now" style="left:${((now - s) / w) * 100}%"></span>` : ''}</span>
      <span class="ph-tll">${ph0.map(x => `<span>${esc(L.phaseLabel(x.key))}</span>`).join('')}</span>`;
  } else {
    const ts = tasksArr().filter(t => t.projectId === p.id && t.kind !== 'assign'), done = ts.filter(t => t.status === 'done').length;
    bar = `<span class="ph-tl"><i class="done" style="left:0;width:${ts.length ? (done / ts.length) * 100 : 0}%"></i></span><span class="ph-tll"><span>принято ${done} из ${ts.length}</span></span>`;
  }
  return `<button class="ph-lane" type="button" data-act="ph-go" data-v="proj" data-id="${esc(p.id)}"><span class="t"><b>${esc(p.name)}</b><span class="chip tone-${tone}">${label}</span></span>${p.code ? `<small class="ph-xs">${esc(p.code)}</small>` : ''}${bar}</button>`;
}
function phLoad() {
  // Active tasks per working week for the next 8 weeks, against the people who carry them.
  const staff = liveUsers().filter(u => !A.isGip(u)).length || 1, out = [];
  for (let w = 0; w < 8; w++) {
    const a = addDays(state.today, w * 7), b = addDays(a, 6);
    const n = tasksArr().filter(t => ACTIVE.has(t.status) && t.kind !== 'assign' && isDate(t.start) && isDate(t.finish) && t.start <= b && t.finish >= a).length;
    out.push({ a, n });
  }
  const max = Math.max(...out.map(x => x.n), staff);
  return `<div class="ph-card"><div class="ph-wl">${out.map(x => `<i class="${x.n > staff * 1.5 ? 'over' : x.n > staff ? 'hi' : ''}" style="height:${Math.max(4, (x.n / max) * 100)}%" title="${fmtDate(x.a)}: ${x.n}"></i>`).join('')}</div>
    <div class="ph-tll"><span>${fmtDate(out[0].a).slice(0, 5)}</span><span>задач в работе на неделе · людей ${staff}</span><span>${fmtDate(out.at(-1).a).slice(0, 5)}</span></div></div>`;
}
function phProjs() {
  const ps = liveProjects();
  return { title: 'Проекты', sub: `${ps.length} ${plural(ps.length, 'активный', 'активных', 'активных')}`, root: true, body: `<div class="ph-list">${ps.map(phLane).join('') || phEmpty('📁', 'Проектов пока нет.')}</div>
    ${isSpec() ? '' : `<div class="ph-h3">Загрузка · 8 недель</div>${phLoad()}`}` };
}
function phProj() {
  const p = state.projects.get(ph.pid);
  if (!p) { ph.v = 'projs'; return phProjs(); }
  const ts = tasksArr().filter(t => t.projectId === p.id && t.kind !== 'assign'), cp = cpOf(p.id), dl = projDeadline(p), end = cp.end;
  const slack = dl && end ? dayNum(dl) - dayNum(end) : null, toEnd = phDays(dl || end);
  const ird = (p.ird || []).filter(r => r.title), got = ird.filter(r => L.IRD_RECEIVED.includes(r.status)).length;
  const act = ts.filter(t => t.status !== 'done' && isDate(t.finish)).sort((a, b) => a.finish.localeCompare(b.finish));
  const rows = act.filter(t => ph.cpAll || cp.critical.has(t.id)).slice(0, 30).map(t => {
    const f = cp.float.get(t.id) ?? null, crit = cp.critical.has(t.id);
    return `<li class="${crit ? 'c' : 'nc'}"><span class="rh"></span><button class="mn" type="button" data-act="ph-go" data-v="task" data-id="${esc(t.id)}"><b>${esc(marksText(t))}${t.title ? ' · ' + esc(t.title) : ''}</b><small>${esc(phWho(t))} · до ${fmtDate(t.finish)}</small></button>
      <span class="fl ${crit ? 'bad' : 'ok'}">${timing(t).overdue ? `−${dayNum(state.today) - dayNum(t.finish)} дн` : f === null ? '' : crit ? '0 дн' : `запас ${f} дн`}</span></li>`;
  }).join('');
  const waitIrd = ird.filter(r => !L.IRD_RECEIVED.includes(r.status)).slice(0, 6);
  const letters = lettersOf(p.id).filter(l => l.dir === 'in' && l.status === 'answer').slice(0, 5);
  const asg = asgOf(p.id).filter(t => t.status !== 'done').slice(0, 6);
  const kpi = (v, l, cls = '') => `<div><b class="${cls}">${v}</b><span>${l}</span></div>`;
  return { title: p.name, sub: [p.code, dl ? `сдача ${fmtDate(dl)}` : ''].filter(Boolean).join(' · '), body: `
    <div class="ph-card ph-k3">${kpi(toEnd === null ? '—' : toEnd, dl ? 'дней до сдачи' : 'дней до конца работ', 'o')}${kpi(slack === null ? '—' : slack, 'запас крит. пути', slack !== null && slack < 0 ? 'bad' : '')}${kpi(ird.length ? `${got}/${ird.length}` : '—', 'ИРД получено')}</div>
    <div class="ph-h3">Критический путь <button class="ph-tog${ph.cpAll ? ' off' : ''}" type="button" data-act="ph-cp" aria-pressed="${!ph.cpAll}">только критические</button></div>
    <div class="ph-card"><ul class="ph-cp">${rows || '<li class="ph-hint">Работ с датами нет.</li>'}</ul></div>
    ${A.canEditTaskFields(state.me) && act.length ? `<button class="ph-btn ghost" type="button" data-act="ph-shift" data-id="${esc(p.id)}">Перенести срок…</button>` : ''}
    ${exUrlOf(p) ? `<div class="ph-h3">Экспертиза</div>${phFirst('', 'exp', 'Таблица замечаний', esc(exHost(exUrlOf(p))), '', `data-act="ex-link-open" data-id="${esc(p.id)}"`)}` : ''}
    ${asg.length ? `<div class="ph-h3">Задания смежникам</div><div class="ph-card ph-rows">${asg.map(t => { const [tone, l] = ASG_STATE[t.status] || ['idle', '']; return `<div class="ph-row"><span class="mn"><b>${esc(t.note || t.title)}</b><small>${esc(asgFrom(t) ? marksText(asgFrom(t)) : '—')} → ${esc(asgTo(t).map(x => marksText(x)).join(', ') || '—')} · ${isDate(t.finish) ? fmtDate(t.finish) : '—'}</small></span><span class="chip tone-${asgLate(t) ? 'bad' : tone}">${asgLate(t) ? 'сорвано' : l}</span></div>`; }).join('')}</div>` : ''}
    ${waitIrd.length || letters.length ? `<div class="ph-h3">Исходные данные и письма</div><div class="ph-card ph-rows">
      ${waitIrd.map(r => `<div class="ph-row"><span class="ext x">ИРД</span><span class="mn"><b>${esc(r.title)}</b><small>${esc(r.who || '')}${isDate(r.due) ? ' · до ' + fmtDate(r.due) : ''}</small></span>${isDate(r.due) && phDays(r.due) <= 3 ? `<span class="chip tone-${phDays(r.due) < 0 ? 'bad' : 'warn'}">${phDays(r.due)} дн</span>` : ''}</div>`).join('')}
      ${letters.map(l => `<button class="ph-row" type="button" data-act="ph-letter" data-id="${esc(l.id)}"><span class="ext dwg">ВХ</span><span class="mn"><b>Вх. ${esc(l.seq || '')} · ${esc(l.subject || '')}</b><small>${esc(l.corr || '')}${isDate(l.due) ? ' · ответить до ' + fmtDate(l.due) : ''}</small></span></button>`).join('')}</div>` : ''}
    <div class="ph-h3">Задачи · ${ts.length}</div><div class="ph-list">${ts.filter(t => t.status !== 'done').sort(sortByDeadline).slice(0, 30).map(t => phTaskRow(t)).join('') || phEmpty('✓', 'Открытых задач нет')}</div>
    <div class="ph-act2">${A.canChat(state.me, p) ? `<button class="ph-btn ghost" type="button" data-act="ph-chat" data-id="${esc(projectChatId(p.id))}">${phI('msgs')}Чат проекта</button>` : ''}<button class="ph-btn ghost" type="button" data-act="ph-full" data-id="${esc(p.id)}">${phI('desk')}Полная страница</button></div>` };
}
// «Перенести срок…»: a task of the project, a new finish; what moves with it is asked in the same dialog as on the desktop.
function phShift(pid) {
  const act = tasksArr().filter(t => t.projectId === pid && t.kind !== 'assign' && t.status !== 'done' && isDate(t.finish)).sort((a, b) => a.finish.localeCompare(b.finish));
  const cp = cpOf(pid);
  const { root, q, close } = openModal(`<form class="modal ph-sheet" role="dialog" aria-modal="true" aria-labelledby="phs-t" novalidate><h2 id="phs-t">Перенести срок</h2>
    <div class="f"><label for="phs-task">Задача</label><select id="phs-task">${act.map(t => `<option value="${esc(t.id)}">${cp.critical.has(t.id) ? '◆ ' : ''}${esc(marksText(t))}${t.title ? ' · ' + esc(t.title) : ''} — ${fmtDate(t.finish)}</option>`).join('')}</select></div>
    <div class="f"><label for="phs-date">Новый срок</label><input id="phs-date" type="date"></div>
    <div class="hint2" id="phs-eff"></div><div class="err" id="phs-err" hidden></div>
    <div class="modal-f"><button class="btn primary" type="submit">Дальше</button><button class="btn" type="button" data-m="cancel">Отмена</button></div></form>`);
  const effect = () => {
    const t = state.tasks.get(q('#phs-task').value), d = q('#phs-date').value;
    if (!t || !isDate(d)) { q('#phs-eff').textContent = ''; return null; }
    const next = { start: isDate(t.start) && d < t.start ? d : t.start, finish: d };
    const all = tasksArr().filter(x => x.projectId === pid), moved = linkPlanOf(state.projects.get(pid)).mode === 'off' ? new Map([[t.id, next]]) : L.shiftFollowers(all, t.id, next, { ...linkPlanOf(state.projects.get(pid)), today: state.today });
    moved.delete(t.id);
    const end1 = L.criticalPath(all.map(x => (x.id === t.id ? { ...x, ...next } : moved.has(x.id) ? { ...x, ...moved.get(x.id) } : x))).end;
    q('#phs-eff').innerHTML = `<b>Последствия:</b> ${moved.size ? `сдвинутся ещё ${moved.size} ${plural(moved.size, 'задача', 'задачи', 'задач')}` : 'другие задачи не сдвигаются'}${cp.end && end1 && end1 !== cp.end ? `; конец работ ${fmtDate(cp.end)} → <b>${fmtDate(end1)}</b>` : ''}.`;
    return { t, next, moved };
  };
  const pickDefault = () => { const t = state.tasks.get(q('#phs-task').value); q('#phs-date').value = t ? nextWorkDay(t.finish) : ''; effect(); };
  q('#phs-task').addEventListener('change', pickDefault); q('#phs-date').addEventListener('input', effect);
  pickDefault();
  q('form').addEventListener('submit', async e => {
    e.preventDefault(); e.stopPropagation();
    const x = effect();
    if (!x) return modalErr(root, '#phs-err', 'Укажите новый срок.', '#phs-date');
    close();
    await commitDates(x.t.id, x.next, x.moved.size ? x.moved : null);
  });
}

/* ---- Ещё ---- */
function phMore() {
  const waiting = [...state.letters.values()].filter(l => l.dir === 'in' && l.status === 'answer' && !state.projects.get(l.projectId)?.archived).length;
  const item = (ico, label, sub, act, extra = '') => `<button class="ph-r" type="button" ${act}><span class="ph-ic">${phI(ico)}</span><span class="mn"><b>${label}</b><small>${sub}</small></span>${extra}${phChev()}</button>`;
  const me = state.me;
  return { title: 'Ещё', sub: '', root: true, body: `<div class="ph-card ph-me">${me ? avatarHtml(me, 'lg') : ''}<div><b>${esc(me?.name || '')}</b><small>${esc(me?.position || A.roleLabel(me) || '')}</small><button class="ph-btn sm" type="button" data-act="my-profile">Моя анкета</button></div></div>
    <div class="ph-list">
    ${item('people', 'Люди', 'найти человека, позвонить, написать', 'data-act="ph-go" data-v="people"')}
    ${isSpec() ? '' : item('mail', 'Письма', 'входящие и исходящие', 'data-act="ph-go" data-v="letters"', waiting ? `<span class="chip tone-warn">${waiting} ждут</span>` : '')}
    ${pushHere() ? item('bell', 'Уведомления', 'пуши на этот телефон', 'data-act="settings" data-sec="push"') : ''}
    ${item('gear', 'Настройки', 'тема, вид', 'data-act="settings"')}
    ${item('desk', 'Полная версия', 'как на компьютере', 'data-act="ph-full"')}
    </div><p class="ph-hint">Гант целиком, таблицы ИРД, письма и отчёты удобнее на компьютере — здесь просмотр и быстрые действия.</p>` };
}
function phLetters() {
  const list = [...state.letters.values()].filter(l => !state.projects.get(l.projectId)?.archived)
    .sort((a, b) => (b.dir === 'in' && b.status === 'answer') - (a.dir === 'in' && a.status === 'answer') || String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 40);
  return { title: 'Письма', sub: 'ждущие ответа — сверху', body: list.length ? `<div class="ph-card ph-rows">${list.map(l => `<button class="ph-row" type="button" data-act="ph-letter" data-id="${esc(l.id)}"><span class="ext ${l.dir === 'in' ? 'dwg' : 'x'}">${l.dir === 'in' ? 'ВХ' : 'ИСХ'}</span><span class="mn"><b>${l.dir === 'in' ? 'Вх.' : 'Исх.'} ${esc(l.seq || '')} · ${esc(l.subject || '')}</b><small>${esc(state.projects.get(l.projectId)?.name || '')} · ${esc(l.corr || '')} · ${isDate(l.date) ? fmtDate(l.date) : ''}</small></span>${l.dir === 'in' && l.status === 'answer' ? '<span class="chip tone-warn">ответ</span>' : ''}</button>`).join('')}</div>` : phEmpty('✉', 'Писем пока нет.') };
}
function phPeople() {
  const q = ph.tq.trim().toLowerCase().replace(/ё/g, 'е');
  const list = liveUsers().filter(u => !q || `${u.name} ${u.position || ''}`.toLowerCase().replace(/ё/g, 'е').includes(q)).sort(byName);
  return { title: 'Люди', sub: `${list.length}`, body: `<div class="ph-search">${phI('find')}<input id="ph-tq" type="search" placeholder="Фамилия, должность" value="${esc(ph.tq)}" autocomplete="off" aria-label="Найти человека"></div>
    <div class="ph-list">${list.map(u => { const st = personState(u); return `<div class="ph-r">${avatarHtml(u, 'sm')}<button class="mn" type="button" data-act="person-open" data-id="${esc(u.id)}"><b>${esc(u.name)}</b><small>${esc(u.position || A.roleLabel(u) || '')}</small><span class="ph-meta">${personStateChip(st)}</span></button>${u.id === state.me?.id ? '' : `<button class="ph-cb" type="button" data-act="msg-direct" data-id="${esc(u.id)}" aria-label="Написать">${phI('msgs')}</button>`}</div>`; }).join('')}</div>` };
}

/* ---- the frame: a header, the screen, the menu at the bottom ---- */
const PH_VIEWS = { day: phDay, review: phReview, list: phList, cards: phCards, task: phTask, msgs: phMsgs, projs: phProjs, proj: phProj, more: phMore, letters: phLetters, people: phPeople };
const PH_KEEP = ['ph-rq-note', 'ph-tq', 'ph-mq', 'ph-cm'];
function renderPhone() {
  let root = $('#phone');
  if (!root) { root = document.createElement('div'); root.id = 'phone'; document.body.prepend(root); }
  if (!state.loaded) { root.innerHTML = '<div class="ph-load">Загружаем данные…</div>'; return; }
  const body = root.querySelector('.ph-body');
  if (body && root.dataset.v) ph.scroll[root.dataset.v + (root.dataset.id || '')] = body.scrollTop;
  // What is being typed survives a refresh of the data (the field, its text and the caret).
  const ae = document.activeElement, keep = PH_KEEP.includes(ae?.id) ? { id: ae.id, v: ae.value, c: ae.selectionStart } : null;
  const typed = !keep && $('#ph-rq-note')?.value ? { id: 'ph-rq-note', v: $('#ph-rq-note').value } : null;
  const v = (PH_VIEWS[ph.v] || phDay)();
  const parent = ph.v === 'task' ? 'back' : PH_PARENT[ph.v];
  const navOn = ph.v === 'task' ? (ph.from || 'cards') : PH_PARENT[ph.v] && !['review', 'list'].includes(ph.v) ? PH_PARENT[ph.v] : ['review', 'list'].includes(ph.v) ? 'day' : ph.v;
  const intN = phIntUnread(), cust = phCustUnread(), rq = isSpec() ? 0 : attention().review.length;
  root.dataset.v = ph.v; root.dataset.id = ph.v === 'task' ? ph.tid : ph.v === 'proj' ? ph.pid : '';
  const bell = intN + cust;
  root.innerHTML = `<header class="ph-hdr">${parent ? `<button class="ph-hb" type="button" data-act="${parent === 'back' ? 'ph-back' : 'ph-go'}" data-v="${parent}" aria-label="Назад">${phI('back')}</button>` : '<span class="ph-logo">Т</span>'}
      <div class="tt"><b>${esc(v.title)}</b>${v.sub ? `<small>${esc(v.sub)}</small>` : ''}</div>
      ${v.plus ? `<button class="ph-hb" type="button" data-act="${v.plus}" aria-label="Новый чат">${phI('plus')}</button>` : ''}
      ${ph.v === 'day' ? `<button class="ph-hb" type="button" data-act="ph-go" data-v="msgs" aria-label="Сообщения">${phI('bell')}${bell ? `<span class="dotn">${bell > 99 ? '99+' : bell}</span>` : ''}</button>` : ''}</header>
    <main class="ph-body">${v.body}</main>
    ${v.fab ? `<button class="ph-fab" type="button" data-act="new-task" aria-label="Новая задача">${phI('plus')}</button>` : ''}
    <nav class="ph-nav">${PH_TABS.map(([k, l]) => { const bd = k === 'msgs' ? phCnt(intN) + phCnt(cust, 'cu') : k === 'day' ? phCnt(rq, 'rv') : ''; return `<button type="button" class="${navOn === k ? 'on' : ''}" data-act="ph-go" data-v="${k}">${phI(k)}<span>${k === 'cards' && isSpec() ? 'Мои задачи' : l}</span>${bd ? `<span class="bd">${bd}</span>` : ''}</button>`; }).join('')}</nav>`;
  const s = ph.scroll[ph.v + root.dataset.id];
  if (s) root.querySelector('.ph-body').scrollTop = s;
  const back = keep || typed;
  if (back) { const el = document.getElementById(back.id); if (el) { el.value = back.v; if (keep) { el.focus(); try { el.setSelectionRange(back.c, back.c); } catch { /* fine */ } } } }
}
function phGo(v, id = '', f = '') {
  if (v === 'task') { if (ph.v !== 'task') ph.from = ph.v; ph.back = ph.v === 'task' ? ph.back : { v: ph.v, pid: ph.pid }; ph.tid = id; }
  ph.v = v;
  if (v === 'proj' || v === 'list') ph.pid = id;
  if (v === 'review') ph.rq = 0;
  if (v === 'cards' && f) ph.tf = f;
  if (['cards', 'people'].includes(v)) ph.tq = '';
  ph.scroll[v + (v === 'task' ? id : v === 'proj' ? id : '')] = 0;
  renderNow();
  $('#phone .ph-body')?.scrollTo?.(0, 0);
}
// The task screen goes back where it was opened from (the day, the list, a project, the review).
function phBack() {
  const b = ph.back || { v: 'cards' };
  ph.v = b.v === 'task' ? 'cards' : b.v; ph.pid = b.pid || ph.pid; ph.back = null;
  renderNow();
}
document.addEventListener('input', e => {
  if (!phoneOn()) return;
  const id = e.target?.id;
  if (id === 'ph-tq') { ph.tq = e.target.value; renderNow(); }
  if (id === 'ph-mq') { ph.mq = e.target.value; renderNow(); }
});
document.addEventListener('keydown', e => {
  if (!phoneOn()) return;
  if (e.key === 'Enter' && e.target?.id === 'ph-cm') { e.preventDefault(); phComment(ph.tid); }
  if ((e.key === 'Enter' || e.key === ' ') && e.target?.matches?.('#phone .ph-r[role="button"]')) { e.preventDefault(); e.target.click(); }
});

/* ---------- buttons of this part: data-act → handler (dispatched in 38-events.js) ---------- */
onAct({
  'ph-go': ({ el, id }) => phGo(el.dataset.v, id || '', el.dataset.f || ''),
  'ph-back': () => phBack(),
  'ph-msgs': ({ id }) => { if (id) phChat(id); else phGo('msgs'); }, // before 4.90: «Сообщения» opened the whole messenger
  'ph-chat': ({ el, id }) => phChat(id, !!el.dataset.proj),
  'ph-mf': ({ id }) => { ph.mf = id || 'all'; renderNow(); },
  'ph-tf': ({ id }) => { ph.tf = id || 'mine'; ph.scroll.cards = 0; renderNow(); },
  'ph-quick': ({ el, id }) => { phQuick(id, el.dataset.q); },
  'ph-comment': ({ id }) => { phComment(id); },
  'ph-rq': ({ el }) => { phRq(el.dataset.v); },
  'ph-cp': () => { ph.cpAll = !ph.cpAll; renderNow(); },
  'ph-shift': ({ id }) => phShift(id),
  'ph-remark': ({ el, id }) => { const p = state.projects.get(id); if (p) askRemark(p, el.dataset.v); },
  'ph-letter': ({ id }) => { const l = state.letters.get(id), p = l && state.projects.get(l.projectId); if (p) askLetter(p, l); },
  'ph-assign': ({ id }) => {
    // A free person: give one of the tasks nobody does yet.
    const free = tasksArr().filter(t => t.kind !== 'assign' && ['not_started', 'in_progress'].includes(t.status) && !executorOf(t)).sort(sortByDeadline);
    if (!free.length) return toast('Задач без исполнителя нет — назначьте с компьютера или создайте новую.');
    const { q, close } = openModal(`<form class="modal ph-sheet" role="dialog" aria-modal="true" aria-labelledby="pha-t" novalidate><h2 id="pha-t">Назначить: ${esc(state.users.get(id)?.name || '')}</h2>
      <p class="hint">Задачи без исполнителя, по сроку</p><div class="ph-pick">${free.slice(0, 12).map((t, i) => `<label class="ph-opt"><input type="radio" name="pha" value="${esc(t.id)}"${i ? '' : ' checked'}><span><b>${esc(marksText(t))}${t.title ? ' · ' + esc(t.title) : ''}</b><small>${esc(projectOf(t)?.name || '')} · ${isDate(t.finish) ? 'до ' + fmtDate(t.finish) : 'без срока'}</small></span></label>`).join('')}</div>
      <div class="modal-f"><button class="btn primary" type="submit">Назначить</button><button class="btn" type="button" data-m="cancel">Отмена</button></div></form>`);
    q('form').addEventListener('submit', e => { e.preventDefault(); e.stopPropagation(); const tid = q('input[name="pha"]:checked')?.value; close(); if (tid) reassign(tid, 'staff', '', id); });
  },
  'ph-full': ({ id }) => { saveLocal('phoneOff', true); document.documentElement.classList.remove('phone'); if (id) openProjectPage(id); else renderNow(); toast('Полная версия. Вернуть экраны телефона — меню под вашим именем → «Версия для телефона».'); },
  'ph-phone': () => { setUserMenu(false); saveLocal('phoneOff', false); renderNow(); },
});
