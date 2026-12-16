/* ---------- 4.59: links between cards — four kinds, a shift in days, the window of one link and of the project ---------- */
// How the project's schedule follows its links: 'push' (only later), 'pull' (earliest allowed), 'off'.
const LINK_MODES = [['off', 'Не трогать'], ['push', 'Только отодвигать'], ['pull', 'Отодвигать и подтягивать']];
const linkPlanOf = p => ({ mode: ['off', 'push', 'pull'].includes(p?.linkPlan?.mode) ? p.linkPlan.mode : 'push', keepStarted: p?.linkPlan?.keepStarted !== false });
const LT_HINT = {
  FS: b => `«${b}» начинается после сдачи. Обычный случай.`,
  SS: b => `«${b}» начинается через N дней после начала. Работы идут параллельно.`,
  FF: b => `«${b}» сдаётся не раньше сдачи — например, сводный том.`,
  SF: b => `Редко: «${b}» сдаётся не раньше начала.`,
};
const LT_ICON = {
  FS: '<rect x="2" y="4" width="26" height="9" rx="2"/><rect x="30" y="20" width="24" height="9" rx="2"/><path d="M28 8.5 H31 V20"/>',
  SS: '<rect x="8" y="4" width="30" height="9" rx="2"/><rect x="18" y="20" width="34" height="9" rx="2"/><path d="M8 8.5 H4 V24.5 H18"/>',
  FF: '<rect x="2" y="4" width="34" height="9" rx="2"/><rect x="14" y="20" width="30" height="9" rx="2"/><path d="M36 8.5 H52 V24.5 H44"/>',
  SF: '<rect x="26" y="4" width="28" height="9" rx="2"/><rect x="2" y="20" width="26" height="9" rx="2"/><path d="M26 8.5 H22 V20"/>',
};
const ltIcon = k => `<svg class="lt-ic" width="56" height="32" viewBox="0 0 56 32" aria-hidden="true">${LT_ICON[k]}</svg>`;
const unitWord = (n, unit) => (unit === 'w' ? plural(n, 'рабочий день', 'рабочих дня', 'рабочих дней') : plural(n, 'день', 'дня', 'дней'));
// «СС начнётся не раньше чем через 2 рабочих дня после сдачи ЭОМ — не раньше 16.12»
function linkSentence(a, b, o) {
  const A = `«${esc(marksText(a))}»`, B = `<b>«${esc(marksText(b))}»</b>`, n = Math.abs(o.lag), w = `<b>${n} ${unitWord(n, o.unit)}</b>`;
  const what = o.type === 'SS' || o.type === 'SF' ? `начала ${A}` : `сдачи ${A}`;
  const starts = o.type === 'FS' || o.type === 'SS';
  const verb = starts ? 'начнётся' : 'будет сдана', may = starts ? 'может начаться' : 'может быть сдана';
  const head = o.lag > 0 ? `${B} ${verb} не раньше чем через ${w} после ${what}`
    : o.lag < 0 ? `${B} ${may} за ${w} до ${what}`
    : o.type === 'FS' ? `${B} начнётся после ${what}` : `${B} ${verb} не раньше ${what}`;
  const need = L.linkNeed(a, o);
  return `${head}${need ? ` — то есть ${starts ? 'старт' : 'сдача'} не раньше <b>${fmtDate(need.start || need.finish)}</b>` : ''}.`;
}
// The project's cards with some of them changed (links being edited): what the schedule would do.
const linkTasksOf = pid => tasksArr().filter(t => t.projectId === pid && !t.deletedAt);
function linkEnd(list) { return list.filter(t => t.status !== 'done' && isDate(t.finish)).reduce((m, t) => (t.finish > m ? t.finish : m), ''); }
// Ops that save changed links (draft: Map id → {dependsOn, depOpts}) and moved dates, with a line in each history.
function linkWriteOps(draft, dates, note) {
  const ops = [], now = new Date(), stamp = { ts: now.toISOString(), date: todayStr(now) };
  const ids = new Set([...draft.keys(), ...dates.keys()]);
  for (const id of ids) {
    const t = state.tasks.get(id);
    if (!t) continue;
    const patch = {};
    const dr = draft.get(id);
    if (dr && (JSON.stringify(L.depsOf(t)) !== JSON.stringify(dr.dependsOn) || JSON.stringify(t.depOpts || {}) !== JSON.stringify(dr.depOpts))) Object.assign(patch, { dependsOn: dr.dependsOn, depOpts: dr.depOpts });
    const x = dates.get(id);
    if (x && (x.start !== t.start || x.finish !== t.finish)) {
      Object.assign(patch, { start: x.start, finish: x.finish });
      if (isDate(t.finish) && x.finish !== t.finish) patch.history = [...(t.history || []), { ...stamp, type: 'finish', from: t.finish, to: x.finish, reason: 'other', note }];
    }
    if (Object.keys(patch).length) ops.push(op.update('tasks', id, patch));
  }
  return ops;
}
const movesList = (dates, max = 6) => {
  const rows = [...dates].map(([id, x]) => [state.tasks.get(id), x]).filter(([t]) => t).sort((a, b) => String(a[1].start).localeCompare(String(b[1].start)));
  if (!rows.length) return '';
  const sh = (t, x) => { const d = dayNum(x.start) - dayNum(t.start); return d ? ` (${d > 0 ? 'позже' : 'раньше'} на ${Math.abs(d)} дн.)` : ''; };
  return `<ul>${rows.slice(0, max).map(([t, x]) => `<li><b>${esc(marksText(t))}</b> ${fmtDate(t.start)}–${fmtDate(t.finish)} → <b>${fmtDate(x.start)}–${fmtDate(x.finish)}</b>${sh(t, x)}</li>`).join('')}${rows.length > max ? `<li>и ещё ${rows.length - max}</li>` : ''}</ul>`;
};
// Why a card that breaks a link did not move.
function stayReason(t, o, plan) {
  if (o.soft) return 'связь мягкая — только предупреждает';
  if (plan.mode === 'off') return 'в проекте выбрано «Не трогать»';
  if (t.status === 'done') return 'задача принята';
  if (plan.keepStarted && t.status !== 'not_started') return 'задача уже в работе';
  return '';
}

