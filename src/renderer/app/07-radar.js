/* ---------- 4.60: «Радар рисков» in «Мой день» (idea 15) ---------- */
// Every morning (each time the day is drawn) the projects the user leads get a risk score from signals of the base:
// the customer silent on a request, late cards, overloaded executors, moved deadlines, broken links, documents
// expiring, a stage finishing while readiness lags. The top projects are shown with their reasons and a next step.
// «Не важно» mutes the main reason of a project for two weeks (per person, in this browser).
const RADAR_MIN = 20, RADAR_MUTE_DAYS = 14;
let radarMute = loadLocal('radarMute', {});
// Projects the user answers for: a GIP — his own (a director — all), a chief — those with cards of his group.
function radarProjectsOf(me) {
  if (!me || isSpec()) return [];
  const live = liveProjects().filter(p => !p.archived && p.status !== 'done');
  if (A.isDirector?.(me)) return live;
  if (A.isGip(me)) return live.filter(p => !p.gipId || p.gipId === me.id);
  return live.filter(p => tasksArr().some(t => t.projectId === p.id && ACTIVE.has(t.status) && (hasOwner(t, me.id) || ownerOf(t)?.chiefId === me.id)));
}
// 4.74: the people's load this week, counted once for all projects (it was counted per project and per person —
// 60 projects × their people × every card on a big base).
function radarWeekLoad(all, today) {
  const weekEnd = addDays(today, 6), load = new Map(), add = id => load.set(id, (load.get(id) || 0) + 1);
  for (const t of all) {
    if (!ACTIVE.has(t.status) || t.kind === 'assign' || !((t.start || t.finish) <= weekEnd && (t.finish || t.start) >= today)) continue;
    if (t.execUserId) add(t.execUserId);
    else for (const id of new Set([t.ownerId, ...(t.coOwnerIds || [])].filter(Boolean))) add(id);
  }
  return load;
}
function radarSignals(p, ctx = null) {
  const today = state.today, cards = (ctx ? ctx.byP.get(p.id) || [] : tasksArr().filter(t => t.projectId === p.id)).filter(t => t.kind !== 'assign');
  const weekLoad = ctx ? ctx.load : radarWeekLoad(tasksArr(), today);
  const live = cards.filter(t => t.status !== 'done');
  const month = addDays(today, -30);
  const openReq = (p.requests || []).filter(r => !r.done && isDate(r.due) && r.due < today);
  const custWait = openReq.length ? Math.max(...openReq.map(r => dayNum(today) - dayNum(r.due))) : 0;
  const shifts = cards.reduce((n, t) => n + (t.history || []).filter(h => h.type === 'finish' && isDate(h.date) && h.date >= month).length, 0);
  const broken = L.schedule(cards, { mode: 'off', today }).broken.length;
  const overdue = live.filter(t => timing(t).overdue).length;
  // an executor with five and more cards running this week (the people load's «много»)
  const people = new Set(live.filter(t => ACTIVE.has(t.status)).map(t => t.execUserId || t.ownerId).filter(Boolean));
  const overload = [...people].filter(id => (weekLoad.get(id) || 0) >= 5).length;
  const ird = (p.docs || []).filter(d => isDate(d.until) && dayNum(d.until) - dayNum(today) <= 14).length;
  const ph = (p.phases || []).filter(x => isDate(x.finish) && x.finish >= today && !x.done).sort((a, b) => a.finish.localeCompare(b.finish))[0];
  const deadline = ph ? { days: dayNum(ph.finish) - dayNum(today), lag: Math.round(L.progress(cards, today, 'count').lag) } : null;
  return { custWait, shifts, broken, overdue, overload, ird, deadline };
}
// The next step by the main reason.
const RADAR_STEP = {
  customer: ['Что ждём от заказчика', 'radar-cust'],
  overdue: ['Гант проекта', 'project-gantt'],
  load: ['Загрузка людей', 'radar-load'],
  shifts: ['Гант проекта', 'project-gantt'],
  links: ['Связи проекта', 'radar-links'],
  ird: ['Сроки документов', 'radar-docs'],
  deadline: ['Страница проекта', 'project-page'],
};
function radarList() {
  const until = radarMute;
  const all = tasksArr(), byP = new Map();
  for (const t of all) { if (!byP.has(t.projectId)) byP.set(t.projectId, []); byP.get(t.projectId).push(t); }
  const ctx = { byP, load: radarWeekLoad(all, state.today) };
  return radarProjectsOf(state.me).map(p => {
    const muted = until[p.id] || {};
    const r = L.riskScore(radarSignals(p, ctx));
    const reasons = r.reasons.filter(x => !(muted[x.key] && muted[x.key] >= state.today));
    return { p, reasons, score: Math.min(100, reasons.reduce((a, x) => a + x.w, 0)) };
  }).filter(x => x.score >= RADAR_MIN).sort((a, b) => b.score - a.score);
}
function radarHtml() {
  const list = radarList();
  const body = list.slice(0, 4).map(({ p, reasons, score }) => {
    const [label, act] = RADAR_STEP[reasons[0].key] || ['Страница проекта', 'project-page'];
    const tone = score >= 60 ? 'bad' : 'warn';
    return `<div class="rd-row"><span class="rd-ring tone-${tone}" style="--v:${score}%" title="Риск ${score} из 100"><b>${score}</b></span>
      <div class="rd-main"><button class="linkbtn rd-name" type="button" data-act="project-page" data-id="${esc(p.id)}">${esc(p.name)}</button>
        <div class="rd-why">${reasons.map(x => `<span class="chip tone-${tone}" title="+${x.w}">${esc(x.text)}</span>`).join('')}</div>
        <div class="rd-acts"><button class="btn sm primary" type="button" data-act="${act}" data-id="${esc(p.id)}">${label}</button>
          <button class="btn ghostbtn sm" type="button" data-act="radar-mute" data-id="${esc(p.id)}" data-key="${esc(reasons[0].key)}" title="Не показывать «${esc(reasons[0].text)}» две недели">Не важно</button></div></div></div>`;
  }).join('');
  return `<section class="panel radar"><div class="panel-h"><h3>Радар рисков</h3><span class="meta">${list.length ? `${list.length} ${plural(list.length, 'проект', 'проекта', 'проектов')} под угрозой` : 'проекты в порядке'}</span></div>
    <div class="day-list">${body || '<p class="hint day-empty">Сигналов риска нет: заказчики отвечают, сроки держатся, связи не нарушены.</p>'}</div>
    <p class="hint rd-note">Оценка из сигналов базы: молчание заказчика, сорванные карточки, перегруз исполнителей, переносы за месяц, нарушенные связи, истекающие документы, близкая сдача при отставании.</p></section>`;
}

onAct({
  'radar-mute': ({ el, id }) => {
    const until = addDays(state.today, RADAR_MUTE_DAYS);
    radarMute = { ...radarMute, [id]: { ...(radarMute[id] || {}), [el.dataset.key]: until } };
    // forget what has expired
    for (const [pid, m] of Object.entries(radarMute)) { for (const [k, d] of Object.entries(m)) if (d < state.today) delete m[k]; if (!Object.keys(m).length) delete radarMute[pid]; }
    saveLocal('radarMute', radarMute);
    toast(`Этот сигнал не покажется до ${fmtDate(until)}.`);
    renderNow();
  },
  'radar-cust': ({ id }) => { custSec = 'req'; saveLocal('custSec', 'req'); openProject(id, 'cust'); },
  'radar-docs': ({ id }) => { custSec = 'docs'; saveLocal('custSec', 'docs'); openProject(id, 'cust'); },
  'radar-links': ({ id }) => openProjectLinks(id),
  'radar-load': () => { peopleMode = 'load'; saveLocal('peopleMode', 'load'); ACTIONS.get('tab')?.({ e: {}, el: { dataset: { id: 'people' } }, id: 'people' }); },
});
