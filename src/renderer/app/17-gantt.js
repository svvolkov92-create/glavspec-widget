/* ---------- Gantt chart: drag to pan, Ctrl+wheel or buttons to zoom ---------- */
const GANTT_MIN_DAYS = 7, GANTT_MAX_DAYS = 730;
const GANTT_PRESETS = [[14, '2 нед'], [31, 'Месяц'], [63, '2 мес'], [92, 'Квартал'], [183, 'Полгода'], [365, 'Год']];
const MONTHS = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const isoOf = n => new Date(n * 864e5).toISOString().slice(0, 10); // n = dayNum (UTC days)

// Tick marks adapt to the zoom: days → weeks → months → quarters.
function ganttTicks(from, span) {
  const start = dayNum(from), end = start + span, out = [];
  if (span <= 31) {
    for (let n = start; n <= end; n++) {
      const iso = isoOf(n), [, m, d] = iso.split('-');
      out.push({ iso, label: d === '01' || n === start ? `${+d} ${MONTHS[+m - 1]}` : String(+d), major: d === '01' });
    }
  } else if (span <= 120) {
    for (let n = start; n <= end; n++) {
      const iso = isoOf(n);
      if (new Date(n * 864e5).getUTCDay() === 1) out.push({ iso, label: fmtDate(iso).slice(0, 5), major: false });
    }
  } else {
    const step = span <= 400 ? 1 : 3;
    let [y, m] = from.split('-').map(Number);
    for (;;) {
      const iso = `${y}-${String(m).padStart(2, '0')}-01`;
      if (dayNum(iso) > end) break;
      if (dayNum(iso) >= start) out.push({ iso, label: m === 1 ? `${MONTHS[0]} ${y}` : MONTHS[m - 1], major: m === 1 });
      m += step; if (m > 12) { m -= 12; y++; }
    }
  }
  return out;
}