/* ---------- the window of one link: from the handle, a click on a line or its label, the card ---------- */
// opts.draft — the card is open and edited: the link goes into state.draft, nothing else moves.
function openLinkDialog(fromId, toId, { isNew = false, draft = false } = {}) {
  const a = state.tasks.get(fromId), b = state.tasks.get(toId);
  if (!a || !b) return;
  const may = canEditFields();
  const was = draft ? (state.draft.depOpts || {})[fromId] : null;
  let o = isNew ? { type: 'FS', lag: 0, unit: 'w', soft: false } : draft ? L.linkOpts({ depOpts: { [fromId]: was } }, fromId) : L.linkOpts(b, fromId);
  const plan = linkPlanOf(projectOf(b));
  const { root, q, close } = openModal(`<div class="modal link-modal" role="dialog" aria-modal="true" aria-labelledby="lk-t">
    <h2 id="lk-t">Связь: ${esc(marksText(a))} → ${esc(marksText(b))}</h2>
    <p class="hint">${esc(marksText(a))} · ${fmtDate(a.start)}–${fmtDate(a.finish)} &nbsp;→&nbsp; ${esc(marksText(b))} · сейчас ${fmtDate(b.start)}–${fmtDate(b.finish)}</p>
    <div class="vm-h">Тип</div>
    <div class="lt-grid" role="radiogroup" aria-label="Тип связи">${Object.keys(L.LINK_TYPES).map(k => `<button class="lt${k === 'SF' ? ' rare' : ''}" type="button" role="radio" data-lt="${k}"${may ? '' : ' disabled'}>${ltIcon(k)}<span><b>${L.LINK_TYPES[k].label}</b><small>${esc(LT_HINT[k](marksText(b)))}</small></span></button>`).join('')}</div>
    <div class="vm-h">Сдвиг</div>
    <div class="lk-lag"><button class="btn sm" type="button" data-lag="-1"${may ? '' : ' disabled'} aria-label="Меньше">−</button><input id="lk-lag" type="number" step="1" min="-365" max="365" value="${o.lag}" aria-label="Дней"${may ? '' : ' disabled'}><button class="btn sm" type="button" data-lag="1"${may ? '' : ' disabled'} aria-label="Больше">+</button>
      <select id="lk-unit" aria-label="Какие дни"${may ? '' : ' disabled'}><option value="w">рабочих дней</option><option value="c">календарных дней</option></select>
      <span class="hint">минус — можно начать раньше, внахлёст</span></div>
    <div class="lk-say" id="lk-say"></div>
    <div class="vm-h">Если «${esc(marksText(a))}» сдвинется</div>
    <div class="lk-mode"><label><input type="radio" name="lk-soft" value="0"${may ? '' : ' disabled'}> Двигать «${esc(marksText(b))}» вместе с ней — график перестроится сам</label>
      <label><input type="radio" name="lk-soft" value="1"${may ? '' : ' disabled'}> Не двигать, только показывать нарушение красным <span class="chip soft">мягкая связь</span></label></div>
    <div class="lk-prev" id="lk-prev"></div>
    <div class="modal-f">${!isNew && may ? '<button class="btn ghostbtn danger" type="button" data-lk="del">Удалить связь</button><span class="spacer"></span>' : ''}<button class="btn" type="button" data-m="cancel">${may ? 'Отмена' : 'Закрыть'}</button>${may ? `<button class="btn primary" type="button" data-lk="ok">${isNew ? 'Связать' : 'Готово'}</button>` : ''}</div></div>`);
  const plan2 = { ...plan };
  // what «Готово» would do: B's link changed, then the chain from B laid out by the project's rule
  const effect = () => {
    const deps = [...new Set([...(draft ? state.draft.dependsOn : L.depsOf(b)), fromId])];
    const depOpts = { ...((draft ? state.draft.depOpts : b.depOpts) || {}), [fromId]: { ...o } };
    if (draft) return { deps, depOpts, dates: new Map(), res: null };
    const list = linkTasksOf(b.projectId).map(t => (t.id === b.id ? { ...t, dependsOn: deps, depOpts } : t));
    const only = new Set([b.id, ...L.followersOf(list, b.id)]);
    const res = L.schedule(list, { ...plan2, only, today: state.today });
    return { deps, depOpts, dates: res.dates, res, list };
  };
  const draw = () => {
    root.querySelectorAll('[data-lt]').forEach(x => { const on = x.dataset.lt === o.type; x.classList.toggle('on', on); x.setAttribute('aria-checked', on); });
    q('#lk-unit').value = o.unit;
    root.querySelectorAll('[name="lk-soft"]').forEach(x => { x.checked = x.value === (o.soft ? '1' : '0'); });
    q('#lk-say').innerHTML = linkSentence(a, b, o);
    const e = effect();
    if (draft) { q('#lk-prev').innerHTML = '<span class="hint">Сохранится вместе с задачей. Перестроить график по связям — в окне «Связи…» над диаграммой.</span>'; return; }
    const after = e.list.map(t => (e.dates.has(t.id) ? { ...t, ...e.dates.get(t.id) } : t));
    const end0 = linkEnd(linkTasksOf(b.projectId)), end1 = linkEnd(after);
    const bad = e.res.broken.find(x => x.from === a.id && x.to === b.id);
    q('#lk-prev').innerHTML = `<b>Что изменится после «${isNew ? 'Связать' : 'Готово'}»:</b>${e.dates.size ? movesList(e.dates) : '<ul><li>даты не меняются</li></ul>'}`
      + (bad ? `<p class="lk-bad">«${esc(marksText(b))}» не двигается (${esc(stayReason(b, o, plan2))}) — связь будет нарушена на ${bad.days} ${bad.unit === 'w' ? 'р.д.' : 'дн.'}</p>` : '')
      + (end0 && end1 && end0 !== end1 ? `<p>Сдача проекта ${fmtDate(end0)} → <b>${fmtDate(end1)}</b></p>` : '');
  };
  draw();
  const setLag = v => { o.lag = Math.max(-365, Math.min(365, Math.round(Number(v) || 0))); q('#lk-lag').value = o.lag; draw(); };
  root.addEventListener('click', async e => {
    const lt = e.target.closest('[data-lt]');
    if (lt && !lt.disabled) { o.type = lt.dataset.lt; draw(); return; }
    const lg = e.target.closest('[data-lag]');
    if (lg && !lg.disabled) { setLag(o.lag + Number(lg.dataset.lag)); return; }
    const k = e.target.closest('[data-lk]')?.dataset.lk;
    if (k === 'del') {
      close();
      if (draft) { state.draft.dependsOn = state.draft.dependsOn.filter(x => x !== fromId); delete state.draft.depOpts[fromId]; renderDeps(); return; }
      const depOpts = { ...(b.depOpts || {}) }; delete depOpts[fromId];
      await write(op.update('tasks', b.id, { dependsOn: L.depsOf(b).filter(x => x !== fromId), depOpts }), `${marksText(b)}: связь с ${marksText(a)} убрана`);
      return;
    }
    if (k === 'ok') {
      const ef = effect();
      close();
      if (draft) { state.draft.dependsOn = ef.deps; state.draft.depOpts = ef.depOpts; renderDeps(); return; }
      const ops = linkWriteOps(new Map([[b.id, { dependsOn: ef.deps, depOpts: ef.depOpts }]]), ef.dates, `перестроено по связи с «${marksText(a)}»`);
      if (ops.length) await write(ops, `${marksText(b)} ← ${marksText(a)}: ${L.linkLabel(o)}${ef.dates.size > 1 ? ` · сдвинуто ${ef.dates.size}` : ''}`);
    }
  });
  q('#lk-lag').addEventListener('input', e => { const v = e.target.value; if (v !== '' && v !== '-') setLag(v); });
  q('#lk-unit').addEventListener('change', e => { o.unit = e.target.value === 'c' ? 'c' : 'w'; draw(); });
  root.addEventListener('change', e => { if (e.target.name === 'lk-soft') { o.soft = e.target.value === '1'; draw(); } });
  setTimeout(() => root.querySelector('.lt.on')?.focus(), 30);
}

/* ---------- «Связи проекта» (4.63): sections only, numbered rows as in MS Project ---------- */
// Assignments between sections are not links of their own: they live inside their section (the marks on its bar,
// «↗ выдаёт / ↘ получает» in its row) and move with it. A row's predecessors are a line to type («3; 5НН+2») or a table
// under the row; the schedule is previewed live, «Подтвердить график» saves. The window is resizable, can fill the
// main window, and can go to a separate one (?w=links:<project>) — e.g. on the second monitor.
const isSection = t => !!t && t.kind !== 'assign';
const LINK_TYPE_OPTS = () => Object.entries(L.LINK_TYPES).map(([k, v]) => [k, `${v.short} · ${v.label}`]);
let linksPage = null; // the editor shown as the page of a separate window

