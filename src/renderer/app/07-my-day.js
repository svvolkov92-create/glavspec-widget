/* ---------- 4.1.1: «Мой день» (item 48) — what is mine today, per role; every row is a button ---------- */
function myCards() { const me = state.me?.id; return tasksArr().filter(t => ACTIVE.has(t.status) && (t.ownerId === me || executorOf(t)?.u?.id === me || hasOwner(t, me))); }
function dayDocs() {
  const out = [];
  for (const p of liveProjects()) for (const d of p.docs || []) {
    if (!isDate(d.until)) continue;
    const left = dayNum(d.until) - dayNum(state.today);
    if (left <= (d.remind ?? 60)) out.push({ p, d, left });
  }
  return out.sort((a, b) => a.left - b.left);
}
function idlePeople() {
  if (isSpec()) return [];
  const busy = new Set(tasksArr().filter(t => ACTIVE.has(t.status)).flatMap(t => [t.ownerId, ...(t.coOwnerIds || []), executorOf(t)?.u?.id]).filter(Boolean));
  const scope = A.isGip(state.me) ? liveUsers().filter(u => !A.isGip(u)) : liveUsers().filter(u => u.chiefId === state.me?.id);
  return scope.filter(u => !busy.has(u.id) && !A.absencesOf(u).some(x => x.from <= state.today && x.to >= state.today)).sort(byName);
}
// 4.83: «Мой стол» joined «Мой день» — the blocks of «Сводка» and the messages are added here with «＋ Добавить блок».
const DAY_EXTRA = ['pulse', 'feed', 'projects', 'progress', 'msgs'];
let dayAddOpen = false;
function viewDay() {
  if (isEmpty()) return emptyState();
  const { html, wrap } = dayBlocks(), list = tasksArr();
  const all = { ...html, pulse: () => pulseBlock(), feed: () => fdBlock(), ...(isSpec() ? {} : { projects: () => projectsLights() }),
    progress: () => (A.isGip(state.me) ? progressDashboard(list) : kpiStrip(list)), msgs: deskMsgsHtml };
  const keys = Object.keys(all), hidden = dayPrefs.hidden.filter(k => keys.includes(k));
  const add = hidden.length ? `<span class="menu-wrap day-add"><button class="btn sm" type="button" data-act="day-add" aria-haspopup="menu" aria-expanded="${dayAddOpen}">＋ Добавить блок</button>
      ${dayAddOpen ? `<div class="menu" role="menu">${hidden.map(k => `<button role="menuitem" type="button" data-act="ov-show" data-scope="day" data-id="${k}">${esc(DAY_TITLES[k] || k)}</button>`).join('')}</div>` : ''}</span>` : '';
  return wrap(blocksHtml('day', keys, k => all[k](), { wide: k => ['kpis', 'ai', 'pulse', 'progress'].includes(k), selfFold: k => k === 'projects', hiddenLine: '' }), add);
}
onAct({ 'day-add': () => { dayAddOpen = !dayAddOpen; renderNow(); } });
document.addEventListener('click', e => { if (dayAddOpen && !e.target.closest?.('.day-add')) { dayAddOpen = false; if (state.tab === 'day') renderNow(); } });
// 4.73: the blocks of «Мой день» — also for «Мой стол».
function dayBlocks() {
  const a = attention(), me = state.me, spec = isSpec();
  const hour = new Date().getHours(), hello = hour < 12 ? 'Доброе утро' : hour < 18 ? 'Добрый день' : 'Добрый вечер';
  const mine = myCards().filter(t => !snoozedNow(t)), notStarted = mine.filter(t => t.status === 'not_started'), working = mine.filter(t => ['in_progress', 'revision'].includes(t.status));
  const review = spec ? [] : a.review, overdue = (spec ? mine.filter(t => timing(t).overdue) : a.overdue).filter(t => !snoozedNow(t));
  const week = (spec ? mine : a.week.filter(t => !snoozedNow(t))).filter(t => !timing(t).overdue && isDate(t.finish) && dayNum(t.finish) - dayNum(state.today) <= 7);
  const unread = [...state.chats.values()].reduce((n, c) => n + msgUnread(c).length, 0);
  const idle = idlePeople(), docs = spec ? [] : dayDocs();
  const kpi = (label, n, tone, act, extra = '') => `<button class="kpi day-kpi" type="button"${act}><span class="hint">${label}</span><b class="num kv-${n ? tone : 'idle'}">${n}</b>${extra}</button>`;
  const kpis = spec
    ? kpi('Мои карточки', mine.length, 'work', ' data-act="tab" data-id="kanban"') + kpi('Срок на неделе', week.length, 'warn', ' data-act="att-go" data-v="att:week"') + kpi('Срок сорван', overdue.length, 'bad', ' data-act="att-go" data-v="overdue"') + kpi('Новые сообщения', unread, 'work', ' data-act="msg-open-any"')
    : kpi('Ждёт моей проверки', review.length, 'review', review.length ? ' data-act="review-queue"' : '') + kpi('Срок сорван', overdue.length, 'bad', ' data-act="att-go" data-v="overdue"') + kpi('Новые сообщения', unread, 'work', ' data-act="msg-open-any"') + kpi('Без работы', idle.length, 'warn', ' data-act="tab" data-id="people"', idle.length ? `<span class="hint">${esc(idle.slice(0, 2).map(u => u.name).join(', '))}${idle.length > 2 ? '…' : ''}</span>` : '');
  const row = (tag, tone, t, btn = '') => `<div class="day-row"><span class="chip tone-${tone}">${tag}</span><button class="linkbtn day-t" type="button" data-act="open-task" data-id="${esc(t.id)}">${marksHtml(t)} ${esc(projectOf(t)?.name || '')}<span class="hint"> — ${esc(executorOf(t)?.name || 'нет исполнителя')}</span></button><span class="spacer"></span>${btn}</div>`;
  const first = [
    // 4.58: «Напомнить мне» — the day has come.
    ...snoozeDue().map(({ t, d }) => row('напоминание', 'work', t, `<button class="btn ghostbtn sm" type="button" data-act="snooze-done" data-id="${esc(t.id)}" title="Напоминание от ${fmtDate(d)} — убрать отметку">✓</button>`)),
    ...aiProposalRows(), // 4.51: what the team's neural network proposes (MCP) — the project's GIP decides
    ...overdue.slice(0, 6).map(t => row(isDate(t.finish) ? `сорван ${dayNum(state.today) - dayNum(t.finish)} дн.` : 'срок сорван', 'bad', t)),
    ...(review.length ? [`<div class="day-row"><span class="chip tone-review">на проверке</span><span>${review.length} ${plural(review.length, 'карточка ждёт', 'карточки ждут', 'карточек ждут')} вашего решения</span><span class="spacer"></span><button class="btn primary sm" type="button" data-act="review-queue">Проверить ${review.length > 1 ? 'все ' + review.length : ''}</button></div>`] : []),
    ...week.slice(0, 6).map(t => row(`срок ${fmtDate(t.finish).slice(0, 5)}`, 'warn', t)),
    ...docs.slice(0, 4).map(({ p, d, left }) => `<div class="day-row"><span class="chip tone-${left < 0 ? 'bad' : 'warn'}">${left < 0 ? 'документ истёк' : `истекает через ${left} дн.`}</span><button class="linkbtn day-t" type="button" data-act="goto-project" data-id="${esc(p.id)}">${esc(d.title)}<span class="hint"> — ${esc(p.name)}</span></button>${A.canManageCatalog(state.me) && d.id ? (docLetter(p, d.id) ? `<span class="chip tone-work">${esc(letterNo(docLetter(p, d.id)))}</span>` : `<button class="btn ghostbtn sm" type="button" data-act="doc-renew-day" data-id="${esc(p.id)}" data-doc="${esc(d.id)}" title="Письмо на продление по шаблону">${icon('mail')} Запросить</button>`) : ''}</div>`),
  ];
  // 4.83: what the header list «Требует внимания» had besides — new for me, missed milestones, payments due.
  const nNew = tasksArr().filter(t => A.isUnread(t, me?.id)).length, nMs = spec ? 0 : (a.milestones || []).length, nPay = !spec && canMoney() ? (a.pay || []).length : 0;
  const sumRow = (n, tone, tag, text, f) => `<div class="day-row"><span class="chip tone-${tone}">${tag}</span><span>${text}</span><span class="spacer"></span><button class="btn ghostbtn sm" type="button" data-act="counter" data-f="${f}">Показать ${n}</button></div>`;
  if (nNew) first.push(sumRow(nNew, 'work', 'новое', `${plural(nNew, 'карточка', 'карточки', 'карточек')}: поручено, комментарии, сдачи — вы ещё не открыли`, 'new'));
  if (nMs) first.push(sumRow(nMs, 'bad', 'КТ сорваны', `контрольные точки в ${plural(nMs, 'карточке', 'карточках', 'карточках')}`, 'att:milestones'));
  if (nPay) first.push(sumRow(nPay, 'work', 'пора платить', 'подрядчикам по графику', 'att:pay'));
  // 4.15: remarks of the expertise this user answers.
  // 4.16: assignments issued to my sections — accept or return them.
  const asgIn = tasksArr().filter(t => t.kind === 'assign' && t.status === 'review' && asgTo(t).some(x => hasOwner(x, me?.id)));
  first.push(...asgCompact(asgIn).slice(0, 6).map(t => t.group
    ? `<div class="day-row"><span class="chip tone-review">вам выданы задания</span><button class="linkbtn day-t" type="button" data-act="open-task" data-id="${esc(t.id)}">${esc(t.group.label)} · ${t.group.n}<span class="hint"> — ${esc(projectOf(t)?.name || '')}</span></button>${A.canEditTaskFields(state.me) ? `<button class="btn okbtn sm" type="button" data-act="asg-group-accept" data-id="${esc(t.id)}">Принял все</button>` : ''}</div>`
    : `<div class="day-row"><span class="chip tone-review">вам выдано задание</span><button class="linkbtn day-t" type="button" data-act="project-page" data-id="${esc(t.projectId)}">${esc(t.note || t.title)}<span class="hint"> — ${esc(projectOf(t)?.name || '')}</span></button>${A.canEditTaskFields(state.me) ? `<button class="btn okbtn sm" type="button" data-act="asg-accept" data-id="${esc(t.id)}">Принял</button>` : ''}</div>`));
  const todo = [
    ...working.map(t => row(STATUSES[t.status].label.toLowerCase(), 'work', t, `<button class="btn sm${focus?.taskId === t.id ? ' on' : ''}" type="button" data-act="${focus?.taskId === t.id ? 'focus-stop' : 'focus-start'}" data-id="${esc(t.id)}">${focus?.taskId === t.id ? 'Пауза' : '▶ Фокус'}</button>`)),
    ...notStarted.map(t => row('не начат', 'idle', t, `<button class="btn primary sm" type="button" data-act="cm-quick" data-q="start" data-id="${esc(t.id)}">▶ Начать</button>`)),
  ];
  // 4.35: the blocks of the day are moved, folded, widened and hidden like the overview's (blocksHtml).
  const html = {
    kpis: () => `<div class="day-kpis">${kpis}</div>`,
    ai: () => aiBriefHtml(),
    ...(spec ? {} : { radar: () => radarHtml() }), // 4.60
    first: () => `<section class="panel"><div class="panel-h"><h3>Сначала это</h3></div><div class="day-list">${first.join('') || '<p class="hint day-empty">Ничего срочного — всё по плану.</p>'}</div></section>`,
    // 4.82: an empty block is not shown — «Мои карточки 0» is in the counters above.
    mine: () => (todo.length ? `<section class="panel"><div class="panel-h"><h3>Мои карточки</h3><span class="meta">${mine.length}</span></div><div class="day-list">${todo.join('')}</div></section>` : ''),
  };
  return { html, wrap: (blocks, add = '') => `<section class="day"><div class="day-h"><h2>${hello}${me?.name ? ', ' + esc(me.name.split(' ').slice(1).join(' ') || me.name) : ''}</h2><span class="hint">${esc(new Date(state.today + 'T12:00').toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' }))}</span>${add}</div>
    ${launchCardHtml()}${favDayHtml()}${blocks}</section>` };
}