// 4.58: the upper level of the scale — months (years when the chart spans more than a year and a half).
function ganttMonths(from, span, pos) {
  const out = [], end = addDays(from, span);
  let [y, m] = from.split('-').map(Number);
  for (let i = 0; i < 60; i++) {
    const a = `${y}-${String(m).padStart(2, '0')}-01`;
    if (a > end) break;
    let ny = y, nm = m + 1; if (nm > 12) { nm = 1; ny++; }
    const b = `${ny}-${String(nm).padStart(2, '0')}-01`;
    const l = Math.max(0, pos(a)), r = Math.min(100, pos(b));
    if (r > l) out.push(`<span class="tl-month" style="left:${l}%;width:${r - l}%">${r - l > 6 ? `${MONTHS_FULL[m - 1]} ${y}` : r - l > 2.5 ? MONTHS[m - 1] : ''}</span>`);
    y = ny; m = nm;
  }
  return span > 540 ? '' : out.join('');
}
const MONTHS_FULL = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
// 4.58: rare switches of the Gantt live in three menus; the open one stays open through re-renders.
const gMenuOpen = new Set();
const gMenu = (key, label, html, on = false) => (html ? `<details class="g-menu" data-gm="${key}"${gMenuOpen.has(key) ? ' open' : ''}><summary class="btn sm${on ? ' on' : ''}">${label} ▾</summary><div class="g-pop">${html}</div></details>` : '');
// The bar over the chart scrolls sideways and would clip a list dropping out of it: the open list is put over
// the window (position: fixed) under its button, inside the window's edges.
function placeGMenus() {
  for (const d of $$('details.g-menu[open]')) {
    const pop = d.querySelector('.g-pop'), r = d.querySelector('summary')?.getBoundingClientRect();
    if (!pop || !r) continue;
    pop.style.position = 'fixed';
    pop.style.top = `${Math.round(r.bottom + 4)}px`;
    pop.style.right = 'auto';
    pop.style.left = `${Math.round(Math.max(8, Math.min(r.right - pop.offsetWidth, innerWidth - pop.offsetWidth - 8)))}px`;
  }
}
document.addEventListener('toggle', e => {
  const d = e.target;
  if (!d.matches?.('details.g-menu')) return;
  if (d.open) { gMenuOpen.clear(); gMenuOpen.add(d.dataset.gm); $$('details.g-menu[open]').forEach(x => { if (x !== d) x.open = false; }); placeGMenus(); } else gMenuOpen.delete(d.dataset.gm);
}, true);
window.addEventListener('resize', placeGMenus);
document.addEventListener('scroll', placeGMenus, true);
document.addEventListener('pointerdown', e => { if (!e.target.closest?.('details.g-menu')) { gMenuOpen.clear(); $$('details.g-menu[open]').forEach(x => { x.open = false; }); } }, true);
const ganttModeSeg = () => { const m = ['vac', 'cal'].includes(state.gantt.mode) ? state.gantt.mode : 'work'; return `<span class="seg g-mode"><button class="btn sm ${m === 'work' ? 'on' : ''}" type="button" data-act="g-mode" data-v="work">Работы</button><button class="btn sm ${m === 'cal' ? 'on' : ''}" type="button" data-act="g-mode" data-v="cal" title="Месяц сеткой: сдачи разделов, вехи проектов, отпуска (4.58)">Календарь</button><button class="btn sm ${m === 'vac' ? 'on' : ''}" type="button" data-act="g-mode" data-v="vac">График отпусков</button></span>`; };
// 4.1: a card without an executor — a red person with a question mark (Gantt bars and the legend).
const NOEXEC_ICON = '<svg class="noexec-ic" viewBox="0 0 16 16" aria-label="нет исполнителя" role="img"><circle cx="6" cy="4.6" r="2.6" fill="currentColor"/><path d="M1.2 14.5c.3-3.3 2.2-5.2 4.8-5.2s4.5 1.9 4.8 5.2z" fill="currentColor"/><text x="12.6" y="8.6" font-size="8.5" font-weight="800" text-anchor="middle" fill="currentColor" font-family="Arial,sans-serif">?</text></svg>';
// «Межраздельные задания» — shown or hidden in one view; remembered per view.
// 4.63: on the Gantt assignments are not bars of their own — the switch shows them as marks on the issuing section's bar.
const assignChk = view => `<label class="chk sm-chk" title="${view === 'gantt' ? 'Задания смежникам — ромбики на полосе раздела, который их выдаёт, в день срока' : 'Задания смежным разделам (кто кому что выдаёт)'}"><input type="checkbox" data-act="show-assign" data-v="${view}"${state.showAssign[view] ? ' checked' : ''}> ${view === 'gantt' ? 'Задания на полосах' : 'Межраздельные задания'}</label>`;
/* ---------- 4.1.1: critical path (58) and the effect of a move (57) ---------- */
let cpCache = null;
function cpOf(pid) {
  if (!cpCache || cpCache.tasks !== state.tasks) cpCache = { tasks: state.tasks, m: new Map() };
  if (!cpCache.m.has(pid)) cpCache.m.set(pid, L.criticalPath(tasksArr().filter(t => t.projectId === pid)));
  return cpCache.m.get(pid);
}
// The contract date the project must meet: the end of «Стадия Р», else of «Стадия П».
const projDeadline = p => { const ph = k => (p?.phases || []).find(x => x.key === k); return (isDate(ph('r')?.finish) && ph('r').finish) || (isDate(ph('p')?.finish) && ph('p').finish) || ''; };
function cpSummary(p, end = cpOf(p.id).end) {
  if (!end) return '';
  const dl = projDeadline(p), diff = dl ? dayNum(dl) - dayNum(end) : null;
  return `<span class="cp-sum ${diff !== null && diff < 0 ? 'bad' : ''}">${term('calcEnd', 'сдача')} ${fmtDate(end)}${dl ? ` · договор ${fmtDate(dl)} · ${diff >= 0 ? term('slack', `запас ${diff} дн.`) : `опоздание ${-diff} дн.`}` : ''}</span>`;
}
/* ---------- 4.46: the baseline — a saved snapshot of the project's schedule to measure the shifts against ---------- */
const baselinesOf = p => (Array.isArray(p?.baselines) ? p.baselines : []);
// The baseline the project is compared with: the one picked in the Gantt, else the first one fixed (the contract plan).
function baselineOf(p) {
  const list = baselinesOf(p);
  return list.find(b => b.id === state.baseSel?.[p.id]) || list[0] || null;
}
let blCache = null;
function blCmp(pid) {
  const p = state.projects.get(pid), b = p && baselineOf(p);
  if (!b) return null;
  if (!blCache || blCache.tasks !== state.tasks || blCache.projects !== state.projects) blCache = { tasks: state.tasks, projects: state.projects, m: new Map() };
  const key = pid + '|' + b.id;
  if (!blCache.m.has(key)) blCache.m.set(key, { b, ...L.baselineCompare(b, tasksArr().filter(t => t.projectId === pid)) });
  return blCache.m.get(key);
}
const canFixBaseline = p => !!p && A.projectRole(state.me, p) === 'own';
const shiftText = d => (d > 0 ? `+${d} дн.` : d < 0 ? `${d} дн.` : 'в срок');
// The controls in the Gantt bar: show / hide; with one project picked — which baseline, fix a new one, remove.
function baselineCtl(p) {
  const on = !!state.gantt.base;
  const toggle = `<button class="btn sm ${on ? 'on' : ''}" type="button" data-act="bl-toggle" aria-pressed="${on}" title="${p ? 'Показать под полосами базовый план и сдвиг финиша' : 'Базовый план проектов под полосами. Чтобы зафиксировать или выбрать другой — выберите проект'}${termsOn ? '\n\n' + TERMS.base : ''}">Базовый план</button>`;
  if (!p) return toggle;
  const list = baselinesOf(p), cur = baselineOf(p), may = canFixBaseline(p);
  const pick = list.length > 1 ? `<select id="bl-pick" class="sm-sel" aria-label="С каким базовым планом сравнивать" data-pid="${esc(p.id)}">${list.map(b => `<option value="${esc(b.id)}"${b.id === cur?.id ? ' selected' : ''}>${esc(b.name)} · ${fmtDate(String(b.at).slice(0, 10))}</option>`).join('')}</select>`
    : cur ? `<span class="hint bl-one" title="Зафиксирован ${fmtDate(String(cur.at).slice(0, 10))}">${esc(cur.name)}</span>` : '';
  return `<span class="bl-ctl">${toggle}${pick}${may ? `<button class="btn sm" type="button" data-act="bl-fix" data-id="${esc(p.id)}" title="Сохранить сроки всех карточек проекта как базовый план">${list.length ? 'Зафиксировать новый…' : 'Зафиксировать…'}</button>` : ''}${may && cur ? `<button class="btn ghostbtn sm" type="button" data-act="bl-del" data-id="${esc(p.id)}" title="Удалить базовый план «${esc(cur.name)}»" aria-label="Удалить базовый план">✕</button>` : ''}</span>`;
}
// Over the chart, with one project picked: the hand-over then and now, the counts, the main reason of the shifts.
function baselineSummary(p) {
  if (!state.gantt.base || !p) return '';
  const c = blCmp(p.id);
  if (!c) return canFixBaseline(p) ? `<div class="bl-sum"><div class="bl-plate hint">Базового плана у проекта нет. «Зафиксировать…» — сохранить сегодняшние сроки (обычно договорной график) и дальше видеть, на сколько сдвинулся каждый раздел.</div></div>` : '';
  const late = c.endShift > 0;
  const reason = c.top ? `${esc(SHIFT_REASONS[c.top.reason] || 'причина не указана')} · ${shiftText(c.top.days)}` : 'переносов после фиксации не было';
  return `<div class="bl-sum">
    <div class="bl-plate"><span class="k">Окончание работ</span><b>${c.end0 ? fmtDate(c.end0) : '—'} → ${c.end1 ? fmtDate(c.end1) : '—'}${c.endShift ? ` <span class="${late ? 'neg' : 'pos'}">${shiftText(c.endShift)}</span>` : ''}</b></div>
    <div class="bl-plate"><span class="k">Против «${esc(c.b.name)}» от ${fmtDate(String(c.b.at).slice(0, 10))}</span><b>${c.later} позже · ${c.earlier} раньше · ${c.onTime} в срок${c.added ? ` · новых ${c.added}` : ''}</b></div>
    <div class="bl-plate main"><span class="k">Главная причина сдвига (журнал переносов)</span><b>${reason}</b></div>
  </div>`;
}
// A click on «+N дн.»: the base and current dates of the card, its moves since the baseline, open / back to the base.
function baselinePopClose() { document.querySelector('.bl-pop')?.remove(); }
function baselinePop(btn) {
  baselinePopClose();
  const t = state.tasks.get(btn.dataset.id), c = t && blCmp(t.projectId), r = c?.rows.get(t.id);
  if (!r) return;
  const moves = L.movesSince(t, c.b.at);
  const box = document.createElement('div');
  box.className = 'bl-pop';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Сдвиг относительно базового плана');
  box.innerHTML = `<div class="bl-pop-h"><b>${esc(marksText(t))} — ${shiftText(r.shift)}</b><button class="btn ghostbtn sm" type="button" data-act="bl-pop-close" aria-label="Закрыть">✕</button></div>
    <div class="bl-pop-g"><span class="k">Базовый</span><span>${fmtDate(r.s)} – ${fmtDate(r.f)}</span><span class="k">Сейчас</span><span>${fmtDate(t.start)} – ${fmtDate(t.finish)}</span></div>
    <div class="k">Переносы после фиксации</div>
    ${moves.length ? moves.map(h => { const d = dayNum(h.to) - dayNum(h.from); return `<div class="bl-mv">${fmtDate(h.date || String(h.ts).slice(0, 10)).slice(0, 5)} · ${esc(SHIFT_REASONS[h.reason] || 'причина не указана')}${h.note ? ` · ${esc(h.note)}` : ''} <b class="${d > 0 ? 'neg' : 'pos'}">${d > 0 ? '+' : ''}${d}</b></div>`; }).join('') : '<div class="hint">Не было — сроки изменены без переноса финиша или до фиксации.</div>'}
    <div class="bl-pop-f"><button class="btn primary sm" type="button" data-act="open-task" data-id="${esc(t.id)}">Открыть карточку</button>${canEditFields() && r.shift !== 0 ? `<button class="btn sm" type="button" data-act="bl-revert" data-id="${esc(t.id)}">Вернуть к базовому…</button>` : ''}</div>`;
  document.body.append(box);
  const br = btn.getBoundingClientRect();
  box.style.left = `${Math.max(8, Math.min(br.left, innerWidth - box.offsetWidth - 8))}px`;
  box.style.top = `${br.bottom + 6 + box.offsetHeight > innerHeight ? Math.max(8, br.top - box.offsetHeight - 6) : br.bottom + 6}px`;
  box.querySelector('button')?.focus();
  box.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); baselinePopClose(); btn.focus(); } });
  box.addEventListener('click', e => { if (e.target.closest('[data-act="open-task"], [data-act="bl-revert"]')) setTimeout(baselinePopClose, 0); });
  const away = e => { if (!box.isConnected) return document.removeEventListener('pointerdown', away, true); if (!box.contains(e.target) && e.target !== btn) { baselinePopClose(); document.removeEventListener('pointerdown', away, true); } };
  document.addEventListener('pointerdown', away, true);
}
function fixBaseline(p) {
  const list = baselinesOf(p);
  if (list.length >= L.BASELINE_MAX) return toast(`У проекта уже ${L.BASELINE_MAX} базовых планов — удалите ненужный (✕ рядом с выбором).`, true);
  const items = L.baselineItems(tasksArr().filter(t => t.projectId === p.id));
  const n = Object.keys(items).length;
  if (!n) return toast('У карточек проекта нет сроков (старт и финиш) — фиксировать нечего.', true);
  const { root, q, close } = openModal(`<form class="modal" role="dialog" aria-modal="true" aria-labelledby="bl-t" novalidate><h2 id="bl-t">Зафиксировать базовый план</h2>
    <p>${esc(p.name)} · сроки ${n} ${plural(n, 'карточки', 'карточек', 'карточек')} на сегодня.</p>
    <div class="f"><label class="req" for="bl-name">Название</label><input id="bl-name" maxlength="120" value="${esc(list.length ? `План от ${fmtDate(state.today)}` : 'Договорной график')}"></div>
    <p class="hint">Дальше в Ганте под каждой полосой — базовые сроки и на сколько сдвинулся финиш. Карточки, созданные позже, будут «новыми».</p>
    <div class="err" id="bl-err" hidden></div>
    <div class="modal-f"><button class="btn primary" type="submit">Зафиксировать</button><button class="btn" type="button" data-m="cancel">Отмена</button></div></form>`);
  q('#bl-name').select();
  q('form').addEventListener('submit', async e => {
    e.preventDefault();
    e.stopPropagation();
    const name = q('#bl-name').value.trim();
    if (!name) return modalErr(root, '#bl-err', 'Назовите базовый план.', '#bl-name');
    const b = { id: 'bl' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, at: new Date().toISOString(), by: state.me?.id || '', items };
    close();
    if (await write(op.update('projects', p.id, { baselines: [...list, b] }), `${p.name}: базовый план «${name}» зафиксирован`)) {
      state.baseSel = { ...state.baseSel, [p.id]: b.id };
      saveLocal('ganttBaseSel', state.baseSel);
      if (!state.gantt.base) { state.gantt.base = true; saveLocal('ganttBase', true); }
      renderNow();
    }
  });
}