function openProjectLinks(pid, mount = null) {
  const projects = liveProjects();
  if (!pid || !state.projects.has(pid)) pid = projects.find(p => linkTasksOf(p.id).some(t => isSection(t) && L.depsOf(t).length))?.id || projects[0]?.id;
  if (!pid) return toast('Нет проектов.', true);
  const page = !!mount, may = canEditFields();
  const p = state.projects.get(pid);
  let plan = linkPlanOf(p);
  const draft = new Map(); // id → { dependsOn, depOpts } — only the cards whose links were touched
  let touched = false, openId = '', err = '';
  // Links through assignments («ЭОМ → задание → СС») become direct ones in the draft; saved with «Подтвердить график».
  let chains = L.assignChains(linkTasksOf(pid));
  for (const [id, d] of chains.changes) draft.set(id, d);
  const cur = t => ({ ...t, ...(draft.get(t.id) || {}) });
  const all = () => linkTasksOf(pid).map(cur);
  const sections = () => all().filter(isSection);
  const asgs = () => linkTasksOf(pid).filter(t => t.kind === 'assign');
  // Row numbers stay put while the window is open (like task IDs in MS Project): by the start, then the finish.
  const byDates = (a, b) => String(a.start || '9').localeCompare(String(b.start || '9')) || String(a.finish || '9').localeCompare(String(b.finish || '9')) || marksText(a).localeCompare(marksText(b), 'ru');
  const order = linkTasksOf(pid).filter(isSection).sort(byDates).map(t => t.id);
  const numbers = () => { for (const t of linkTasksOf(pid).filter(isSection).sort(byDates)) if (!order.includes(t.id)) order.push(t.id); return new Map(order.map((id, i) => [id, i + 1])); };
  let numOf = numbers();
  const idOfNum = n => (state.tasks.has(order[n - 1]) ? order[n - 1] : '');
  const edit = (to, fn) => { const t = cur(state.tasks.get(to)); const d = { dependsOn: [...L.depsOf(t)], depOpts: { ...(t.depOpts || {}) } }; fn(d); draft.set(to, d); touched = true; };

  const head = `<div class="pl-head"><h2 id="pl-t">Связи проекта</h2>
      <select id="pl-proj" aria-label="Проект">${(projects.some(x => x.id === pid) ? projects : [p, ...projects]).map(x => `<option value="${esc(x.id)}"${x.id === pid ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
      <span class="spacer"></span>
      ${page ? '<button class="btn ghostbtn sm" type="button" data-pl="dock" title="Закрыть это окно и открыть связи в главном">В главное окно</button>'
        : `<button class="btn ghostbtn sm" type="button" data-pl="max" title="Развернуть на всё окно программы / вернуть размер">⤢</button>${canDetach() ? '<button class="btn ghostbtn sm" type="button" data-pl="detach" title="Открыть в отдельном окне — например, на втором мониторе">⧉</button>' : ''}`}</div>`;
  const body = `${head}<div class="pl-sum" id="pl-sum"></div><div id="pl-note"></div>
    <div class="pl-prev" id="pl-prev"></div><div class="pl-table" id="pl-table"></div>
    <div class="pl-foot"><span class="vm-h">График сам</span>
      <div class="seg" role="group" aria-label="Как график следует связям">${LINK_MODES.map(([k, l]) => `<button class="btn sm" type="button" data-pm="${k}"${may ? '' : ' disabled'}>${l}</button>`).join('')}</div>
      <label class="chk"><input type="checkbox" id="pl-keep"${may ? '' : ' disabled'}> не двигать задачи «в работе»</label>
      <span class="spacer"></span><button class="btn" type="button" data-pl="cancel">${may ? 'Отмена' : 'Закрыть'}</button>${may ? '<button class="btn primary" type="button" data-pl="ok">Подтвердить график</button>' : ''}</div>`;
  let root, q, close;
  if (page) {
    mount.innerHTML = `<section class="links-page" aria-labelledby="pl-t">${body}</section>`;
    root = mount; q = sel => mount.querySelector(sel); close = () => { linksPage = null; api.hide?.(); };
  } else {
    const size = loadLocal('linksSize', null), max = loadLocal('linksMax', false);
    const st = size && !max ? ` style="width:${Math.min(size.w, innerWidth - 16)}px;height:${Math.min(size.h, innerHeight - 16)}px"` : '';
    ({ root, q, close } = openModal(`<div class="modal links-modal${max ? ' max' : ''}" role="dialog" aria-modal="true" aria-labelledby="pl-t"${st}>${body}</div>`, { backdrop: false }));
    const box = q('.links-modal');
    let t0 = 0;
    // only a size the person set by the corner (CSS resize writes it inline) is remembered
    new ResizeObserver(() => { clearTimeout(t0); t0 = setTimeout(() => { if (!box.classList.contains('max') && box.isConnected && box.style.width) saveLocal('linksSize', { w: box.offsetWidth, h: box.offsetHeight }); }, 300); }).observe(box);
  }
  const prevH = loadLocal('linksPrevH', 0);
  if (prevH) q('#pl-prev').style.height = `${prevH}px`;
  new ResizeObserver(() => { const el = q('#pl-prev'); if (el?.style.height && root.isConnected) saveLocal('linksPrevH', el.offsetHeight); }).observe(q('#pl-prev'));

  let res = null, asgDates = new Map();
  const recompute = () => {
    res = L.schedule(sections(), { ...plan, today: state.today });
    // Assignments move with their section by the same number of working days (not the accepted ones).
    asgDates = new Map();
    for (const a of asgs()) {
      const to = res.dates.get(a.parentId), from = state.tasks.get(a.parentId);
      if (!to || !from || a.status === 'done' || !isDate(from.start) || !isDate(to.start)) continue;
      const n = L.Cal.workdaysBetween(from.start, to.start);
      if (n) asgDates.set(a.id, { start: isDate(a.start) ? L.shiftWork(a.start, n) : a.start, finish: isDate(a.finish) ? L.shiftWork(a.finish, n) : a.finish });
    }
  };
  const after = id => { const t = cur(state.tasks.get(id)); return { ...t, ...(res.dates.get(id) || {}) }; };
  const brokenOf = (f, t) => res.broken.find(x => x.from === f && x.to === t);
  const sel = (opts, v, attrs) => `<select ${attrs}${may ? '' : ' disabled'}>${opts.map(([k, l]) => `<option value="${esc(k)}"${k === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const dur = t => (isDate(t.start) && isDate(t.finish) && t.finish >= t.start ? L.Cal.workdaysBetween(addDays(t.start, -1), t.finish) : '');
  const succOf = id => sections().filter(t => L.depsOf(t).includes(id));
  const succText = id => succOf(id).map(t => { const o = L.linkOpts(t, id), n = numOf.get(t.id); return o.type === 'FS' && !o.lag ? String(n) : `${n}${L.LINK_TYPES[o.type].short}${o.lag ? `${o.lag > 0 ? '+' : '-'}${Math.abs(o.lag)}${o.unit === 'c' ? 'к' : ''}` : ''}`; }).join('; ');
  const dateCell = (t, k) => { const x = after(t.id), moved = res.dates.has(t.id) && x[k] !== t[k]; return `<td class="num${moved ? ' pl-moved' : ''}"${moved ? ` title="было ${fmtDate(t[k])}"` : ''}>${isDate(x[k]) ? fmtDate(x[k]) : '—'}</td>`; };
  const asgLine = (a, dir) => {
    const [tone, l] = ASG_STATE[a.status] || ['idle', ''], due = (asgDates.get(a.id) || a).finish;
    const who = dir === 'out' ? asgTo(a).map(x => marksText(x)).join(', ') : (asgFrom(a) ? marksText(asgFrom(a)) : '—');
    return `<li><span>${dir === 'out' ? '→' : '←'} <b>${esc(who || '—')}</b> <span class="hint">${esc(a.note || a.title || '')}</span></span><span class="num">${isDate(due) ? fmtDate(due) : '—'}</span><span class="chip tone-${tone}">${esc(l)}</span></li>`;
  };
  const details = t => {
    const id = t.id, deps = L.depsOf(t).filter(f => numOf.has(f));
    const may2 = may && t.status !== 'done';
    const free = sections().filter(x => x.id !== id && !deps.includes(x.id)).sort((a, b) => numOf.get(a.id) - numOf.get(b.id));
    const out = asgs().filter(a => a.parentId === id), inc = asgs().filter(a => (a.toTaskIds || []).includes(id));
    return `<tr class="pl-det"><td colspan="9"><div class="pl-det-in">
      <div><h4>Предшественники строки ${numOf.get(id)} · ${esc(marksText(t))}</h4>
        <table class="pl-sub"><thead><tr><th>№</th><th>Раздел</th><th>Тип связи</th><th>Сдвиг</th><th>Если он сдвинется</th><th>Состояние</th><th></th></tr></thead><tbody>
        ${deps.map(f => { const a = after(f), o = L.linkOpts(t, f), b = brokenOf(f, id); return `<tr data-from="${esc(f)}" data-to="${esc(id)}"${b ? ' class="bad"' : ''}><td class="num">${numOf.get(f)}</td><td><b>${esc(marksText(a))}</b> <span class="hint">${fmtDate(a.start)}–${fmtDate(a.finish)}</span></td>
          <td>${sel(LINK_TYPE_OPTS(), o.type, 'data-f="type" aria-label="Тип связи"')}</td>
          <td class="pl-lag"><div><input type="number" step="1" min="-365" max="365" value="${o.lag}" data-f="lag" aria-label="Сдвиг"${may ? '' : ' disabled'}>${sel([['w', 'р.д.'], ['c', 'дн.']], o.unit, 'data-f="unit" aria-label="Какие дни"')}</div></td>
          <td>${sel([['0', 'двигать эту строку'], ['1', 'только предупреждать']], o.soft ? '1' : '0', 'data-f="soft" aria-label="Если он сдвинется"')}</td>
          <td>${b ? `<span class="chip bad">нарушена на ${b.days} ${b.unit === 'w' ? 'р.д.' : 'дн.'}</span>` : '<span class="chip ok">в норме</span>'}</td>
          <td>${may ? '<button class="btn ghostbtn sm" type="button" data-pl="del" title="Удалить связь" aria-label="Удалить связь">✕</button>' : ''}</td></tr>`; }).join('') || '<tr><td colspan="7" class="hint">Предшественников нет — строка начинается когда задано.</td></tr>'}
        ${may ? `<tr class="add"><td></td><td>${sel([['', '— добавить предшественника —'], ...free.map(x => [x.id, `${numOf.get(x.id)} · ${marksText(x)}`])], '', 'id="pl-a" aria-label="Предшественник"')}</td>
          <td>${sel(LINK_TYPE_OPTS(), 'FS', 'id="pl-at" aria-label="Тип связи"')}</td>
          <td class="pl-lag"><div><input type="number" id="pl-al" value="0" step="1" aria-label="Сдвиг">${sel([['w', 'р.д.'], ['c', 'дн.']], 'w', 'id="pl-au" aria-label="Какие дни"')}</div></td>
          <td>${sel([['0', 'двигать эту строку'], ['1', 'только предупреждать']], '0', 'id="pl-as" aria-label="Если он сдвинется"')}</td>
          <td colspan="2"><button class="btn sm" type="button" data-pl="add">+ Добавить</button></td></tr>` : ''}</tbody></table>
        ${may2 ? '' : t.status === 'done' ? '<p class="hint">Раздел принят — его даты не двигаются.</p>' : ''}</div>
      <div class="pl-det-side"><div><h4>Последователи</h4>${succOf(id).length ? `<ul class="pl-succ">${succOf(id).sort((a, b) => numOf.get(a.id) - numOf.get(b.id)).map(x => `<li><button class="linkbtn" type="button" data-pl="open" data-id="${esc(x.id)}">${numOf.get(x.id)} · ${esc(marksText(x))}</button> <span class="hint">${esc(L.linkLabel(L.linkOpts(x, id)))}</span></li>`).join('')}</ul>` : '<p class="hint">Никто не ждёт эту строку.</p>'}</div>
        <div><h4>Задания</h4>${out.length || inc.length ? `<ul class="pl-asg">${out.map(a => asgLine(a, 'out')).join('')}${inc.map(a => asgLine(a, 'in')).join('')}</ul><p class="hint">Задания идут внутри срока раздела и сдвигаются вместе с ним. Выдать и принять — на странице проекта.</p>` : '<p class="hint">Заданий нет.</p>'}</div></div>
    </div></td></tr>`;
  };
  const drawTable = () => {
    const rows = order.map(id => state.tasks.get(id)).filter(t => t && !t.deletedAt && isSection(t)).map(cur);
    const brokenTo = id => res.broken.filter(b => b.to === id).length;
    q('#pl-table').innerHTML = `<table class="tbl pl-tbl"><thead><tr><th class="num">№</th><th>Раздел</th><th>Начало</th><th>Окончание</th><th class="num" title="Рабочих дней">Длит.</th>
        <th title="Как в MS Project: номер строки, тип связи (ОН — обычный, его можно не писать; НН, ОО, НО), сдвиг в рабочих днях (+2, -1), «к» — календарных. Через точку с запятой.">Предшественники <span class="hint">3; 5НН+2</span></th><th>Последователи</th><th>Задания</th><th></th></tr></thead><tbody>
      ${rows.map(t => { const id = t.id, out = asgs().filter(a => a.parentId === id).length, inc = asgs().filter(a => (a.toTaskIds || []).includes(id)).length, nb = brokenTo(id), on = openId === id;
        return `<tr data-row="${esc(id)}" title="Двойной щелчок или правый — «Сведения о задаче»: предшественники как в MS Project" class="${nb ? 'bad' : ''}${on ? ' on' : ''}${t.status === 'done' ? ' done' : ''}"><td class="num">${numOf.get(id)}</td>
          <td><button class="linkbtn pl-name" type="button" data-pl="open" data-id="${esc(id)}" aria-expanded="${on}" title="Предшественники, последователи, задания">${on ? '▾' : '▸'} <b>${esc(marksText(t))}</b></button>${t.status === 'done' ? ' <span class="chip ok">принят</span>' : ''}</td>
          ${dateCell(t, 'start')}${dateCell(t, 'finish')}<td class="num">${dur(after(id))}</td>
          <td><div class="pl-predc"><input class="pl-pred" data-pred="${esc(id)}" value="${esc(L.predText(t, x => numOf.get(x) || 0))}" placeholder="—" aria-label="Предшественники строки ${numOf.get(id)}"${may ? '' : ' disabled'} spellcheck="false" autocomplete="off">${may ? `<button class="pl-predb" type="button" data-pl="pick" data-id="${esc(id)}" title="Выбрать из списка" aria-label="Выбрать предшественников строки ${numOf.get(id)} из списка" aria-haspopup="listbox">▾</button>` : ''}</div></td>
          <td class="hint">${esc(succText(id))}</td>
          <td>${out || inc ? `<button class="linkbtn pl-asgc" type="button" data-pl="open" data-id="${esc(id)}" title="Выдаёт заданий: ${out} · получает: ${inc}">${out ? `↗${out}` : ''}${out && inc ? ' ' : ''}${inc ? `↘${inc}` : ''}</button>` : ''}</td>
          <td>${nb ? `<span class="chip bad">нарушено: ${nb}</span>` : res.dates.has(id) ? '<span class="chip soft">сдвинется</span>' : ''}</td></tr>${on ? details(t) : ''}`; }).join('')
      || '<tr><td colspan="9" class="hint">В проекте нет разделов.</td></tr>'}</tbody></table>`;
  };
  const drawAll = () => {
    numOf = numbers();
    recompute();
    root.querySelectorAll('[data-pm]').forEach(x => x.classList.toggle('on', x.dataset.pm === plan.mode));
    q('#pl-keep').checked = plan.keepStarted;
    const list = sections(), end0 = linkEnd(linkTasksOf(pid).filter(isSection)), end1 = linkEnd(list.map(t => after(t.id)));
    const n = res.dates.size, nb = res.broken.length, nl = list.reduce((k, t) => k + L.depsOf(t).filter(f => numOf.has(f)).length, 0);
    q('#pl-sum').innerHTML = `${list.length} ${plural(list.length, 'раздел', 'раздела', 'разделов')} · ${nl} ${plural(nl, 'связь', 'связи', 'связей')} · ${n ? `<b>сдвинется ${n} ${plural(n, 'раздел', 'раздела', 'разделов')}</b>${asgDates.size ? ` и ${asgDates.size} ${plural(asgDates.size, 'задание', 'задания', 'заданий')} с ними` : ''}` : 'даты не меняются'}`
      + `${end0 && end1 && end0 !== end1 ? ` · сдача проекта ${fmtDate(end0)} → <b>${fmtDate(end1)}</b>` : end1 ? ` · сдача проекта ${fmtDate(end1)}` : ''}`
      + ` · ${nb ? `<span class="chip bad">нарушено: ${nb}</span>` : '<span class="chip ok">нарушений нет</span>'}`;
    q('#pl-note').innerHTML = (chains.count ? `<p class="pl-chain">${chains.count} ${plural(chains.count, 'связь шла', 'связи шли', 'связей шли')} через задания — теперь это прямые связи разделов (НН со сдвигом до срока задания). Сохранится по «Подтвердить график».</p>` : '')
      + (err ? `<p class="pl-err" role="alert">${esc(err)}</p>` : '');
    const marks = new Map();
    for (const a of asgs()) { const due = (asgDates.get(a.id) || a).finish; if (!isDate(due)) continue; if (!marks.has(a.parentId)) marks.set(a.parentId, []); marks.get(a.parentId).push({ date: due, done: a.status === 'done', late: asgLate(a), title: `${a.title || 'Задание'}${a.note ? ` · ${a.note}` : ''}` }); }
    q('#pl-prev').innerHTML = linksPreviewSvg(list, res, { num: id => numOf.get(id), marks });
    drawTable();
  };
  drawAll();

  const setPred = (id, text) => {
    const t = cur(state.tasks.get(id)), n = numOf.get(id);
    const r = L.parsePred(text, idOfNum, t);
    if (r.error) { err = `Строка ${n}: ${r.error}`; drawAll(); return; }
    if (r.deps.includes(id)) { err = `Строка ${n} не может ждать саму себя.`; drawAll(); return; }
    const hidden = L.depsOf(t).filter(x => !numOf.has(x)); // links outside the window's rows stay as they are
    const byId = new Map(all().map(x => [x.id, x]));
    let mine = { ...t, dependsOn: [...hidden] };
    for (const d of r.deps) {
      byId.set(id, mine);
      if (L.wouldCycle(id, d, byId)) { err = `Строка ${n}: так получится круг — строка ${numOf.get(d)} уже ждёт эту через другие.`; drawAll(); return; }
      mine = { ...mine, dependsOn: [...mine.dependsOn, d] };
    }
    edit(id, d => { d.dependsOn = [...hidden, ...r.deps]; d.depOpts = { ...Object.fromEntries(hidden.filter(h => d.depOpts[h]).map(h => [h, d.depOpts[h]])), ...r.depOpts }; });
    err = ''; drawAll();
  };
  // 4.87: the predecessors of a row as a list to tick (▾ in the cell): a tick — a link «конец → начало», no tick — no link.
  // The type and the shift of each — in «Сведения о задаче» (double or right click on the row).
  const pop = { el: null };
  const closePop = () => { pop.el?.remove(); pop.el = null; };
  const placePop = (el, x, y) => { document.body.append(el); const r = el.getBoundingClientRect(); el.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`; el.style.top = `${y + r.height > innerHeight - 8 ? Math.max(8, y - r.height - 4) : y}px`; pop.el = el; };
  const cycleErr = (id, list) => {
    const byId = new Map(all().map(x => [x.id, x]));
    const t = cur(state.tasks.get(id));
    let mine = { ...t, dependsOn: L.depsOf(t).filter(x => !numOf.has(x)) };
    for (const d of list) { byId.set(id, mine); if (L.wouldCycle(id, d, byId)) return `так получится круг — строка ${numOf.get(d)} уже ждёт строку ${numOf.get(id)} через другие`; mine = { ...mine, dependsOn: [...mine.dependsOn, d] }; }
    return '';
  };
  const openPick = (id, anchor) => {
    closePop();
    const t = cur(state.tasks.get(id)), deps = new Set(L.depsOf(t));
    const rows = sections().filter(x => x.id !== id).sort((a, b) => numOf.get(a.id) - numOf.get(b.id));
    const el = document.createElement('div');
    el.className = 'pl-pick'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', `Предшественники строки ${numOf.get(id)}`);
    el.innerHTML = `<div class="pl-pick-h">Предшественники · <b>${numOf.get(id)} ${esc(marksText(t))}</b></div><input type="search" class="pl-pick-q" placeholder="Найти: номер или раздел" aria-label="Найти раздел">
      <div class="pl-pick-l" role="listbox" aria-multiselectable="true">${rows.map(x => { const on = deps.has(x.id), o = on ? L.linkOpts(t, x.id) : null;
        return `<label class="pl-pick-i" data-s="${esc(`${numOf.get(x.id)} ${marksText(x)}`.toLowerCase())}"><input type="checkbox" data-pick="${esc(x.id)}"${on ? ' checked' : ''}><span class="num">${numOf.get(x.id)}</span><span class="pl-pick-n">${esc(marksText(x))}</span>${o && (o.type !== 'FS' || o.lag) ? `<span class="hint">${esc(L.linkLabel(o))}</span>` : ''}</label>`; }).join('') || '<p class="hint">Других разделов нет.</p>'}</div>
      <p class="neg pl-pick-err" role="alert"></p><div class="pl-pick-f"><span class="hint">Тип и сдвиг — «Сведения о задаче»</span><button class="btn ghostbtn sm" type="button" data-pp="info">Сведения…</button><button class="btn sm" type="button" data-pp="done">Готово</button></div>`;
    const r = anchor.getBoundingClientRect();
    placePop(el, r.left, r.bottom + 4);
    el.querySelector('.pl-pick-q').focus();
    el.addEventListener('input', e => { if (!e.target.matches('.pl-pick-q')) return; const v = e.target.value.trim().toLowerCase(); el.querySelectorAll('.pl-pick-i').forEach(i => { i.hidden = !!v && !i.dataset.s.includes(v); }); });
    el.addEventListener('change', e => {
      const f = e.target.dataset.pick;
      if (!f) return;
      const now = L.depsOf(cur(state.tasks.get(id))).filter(x => numOf.has(x));
      if (e.target.checked) {
        const c = cycleErr(id, [...now, f]);
        if (c) { e.target.checked = false; el.querySelector('.pl-pick-err').textContent = `Нельзя: ${c}.`; return; }
        edit(id, d => { d.dependsOn = [...d.dependsOn, f]; d.depOpts[f] = { type: 'FS', lag: 0, unit: 'w', soft: false }; });
      } else edit(id, d => { d.dependsOn = d.dependsOn.filter(x => x !== f); delete d.depOpts[f]; });
      el.querySelector('.pl-pick-err').textContent = '';
      err = ''; drawAll();
    });
    el.addEventListener('click', e => { const k = e.target.closest('[data-pp]')?.dataset.pp; if (k === 'done') closePop(); if (k === 'info') { closePop(); openInfo(id); } });
    el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closePop(); anchor.focus?.(); } });
  };
  // The menu of the right click on a row.
  const openMenu = (id, x, y) => {
    closePop();
    const el = document.createElement('div');
    el.className = 'menu pl-ctx'; el.setAttribute('role', 'menu');
    el.innerHTML = `<button role="menuitem" type="button" data-pp="info"><b>Сведения о задаче…</b><small>предшественники: тип связи и сдвиг — как в MS Project</small></button>
      ${may ? '<button role="menuitem" type="button" data-pp="pick"><b>Выбрать предшественников…</b><small>список с галками</small></button>' : ''}
      <button role="menuitem" type="button" data-pp="open"><b>${openId === id ? 'Свернуть подробности' : 'Подробности строки'}</b><small>последователи и задания</small></button>`;
    placePop(el, x, y);
    el.querySelector('button')?.focus();
    el.addEventListener('click', e => {
      const k = e.target.closest('[data-pp]')?.dataset.pp;
      if (!k) return;
      closePop();
      if (k === 'info') openInfo(id);
      else if (k === 'pick') { const b = q(`.pl-predb[data-id="${CSS.escape(id)}"]`); if (b) openPick(id, b); }
      else { openId = openId === id ? '' : id; drawTable(); }
    });
    el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closePop(); } });
  };
  // «Сведения о задаче» — the window of one row as in MS Project: a table of predecessors (Ид., Название задачи, Тип,
  // Запаздывание); the last row is empty — choose a section there to add one. «ОК» puts it into the draft.
  const openInfo = id => {
    const t = cur(state.tasks.get(id)), n0 = numOf.get(id), x0 = after(id);
    const others = sections().filter(x => x.id !== id).sort((a, b) => numOf.get(a.id) - numOf.get(b.id));
    let rows = L.depsOf(t).filter(f => numOf.has(f)).map(f => ({ f, ...L.linkOpts(t, f) }));
    const ro = !may || t.status === 'done';
    const TYPES = Object.entries(L.LINK_TYPES).map(([k, v]) => [k, `${v.label} (${v.short})`]);
    const opt = (list, v) => list.map(([k, l]) => `<option value="${esc(k)}"${k === v ? ' selected' : ''}>${esc(l)}</option>`).join('');
    const rowHtml = (r, i) => `<tr data-i="${i}"><td><input class="ti-id num" type="number" min="1" value="${r.f ? numOf.get(r.f) : ''}" aria-label="Ид."${ro ? ' disabled' : ''}></td>
      <td><select class="ti-name" aria-label="Название задачи"${ro ? ' disabled' : ''}><option value=""></option>${opt(others.map(x => [x.id, `${numOf.get(x.id)} · ${marksText(x)}`]), r.f)}</select></td>
      <td><select class="ti-type" aria-label="Тип"${ro || !r.f ? ' disabled' : ''}>${opt(TYPES, r.type)}</select></td>
      <td><div class="ti-lagc"><input class="ti-lag num" type="number" min="-365" max="365" step="1" value="${r.f ? r.lag : ''}" aria-label="Запаздывание"${ro || !r.f ? ' disabled' : ''}><select class="ti-unit" aria-label="Какие дни"${ro || !r.f ? ' disabled' : ''}>${opt([['w', 'р.д.'], ['c', 'дн.']], r.unit)}</select></div></td>
      <td>${r.f && !ro ? '<button class="btn ghostbtn sm" type="button" data-ti="del" title="Удалить связь" aria-label="Удалить связь">✕</button>' : ''}</td></tr>`;
    const succ = succOf(id).sort((a, b) => numOf.get(a.id) - numOf.get(b.id));
    const { root: mr, q: mq, close: mclose } = openModal(`<form class="modal ti-modal" role="dialog" aria-modal="true" aria-labelledby="ti-t" novalidate>
      <div class="ti-head"><h2 id="ti-t">Сведения о задаче</h2><button class="btn ghostbtn sm" type="button" data-m="close" aria-label="Закрыть">✕</button></div>
      <div class="ti-tabs" role="tablist"><button type="button" role="tab" data-tt="gen" aria-selected="false">Общие</button><button type="button" role="tab" data-tt="pred" aria-selected="true">Предшественники</button><button type="button" role="tab" data-tt="succ" aria-selected="false">Последователи</button></div>
      <div class="ti-top"><label>Название: <input value="${esc(`${n0} · ${marksText(t)}`)}" readonly></label><label>Длительность: <input class="num" value="${dur(x0)} р.д." readonly></label></div>
      <div class="ti-pane" data-tp="gen" hidden><dl class="ti-dl"><dt>Начало</dt><dd>${isDate(x0.start) ? fmtDate(x0.start) : '—'}</dd><dt>Окончание</dt><dd>${isDate(x0.finish) ? fmtDate(x0.finish) : '—'}</dd><dt>Статус</dt><dd>${esc(STATUSES[t.status]?.label || t.status || '—')}</dd><dt>Исполнитель</dt><dd>${esc(executorOf(t)?.name || '—')}</dd></dl></div>
      <div class="ti-pane" data-tp="pred"><span class="hint">Предшественники:</span><div class="ti-grid"><table><thead><tr><th>Ид.</th><th>Название задачи</th><th>Тип</th><th>Запаздывание</th><th></th></tr></thead><tbody id="ti-rows"></tbody></table></div>
        <p class="hint">Запаздывание: +2 — через 2 дня после, −1 — с захлёстом на день. «р.д.» — рабочие дни, «дн.» — календарные.</p></div>
      <div class="ti-pane" data-tp="succ" hidden>${succ.length ? `<ul class="ti-succ">${succ.map(x => `<li><span class="num">${numOf.get(x.id)}</span> ${esc(marksText(x))} <span class="hint">${esc(L.linkLabel(L.linkOpts(x, id)))}</span></li>`).join('')}</ul>` : '<p class="hint">Эту строку никто не ждёт.</p>'}</div>
      <p class="neg" id="ti-err" role="alert"></p>
      <div class="modal-f">${ro ? '' : '<button class="btn primary" type="submit">ОК</button>'}<button class="btn" type="button" data-m="cancel">${ro ? 'Закрыть' : 'Отмена'}</button></div></form>`);
    const draw = () => { mq('#ti-rows').innerHTML = [...rows, ...(ro ? [] : [{ f: '', type: 'FS', lag: 0, unit: 'w', soft: false }])].map(rowHtml).join('') || '<tr><td colspan="5" class="hint">Предшественников нет.</td></tr>'; };
    draw();
    const setRow = (i, f) => {
      if (f && rows.some((r, j) => j !== i && r.f === f)) { mq('#ti-err').textContent = `Строка ${numOf.get(f)} уже есть в списке.`; draw(); return; }
      mq('#ti-err').textContent = '';
      if (i >= rows.length) { if (f) rows.push({ f, type: 'FS', lag: 0, unit: 'w', soft: false }); } else if (f) rows[i] = { ...rows[i], f }; else rows.splice(i, 1);
      draw();
      mq(`#ti-rows tr[data-i="${Math.min(i + 1, rows.length)}"] .ti-name`)?.focus();
    };
    mr.addEventListener('change', e => {
      const tr = e.target.closest('tr[data-i]'); if (!tr) return;
      const i = Number(tr.dataset.i);
      if (e.target.matches('.ti-name')) return setRow(i, e.target.value);
      if (e.target.matches('.ti-id')) { const f = idOfNum(Number(e.target.value)); if (e.target.value && (!f || f === id)) { mq('#ti-err').textContent = f === id ? 'Строка не может ждать саму себя.' : `Строки ${e.target.value} нет.`; return; } return setRow(i, f); }
      const r = rows[i]; if (!r) return;
      if (e.target.matches('.ti-type')) r.type = e.target.value;
      if (e.target.matches('.ti-lag')) r.lag = Math.max(-365, Math.min(365, Math.round(Number(e.target.value) || 0)));
      if (e.target.matches('.ti-unit')) r.unit = e.target.value === 'c' ? 'c' : 'w';
    });
    mr.addEventListener('click', e => {
      const tt = e.target.closest('[data-tt]')?.dataset.tt;
      if (tt) { mr.querySelectorAll('[data-tt]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tt === tt))); mr.querySelectorAll('[data-tp]').forEach(p => { p.hidden = p.dataset.tp !== tt; }); return; }
      if (e.target.closest('[data-ti="del"]')) { rows.splice(Number(e.target.closest('tr').dataset.i), 1); draw(); }
    });
    mr.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input.ti-id, input.ti-lag')) { e.preventDefault(); e.target.dispatchEvent(new Event('change', { bubbles: true })); } });
    mr.addEventListener('submit', e => {
      e.preventDefault();
      const list = rows.map(r => r.f);
      const c = cycleErr(id, list);
      if (c) { mq('#ti-err').textContent = `Нельзя: ${c}.`; return; }
      edit(id, d => {
        const hidden = d.dependsOn.filter(x => !numOf.has(x));
        d.dependsOn = [...hidden, ...list];
        d.depOpts = { ...Object.fromEntries(hidden.filter(h => d.depOpts[h]).map(h => [h, d.depOpts[h]])), ...Object.fromEntries(rows.map(r => [r.f, { type: r.type, lag: r.lag, unit: r.unit, soft: r.soft }])) };
      });
      err = ''; mclose(); drawAll();
    });
    setTimeout(() => mq('#ti-rows .ti-name')?.focus(), 30);
  };
  const offPop = e => {
    if (!root.isConnected) { closePop(); document.removeEventListener('mousedown', offPop, true); return; }
    if (pop.el && !pop.el.contains(e.target) && !e.target.closest?.('.pl-predb')) closePop();
  };
  document.addEventListener('mousedown', offPop, true);
  root.addEventListener('dblclick', e => { const tr = e.target.closest('tr[data-row]'); if (!tr || e.target.closest('input, select, button')) return; e.preventDefault(); openInfo(tr.dataset.row); });
  root.addEventListener('contextmenu', e => { const tr = e.target.closest('tr[data-row]'); if (!tr) return; e.preventDefault(); e.stopPropagation(); openMenu(tr.dataset.row, e.clientX, e.clientY); });
  const fieldOf = (tr, f) => tr.querySelector(`[data-f="${f}"]`);
  const fromRow = tr => ({ type: fieldOf(tr, 'type').value, lag: Math.max(-365, Math.min(365, Math.round(Number(fieldOf(tr, 'lag').value) || 0))), unit: fieldOf(tr, 'unit').value === 'c' ? 'c' : 'w', soft: fieldOf(tr, 'soft').value === '1' });
  const finish = () => { closePop(); if (page) { draft.clear(); touched = false; chains = { changes: new Map(), count: 0 }; err = ''; } else close(); };
  root.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches?.('.pl-pred, .pl-sub input')) { e.preventDefault(); e.target.blur(); } });
  root.addEventListener('change', e => {
    if (e.target.id === 'pl-proj') {
      if (touched) { e.target.value = pid; return toast('Сначала подтвердите или отмените изменения в этом проекте.', true); }
      if (page) { linksPage = openProjectLinks(e.target.value, mount); return; }
      close(); openProjectLinks(e.target.value); return;
    }
    if (e.target.id === 'pl-keep') { plan = { ...plan, keepStarted: e.target.checked }; touched = true; drawAll(); return; }
    if (e.target.dataset.pred) { setPred(e.target.dataset.pred, e.target.value); return; }
    const tr = e.target.closest('.pl-sub tr[data-to]');
    if (tr && e.target.dataset.f) { edit(tr.dataset.to, d => { d.depOpts[tr.dataset.from] = fromRow(tr); }); drawAll(); }
  });
  root.addEventListener('click', async e => {
    const pm = e.target.closest('[data-pm]');
    if (pm && !pm.disabled) { plan = { ...plan, mode: pm.dataset.pm }; touched = true; drawAll(); return; }
    const btn = e.target.closest('[data-pl]'), k = btn?.dataset.pl;
    if (!k) return;
    if (k === 'open') { openId = openId === btn.dataset.id ? '' : btn.dataset.id; drawTable(); return; }
    if (k === 'pick') { if (pop.el?.classList.contains('pl-pick')) { closePop(); return; } openPick(btn.dataset.id, btn.closest('.pl-predc') || btn); return; }
    if (k === 'del') { const tr = btn.closest('tr[data-to]'); edit(tr.dataset.to, d => { d.dependsOn = d.dependsOn.filter(x => x !== tr.dataset.from); delete d.depOpts[tr.dataset.from]; }); drawAll(); return; }
    if (k === 'add') {
      const a = q('#pl-a').value, b = openId;
      if (!a || !b) return toast('Выберите предшественника.', true);
      const byId = new Map(all().map(t => [t.id, t]));
      if (L.wouldCycle(b, a, byId)) return toast('Так получится круг: эти разделы уже ждут друг друга через другие.', true);
      edit(b, d => { d.dependsOn.push(a); d.depOpts[a] = { type: q('#pl-at').value, lag: Math.max(-365, Math.min(365, Math.round(Number(q('#pl-al').value) || 0))), unit: q('#pl-au').value === 'c' ? 'c' : 'w', soft: q('#pl-as').value === '1' }; });
      drawAll(); return;
    }
    if (k === 'max') { const box = q('.links-modal'), on = !box.classList.contains('max'); box.classList.toggle('max', on); saveLocal('linksMax', on); if (!on) { const sz = loadLocal('linksSize', null); box.style.width = sz ? `${sz.w}px` : ''; box.style.height = sz ? `${sz.h}px` : ''; } else { box.style.width = ''; box.style.height = ''; } return; }
    if (k === 'detach') {
      if (touched) return toast('Сначала подтвердите или отмените изменения — потом откройте окно отдельно.', true);
      close(); const r = await api.windowOpen?.({ kind: 'links', id: pid, title: `Связи · ${p.name}` });
      if (r && r.ok === false) { toast(r.message || 'Окно не открылось.', true); openProjectLinks(pid); }
      return;
    }
    if (k === 'dock') { linksPage = null; api.windowDock?.({ kind: 'links', id: pid }); return; }
    if (k === 'cancel') { closePop(); close(); return; } // a separate window closes too; nothing is saved
    if (k === 'ok') {
      const ops = linkWriteOps(draft, new Map([...res.dates, ...asgDates]), 'перестроено по связям проекта');
      const old = linkPlanOf(p);
      if (old.mode !== plan.mode || old.keepStarted !== plan.keepStarted) ops.push(op.update('projects', pid, { linkPlan: { ...plan } }));
      const n = res.dates.size;
      finish();
      if (!ops.length) { toast('Ничего не изменилось.'); if (page) drawAll(); return; }
      await write(ops, `График «${p.name}» перестроен по связям${n ? `: сдвинуто ${n} ${plural(n, 'раздел', 'раздела', 'разделов')}` : ''}`);
      if (page) drawAll();
    }
  });
  if (!page) setTimeout(() => q('.pl-pred:not([disabled])')?.focus(), 40);
  // In a separate window the data comes again after every change: the draft stays, the rest is drawn anew.
  return { pid, refresh: () => { if (root.isConnected) drawAll(); } };
}
// The page of a «Связи проекта» window (?w=links:<project>).
function renderLinksPage() {
  const app = $('#app');
  if (!linksPage || !app.querySelector('.links-page')) linksPage = openProjectLinks(SOLO.id, app) || null;
  else linksPage.refresh();
}

