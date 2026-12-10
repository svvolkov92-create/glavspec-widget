/* ---------- 4.58: «Календарь» — a month as a grid: hand-overs of sections, project milestones, absences ----------
   A card opens by a click and moves by dragging to another day (the reason of the shift is asked as usual). */
let calMonth = loadLocal('calMonth', '') || '';
const calMonthOf = iso => iso.slice(0, 7);
function viewCalendar() {
  const month = /^\d{4}-\d{2}$/.test(calMonth) ? calMonth : calMonthOf(state.today);
  const first = month + '-01', firstNum = dayNum(first);
  const wd = (new Date(first + 'T00:00:00').getDay() + 6) % 7; // Monday first
  const start = addDays(first, -wd);
  const gq = state.ganttFilter || { project: '', mark: '' };
  const [y, m] = month.split('-').map(Number);
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const last = days.at(-1);
  // What falls on each day.
  const by = new Map(days.map(d => [d, []]));
  const add = (d, x) => { if (by.has(d)) by.get(d).push(x); };
  for (const t of tasksArr()) {
    if (!isDate(t.finish) || t.finish < start || t.finish > last) continue;
    if (gq.project && t.projectId !== gq.project) continue;
    if (gq.mark && !sectionsOf(t).includes(gq.mark)) continue;
    if (t.kind === 'assign' && !state.showAssign.gantt) continue;
    const tm = timing(t);
    add(t.finish, { kind: 'task', t, tone: t.status === 'done' ? 'done' : tm.overdue ? 'bad' : t.status === 'review' ? 'review' : 'work' });
  }
  for (const p of liveProjects()) {
    if (gq.project && p.id !== gq.project) continue;
    for (const ms of p.milestones || []) if (isDate(ms.date)) add(ms.date, { kind: 'ms', p, ms });
  }
  for (const u of liveUsers()) for (const a of A.absencesOf(u)) {
    if (a.to < start || a.from > last) continue;
    for (let d = a.from < start ? start : a.from; d <= a.to && d <= last; d = addDays(d, 1)) add(d, { kind: 'away', u, a });
  }
  const chip = x => x.kind === 'task'
    ? `<button class="cal-it t-${x.tone}" type="button" data-act="open-task" data-id="${esc(x.t.id)}"${canEditFields() && x.t.status !== 'done' ? ` draggable="true" data-cal-id="${esc(x.t.id)}"` : ''} title="${esc(`${marksText(x.t)} · ${projectOf(x.t)?.name || ''} · ${ownerOf(x.t)?.name || ''}`)}">${stIcon(x.tone === 'bad' ? 'late' : x.t.status)}${esc(marksText(x.t))}<span class="cal-p">${esc(projectOf(x.t)?.code || projectOf(x.t)?.name || '')}</span></button>`
    : x.kind === 'ms' ? `<button class="cal-it t-ms${x.ms.done ? ' done' : ''}" type="button" data-act="project-page" data-id="${esc(x.p.id)}" title="${esc(`Веха проекта «${x.p.name}»`)}">◆ ${esc(x.ms.title)}</button>`
    : '';
  const cells = days.map(d => {
    const items = by.get(d), away = items.filter(x => x.kind === 'away'), rest = items.filter(x => x.kind !== 'away');
    const info = L.Cal.dayInfo(d), other = calMonthOf(d) !== month;
    const shown = rest.slice(0, 5);
    return `<div class="cal-d${other ? ' other' : ''}${info.off ? ' off' : ''}${d === state.today ? ' today' : ''}" data-cal-day="${d}">
      <div class="cal-n"><b>${Number(d.slice(8))}</b>${info.holiday ? `<span class="cal-hol" title="${esc(info.holiday)}">${esc(info.holiday)}</span>` : ''}${away.length ? `<span class="cal-away" title="${esc(away.map(x => `${x.u.name}: ${A.ABSENCE_KINDS[x.a.kind] || 'отсутствует'}`).join('\n'))}">отп. ${away.length}</span>` : ''}</div>
      ${shown.map(chip).join('')}${rest.length > shown.length ? `<span class="hint cal-more">и ещё ${rest.length - shown.length}</span>` : ''}</div>`;
  }).join('');
  const prev = `${m === 1 ? y - 1 : y}-${String(m === 1 ? 12 : m - 1).padStart(2, '0')}`, next = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}`;
  return `<section class="panel">
    <div class="panel-h"><h3>Диаграмма Ганта</h3>${ganttModeSeg()}<span class="meta">${MONTHS_FULL[m - 1]} ${y}</span></div>
    <div class="gantt-bar one-row">
      <select id="gq-project" aria-label="Проект" class="sm-sel"><option value="">Все проекты</option>${liveProjects().map(p => `<option value="${esc(p.id)}"${gq.project === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
      <div class="seg"><button class="btn sm" type="button" data-act="cal-go" data-v="${prev}" title="Предыдущий месяц">←</button><button class="btn sm" type="button" data-act="cal-go" data-v="">Сегодня</button><button class="btn sm" type="button" data-act="cal-go" data-v="${next}" title="Следующий месяц">→</button></div>
      <span class="spacer"></span>${assignChk('gantt')}
      <span class="help-dot" tabindex="0" title="Щелчок по сдаче — открыть карточку. Перетащите её на другой день — перенос срока (спросим причину). ◆ — веха проекта, «отп.» — сколько человек отсутствует.">?</span></div>
    <div class="cal"><div class="cal-wd">${['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'].map(x => `<span>${x}</span>`).join('')}</div><div class="cal-grid">${cells}</div></div>
    <div class="tl-legend hint"><span class="cal-key t-work"></span>сдача раздела <span class="cal-key t-review"></span>на проверке <span class="cal-key t-bad"></span>сорвано <span class="cal-key t-done"></span>принято <span class="cal-key t-ms"></span>веха проекта</div>
  </section>`;
}
onAct({ 'cal-go': ({ el }) => { calMonth = el.dataset.v || ''; saveLocal('calMonth', calMonth); renderNow(); } });
document.addEventListener('dragstart', e => { const it = e.target.closest?.('[data-cal-id]'); if (it) { e.dataTransfer.setData('text/x-cal', it.dataset.calId); e.dataTransfer.effectAllowed = 'move'; } });
document.addEventListener('dragover', e => { const d = e.target.closest?.('[data-cal-day]'); if (d && [...e.dataTransfer.types].includes('text/x-cal')) { e.preventDefault(); $$('.cal-d.drop').forEach(x => x !== d && x.classList.remove('drop')); d.classList.add('drop'); } });
document.addEventListener('drop', e => {
  const d = e.target.closest?.('[data-cal-day]'), id = e.dataTransfer?.getData('text/x-cal');
  $$('.cal-d.drop').forEach(x => x.classList.remove('drop'));
  if (!d || !id) return;
  e.preventDefault();
  const t = state.tasks.get(id);
  if (t && t.finish !== d.dataset.calDay) commitDates(id, { finish: d.dataset.calDay });
});