// 4.58: ★ favourites at the top of «Мой день»: projects and cards with what matters about them.
function favDayHtml() {
  const items = [...favs].map(k => { const [kind, id] = [k.slice(0, 1), k.slice(2)]; return kind === 'p' ? { kind, p: state.projects.get(id) } : { kind, t: state.tasks.get(id) }; }).filter(x => (x.p && !x.p.deletedAt) || (x.t && !x.t.deletedAt));
  if (!items.length) return '';
  const pChip = p => { const ts = tasksArr().filter(t => t.projectId === p.id), late = ts.filter(t => timing(t).overdue).length, work = ts.filter(t => ACTIVE.has(t.status)).length; return late ? `<span class="chip tone-bad">сорвано ${late}</span>` : `<span class="chip tone-work">в работе ${work}</span>`; };
  const tChip = t => { const tm = timing(t); return t.status === 'done' ? '<span class="chip tone-ok">принято</span>' : `<span class="chip ${tm.overdue ? 'tone-bad' : 'tone-warn'}">${esc(tm.overdue ? 'сорвано' : 'до ' + fmtDate(t.finish).slice(0, 5))}</span>`; };
  return `<section class="panel fav-day"><div class="panel-h"><h3>★ Избранное</h3><span class="meta">${items.length}</span></div><div class="day-list">${items.map(x => x.p
    ? `<div class="day-row">${favStar('p', x.p.id)}<button class="linkbtn day-t" type="button" data-act="project-page" data-id="${esc(x.p.id)}"><b>${esc(x.p.name)}</b>${x.p.code ? `<span class="hint"> · ${esc(x.p.code)}</span>` : ''}</button><span class="spacer"></span>${pChip(x.p)}</div>`
    : `<div class="day-row">${favStar('t', x.t.id)}<button class="linkbtn day-t" type="button" data-act="open-task" data-id="${esc(x.t.id)}">${marksHtml(x.t)} ${esc(projectOf(x.t)?.name || '')}</button><span class="spacer"></span>${tChip(x.t)}</div>`).join('')}</div></section>`;
}
// What waits for the user right now: to check, overdue of mine (or all, for GIP/chief), unread mentions.
function badgeCount() {
  const a = attention(), spec = isSpec();
  const overdue = spec ? myCards().filter(t => timing(t).overdue).length : a.overdue.length;
  const mentions = [...state.chats.values()].reduce((n, c) => n + msgMentions(c).length, 0);
  return (spec ? 0 : a.review.length) + overdue + mentions;
}
/* ---------- 4.1.1: the «Сегодня» panel from the tray (item 35): what is urgent, without opening the whole Пульт ---------- */
function viewTrayPanel() {
  if (!state.me) return '<div class="hint tp-empty">Откройте Пульт и выберите пользователя.</div>';
  const a = attention(), mine = myCards(), spec = isSpec();
  const review = spec ? [] : a.review, overdue = spec ? mine.filter(t => timing(t).overdue) : a.overdue;
  const soon = (spec ? mine : a.week).filter(t => !timing(t).overdue && isDate(t.finish) && dayNum(t.finish) - dayNum(state.today) <= 3);
  const unread = [...state.chats.values()].reduce((n, c) => n + msgUnread(c).length, 0);
  const row = (t, tone, side) => `<button class="tp-row" type="button" data-act="tp-task" data-id="${esc(t.id)}"><span class="chip tone-${tone}">${side}</span><span class="tp-t">${marksHtml(t)} ${esc(projectOf(t)?.name || '')}</span></button>`;
  const notStarted = mine.filter(t => t.status === 'not_started').slice(0, 3);
  const sec = (title, html) => (html ? `<section class="tp-sec"><h4>${title}</h4>${html}</section>` : '');
  const body = sec('Срок сорван', overdue.slice(0, 5).map(t => row(t, 'bad', isDate(t.finish) ? `−${dayNum(state.today) - dayNum(t.finish)} дн.` : 'сорван')).join(''))
    + sec('Ждут проверки', review.slice(0, 5).map(t => row(t, 'review', 'проверить')).join(''))
    + sec('Срок в ближайшие 3 дня', soon.slice(0, 5).map(t => row(t, 'warn', fmtDate(t.finish).slice(0, 5))).join(''))
    + sec('Можно начать', notStarted.map(t => `<div class="tp-row tp-start">${marksHtml(t)} <span class="tp-t">${esc(projectOf(t)?.name || '')}</span><button class="btn primary sm" type="button" data-act="cm-quick" data-q="start" data-id="${esc(t.id)}">▶ Начать</button></div>`).join(''));
  return `<div class="tp"><div class="tp-h drag"><b>Сегодня</b><span class="hint">${esc(new Date(state.today + 'T12:00').toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long' }))}</span><span class="spacer"></span>
      ${unread ? `<button class="chip tone-work" type="button" data-act="tp-main" data-v="msg">сообщения ${unread}</button>` : ''}</div>
    <div class="tp-body">${body || '<p class="hint tp-empty">Ничего срочного — всё по плану.</p>'}</div>
    <div class="tp-f"><button class="btn primary" type="button" data-act="tp-main" data-v="open">Открыть Пульт</button><button class="btn" type="button" data-act="tp-main" data-v="day">Мой день</button></div></div>`;
}