// The preview inside «Связи проекта»: each card's bar where it will be, the old place dashed, the links drawn.
function linksPreviewSvg(all, res, { num = null, marks = null } = {}) {
  const rows = all.map(t => ({ t, x: { ...t, ...(res.dates.get(t.id) || {}) } })).filter(r => isDate(r.x.start) && isDate(r.x.finish))
    .sort((a, b) => String(a.x.start).localeCompare(String(b.x.start)) || String(a.x.finish).localeCompare(String(b.x.finish)));
  if (!rows.length) return '<p class="hint">У задач проекта нет дат — показать график нечего.</p>';
  const dates = rows.flatMap(r => [r.t.start, r.t.finish, r.x.start, r.x.finish]).filter(isDate);
  const from = addDays(dates.reduce((m, d) => (d < m ? d : m)), -2), to = addDays(dates.reduce((m, d) => (d > m ? d : m)), 3);
  const days = dayNum(to) - dayNum(from) + 1;
  const W = 960, NW = 170, TW = W - NW - 16, RH = 26, HH = 22, H = HH + rows.length * RH + 6;
  const X = d => NW + ((dayNum(d) - dayNum(from)) / days) * TW, X2 = d => X(addDays(d, 1));
  const idx = new Map(rows.map((r, i) => [r.t.id, i])), Y = i => HH + i * RH + RH / 2;
  const broken = new Set(res.broken.map(b => `${b.from}>${b.to}`));
  let grid = '';
  for (let d = from, k = 0; d <= to && k < 400; d = addDays(d, 1), k++) {
    if (L.Cal.dayInfo(d).off) grid += `<rect class="pv-off" x="${X(d)}" y="${HH}" width="${Math.max(0.5, X2(d) - X(d))}" height="${H - HH}"/>`;
    if (new Date(d + 'T00:00:00').getDay() === 1 && days <= 200) grid += `<text class="pv-d" x="${X(d) + 2}" y="14">${fmtDate(d).slice(0, 5)}</text><line class="pv-w" x1="${X(d)}" x2="${X(d)}" y1="${HH - 4}" y2="${H}"/>`;
  }
  if (state.today >= from && state.today <= to) grid += `<line class="pv-today" x1="${X(state.today)}" x2="${X(state.today)}" y1="0" y2="${H}"/>`;
  let bars = '', lines = '';
  rows.forEach((r, i) => {
    const y = HH + i * RH + 6, moved = res.dates.has(r.t.id);
    bars += `<text class="pv-n" x="8" y="${y + 11}">${num && num(r.t.id) ? `${num(r.t.id)} · ` : ''}${esc(marksText(r.t).slice(0, 22))}</text>`;
    if (moved && isDate(r.t.start) && isDate(r.t.finish)) bars += `<rect class="pv-old" x="${X(r.t.start)}" y="${y}" width="${Math.max(2, X2(r.t.finish) - X(r.t.start))}" height="14" rx="3"><title>Было: ${fmtDate(r.t.start)}–${fmtDate(r.t.finish)}</title></rect>`;
    bars += `<rect class="pv-bar${moved ? ' moved' : ''}${r.t.status === 'done' ? ' done' : ''}" x="${X(r.x.start)}" y="${y}" width="${Math.max(2, X2(r.x.finish) - X(r.x.start))}" height="14" rx="3"><title>${esc(marksText(r.t))}: ${fmtDate(r.x.start)}–${fmtDate(r.x.finish)}${moved ? ` (было ${fmtDate(r.t.start)}–${fmtDate(r.t.finish)})` : ''}</title></rect>`;
  });
  // 4.63: the section's assignments — small diamonds on its bar at their due dates.
  if (marks) rows.forEach((r, i) => { for (const m of marks.get(r.t.id) || []) { if (m.date < from || m.date > to) continue; const cx = (X(m.date) + X2(m.date)) / 2, cy = HH + i * RH + 13;
    bars += `<path class="pv-asg${m.done ? ' done' : m.late ? ' late' : ''}" d="M${cx} ${cy - 5}L${cx + 5} ${cy}L${cx} ${cy + 5}L${cx - 5} ${cy}Z"><title>${esc(m.title)} — до ${fmtDate(m.date)}</title></path>`; } });
  for (const r of rows) for (const f of L.depsOf(r.t)) {
    if (!idx.has(f)) continue;
    const a = rows[idx.get(f)].x, b = r.x, o = L.linkOpts(r.t, f), y1 = Y(idx.get(f)), y2 = Y(idx.get(r.t.id));
    const bad = broken.has(`${f}>${r.t.id}`);
    lines += `<path class="pv-l${bad ? ' bad' : ''}${o.soft ? ' soft' : ''}" d="${linkPath(o.type, X(a.start), X2(a.finish), y1, X(b.start), X2(b.finish), y2)}" marker-end="url(#pv-${bad ? 'bad' : 'ar'})"/>`;
  }
  return `<svg class="pv" viewBox="0 0 ${W} ${H}" role="img" aria-label="Предпросмотр графика проекта">
    <defs><marker id="pv-ar" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L8 4L0 8z" class="pv-head"/></marker>
    <marker id="pv-bad" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L8 4L0 8z" class="pv-head bad"/></marker></defs>
    ${grid}${bars}${lines}</svg><div class="pv-key hint"><span class="pv-k old"></span>было <span class="pv-k moved"></span>станет <span class="pv-k bad"></span>нарушенная связь${marks ? ' <span class="pv-k asg"></span>задание в разделе' : ''}</div>`;
}
// The route of a link line between two bars (x — left/right edges), by its type.
function linkPath(type, aL, aR, y1, bL, bR, y2) {
  if (type === 'SS') { const x = Math.min(aL, bL) - 8; return `M${aL} ${y1} H${x} V${y2} H${bL - 2}`; }
  if (type === 'FF') { const x = Math.max(aR, bR) + 8; return `M${aR} ${y1} H${x} V${y2} H${bR + 2}`; }
  if (type === 'SF') { const m = (y1 + y2) / 2; return `M${aL} ${y1} H${aL - 8} V${m} H${bR + 9} V${y2} H${bR + 2}`; }
  return bL - aR >= 14 ? `M${aR} ${y1} H${aR + 7} V${y2} H${bL - 2}` : `M${aR} ${y1} h7 V${(y1 + y2) / 2} H${bL - 9} V${y2} H${bL - 2}`;
}

onAct({
  'g-links': () => openProjectLinks(state.ganttFilter?.project || ''),
  'link-edit': ({ el }) => openLinkDialog(el.dataset.from, el.dataset.to),
  'dep-opt': ({ id }) => openLinkDialog(id, state.drawer.id, { draft: true }),
});
// A click on a link line opens its window (the right click still takes the link away).
document.addEventListener('click', e => {
  const p = e.target.closest?.('#gantt .tl-links path.hit[data-to]');
  if (!p) return;
  e.preventDefault(); e.stopPropagation();
  openLinkDialog(p.dataset.from, p.dataset.to);
}, true);