function viewGantt() {
  if (isEmpty()) return emptyState();
  if (state.gantt.mode === 'vac') return viewVacations();
  if (state.gantt.mode === 'cal') return viewCalendar();
  const g = state.gantt;
  const from = g.from, span = g.days, to = addDays(from, span);
  const pos = d => ((dayNum(d) - dayNum(from)) / span) * 100;
  const clamp = v => Math.min(100, Math.max(0, v));
  const inRange = d => d >= from && d <= to;
  const dayW = 100 / span;
  const gq = state.ganttFilter || (state.ganttFilter = { project: '', mark: '' });
  const active = tasksArr().filter(t => t.status !== 'done' && t.kind !== 'assign' && (!gq.project || t.projectId === gq.project) && (!gq.mark || sectionsOf(t).includes(gq.mark)));
  const asgBy = new Map(); // issuing section → its assignments (the marks on its bar)
  if (state.showAssign.gantt) for (const a of tasksArr()) if (a.kind === 'assign' && a.parentId && !a.deletedAt) { if (!asgBy.has(a.parentId)) asgBy.set(a.parentId, []); asgBy.get(a.parentId).push(a); }
  const byProject = g.group === 'project', byOwner = g.group === 'owner' && !isSpec();
  const crit = !!g.crit;
  const linkOn = canEditFields(); // 4.58: a link «waits for data» is drawn from a bar's end to another bar
  // 4.46: with the baseline shown each lane is taller — the base dates run as a thin strip under the bar.
  const showBase = !!g.base, LH = showBase ? 34 : 26;
  // 4.55: the width of the chart in pixels (from the last drawing) — a label that does not fit goes beside its bar.
  const trackPx = trackRect()?.width || Math.max(400, innerWidth - (g.nameW || 220) - 80);
  // 4.21: the cards are put into rows in one pass (a filter per row was slow with hundreds of rows and thousands of cards).
  const by = keysOf => { const m = new Map(); for (const t of active) for (const k of keysOf(t)) { if (!m.has(k)) m.set(k, []); m.get(k).push(t); } return m; };
  const rowsOf = (m, k) => m.get(k) || [];
  const groups = byProject
    ? (m => liveProjects().map(p => ({ key: 'p' + p.id, name: p.name, sub: p.code, tasks: rowsOf(m, p.id) })))(by(t => [t.projectId]))
    : byOwner ? (m => liveUsers().sort(byName).map(u => ({ key: 'u' + u.id, name: u.name, user: u, sub: A.roleLabel(u), tasks: rowsOf(m, u.id) })))(by(t => A.ownersOf(t)))
    : (m => [...execStaff().map(u => ({ key: 'x' + u.id, name: u.name, sub: 'штатный', tasks: rowsOf(m, 'u:' + u.id) })), ...contractorsArr().map(c => ({ key: 'c' + c.id, name: c.name, tasks: rowsOf(m, 'c:' + c.id) }))])(by(t => {
      const u = executorOf(t)?.u;
      return [...(t.contractorId ? ['c:' + t.contractorId] : []), ...(u ? ['u:' + u.id] : [])];
    }));
  // With a filter on, rows without matching cards only add noise.
  if (gq.project || gq.mark) for (let i = groups.length - 1; i >= 0; i--) if (!groups[i].tasks.length) groups.splice(i, 1);
  if (byOwner) {
    const none = active.filter(t => !ownerOf(t));
    if (none.length) groups.push({ key: 'u-none', name: 'Без ответственного', tasks: none, unassigned: true });
  } else if (byProject) {
    const orphans = active.filter(t => !state.projects.has(t.projectId));
    if (orphans.length) groups.push({ key: 'p-none', name: 'Без проекта', tasks: orphans });
  } else {
    const none = active.filter(t => !executorOf(t));
    if (none.length) groups.push({ key: 'c-none', name: 'Не назначен', tasks: none, unassigned: true });
  }

  const ticks = ganttTicks(from, span);
  // Non-working days from the production calendar (weekends, holidays, transfers); working Saturdays stay clear.
  const offDays = span <= 120 ? Array.from({ length: span + 1 }, (_, i) => addDays(from, i)).map(d => ({ d, info: L.Cal.dayInfo(d) })).filter(x => x.info.off) : [];
  const shade = offDays.map(({ d, info }) => `<span class="tl-we ${info.holiday || info.transfer ? 'hol' : ''}" style="left:${pos(d)}%;width:${dayW}%"${info.holiday || info.transfer ? ` title="${esc(info.holiday || L.Cal.transferLabel)} · ${fmtDate(d)}"` : ''}></span>`).join('');
  const today = inRange(state.today) ? `<span class="tl-now" style="left:${pos(state.today) + dayW / 2}%"></span>` : '';
  const grid = ticks.map(t => `<span class="tq-grid ${t.major ? 'major' : ''}" style="left:${pos(t.iso)}%"></span>`).join('');
  const years = [...new Set([from.slice(0, 4), to.slice(0, 4)])].map(Number);
  const unofficial = years.filter(y => !L.Cal.isOfficialYear(y));

  const head = `<div class="tl-row tl-head"><div class="tl-name">${byProject ? 'Проект' : byOwner ? 'Ответственный' : 'Исполнитель'}<span class="tl-resize" data-gantt-resize title="Потяните, чтобы изменить ширину"></span></div>
    <div class="tl-track" data-gantt-track>${ganttMonths(from, span, pos)}${ticks.map(t => `<span class="tl-tick ${t.major ? 'major' : ''}" style="left:${pos(t.iso)}%">${esc(t.label)}</span>`).join('')}
    ${inRange(state.today) ? `<span class="tl-today" style="left:${pos(state.today) + dayW / 2}%"><b>сегодня · ${fmtDate(state.today).slice(0, 5)}</b></span>` : ''}</div></div>`;

  const rows = groups.map(grp => {
    const gkey = 'g:' + grp.key;
    if (isFolded(gkey)) {
      const late = grp.tasks.filter(t => timing(t).overdue).length;
      return `<div class="tl-row tl-folded ${grp.unassigned ? 'tl-unassigned' : ''}"><div class="tl-name">${foldBtn(gkey, true)}<b title="${esc(grp.name)}">${esc(grp.name)}</b><span class="hint">в работе ${grp.tasks.length}${late ? ` · <span class="neg">сорвано ${late}</span>` : ''}</span></div><div class="tl-track" data-gantt-track style="height:22px">${shade}${grid}${today}</div></div>`;
    }
    let before = 0, after = 0;
    const items = [];
    for (const t of asgCompact(grp.tasks)) { // 4.36: a group of assignments is one bar
      const tm = timing(t);
      const s = isDate(t.start) ? t.start : state.today;
      const e = tm.overdue ? state.today : isDate(t.finish) ? t.finish : addDays(s, 30);
      if (s > to) { after++; continue; }
      if (e < from) { before++; continue; }
      items.push({ t, s, e, tm });
    }
    items.sort((a, b) => a.s.localeCompare(b.s));
    const lanes = [];
    for (const it of items) {
      let lane = lanes.findIndex(end => end < it.s);
      if (lane < 0) { lane = lanes.length; lanes.push(''); }
      lanes[lane] = it.e;
      it.lane = lane;
    }
    const bars = items.map(({ t, s, e, tm, lane }) => {
      const tone = tm.overdue ? 'bad' : (STATUSES[t.status] || STATUSES.not_started).tone;
      const planEnd = tm.overdue && isDate(t.finish) ? t.finish : e;
      const left = clamp(pos(s)), right = clamp(pos(planEnd) + dayW); // the finish day itself is included
      const who = byProject ? executorOf(t)?.name || 'нет исполнителя' : projectOf(t)?.name || '';
      const label = `${marksText(t)} · ${who}`;
      const ext = tm.overdue && isDate(t.finish)
        ? (() => { const l = clamp(pos(t.finish) + dayW), r = clamp(pos(state.today) + dayW); return r > l ? `<span class="tl-late" style="left:${l}%;width:${r - l}%;top:${lane * LH + 6}px" title="Просрочка ${tm.late} дн."></span>` : ''; })() : '';
      const ms = L.milestonesOf(t, state.today).list.filter(m => isDate(m.date) && inRange(m.date))
        .map(m => `<span class="tq-ms ${m.done ? 'done' : m.date < state.today ? 'bad' : ''}" style="left:${pos(m.date) + dayW / 2}%;top:${lane * LH + 8}px" title="КТ «${esc(m.title)}» ${fmtDate(m.date)}${m.done ? ' — выполнена' : ''}"></span>`).join('');
      const blocked = L.dependencyIssues(t, state.tasks, state.today).length > 0;
      const noexec = !executorOf(t), wait = irdWaitOf(t);
      const awayHit = absHits(t).some(h => h.onFinish);
      const cp = crit ? cpOf(t.projectId) : null, isCrit = cp?.critical.has(t.id), fl = cp?.float.get(t.id);
      // 4.55: readiness fills the bar; a label longer than the bar is written beside it, whole.
      const rd = L.readiness(t), fillTo = clamp(pos(s) + (rd / 100) * (pos(planEnd) + dayW - pos(s)));
      const fillW = right > left ? Math.max(0, Math.min(100, ((fillTo - left) / (right - left)) * 100)) : 0;
      const short = ((right - left) / 100) * trackPx < label.length * 6.6 + 18;
      // A short bar: the name, readiness and float go next to it.
      const outText = `${esc(label)} · ${rd}%${crit && !isCrit && fl > 0 ? ` · ${term('slack', `запас ${fl} дн.`)}` : ''}`;
      const outside = short && right > left ? (right > 82 ? `<span class="tl-out to-l" data-out="${t.id}" style="right:calc(${100 - left}% + 4px);top:${lane * LH + 3}px">${outText}</span>` : `<span class="tl-out" data-out="${t.id}" style="left:calc(${right}% + 4px);top:${lane * LH + 3}px">${outText}</span>`) : '';
      const bar = right > left ? `<button class="tl-bar tone-${tone} ${isCrit ? 'crit' : ''} ${pos(s) < 0 ? 'cut-l' : ''} ${pos(planEnd) + dayW > 100 ? 'cut-r' : ''} ${blocked ? 'blocked' : ''} ${noexec ? 'noexec' : ''} ${wait.length ? 'waitid' : ''} ${awayHit ? 'away' : ''}" type="button"
        data-act="open-task" data-id="${esc(t.id)}"${t.group ? '' : ` data-bar="${esc(t.id)}"`}
        style="left:${left}%;width:${Math.max(0.5, right - left)}%;top:${lane * LH + 3}px"
        title="${esc(label)}\n${fmtDate(t.start)} → ${fmtDate(t.finish)} · ${esc(tm.text)}${wait.length ? '\nЖдёт исходные данные: ' + esc(irdWaitText(wait)) : ''}${awayHit ? '\nФиниш приходится на отсутствие: ' + esc(absHits(t).filter(h => h.onFinish).map(A.absenceText).join('; ')) : ''}\nТяните — сдвинуть работу, края — изменить старт или финиш\nГотовность ${rd}%">${fillW ? `<i class="tl-fill" style="width:${fillW.toFixed(1)}%"></i>` : ''}${isCrit ? '<span class="tl-cp" title="Критический путь: задержка сдвинет сдачу проекта">КП</span>' : ''}${noexec ? NOEXEC_ICON : ''}${short ? '' : esc(label)}${crit && !isCrit && fl > 0 && !short ? `<span class="tl-float">${term('slack', `запас ${fl} дн.`)}</span>` : ''}</button>${outside}${linkOn && !t.group && right < 100 ? `<span class="tl-link-h" data-link="${esc(t.id)}" style="left:calc(${right}% - 4px);top:${lane * LH + 9}px" title="Протяните к другой работе — она будет ждать данные от этой"></span>` : ''}` : '';
      // 4.46: the base dates under the bar and how far the finish moved («+N дн.» opens the details).
      const bc = showBase && !t.group ? blCmp(t.projectId) : null, br = bc?.rows.get(t.id);
      let base = '';
      if (br) {
        const bl = clamp(pos(br.s)), brr = clamp(pos(br.f) + dayW);
        if (brr > bl) base += `<span class="tl-base" style="left:${bl}%;width:${Math.max(0.5, brr - bl)}%;top:${lane * LH + 25}px" title="Базовый план «${esc(bc.b.name)}»: ${fmtDate(br.s)} → ${fmtDate(br.f)}"></span>`;
        const edge = Math.max(pos(planEnd), pos(br.f)) + dayW;
        if (br.shift && edge > 0 && edge < 100) base += `<button class="tl-bshift ${br.shift > 0 ? 'later' : 'earlier'}" type="button" data-act="bl-pop" data-id="${esc(t.id)}" style="left:calc(${edge}% + 4px);top:${lane * LH + 3}px" title="Финиш ${br.shift > 0 ? 'позже' : 'раньше'} базового на ${Math.abs(br.shift)} дн. — подробнее">${shiftText(br.shift)}</button>`;
      }
      const am = (asgBy.get(t.id) || []).filter(a => isDate(a.finish) && inRange(a.finish)).map(a => {
        const [tone, l] = ASG_STATE[a.status] || ['idle', ''], to = asgTo(a).map(x => marksText(x)).join(', ');
        return `<button class="tl-asg ${a.status === 'done' ? 'ok' : asgLate(a) ? 'bad' : tone}" type="button" data-act="open-task" data-id="${esc(a.id)}" data-asg="${esc(a.id)}" style="left:${pos(a.finish) + dayW / 2}%;top:${lane * LH + 5}px" title="${esc(`Задание${to ? ' → ' + to : ''}: ${a.note || a.title}\nдо ${fmtDate(a.finish)} · ${l}`)}" aria-label="${esc(`Задание ${to}: ${l}`)}"></button>`;
      }).join('');
      return bar + ext + ms + base + am;
    }).join('');
    // Staff rows: vacation / sick leave as a hatched band over the row.
    const away = grp.user ? A.absencesOf(grp.user).filter(a => a.to >= from && a.from <= to).map(a => {
      const l = clamp(pos(a.from)), r = clamp(pos(a.to) + dayW);
      return `<span class="tl-away" style="left:${l}%;width:${Math.max(0.5, r - l)}%" title="${esc(grp.user.name)}: ${esc(A.ABSENCE_KINDS[a.kind] || 'отсутствует')} ${fmtDate(a.from)}–${fmtDate(a.to)}${a.note ? ' · ' + esc(a.note) : ''}"></span>`;
    }).join('') : '';
    const busy = lanes.length;
    const outside = [before ? `${before} раньше` : '', after ? `${after} позже` : ''].filter(Boolean).join(', ');
    return `<div class="tl-row ${grp.unassigned ? 'tl-unassigned' : ''}">
      <div class="tl-name">${foldBtn(gkey, false)}<b title="${esc(grp.name)}">${esc(grp.name)}</b>${crit && byProject && state.projects.get(grp.key.slice(1)) ? cpSummary(state.projects.get(grp.key.slice(1))) : ''}<span class="hint">${grp.sub ? `${esc(grp.sub)} · ` : ''}${grp.tasks.length ? `в работе ${grp.tasks.length}` : byProject ? 'нет незавершённых' : 'свободен'}${!byProject && busy > 1 ? ` · одновременно до <span class="${busy >= 3 ? 'neg' : ''}">${busy}</span>` : ''}${outside ? ` · ${term('offscreen', 'вне экрана')}: ${outside}` : ''}</span></div>
      <div class="tl-track" data-gantt-track style="height:${Math.max(1, lanes.length) * LH + 6}px">${shade}${away}${grid}${today}${bars}</div>
    </div>`;
  }).join('');

  const preset = GANTT_PRESETS.map(([d, l]) => `<button class="btn sm ${g.days === d ? 'on' : ''}" type="button" data-act="g-scale" data-days="${d}">${l}</button>`).join('');
  return `<section class="panel">
    <div class="panel-h"><h3>Диаграмма Ганта</h3>${ganttModeSeg()}<span class="meta">${fmtDate(from)} — ${fmtDate(to)} · ${span} дн. · незавершённые карточки</span></div>
    <div class="gantt-bar one-row">
      <select id="gq-project" aria-label="Проект" class="sm-sel"><option value="">Все проекты</option>${liveProjects().map(p => `<option value="${esc(p.id)}"${gq.project === p.id ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select>
      ${gq.project && state.projects.has(gq.project) ? `<button class="btn ghostbtn sm" type="button" data-act="goto-project" data-id="${esc(gq.project)}" title="Открыть страницу проекта">← к проекту</button>` : ''}
      ${(() => { // 4.59: every link of the project in one window, the schedule previewed
        const pid = gq.project && state.projects.has(gq.project) ? gq.project : '';
        const nb = pid ? L.schedule(tasksArr().filter(t => t.projectId === pid), { mode: 'off' }).broken.length : 0;
        return `<button class="btn sm${nb ? ' on' : ''}" type="button" data-act="g-links" title="Все связи проекта: типы, сдвиги, как график следует за ними — с предпросмотром">Связи…${nb ? ` <span class="chip bad">${nb}</span>` : ''}</button>`;
      })()}
      <select id="gq-mark" aria-label="Раздел" class="sm-sel"><option value="">Все разделы</option>${normalizeMarks(tasksArr().filter(t => t.status !== 'done').flatMap(sectionsOf)).map(m => `<option value="${esc(m)}"${gq.mark === m ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select>
      <span class="g-sep"></span>
      <div class="seg" role="group" aria-label="Масштаб">${preset}</div>
      <div class="seg"><button class="btn sm" type="button" data-act="g-zoom" data-dir="in" title="Крупнее (Ctrl + колесо вверх)">+</button><button class="btn sm" type="button" data-act="g-zoom" data-dir="out" title="Мельче (Ctrl + колесо вниз)">−</button></div>
      <div class="seg"><button class="btn sm" type="button" data-act="g-shift" data-dir="-1" title="Назад">←</button><button class="btn sm" type="button" data-act="g-today">Сегодня</button><button class="btn sm" type="button" data-act="g-shift" data-dir="1" title="Вперёд">→</button></div>
      <span class="spacer"></span>
      ${gMenu('show', 'Показать', `${assignChk('gantt')}<button class="btn sm ${crit ? 'on' : ''}" type="button" data-act="g-crit" title="${termsOn ? TERMS.crit : 'Подсветить работы, от которых зависит дата сдачи; у остальных — запас дней'}">Критический путь</button>${(() => { // 4.53: one clear button instead of «▸ все» / «▾ все»: fold every row or open them all again
        const keys = groups.map(g => 'g:' + g.key), shut = keys.length && keys.every(isFolded);
        return keys.length > 1 ? `<button class="btn ghostbtn sm" type="button" data-act="fold-all" data-on="${shut ? 0 : 1}" data-keys="${esc(keys.join(' '))}" title="${shut ? 'Показать полосы всех строк' : 'Оставить от каждой строки только заголовок — так видно больше строк'}">${shut ? '▾ Развернуть строки' : '▸ Свернуть строки'}</button>` : '';
      })()}`, crit || !!state.showAssign.gantt)}
      ${gMenu('group', byProject ? 'По проектам' : byOwner ? 'По ответственным' : 'По исполнителям', `<div class="seg" role="group" aria-label="Группировка"><button class="btn sm ${byProject || byOwner ? '' : 'on'}" type="button" data-act="g-group" data-group="contractor">По исполнителям</button>${isSpec() ? '' : `<button class="btn sm ${byOwner ? 'on' : ''}" type="button" data-act="g-group" data-group="owner">По ответственным</button>`}<button class="btn sm ${byProject ? 'on' : ''}" type="button" data-act="g-group" data-group="project">По проектам</button></div>`)}
      ${gMenu('base', 'Базовый план', baselineCtl(gq.project ? state.projects.get(gq.project) : null), !!g.base)}
      <button class="btn ghostbtn sm" type="button" data-act="g-print" title="Печать диаграммы на А3 или А4 с шапкой «Тандема»">Печать…</button>
      <span class="help-dot" tabindex="0" title="Фон диаграммы тяните мышью — прокрутка по датам; полоску — сдвиг работы; край полоски — старт или финиш; точку на конце полоски — связь «ждёт данные». С Shift — рамка: выделить несколько полос и сдвинуть их разом. Ctrl + колесо — масштаб.">?</span>
    </div>
    ${crit && gq.project && state.projects.get(gq.project) ? `<div class="g-cp">${cpSummary(state.projects.get(gq.project))}</div>` : ''}
    ${baselineSummary(gq.project ? state.projects.get(gq.project) : null)}
    <div class="tablewrap"><div class="tl" id="gantt" style="--tl-name:${g.nameW}px">${head}${rows || `<div class="none">${gq.project || gq.mark ? 'Под выбранный проект и раздел незавершённых карточек нет — сбросьте фильтр над диаграммой.' : 'Нет незавершённых карточек. Когда у карточек появятся старт и финиш, здесь будет видно, кто чем занят и где пересекаются сроки.'}</div>`}</div></div>
    <div class="tl-legend hint"><span class="tl-key tone-work"></span>в работе <span class="tl-key tone-idle"></span>не начат <span class="tl-key tone-review"></span>на проверке
      <span class="tl-key tone-warn"></span>на доработке <span class="tl-key tone-bad"></span>срок сорван <span class="tq-ms"></span>контрольная точка
      <span class="tl-arrow"></span>зависимость${state.showAssign.gantt ? ' <span class="tl-asg legend"></span>задание' : ''}${showBase ? ' <span class="tl-key tl-key-base"></span>базовый план' : ''} <span class="tl-key tl-key-hol"></span>выходные и праздники ${NOEXEC_ICON}нет исполнителя
      ${unofficial.length ? `<span class="cal-note">Календарь на ${unofficial.join(', ')} г. — по общему правилу (постановления о переносах нет в программе).</span>` : ''}</div>
  </section>`;
}

// «График отпусков»: staff rows with vacations and sick leaves on the same time scale, and how many are away each day.
function viewVacations() {
  const g = state.gantt, from = g.from, span = g.days, to = addDays(from, span);
  const pos = d => ((dayNum(d) - dayNum(from)) / span) * 100, dayW = 100 / span;
  const clamp = v => Math.min(100, Math.max(0, v));
  const all = staffArr();
  // 4.52: «Только отсутствующие» — the people who are away at some point of the shown period (remembered here).
  const only = !!state.gantt.vacOnly;
  const staff = only ? all.filter(u => A.absencesOf(u).some(a => a.to >= from && a.from <= to)) : all;
  const ticks = ganttTicks(from, span);
  const grid = ticks.map(tk => `<span class="tq-grid ${tk.major ? 'major' : ''}" style="left:${pos(tk.iso)}%"></span>`).join('');
  const nowIn = state.today >= from && state.today <= to;
  const today = nowIn ? `<span class="tl-now" style="left:${pos(state.today) + dayW / 2}%"></span>` : '';
  const offDays = span <= 120 ? Array.from({ length: span + 1 }, (_, i) => addDays(from, i)).filter(d => L.Cal.dayInfo(d).off) : [];
  const shade = offDays.map(d => `<span class="tl-we" style="left:${pos(d)}%;width:${dayW}%"></span>`).join('');
  // Away per day → a strip of cells; deeper colour = more people away at once.
  const awayOn = d => staff.filter(u => A.absencesOf(u).some(a => a.from <= d && a.to >= d));
  const step = span <= 120 ? 1 : 7;
  const cells = [];
  for (let i = 0; i <= span; i += step) {
    const d = addDays(from, i), n = Math.max(...Array.from({ length: step }, (_, k) => awayOn(addDays(d, k)).length));
    if (n) cells.push(`<span class="vac-cell v${Math.min(4, n)}" style="left:${pos(d)}%;width:${dayW * step}%" title="${fmtDate(d)}${step > 1 ? ' (неделя)' : ''}: отсутствуют ${n} — ${esc(awayOn(d).map(u => u.name).join(', '))}">${span <= 63 ? n : ''}</span>`);
  }
  const rows = staff.map(u => {
    const list = A.absencesOf(u).filter(a => a.to >= from && a.from <= to);
    const bars = list.map(a => {
      const l = clamp(pos(a.from)), r = clamp(pos(a.to) + dayW);
      return `<span class="vac-bar k-${a.kind}" style="left:${l}%;width:${Math.max(0.6, r - l)}%" title="${esc(u.name)}: ${esc(A.ABSENCE_KINDS[a.kind] || 'отсутствует')} ${fmtDate(a.from)}–${fmtDate(a.to)}${a.note ? ' · ' + esc(a.note) : ''}">${esc(A.ABSENCE_KINDS[a.kind] || '')} ${fmtDate(a.from).slice(0, 5)}–${fmtDate(a.to).slice(0, 5)}</span>`;
    }).join('');
    // Deadlines of the person's cards that fall into an absence: the reason this chart exists.
    const hits = ownedBy(u.id).filter(t => absHits(t).some(h => h.user.id === u.id && h.onFinish) && t.finish >= from && t.finish <= to)
      .map(t => `<span class="vac-hit" style="left:${pos(t.finish) + dayW / 2}%" title="Финиш ${marksText(t)} (${esc(projectOf(t)?.name || '')}) ${fmtDate(t.finish)} — во время отсутствия"></span>`).join('');
    return `<div class="tl-row"><div class="tl-name"><span class="kicons">${userIcons(u)}</span><b title="${esc(u.name)}">${esc(u.name)}</b>${A.canEditAbsences(state.me, u) ? `<button class="btn ghostbtn sm" type="button" data-act="absences" data-id="${esc(u.id)}" title="Отпуска и больничные">＋</button>` : ''}</div>
      <div class="tl-track" style="height:22px">${shade}${grid}${today}${bars}${hits}</div></div>`;
  }).join('');
  const preset = GANTT_PRESETS.map(([d, l]) => `<button class="btn sm ${g.days === d ? 'on' : ''}" type="button" data-act="g-scale" data-days="${d}">${l}</button>`).join('');
  return `<section class="panel">
    <div class="panel-h"><h3>Диаграмма Ганта</h3>${ganttModeSeg()}<span class="meta">${fmtDate(from)} — ${fmtDate(to)} · ${only ? `отсутствуют ${staff.length} из ${all.length}` : `штатные: ${all.length}`}</span></div>
    <div class="gantt-bar one-row"><div class="seg" role="group" aria-label="Масштаб">${preset}</div>
      <div class="seg"><button class="btn sm" type="button" data-act="g-shift" data-dir="-1" title="Назад">←</button><button class="btn sm" type="button" data-act="g-today">Сегодня</button><button class="btn sm" type="button" data-act="g-shift" data-dir="1" title="Вперёд">→</button></div>
      <label class="chk"><input type="checkbox" data-act="vac-only"${only ? ' checked' : ''}> Только отсутствующие</label>
      <span class="help-dot" tabindex="0" title="Отпуска и больничные штатных. Красная риска — финиш карточки во время отсутствия. Строка «Отсутствуют» — сколько человек нет одновременно. «＋» у имени — добавить отпуск.">?</span></div>
    <div class="tablewrap"><div class="tl vac" style="--tl-name:${g.nameW}px">
      <div class="tl-row tl-head"><div class="tl-name">Сотрудник</div><div class="tl-track">${ganttMonths(from, span, pos)}${ticks.map(tk => `<span class="tl-tick ${tk.major ? 'major' : ''}" style="left:${pos(tk.iso)}%">${esc(tk.label)}</span>`).join('')}${nowIn ? `<span class="tl-today" style="left:${pos(state.today) + dayW / 2}%"><b>сегодня</b></span>` : ''}</div></div>
      <div class="tl-row vac-sum"><div class="tl-name" title="Сколько штатных отсутствует одновременно"><b>Отсутствуют</b></div><div class="tl-track" style="height:20px">${grid}${cells.join('')}</div></div>
      ${rows || `<div class="none">${only && all.length ? 'В этот период никто не отсутствует.' : 'Штатных сотрудников пока нет.'}</div>`}</div></div>
    <div class="tl-legend hint"><span class="vac-key k-vacation"></span>отпуск <span class="vac-key k-sick"></span>больничный <span class="vac-key k-other"></span>другое <span class="vac-hit legend"></span>финиш карточки на отсутствие</div>
  </section>`;
}

// Dependency arrows: drawn after layout. 4.59: from the edge the link's type names (end or start of each bar),
// with a label when the link is not the plain «конец → начало» or is broken; a click opens the link's window.
function drawGanttLinks() {
  const root = document.getElementById('gantt');
  if (!root) return;
  root.querySelector('.tl-links')?.remove();
  root.querySelector('.tl-lchips')?.remove();
  const box = root.getBoundingClientRect();
  const paths = [], chips = [];
  // 4.21: the bars looked up once (a selector per link was slow on thousands of bars).
  const bars = new Map([...root.querySelectorAll('.tl-bar[data-bar]')].map(b => [b.dataset.bar, b]));
  for (const t of tasksArr()) {
    const deps = L.depsOf(t);
    if (!deps.length) continue;
    const b = bars.get(t.id);
    if (!b) continue;
    const rb = b.getBoundingClientRect();
    const issues = new Map(L.dependencyIssues(t, state.tasks, state.today).map(i => [i.pred.id, i]));
    for (const pid of deps) {
      const a = bars.get(pid);
      if (!a) continue;
      const ra = a.getBoundingClientRect(), o = L.linkOpts(t, pid), bad = issues.get(pid);
      const y1 = ra.top + ra.height / 2 - box.top, y2 = rb.top + rb.height / 2 - box.top;
      const d = linkPath(o.type, ra.left - box.left, ra.right - box.left, y1, rb.left - box.left, rb.right - box.left, y2);
      const lbl = L.linkLabel(o), pa = state.tasks.get(pid) || {};
      const tip = `${marksText(t)} ← ${marksText(pa)} · ${L.LINK_TYPES[o.type].label}${o.lag ? ' ' + L.lagText(o) : ''}${o.soft ? ' · мягкая' : ''}${bad ? ' · ' + bad.text : ''} · щелчок — настроить, правый щелчок — убрать`;
      paths.push(`<path d="${d}" class="${bad ? 'bad' : ''}${o.soft ? ' soft' : ''}" marker-end="url(#${bad ? 'arr-bad' : 'arr'})"/><path d="${d}" class="hit" data-from="${esc(pid)}" data-to="${esc(t.id)}"><title>${esc(tip)}</title></path>`);
      if (o.type !== 'FS' || o.lag || o.soft || (bad && bad.kind === 'overlap')) {
        // the label sits by the vertical part of the line
        const ex = o.type === 'SS' ? Math.min(ra.left, rb.left) - box.left - 8 : o.type === 'FF' ? Math.max(ra.right, rb.right) - box.left + 8 : o.type === 'SF' ? ra.left - box.left - 8 : ra.right - box.left + 7;
        const txt = bad && bad.kind === 'overlap' ? `${lbl} · нарушена на ${bad.days}` : `${lbl}${o.soft ? ' · мягкая' : ''}`;
        chips.push(`<button class="tl-lchip${bad ? ' bad' : ''}${o.soft ? ' soft' : ''}" type="button" data-act="link-edit" data-from="${esc(pid)}" data-to="${esc(t.id)}" style="left:${Math.round(ex + 4)}px;top:${Math.round((y1 + y2) / 2 - 9)}px" title="${esc(tip)}">${esc(txt)}</button>`);
      }
    }
  }
  if (!paths.length) return;
  const svg = `<svg class="tl-links" width="${root.scrollWidth}" height="${root.scrollHeight}" aria-hidden="true">
    <defs><marker id="arr" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8z" class="arr-head"/></marker>
    <marker id="arr-bad" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8z" class="arr-head bad"/></marker></defs>
    ${paths.join('')}</svg>`;
  root.insertAdjacentHTML('beforeend', svg + (chips.length ? `<div class="tl-lchips">${chips.join('')}</div>` : ''));
}

function setGantt(patch) {
  const g = state.gantt;
  Object.assign(g, patch);
  g.days = Math.round(Math.min(GANTT_MAX_DAYS, Math.max(GANTT_MIN_DAYS, g.days)));
  saveLocal('gantt', { days: g.days, nameW: g.nameW, group: g.group, mode: g.mode || 'work' });
  renderNow();
}
// Zoom keeping the day under `anchor` (0..1 across the track) in place.
function zoomGantt(factor, anchor = 0.5) {
  const g = state.gantt;
  const days = Math.round(Math.min(GANTT_MAX_DAYS, Math.max(GANTT_MIN_DAYS, g.days * factor)));
  if (days === g.days) return;
  const pivot = dayNum(g.from) + g.days * anchor;
  setGantt({ days, from: isoOf(Math.round(pivot - days * anchor)) });
}
const trackRect = () => document.querySelector('#gantt [data-gantt-track]')?.getBoundingClientRect();

// Mouse on the chart: the background pans; a bar moves the work; its edges change start or finish.
// A press that moves less than 4 px is a click (opens the card).
let ganttDrag = null, suppressClick = false;
const EDGE_PX = 7;
document.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  suppressClick = false;
  const handle = e.target.closest('[data-gantt-resize]');
  if (handle) {
    e.preventDefault();
    ganttDrag = { mode: 'resize', x: e.clientX, w: state.gantt.nameW };
    document.body.classList.add('col-resizing');
    return;
  }
  if (!e.target.closest('#gantt [data-gantt-track]')) return;
  const r = trackRect();
  if (!r) return;
  // 4.58: from the dot at a bar's end to another bar — «that one waits for data from this one».
  const lh = canEditFields() ? e.target.closest('.tl-link-h[data-link]') : null;
  if (lh) {
    e.preventDefault();
    const hr = lh.getBoundingClientRect();
    ganttDrag = { mode: 'link', from: lh.dataset.link, x0: hr.left + hr.width / 2, y0: hr.top + hr.height / 2, moved: false };
    return;
  }
  const bar = canEditFields() ? e.target.closest('.tl-bar[data-bar]') : null; // specialists only pan the chart
  if (bar) {
    const t = state.tasks.get(bar.dataset.bar);
    if (!t) return;
    const br = bar.getBoundingClientRect();
    const x = e.clientX - br.left;
    const edit = x <= EDGE_PX && !bar.classList.contains('cut-l') ? 'start' : br.width - x <= EDGE_PX && !bar.classList.contains('cut-r') ? 'finish' : 'move';
    track('drag:gantt');
    // 4.58: several bars picked with the frame — the one dragged moves them all («волна»).
    if (edit === 'move' && state.bulk?.size > 1 && state.bulk.has(t.id)) {
      const els = $$('#gantt .tl-bar[data-bar]').filter(b => state.bulk.has(b.dataset.bar));
      ganttDrag = { mode: 'wave', id: t.id, x: e.clientX, width: r.width, els: els.map(el => ({ el, left: parseFloat(el.style.left) })), moved: false, delta: 0 };
      return;
    }
    ganttDrag = { mode: 'bar', edit, id: t.id, x: e.clientX, width: r.width, el: bar, left: parseFloat(bar.style.left), w: parseFloat(bar.style.width), moved: false, delta: 0 };
    return;
  }
  ganttDrag = { mode: 'pan', x: e.clientX, from: state.gantt.from, width: r.width, moved: false };
});
document.addEventListener('pointermove', e => {
  const d = ganttDrag;
  if (!d) {
    // Hint the edges with a resize cursor.
    const bar = e.target.closest?.('#gantt .tl-bar[data-bar]');
    if (bar) {
      const br = bar.getBoundingClientRect(), x = e.clientX - br.left;
      bar.style.cursor = (x <= EDGE_PX && !bar.classList.contains('cut-l')) || (br.width - x <= EDGE_PX && !bar.classList.contains('cut-r')) ? 'ew-resize' : 'grab';
    }
    return;
  }
  if (d.mode === 'link') {
    d.moved = true;
    let ln = document.getElementById('link-line');
    if (!ln) { ln = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); ln.id = 'link-line'; ln.innerHTML = '<line/>'; document.body.append(ln); }
    const l = ln.firstChild; l.setAttribute('x1', d.x0); l.setAttribute('y1', d.y0); l.setAttribute('x2', e.clientX); l.setAttribute('y2', e.clientY);
    $$('#gantt .tl-bar.link-to').forEach(x => x.classList.remove('link-to'));
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('#gantt .tl-bar[data-bar]');
    if (over && over.dataset.bar !== d.from) over.classList.add('link-to');
    return;
  }
  const dx = e.clientX - d.x;
  if (d.mode === 'wave') {
    if (!d.moved && Math.abs(dx) < 4) return;
    if (!d.moved) { d.moved = true; document.body.classList.add('bar-dragging'); }
    d.delta = Math.round((dx / d.width) * state.gantt.days);
    const step = 100 / state.gantt.days;
    for (const x of d.els) { x.el.style.left = x.left + d.delta * step + '%'; x.el.classList.add('editing'); }
    let hint = document.getElementById('drag-hint');
    if (!hint) { hint = document.createElement('div'); hint.id = 'drag-hint'; document.body.append(hint); }
    hint.textContent = `${d.els.length} ${plural(d.els.length, 'работа', 'работы', 'работ')}: ${d.delta > 0 ? '+' : ''}${d.delta} дн.`;
    hint.style.left = e.clientX + 14 + 'px'; hint.style.top = e.clientY + 16 + 'px';
    return;
  }
  if (d.mode === 'resize') {
    state.gantt.nameW = Math.round(Math.min(420, Math.max(110, d.w + dx)));
    document.getElementById('gantt')?.style.setProperty('--tl-name', state.gantt.nameW + 'px');
    drawGanttLinks();
    return;
  }
  if (!d.moved && Math.abs(dx) < 4) return;
  if (!d.moved) { d.moved = true; document.body.classList.add(d.mode === 'bar' ? 'bar-dragging' : 'panning'); }
  const days = Math.round((dx / d.width) * state.gantt.days);
  if (d.mode === 'pan') {
    const from = addDays(d.from, -days);
    if (from !== state.gantt.from) { state.gantt.from = from; renderNow(); }
    return;
  }
  // Bar: preview only; saved on release.
  d.delta = days;
  const step = 100 / state.gantt.days;
  let left = d.left, w = d.w;
  if (d.edit === 'move') left = d.left + days * step;
  if (d.edit === 'start') { left = d.left + days * step; w = d.w - days * step; }
  if (d.edit === 'finish') w = d.w + days * step;
  if (w < step) { w = step; if (d.edit === 'start') left = d.left + d.w - step; }
  d.el.style.left = left + '%';
  d.el.style.width = w + '%';
  d.el.classList.add('editing');
  previewFollowers(d);
  showDragHint(e, d);
});
// While a bar is dragged: where the cards waiting for it would go (hatched ghosts) and the new end of the project.
function previewFollowers(d) {
  const t = state.tasks.get(d.id);
  $$('#gantt .tl-ghost').forEach(x => x.remove());
  d.follow = null;
  if (!t || !d.delta || d.edit === 'start') return;
  const plan = linkPlanOf(projectOf(t));
  if (plan.mode === 'off') return; // 4.59: «Не трогать» — nothing follows, broken links only turn red
  const next = draggedDates(t, d), moved = L.shiftFollowers(tasksArr(), t.id, next, { ...plan, today: state.today });
  moved.delete(t.id);
  if (!moved.size) return;
  const g = state.gantt, pct = x => ((dayNum(x) - dayNum(g.from)) / g.days) * 100, dayW = 100 / g.days;
  for (const [id, x] of moved) {
    const bar = $(`#gantt .tl-bar[data-bar="${CSS.escape(id)}"]`);
    if (!bar || !isDate(x.start) || !isDate(x.finish)) continue;
    const gh = document.createElement('span');
    gh.className = 'tl-ghost';
    gh.style.cssText = `left:${pct(x.start)}%;width:${Math.max(0.5, pct(x.finish) + dayW - pct(x.start))}%;top:${bar.style.top}`;
    bar.parentElement.append(gh);
    bar.classList.add('will-move');
  }
  const p = projectOf(t), all = tasksArr().filter(y => y.projectId === t.projectId).map(y => moved.has(y.id) || y.id === t.id ? { ...y, ...(y.id === t.id ? next : moved.get(y.id)) } : y);
  d.follow = { moved, end0: cpOf(t.projectId).end, end1: L.criticalPath(all).end, p };
}
function showDragHint(e, d) {
  const t = state.tasks.get(d.id);
  const { start, finish } = draggedDates(t, d);
  let hint = document.getElementById('drag-hint');
  if (!hint) { hint = document.createElement('div'); hint.id = 'drag-hint'; document.body.append(hint); }
  const sign = d.delta > 0 ? '+' : '';
  hint.textContent = `${fmtDate(start)} → ${fmtDate(finish)}${d.delta ? ` (${sign}${d.delta} дн.)` : ''}`;
  const f = d.follow;
  if (f) {
    const dl = projDeadline(f.p), late = dl && f.end1 > dl ? dayNum(f.end1) - dayNum(dl) : 0;
    const more = document.createElement('div');
    more.className = 'dh-more';
    more.innerHTML = `сдвинутся ещё ${f.moved.size} ${plural(f.moved.size, 'карточка', 'карточки', 'карточек')}${f.end1 !== f.end0 ? `<br>сдача проекта ${fmtDate(f.end0)} → <b>${fmtDate(f.end1)}</b>` : ''}${late ? `<br><b class="neg">позже договора на ${late} дн.</b>` : ''}`;
    hint.append(more);
  }
  hint.style.left = e.clientX + 14 + 'px';
  hint.style.top = e.clientY + 16 + 'px';
}
function draggedDates(t, d) {
  const s0 = isDate(t.start) ? t.start : state.today;
  const f0 = isDate(t.finish) ? t.finish : addDays(s0, 30);
  if (d.edit === 'move') return { start: addDays(s0, d.delta), finish: isDate(t.finish) ? addDays(f0, d.delta) : t.finish || '' };
  if (d.edit === 'start') { const st = addDays(s0, d.delta); return { start: st > f0 ? f0 : st, finish: t.finish || '' }; }
  const fn = addDays(f0, d.delta);
  return { start: t.start || '', finish: fn < s0 ? s0 : fn };
}
document.addEventListener('pointerup', () => {
  const d = ganttDrag;
  if (!d) return;
  ganttDrag = null;
  document.body.classList.remove('panning', 'col-resizing', 'bar-dragging');
  document.getElementById('drag-hint')?.remove();
  $$('#gantt .tl-ghost').forEach(x => x.remove()); $$('#gantt .will-move').forEach(x => x.classList.remove('will-move'));
  if (d.mode === 'resize') saveLocal('gantt', { days: state.gantt.days, nameW: state.gantt.nameW, group: state.gantt.group });
  // The click that ends a drag must not open a card. Chromium may skip that click when the bar under the
  // pointer was re-rendered, so the guard is cleared on the next task and can never swallow a later click.
  if (d.moved) { suppressClick = true; setTimeout(() => { suppressClick = false; }, 0); }
  if (d.mode === 'bar' && d.moved) {
    const t = state.tasks.get(d.id);
    if (!t || !d.delta) { renderNow(); return; }
    commitDates(d.id, draggedDates(t, d), d.follow?.moved);
  }
  if (d.mode === 'wave' && d.moved) { if (d.delta) shiftWave([...state.bulk], d.delta); else renderNow(); }
  if (d.mode === 'link') {
    document.getElementById('link-line')?.remove();
    const to = $('#gantt .tl-bar.link-to')?.dataset.bar;
    $$('#gantt .tl-bar.link-to').forEach(x => x.classList.remove('link-to'));
    if (to && to !== d.from) linkTasks(d.from, to);
  }
});
// 4.58: several cards moved by the same number of days, one reason for all.
async function shiftWave(ids, days) {
  const list = ids.map(id => state.tasks.get(id)).filter(t => t && (isDate(t.start) || isDate(t.finish)));
  if (!list.length) return renderNow();
  const first = list.find(t => isDate(t.finish));
  const r = first ? await askShiftReason(first, first.finish, addDays(first.finish, days)) : { reason: '', note: '' };
  if (!r) return renderNow();
  const now = new Date(), stamp = { ts: now.toISOString(), date: todayStr(now) };
  const ops = list.map(t => {
    const next = { start: isDate(t.start) ? addDays(t.start, days) : t.start || '', finish: isDate(t.finish) ? addDays(t.finish, days) : t.finish || '' };
    const history = [...(t.history || [])];
    if (isDate(t.finish)) history.push({ ...stamp, type: 'finish', from: t.finish, to: next.finish, reason: r.reason, note: r.note ? `${r.note} (вместе)` : 'сдвинуто вместе с другими' });
    return op.update('tasks', t.id, { ...next, history });
  });
  await write(ops, `Сдвинуто ${list.length} ${plural(list.length, 'работа', 'работы', 'работ')} на ${days > 0 ? '+' : ''}${days} дн.`);
}
// 4.58: «B waits for data from A» — B.dependsOn gets A (no loops).
async function linkTasks(fromId, toId) {
  const a = state.tasks.get(fromId), b = state.tasks.get(toId);
  if (!a || !b) return;
  if (L.depsOf(b).includes(fromId)) return toast(`«${marksText(b)}» уже ждёт «${marksText(a)}».`);
  if (L.wouldCycle(toId, fromId, state.tasks)) return toast('Так получится круг: эти работы уже ждут друг друга через другие.', true);
  openLinkDialog(fromId, toId, { isNew: true }); // 4.59: the type and the shift are chosen right away
}
// Right click on an arrow — take the link away.
document.addEventListener('contextmenu', async e => {
  const p = e.target.closest?.('#gantt .tl-links path[data-to]');
  if (!p) return;
  e.preventDefault(); e.stopPropagation();
  const a = state.tasks.get(p.dataset.from), b = state.tasks.get(p.dataset.to);
  if (!a || !b || !canEditFields()) return;
  if (!(await confirmBox(`Убрать связь: «${marksText(b)}» больше не ждёт «${marksText(a)}»?`, 'Убрать'))) return;
  const depOpts = { ...(b.depOpts || {}) }; delete depOpts[a.id];
  await write(op.update('tasks', b.id, { dependsOn: L.depsOf(b).filter(x => x !== a.id), depOpts }), `${marksText(b)}: связь с ${marksText(a)} убрана`);
}, true);
document.addEventListener('wheel', e => {
  if (!e.target.closest('#gantt')) return;
  const r = trackRect();
  if (!r) return;
  if (e.ctrlKey) {
    e.preventDefault();
    const anchor = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    zoomGantt(e.deltaY < 0 ? 0.8 : 1.25, anchor);
  } else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
    e.preventDefault();
    const delta = e.shiftKey ? e.deltaY : e.deltaX;
    const shift = Math.round((delta / r.width) * state.gantt.days) || Math.sign(delta);
    setGantt({ from: addDays(state.gantt.from, shift) });
  }
}, { passive: false });

