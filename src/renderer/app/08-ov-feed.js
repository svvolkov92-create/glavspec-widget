/* ---------- 4.68: «Сводка» — «Пульс», one «Лента» instead of the panels, «Проекты» as traffic lights, sets ----------
   «Лента»: every signal (late, checks, the customers, deadlines, money, quiet…) in one list on three shelves —
   «Решить сегодня», «На этой неделе», «Для сведения» — a card once, in its most urgent place, with the button for it.
   «Пульс»: eight figures with the change over a week; a figure filters the feed. «Проекты»: a row per project with a
   light by a rule, fact against plan, the next milestone and the main problem. Sets switch blocks and feed kinds. */

// kind → [title, shelf (today | week | fyi), tone, sign]
const FD_KINDS = {
  overdue: ['Срок сорван', 'today', 'bad', '!'],
  milestones: ['Сорвана контрольная точка', 'today', 'bad', '◆'],
  review: ['Ждёт вашей проверки', 'today', 'review', '✓'],
  cust: ['От заказчика', 'today', 'work', '✉'],
  req: ['Ждём от заказчика', 'today', 'bad', '?'],
  doc: ['Документ заказчика', 'week', 'warn', '▤'],
  blocked: ['Ждёт смежника', 'week', 'warn', '⛓'],
  soon: ['Сдача в ближайшие 14 дней', 'week', 'warn', '◷'],
  absence: ['Отпуск или больничный на сроке', 'week', 'warn', '✈'],
  pay: ['Пора платить', 'week', 'warn', '₽'],
  noact: ['Акт не подписан', 'week', 'warn', '₽'],
  profile: ['Не по профилю', 'week', 'warn', '⚑'],
  new: ['Новое для вас', 'fyi', 'work', '•'],
  quiet: ['Тишина по карточке', 'fyi', 'idle', '…'],
};
const FD_SHELVES = [['today', 'Решить сегодня'], ['week', 'На этой неделе'], ['fyi', 'Для сведения']];
const fdMoneyKind = k => k === 'pay' || k === 'noact';
const fdKindsOn = () => Object.keys(FD_KINDS).filter(k => !(ovPrefs.feedOff || []).includes(k) && (canMoney() || !fdMoneyKind(k)));
let fdOnly = null;   // kinds picked in «Пульс» (null — all)
let fdProj = '';     // one project