/* ---------- 4.1.1: review queue (item 49) — the cards waiting for my decision, one after another ---------- */
let rq = null; // { ids, i }
function openReviewQueue() {
  const ids = attention().review.map(t => t.id);
  if (!ids.length) return toast('На проверке ничего нет.');
  rq = { ids, i: 0 };
  renderReviewQueue();
}
function closeReviewQueue() { rq = null; $('#rq-root')?.remove(); renderNow(); }
function renderReviewQueue() {
  let root = $('#rq-root');
  rq.ids = rq.ids.filter(id => state.tasks.get(id)?.status === 'review');
  if (!rq.ids.length) { root?.remove(); rq = null; toast('Очередь проверки пуста — всё разобрано.'); renderNow(); return; }
  rq.i = Math.max(0, Math.min(rq.i, rq.ids.length - 1));
  const t = state.tasks.get(rq.ids[rq.i]), p = projectOf(t);
  const sub = [...(t.history || [])].reverse().find(h => h.type === 'status' && h.to === 'review');
  const files = [...(t.history || [])].reverse().flatMap(h => h.files || []).slice(0, 6);
  if (!root) { root = document.createElement('div'); root.id = 'rq-root'; root.className = 'modal-back'; document.body.append(root); }
  root.innerHTML = `<div class="modal rq" role="dialog" aria-modal="true" aria-labelledby="rq-t">
    <div class="rq-h"><h2 id="rq-t">Проверка <b class="num">${rq.i + 1} из ${rq.ids.length}</b></h2><span class="spacer"></span><span class="hint">← → листать · A принять · R вернуть · Esc закрыть</span><button class="btn ghostbtn sm" type="button" data-rq="close" aria-label="Закрыть">✕</button></div>
    <div class="rq-bar"><i style="width:${Math.round(((rq.i + 1) / rq.ids.length) * 100)}%"></i></div>
    <div class="rq-body"><div><div class="rq-title">${marksHtml(t)} <b>${esc(p?.name || '')}</b>${t.title ? ` · ${esc(t.title)}` : ''}</div>
      <div class="hint">${esc(executorOf(t)?.name || 'нет исполнителя')} · сдано ${sub ? fmtDate(sub.date || sub.ts.slice(0, 10)) : '—'} · срок ${fmtDate(t.finish)}${timing(t).overdue ? ' · <span class="neg">срок сорван</span>' : ''}</div>
      <div class="lbl">Что сделано</div><div class="rq-note">${sub?.note ? esc(sub.note) : '<span class="hint">Без описания.</span>'}</div>
      ${t.selfCheck ? `<div class="sc-box sc-done">${scSummary(t.selfCheck)}</div>` : ''}
      ${files.length ? `<div class="lbl">Файлы</div><div class="hint">${files.map(f => esc(f.name || f)).join(' · ')}</div>` : ''}
      <button class="linkbtn" type="button" data-rq="open">Открыть карточку целиком</button></div>
      <div><label class="lbl" for="rq-note">Замечания (обязательно, если вернуть)</label><textarea id="rq-note" rows="7" maxlength="1500" placeholder="Что исправить…"></textarea></div></div>
    <div class="modal-f"><button class="btn primary rq-ok" type="button" data-rq="accept">✓ Принять <span class="kbd">A</span></button><button class="btn" type="button" data-rq="remarks">↩ Вернуть с замечаниями <span class="kbd">R</span></button><span class="spacer"></span>
      <button class="btn ghostbtn" type="button" data-rq="prev"${rq.i ? '' : ' disabled'}>←</button><button class="btn" type="button" data-rq="next">${rq.i < rq.ids.length - 1 ? 'Пропустить →' : 'Готово'}</button></div></div>`;
  root.querySelector('[data-rq="accept"]').focus();
}
async function rqAct(a) {
  if (!rq) return;
  const t = state.tasks.get(rq.ids[rq.i]);
  if (a === 'close') return closeReviewQueue();
  if (a === 'open') { const id = t.id; closeReviewQueue(); return openTask(id); }
  if (a === 'prev') { rq.i--; return renderReviewQueue(); }
  if (a === 'next') { if (rq.i >= rq.ids.length - 1) return closeReviewQueue(); rq.i++; return renderReviewQueue(); }
  if (a === 'accept') { await changeStatus(t.id, QUICK.accept.to, 'принято в очереди проверки'); return renderReviewQueue(); }
  if (a === 'remarks') {
    const note = $('#rq-note').value.trim();
    if (!note) { const n = $('#rq-note'); n.classList.add('field-bad'); n.focus(); toast('Напишите, что исправить, — без замечаний вернуть нельзя.', true); return; }
    await changeStatus(t.id, QUICK.remarks.to, note);
    return renderReviewQueue();
  }
}
document.addEventListener('click', e => { const b = e.target.closest?.('#rq-root [data-rq]'); if (b && !b.disabled) rqAct(b.dataset.rq); else if (e.target.id === 'rq-root') closeReviewQueue(); });
document.addEventListener('keydown', e => {
  if (!rq || !$('#rq-root')) return;
  const typing = e.target.matches?.('textarea, input');
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeReviewQueue(); }
  else if (typing) return;
  else if (e.key === 'ArrowRight') { e.preventDefault(); rqAct('next'); }
  else if (e.key === 'ArrowLeft' && rq.i) { e.preventDefault(); rqAct('prev'); }
  else if (e.key === 'a' || e.key === 'ф' || e.key === 'A' || e.key === 'Ф') { e.preventDefault(); rqAct('accept'); }
  else if (e.key === 'r' || e.key === 'к' || e.key === 'R' || e.key === 'К') { e.preventDefault(); $('#rq-note')?.focus(); }
}, true);