/* ---------- buttons and links of this part: data-act → handler (dispatched in 38-events.js) ---------- */
onAct({
  'g-mode': ({ el }) => { setGantt({ mode: el.dataset.v }); },
  'vac-only': ({ el }) => { state.gantt.vacOnly = el.checked; saveLocal('vacOnly', el.checked); renderNow(); },
  'g-scale': ({ el }) => { zoomGantt(Number(el.dataset.days) / state.gantt.days, dayNum(state.today) >= dayNum(state.gantt.from) && dayNum(state.today) <= dayNum(state.gantt.from) + state.gantt.days ? (dayNum(state.today) - dayNum(state.gantt.from)) / state.gantt.days : 0.5); },
  'g-zoom': ({ el }) => { zoomGantt(el.dataset.dir === 'in' ? 0.7 : 1 / 0.7); },
  'g-shift': ({ el }) => { setGantt({ from: addDays(state.gantt.from, Math.round(state.gantt.days / 3) * Number(el.dataset.dir)) }); },
  'g-group': ({ el }) => { setGantt({ group: el.dataset.group }); },
  'g-today': () => { setGantt({ from: addDays(state.today, -Math.round(state.gantt.days / 9)) }); },
  'g-crit': () => { state.gantt.crit = !state.gantt.crit; saveLocal('ganttCrit', state.gantt.crit); renderNow(); },
  'bl-toggle': () => { state.gantt.base = !state.gantt.base; saveLocal('ganttBase', state.gantt.base); renderNow(); },
  'bl-fix': ({ id }) => { const p = state.projects.get(id); if (p) fixBaseline(p); },
  'bl-del': async ({ id }) => {
    const p = state.projects.get(id), cur = p && baselineOf(p);
    if (!cur) return;
    // Removing is undone with the toast's «Отменить» (write keeps the inverse).
    await write(op.update('projects', p.id, { baselines: baselinesOf(p).filter(b => b.id !== cur.id) }), `${p.name}: базовый план «${cur.name}» удалён`);
  },
  'bl-pop': ({ el }) => baselinePop(el),
  'bl-pop-close': () => baselinePopClose(),
  'bl-revert': async ({ id }) => {
    const t = state.tasks.get(id), r = t && blCmp(t.projectId)?.rows.get(id);
    if (r) await commitDates(id, { start: r.s, finish: r.f });
  },
});