// Documents running out and requests to the customer that are due (the old «Заказчик: сроки документов и запросы»).
function fdCustomerItems() {
  if (isSpec()) return [];
  const out = [];
  for (const p of liveProjects()) {
    for (const d of p.docs || []) {
      if (!isDate(d.until)) continue;
      const left = dayNum(d.until) - dayNum(state.today);
      if (left <= (d.remind ?? 60)) out.push({ kind: 'doc', p, sort: left, shelf: left < 0 ? 'today' : 'week', text: d.title, side: left < 0 ? `<span class="neg">истёк ${fmtDate(d.until)}</span>` : `<span class="warnv">до ${fmtDate(d.until)} · ${left} дн.</span>` });
    }
    for (const r of p.requests || []) if (!r.done && isDate(r.due) && r.due <= addDays(state.today, 3)) out.push({ kind: 'req', p, sort: dayNum(r.due) - dayNum(state.today), shelf: r.due < state.today ? 'today' : 'week', text: r.title, side: r.due < state.today ? `<span class="neg">срок прошёл ${fmtDate(r.due)}</span>` : `<span class="warnv">до ${fmtDate(r.due)}</span>` });
  }
  return out;
}
// Every signal, a card once (in its most urgent kind; the others go as small tags), money signals apart.
function fdItems() {
  const list = tasksArr(), a = attention(), on = new Set(fdKindsOn());
  const lists = { overdue: a.overdue, milestones: a.milestones, review: a.review, blocked: a.blocked, soon: a.soon, absence: list.filter(t => t.status !== 'done' && absHits(t).length), profile: offProfile(list), new: list.filter(unread), quiet: quietList(list) };
  const kindsOf = new Map();
  for (const [k, l] of Object.entries(lists)) for (const t of l) { if (!kindsOf.has(t.id)) kindsOf.set(t.id, []); kindsOf.get(t.id).push(k); }
  const out = [], used = new Set();
  for (const [k, l] of Object.entries(lists)) {
    if (!on.has(k)) continue;
    for (const t of l) {
      if (used.has(t.id)) continue;
      used.add(t.id);
      out.push({ kind: k, t, shelf: FD_KINDS[k][1], also: kindsOf.get(t.id).filter(x => x !== k && on.has(x)) });
    }
  }
  if (canMoney()) for (const [k, l] of [['pay', a.pay], ['noact', a.noAct]]) if (on.has(k)) for (const t of l) out.push({ kind: k, t, shelf: 'week', also: [] });
  if (on.has('cust') && cab?.allowed) for (const m of cab.messages.filter(x => !x.read)) out.push({ kind: 'cust', m, p: state.projects.get(m.projectId), shelf: 'today', urgent: m.kind === 'urgent' });
  for (const x of fdCustomerItems()) if (on.has(x.kind)) out.push(x);
  return out;
}
const fdProjOf = x => x.t?.projectId || x.p?.id || x.m?.projectId || '';
function fdActs(x) {
  const t = x.t, id = esc(t?.id || ''), edit = tlModesOk(), btn = (act, label, cls = '', extra = '') => `<button class="btn sm ${cls}" type="button" data-act="${act}" data-id="${id}"${extra}>${label}</button>`;
  switch (x.kind) {
    case 'overdue': return (edit ? `<label class="lc-nd" title="Выберите дату и нажмите Enter или щёлкните мимо — Пульт спросит причину переноса">Новый срок <input type="date" data-lcfin="${id}" value="${esc(t.finish || '')}" aria-label="Новый срок"></label>` : '') + btn('lc-chat', 'Написать', 'ghostbtn');
    case 'review': return edit && quickFor('review', 'done') ? btn('lc-accept', 'Принять', 'okbtn') + btn('open-task', 'Замечания…', 'warnbtn') : '';
    case 'blocked': { const i = L.dependencyIssues(t, state.tasks, state.today)[0]; return i ? `<button class="btn sm ghostbtn" type="button" data-act="open-task" data-id="${esc(i.pred.id)}">К смежнику</button>` : ''; }
    case 'soon': case 'quiet': return btn('lc-chat', 'Написать', 'ghostbtn');
    case 'profile': return edit ? btn('lc-profok', 'Оставить') + btn('open-task', 'Заменить…', 'ghostbtn') : '';
    case 'noact': return edit ? btn('fd-act-signed', 'Акт подписан') : '';
    default: return '';
  }
}
function fdRow(x) {
  const [title, , tone, sign] = FD_KINDS[x.kind], ic = `<span class="fd-ic tone-${tone}" title="${esc(title)}" aria-hidden="true">${sign}</span>`;
  if (x.m) {
    const m = x.m;
    return `<div class="fd-row fd-cust${x.urgent ? ' urgent' : ''}">${ic}<button class="fd-main" type="button" data-act="cab-open-msg" data-id="${esc(m.id)}"><b>${esc(CAB_KINDS[m.kind] || 'Сообщение')}${m.requestTitle ? `: ${esc(m.requestTitle)}` : ''}${m.meetingTitle ? `: ${esc(m.meetingTitle)}` : ''}</b> ${esc(m.text.slice(0, 160))}<span class="hint">${esc(m.customerName)} · ${esc(x.p?.name || m.projectName)} · ${cabTime(m.ts)}</span></button>
      <span class="fd-acts" data-act="lc-noop"><button class="btn sm ghostbtn" type="button" data-act="cab-read" data-id="${esc(m.id)}">Прочитано</button></span></div>`;
  }
  if (!x.t) return `<div class="fd-row fd-${x.kind}">${ic}<button class="fd-main" type="button" data-act="open-project-cust" data-id="${esc(x.p.id)}"><b>${x.kind === 'req' ? 'Ждём от заказчика: ' : 'Истекает документ: '}${esc(x.text)}</b><span class="hint">${esc(x.p.name)}</span></button><span class="fd-side">${x.side}</span></div>`;
  const side = { review: sideReview, new: sideNew, absence: sideAbsence, quiet: sideQuiet, profile: sideProfile, blocked: sideBlocked, milestones: sideMilestone, pay: sidePay, noact: sideNoAct }[x.kind];
  const acts = fdActs(x), tags = x.also.map(k => `<span class="chip tone-${FD_KINDS[k][2]} fd-tag">${esc(FD_KINDS[k][0].toLowerCase())}</span>`).join('');
  return `<div class="fd-row fd-${x.kind}">${ic}${attItem(x.t, side).replace('<span class="side">', `${tags ? `<span class="fd-tags">${tags}</span>` : ''}<span class="side">`)}${acts ? `<span class="fd-acts" data-act="lc-noop">${acts}</span>` : ''}</div>`;
}
function fdBlock() {
  let items = fdItems();
  if (fdProj) items = items.filter(x => fdProjOf(x) === fdProj);
  if (fdOnly) items = items.filter(x => fdOnly.includes(x.kind));
  const left = items.filter(x => x.shelf !== 'fyi').length, cust = items.filter(x => x.kind === 'cust').length;
  const ord = Object.keys(FD_KINDS);
  const shelves = FD_SHELVES.map(([s, title]) => {
    const l = items.filter(x => x.shelf === s).sort((a, b) => ord.indexOf(a.kind) - ord.indexOf(b.kind) || (a.sort ?? 0) - (b.sort ?? 0));
    if (!l.length) return '';
    const key = 'o:fd-' + s, f = isFolded(key), lim = limitOf(key, 12);
    return `<div class="fd-shelf${f ? ' folded' : ''}"><div class="fd-sh">${foldBtn(key, f)}<b>${title}</b><span class="meta">${l.length}</span>${s === 'today' && cust ? `<span class="spacer"></span><button class="btn ghostbtn sm" type="button" data-act="cab-read-all">Прочитано всё от заказчиков (${cust})</button>` : ''}</div>
      ${f ? '' : l.slice(0, lim).map(fdRow).join('') + moreBtn(key, l.length, Math.min(lim, l.length), 30)}</div>`;
  }).join('');
  const projOpts = liveProjects().map(p => `<option value="${esc(p.id)}"${fdProj === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('');
  const off = (ovPrefs.feedOff || []).filter(k => canMoney() || !fdMoneyKind(k)).length;
  return `<section class="panel fd" data-ov="feed"><div class="panel-h"><h3>Лента</h3><span class="meta">${left ? `осталось разобрать: ${left}` : 'всё разобрано'}</span>
      ${fdOnly ? `<span class="chip tone-work fd-only">только: ${esc(fdOnly.map(k => FD_KINDS[k][0].toLowerCase()).join(', '))} <button type="button" data-act="fd-only" data-v="" title="Показать всё" aria-label="Показать всё">✕</button></span>` : ''}
      <span class="spacer"></span><select id="fd-proj" class="fd-proj" aria-label="Проект"><option value="">Все проекты</option>${projOpts}</select>
      <button class="btn ghostbtn sm" type="button" data-act="settings" data-sec="ov" title="Какие сигналы показывать в ленте">Что в ленте${off ? ` · скрыто ${off}` : ''}</button></div>
    ${shelves || `<p class="hint fd-none">${fdOnly || fdProj ? 'Под этот отбор ничего нет.' : 'Сорванных сроков, проверок, писем заказчиков и платежей нет — всё идёт по плану.'}</p>`}</section>`;
}

/* ---------- «Пульс»: eight figures, the change over a week ---------- */
// The status and the finish a card had on a day — from its history (for the weekly change).
function statusAt(t, d) {
  if (String(t.createdAt || t.start || '').slice(0, 10) > d) return null;
  const hs = (t.history || []).filter(h => h && h.type === 'status' && isDate(h.date)).sort((a, b) => a.date.localeCompare(b.date));
  let st = hs.length ? hs[0].from || t.status : t.status;
  for (const h of hs) { if (h.date <= d) st = h.to; else break; }
  return st;
}
function finishAt(t, d) {
  const hs = (t.history || []).filter(h => h && h.type === 'finish' && isDate(h.date)).sort((a, b) => a.date.localeCompare(b.date));
  let f = hs.length ? hs[0].from || t.finish : t.finish;
  for (const h of hs) { if (h.date <= d) f = h.to; else break; }
  return f;
}
function pulseSeries(list) {
  const weeks = Array.from({ length: 8 }, (_, i) => addDays(state.today, -7 * (7 - i)));
  return {
    overdue: trendSeries(list).map(x => x.late),
    review: weeks.map(d => list.filter(t => statusAt(t, d) === 'review').length),
    soon: weeks.map(d => list.filter(t => { const s = statusAt(t, d), f = finishAt(t, d); return s && ACTIVE.has(s) && isDate(f) && f >= d && f <= addDays(d, 14); }).length),
  };
}
function pulseBlock() {
  const list = tasksArr(), a = attention(), ser = pulseSeries(list), cabN = cab?.allowed ? cab.messages.filter(m => !m.read).length : 0;
  const tiles = [
    ['overdue', 'Сорвано', a.overdue.length, ['overdue', 'milestones'], 'bad'],
    ['review', 'Ждут проверки', a.review.length, ['review'], 'review'],
    ['soon', 'Сдача ≤ 14 дней', a.soon.length, ['soon'], 'warn'],
    ['cust', 'От заказчиков', cabN + fdCustomerItems().length, ['cust', 'req', 'doc'], 'work'],
    ['blocked', 'Ждут смежника', a.blocked.length, ['blocked'], 'warn'],
    canMoney() ? ['pay', 'Пора платить', a.pay.length, ['pay', 'noact'], 'warn'] : ['milestones', 'Сорваны КТ', a.milestones.length, ['milestones'], 'bad'],
    ['quiet', 'Тишина', quietList(list).length, ['quiet'], 'idle'],
    ['new', 'Новое', list.filter(unread).length, ['new'], 'work'],
  ];
  const on = fdOnly ? fdOnly.join() : '';
  return `<section class="panel pulse" data-ov="pulse" aria-label="Пульс"><div class="pulse-row">${tiles.map(([k, label, n, kinds, tone]) => {
    const s = ser[k], v = s ? [...s.slice(0, -1), n] : null, d = v ? n - v.at(-2) : 0, goodDown = k !== 'new';
    const trend = v ? `<span class="pl-d ${d === 0 ? '' : (d < 0) === goodDown ? 'good' : 'bad'}">${d > 0 ? `▲ +${d}` : d < 0 ? `▼ ${d}` : '='} за неделю</span>${spark(v, d === 0 ? '' : (d < 0) === goodDown ? 'up-good' : 'up-bad')}` : '<span class="pl-d hint">&nbsp;</span>';
    return `<button class="pl-tile${n ? '' : ' zero'}${on === kinds.join() ? ' on' : ''}" type="button" data-act="fd-only" data-v="${kinds.join(',')}" aria-pressed="${on === kinds.join()}" title="${esc(v ? `${label} по неделям: ${v.join(', ')}` : label)} — показать в ленте"><span class="pl-k">${label}</span><b class="num pl-n${n && tone === 'bad' ? ' neg' : ''}">${n}</b>${trend}</button>`;
  }).join('')}</div></section>`;
}

/* ---------- «Проекты»: a light by a rule, fact against plan, the next milestone, the main problem ---------- */
function projLight(p, tasks) {
  const secs = tasks.filter(t => t.kind !== 'assign'), now = L.projectNow(p, state.today), reqOpen = (p.requests || []).filter(r => !r.done);
  const late = secs.filter(t => timing(t).overdue).length, total = secs.length;
  const fact = total ? Math.round((secs.filter(t => t.status === 'done').length / total) * 100) : 0;
  const plan = total ? Math.round((secs.filter(t => isDate(t.finish) && t.finish < state.today).length / total) * 100) : 0;
  const probs = ptProblems(p, tasks, now, reqOpen);
  const red = late >= Math.max(3, Math.ceil(total * 0.1)) || now.behind > 10 || fact < plan - 10;
  const light = red ? 'bad' : probs.length || late ? 'warn' : 'ok';
  return { now, late, total, fact, plan, probs, light };
}
const LIGHT = { bad: 'в беде', warn: 'есть вопрос', ok: 'по плану' };
function projectsLights() {
  const f = isFolded('o:projects'), all = tasksArr();
  const rows = liveProjects().map(p => ({ p, ts: all.filter(t => t.projectId === p.id) })).map(x => ({ ...x, ...projLight(x.p, x.ts) }))
    .sort((a, b) => ['bad', 'warn', 'ok'].indexOf(a.light) - ['bad', 'warn', 'ok'].indexOf(b.light) || a.p.name.localeCompare(b.p.name, 'ru'));
  const cnt = k => rows.filter(r => r.light === k).length;
  const body = rows.map(r => {
    const tt = canMoney() ? totals(r.ts) : null, n = r.now.next, top = r.probs[0];
    return `<div class="lt-row" data-act="project-page" data-id="${esc(r.p.id)}" role="button" tabindex="0"><span class="lt-lamp tone-${r.light}" title="${LIGHT[r.light]}"></span>
      <span class="lt-name"><b>${esc(r.p.name)}</b>${r.p.code ? ` <span class="hint mono">${esc(r.p.code)}</span>` : ''}<span class="lt-sub">${projectStageChip(r.p)} ${goalHtml(r.ts, true)}</span></span>
      <span class="lt-pf" title="Факт — доля принятых разделов, план — доля разделов, чей срок уже прошёл">${r.total ? `<span class="lt-bar"><i style="width:${r.fact}%"></i><b style="left:${r.plan}%"></b></span> <span class="num">${r.fact}%</span> <span class="num ${r.fact < r.plan - 5 ? 'neg' : 'hint'}">${r.fact - r.plan >= 0 ? '+' : ''}${r.fact - r.plan}</span>` : '<span class="hint">разделов нет</span>'}</span>
      <span class="lt-ms">${n ? `${esc(n.title || 'Веха')}<span class="hint num"> ${fmtDate(n.date)} · через ${days(r.now.daysToNext)}</span>` : '<span class="hint">вех нет</span>'}</span>
      <span class="lt-main">${top ? `<b class="${top[0] === 'bad' ? 'neg' : 'warnv'}">${esc(top[1])}</b><span class="hint">${esc(top[2])}</span>` : '<span class="hint">Идёт по плану.</span>'}</span>
      ${tt ? `<span class="lt-money num" title="Оплачено из бюджета">${money(tt.paid)}<span class="hint"> / ${money(tt.budget)}</span></span>` : ''}</div>`;
  }).join('');
  return `<section class="panel lights${f ? ' folded' : ''}" data-ov="projects"><div class="panel-h">${foldBtn('o:projects', f)}<h3>Проекты</h3><span class="meta">${rows.length}</span>
      <span class="lt-sum"><span class="lt-lamp tone-bad"></span>${cnt('bad')} <span class="lt-lamp tone-warn"></span>${cnt('warn')} <span class="lt-lamp tone-ok"></span>${cnt('ok')}</span>
      <span class="spacer"></span><span class="hint" title="Красный — сорвано не меньше трёх разделов и не меньше десятой части, этап отстаёт больше чем на 10 дней или факт отстаёт от плана больше чем на 10 пунктов. Жёлтый — есть что-то в «Что мешает проекту». Зелёный — ничего.">как считается свет?</span></div>
    ${f ? '' : body || '<p class="hint fd-none">Проектов пока нет.</p>'}</section>`;
}

/* ---------- sets of blocks and feed kinds; the text for a meeting ---------- */
const OV_SETS = [
  { id: 's-all', name: 'Всё', hidden: [], feedOff: [] },
  { id: 's-day', name: 'Каждый день', hidden: ['progress', 'analytics', 'projects'], feedOff: ['soon', 'blocked', 'absence', 'pay', 'noact', 'profile', 'doc', 'quiet'] },
  { id: 's-mon', name: 'Планёрка', hidden: ['analytics'], feedOff: ['cust', 'new', 'pay', 'noact', 'doc'] },
  { id: 's-month', name: 'Конец месяца', hidden: ['progress', 'analytics'], feedOff: ['overdue', 'milestones', 'review', 'cust', 'blocked', 'soon', 'absence', 'profile', 'new', 'quiet'], money: true },
  { id: 's-cust', name: 'Перед звонком заказчику', hidden: ['pulse', 'progress', 'analytics'], feedOff: ['overdue', 'milestones', 'review', 'blocked', 'soon', 'absence', 'pay', 'noact', 'profile', 'new', 'quiet'] },
];
const ovSets = () => [...OV_SETS.filter(s => !s.money || canMoney()), ...(ovPrefs.sets || [])];
const sameSet = (s, h, f) => [...s.hidden].sort().join() === [...h].filter(k => ovAllKeys().includes(k)).sort().join() && [...s.feedOff].sort().join() === [...f].sort().join();
function ovSetsHtml() {
  const cur = ovSets().find(s => sameSet(s, ovPrefs.hidden, ovPrefs.feedOff || []));
  return `<label class="ov-set hint">Набор: <select id="ov-set" aria-label="Набор блоков сводки">${ovSets().map(s => `<option value="${esc(s.id)}"${cur?.id === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}${cur ? '' : '<option value="" selected>свой</option>'}<option value="+">+ сохранить текущий…</option>${(ovPrefs.sets || []).length ? '<option value="-">− удалить свой набор…</option>' : ''}</select></label>`;
}
async function ovSetPick(v) {
  if (v === '+') {
    const name = await askText('Сохранить набор', 'Название', 'Например: Пятница');
    if (name) setOvPrefs({ sets: [...(ovPrefs.sets || []), { id: 's' + Date.now().toString(36), name: name.trim().slice(0, 40), hidden: [...ovPrefs.hidden], feedOff: [...(ovPrefs.feedOff || [])] }] });
    else renderNow();
    return;
  }
  if (v === '-') {
    const cur = (ovPrefs.sets || []).find(s => sameSet(s, ovPrefs.hidden, ovPrefs.feedOff || []));
    if (!cur) { toast('Сначала выберите свой набор — его и удалим.', true); renderNow(); return; }
    if (await confirmBox(`Удалить набор «${cur.name}»?`, 'Удалить')) setOvPrefs({ sets: ovPrefs.sets.filter(s => s.id !== cur.id) }); else renderNow();
    return;
  }
  const s = ovSets().find(x => x.id === v);
  if (s) { fdOnly = null; setOvPrefs({ hidden: [...s.hidden], feedOff: [...s.feedOff] }); }
}
// Plain text for a meeting or a message: the projects' lights and the feed by shelves, the first items named.
function planerkaText() {
  const all = tasksArr(), lines = [`Сводка на ${fmtDate(state.today)}`, ''];
  const pr = liveProjects().map(p => ({ p, ...projLight(p, all.filter(t => t.projectId === p.id)) })).sort((a, b) => ['bad', 'warn', 'ok'].indexOf(a.light) - ['bad', 'warn', 'ok'].indexOf(b.light));
  if (pr.length) {
    lines.push('ПРОЕКТЫ');
    for (const r of pr) lines.push(`• ${r.p.name} — ${LIGHT[r.light]}; принято ${r.fact} % (план ${r.plan} %)${r.probs[0] ? `; ${r.probs[0][1]}` : ''}${r.now.next ? `; ближайшее: ${r.now.next.title || 'веха'} ${fmtDate(r.now.next.date)}` : ''}`);
    lines.push('');
  }
  const items = fdItems(), name = x => (x.t ? `${marksText(x.t) || x.t.title} (${projectOf(x.t)?.name || ''})` : x.m ? `${x.m.customerName}: ${x.m.text.slice(0, 60)}` : `${x.text} (${x.p.name})`);
  for (const [s, title] of FD_SHELVES) {
    const l = items.filter(x => x.shelf === s);
    if (!l.length) continue;
    lines.push(title.toUpperCase());
    for (const k of Object.keys(FD_KINDS)) {
      const g = l.filter(x => x.kind === k);
      if (g.length) lines.push(`• ${FD_KINDS[k][0]}: ${g.length} — ${g.slice(0, 4).map(name).join('; ')}${g.length > 4 ? '…' : ''}`);
    }
    lines.push('');
  }
  return lines.join('\n').trim();
}
// «Настройки → Панели сводки»: which signals the feed shows.
function fdKindsRowsHtml() {
  const off = ovPrefs.feedOff || [];
  return `<h4 class="fd-set-h">Что показывать в ленте</h4>${FD_SHELVES.map(([s, title]) => `<div class="fd-set-g"><b class="hint">${title}</b>${Object.entries(FD_KINDS).filter(([k, v]) => v[1] === s && (canMoney() || !fdMoneyKind(k))).map(([k, v]) => `<label class="chk"><input type="checkbox" data-act="fd-kind" data-id="${k}"${off.includes(k) ? '' : ' checked'}> ${esc(v[0])}</label>`).join('')}</div>`).join('')}
    <p class="hint">«Ждём от заказчика» и «Документ заказчика» встают на «Решить сегодня», когда срок уже прошёл. «Тишина» — ${quietSelect()}</p>`;
}

document.addEventListener('change', e => {
  const el = e.target;
  if (el.id === 'fd-proj') { fdProj = el.value; renderNow(); return; }
  if (el.id === 'ov-set') { ovSetPick(el.value); return; }
  if (el.dataset?.act === 'fd-kind') { const off = new Set(ovPrefs.feedOff || []); if (el.checked) off.delete(el.dataset.id); else off.add(el.dataset.id); setOvPrefs({ feedOff: [...off] }); }
});
onAct({
  'fd-only': ({ el }) => { const v = el.dataset.v ? el.dataset.v.split(',') : null; fdOnly = v && fdOnly?.join() === v.join() ? null : v; renderNow(); },
  'fd-act-signed': ({ id }) => { const t = state.tasks.get(id); if (t) write(op.update('tasks', id, { actSigned: true }), `${marksText(t)}: акт подписан`); },
  'ov-copy-brief': async () => { if (await copyText(planerkaText())) toast('Сводка скопирована — вставьте в письмо или мессенджер'); else toast('Не удалось скопировать.', true); },
});