/* ---------- buttons and links of this part: data-act → handler (dispatched in 38-events.js) ---------- */
onAct({
  'doc-renew-day': ({ el, id }) => { const p = state.projects.get(id); docRenew(p, (p?.docs || []).find(x => x.id === el.dataset.doc)); },
  'review-queue': () => { openReviewQueue(); },
  'tp-task': ({ el, id }) => { api.windowMain?.({ kind: 'task', id: el.dataset.id }); api.hide?.(); },
  'tp-main': ({ el, id }) => { const c = [...state.chats.values()].find(x => msgUnread(x).length); api.windowMain?.(el.dataset.v === 'msg' && c ? { kind: 'chat', id: c.id } : { kind: 'main', id: el.dataset.v === 'day' ? 'day' : 'open' }); api.hide?.(); },
});

/* ---------- 4.31: «Обзор ИИ на сегодня» for the GIP — the Пульт counts the facts, the team's neural network picks the main ---------- */
let aiBrief = { day: '', text: '', error: '', loading: false, ...(loadLocal('aiBrief', {}) || {}), loading: false };
function aiFacts() {
  const a = attention(), today = state.today, out = [];
  const who = t => executorOf(t)?.name || state.users.get(t.ownerId)?.name || 'не назначен';
  const name = t => `${marksText(t)} — ${projectOf(t)?.name || ''}`;
  for (const t of a.overdue.slice(0, 15)) out.push(`Срок сорван на ${dayNum(today) - dayNum(t.finish)} дн.: ${name(t)}, исполнитель ${who(t)}`);
  for (const t of a.review.slice(0, 10)) out.push(`Ждёт проверки ГИПа: ${name(t)}, сдал ${who(t)}`);
  for (const t of (a.blocked || []).slice(0, 8)) out.push(`Под угрозой из-за смежников: ${name(t)}`);
  for (const t of quietList(tasksArr()).slice(0, 10)) out.push(`Нет движения ${dayNum(today) - dayNum(A.lastActivity(t).slice(0, 10))} дн.: ${name(t)}, исполнитель ${who(t)}`);
  for (const t of (a.week || []).filter(x => !timing(x).overdue).slice(0, 8)) out.push(`Сдача на этой неделе (${fmtDate(t.finish)}): ${name(t)}`);
  for (const { p, d, left } of dayDocs().slice(0, 6)) out.push(left < 0 ? `Документ истёк: ${d.title} — ${p.name}` : `Документ истекает через ${left} дн.: ${d.title} — ${p.name}`);
  for (const p of liveProjects()) for (const r of p.requests || []) if (!r.done && isDate(r.due) && r.due < today) out.push(`Заказчик просрочил запрос «${r.title}» (срок был ${fmtDate(r.due)}) — ${p.name}`);
  const custWait = new Map();
  for (const m of cab?.messages || []) if (!m.read && m.kind !== 'ai') custWait.set(m.projectId, (custWait.get(m.projectId) || 0) + 1);
  for (const [pid, n] of custWait) out.push(`Заказчик ждёт ответа: ${n} сообщ. — ${state.projects.get(pid)?.name || ''}`);
  const idle = idlePeople();
  if (idle.length) out.push(`Без работы: ${idle.map(u => u.name).join(', ')}`);
  return out;
}
function loadAiBrief(force = false) {
  if (!api.aiBrief || aiBrief.loading || (!force && aiBrief.day === state.today && aiBrief.text)) return;
  aiBrief = { ...aiBrief, loading: true, error: '' };
  const day = state.today;
  api.aiBrief(aiFacts()).then(r => {
    if (r?.noServer) { aiBrief = { ...aiBrief, noServer: true, loading: false }; return; } // the file on this computer: no AI, nothing to redraw
    aiBrief = r?.ok ? { day, text: r.text || 'Ничего срочного — всё по плану.', error: '', loading: false } : { day: '', text: aiBrief.text, error: r?.message || 'ИИ не ответил', loading: false, errAt: Date.now() };
    saveLocal('aiBrief', { day: aiBrief.day, text: aiBrief.text }); // «no server» is not kept: after connecting it is asked again
    if (state.tab === 'day') renderNow();
  }).catch(e => { aiBrief = { ...aiBrief, loading: false, error: e?.message || 'ИИ не ответил', errAt: Date.now() }; if (state.tab === 'day') renderNow(); });
}
function aiBriefHtml() {
  if (!api.aiBrief || !A.isGip(state.me) || aiBrief.noServer) return '';
  if ((aiBrief.day !== state.today || !aiBrief.text) && !aiBrief.loading && !aiBrief.error) setTimeout(() => loadAiBrief(), 0);
  const lines = String(aiBrief.text || '').split('\n').map(x => x.trim()).filter(Boolean);
  // 4.82: the network is not on line and nothing is written yet — no empty block; asked again in 10 minutes.
  if (!lines.length && aiBrief.error && !aiBrief.loading) {
    if (Date.now() - (aiBrief.errAt || 0) > 6e5) setTimeout(() => loadAiBrief(true), 0);
    return '';
  }
  return `<section class="panel ai-brief"><div class="panel-h"><h3>✦ Обзор ИИ на сегодня</h3><span class="spacer"></span><button class="btn ghostbtn sm" type="button" data-act="ai-brief"${aiBrief.loading ? ' disabled' : ''}>${aiBrief.loading ? 'ИИ готовит…' : 'Обновить'}</button></div>
    <div class="ai-brief-b">${aiBrief.loading && !lines.length ? '<p class="hint">ИИ читает сроки, проверки и сообщения…</p>' : ''}${lines.map(l => `<p>${esc(l)}</p>`).join('')}
    ${aiBrief.error ? `<p class="hint">${esc(aiBrief.error)} Обзор появится, когда компьютер с нейросетью будет на связи («Настройки → ИИ»).</p>` : ''}</div></section>`;
}
onAct({ 'ai-brief': () => { loadAiBrief(true); renderNow(); } });
