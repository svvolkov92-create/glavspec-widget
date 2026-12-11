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
  if (t.status === 'done') return 'карточка принята';
  if (plan.keepStarted && t.status !== 'not_started') return 'карточка уже в работе';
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
    if (draft) { q('#lk-prev').innerHTML = '<span class="hint">Сохранится вместе с карточкой. Перестроить график по связям — в окне «Связи…» над диаграммой.</span>'; return; }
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

/* ---------- «Связи проекта»: every link in one table, the schedule previewed live, «Подтвердить график» ---------- */
function openProjectLinks(pid) {
  const projects = liveProjects();
  // without a project chosen over the chart: the first one that has links
  if (!pid || !state.projects.has(pid)) pid = projects.find(p => linkTasksOf(p.id).some(t => L.depsOf(t).length))?.id || projects[0]?.id;
  if (!pid) return toast('Нет проектов.', true);
  const may = canEditFields();
  const p = state.projects.get(pid);
  let plan = linkPlanOf(p);
  const draft = new Map(); // id → { dependsOn, depOpts } — only the cards whose links were touched
  const cur = t => ({ ...t, ...(draft.get(t.id) || {}) });
  const list = () => linkTasksOf(pid).map(cur);
  const links = () => list().flatMap(t => L.depsOf(t).filter(f => state.tasks.has(f)).map(f => ({ from: f, to: t.id, o: L.linkOpts(t, f) })));
  const edit = (to, fn) => { const t = cur(state.tasks.get(to)); const d = { dependsOn: [...L.depsOf(t)], depOpts: { ...(t.depOpts || {}) } }; fn(d); draft.set(to, d); };
  const { root, q, close } = openModal(`<div class="modal links-modal" role="dialog" aria-modal="true" aria-labelledby="pl-t">
    <div class="pl-head"><h2 id="pl-t">Связи проекта</h2>
      <select id="pl-proj" aria-label="Проект">${(projects.some(x => x.id === pid) ? projects : [state.projects.get(pid), ...projects]).map(x => `<option value="${esc(x.id)}"${x.id === pid ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
    <div class="pl-sum" id="pl-sum"></div>
    <div class="pl-prev" id="pl-prev"></div>
    <div class="pl-table" id="pl-table"></div>
    <div class="modal-f pl-foot"><span class="vm-h">График сам</span>
      <div class="seg" role="group" aria-label="Как график следует связям">${LINK_MODES.map(([k, l]) => `<button class="btn sm" type="button" data-pm="${k}"${may ? '' : ' disabled'}>${l}</button>`).join('')}</div>
      <label class="chk"><input type="checkbox" id="pl-keep"${may ? '' : ' disabled'}> не двигать карточки «в работе»</label>
      <span class="spacer"></span><button class="btn" type="button" data-m="cancel">${may ? 'Отмена' : 'Закрыть'}</button>${may ? '<button class="btn primary" type="button" data-pl="ok">Подтвердить график</button>' : ''}</div></div>`);
  let res = null;
  const recompute = () => { res = L.schedule(list(), { ...plan, today: state.today }); };
  const after = id => { const t = cur(state.tasks.get(id)); return { ...t, ...(res.dates.get(id) || {}) }; };
  const brokenOf = (f, t) => res.broken.find(x => x.from === f && x.to === t);
  const sel = (opts, v, attrs) => `<select ${attrs}${may ? '' : ' disabled'}>${opts.map(([k, l]) => `<option value="${esc(k)}"${k === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const cardOpts = () => list().filter(t => t.status !== 'done').sort((x, y) => String(x.start).localeCompare(String(y.start)));
  const state1 = (f, t) => { const b = brokenOf(f, t); return b ? `<span class="chip bad">нарушена на ${b.days} ${b.unit === 'w' ? 'р.д.' : 'дн.'}</span>` : '<span class="chip ok">в норме</span>'; };
  const drawTable = () => {
    const L1 = links().sort((x, y) => String(after(x.from).start).localeCompare(String(after(y.from).start)));
    const name = id => { const t = after(id); return `<b>${esc(marksText(t))}</b> <span class="hint">${fmtDate(t.start)}–${fmtDate(t.finish)}</span>`; };
    q('#pl-table').innerHTML = `<table class="tbl pl-tbl"><thead><tr><th>Предшественник</th><th>Тип</th><th>Сдвиг</th><th>Последователь</th><th>При сдвиге</th><th>Состояние</th><th></th></tr></thead><tbody>
      ${L1.map(({ from, to, o }) => `<tr data-from="${esc(from)}" data-to="${esc(to)}" class="${brokenOf(from, to) ? 'bad' : ''}"><td data-n="from">${name(from)}</td>
        <td>${sel(Object.entries(L.LINK_TYPES).map(([k, v]) => [k, v.label]), o.type, 'data-f="type" aria-label="Тип"')}</td>
        <td class="pl-lag"><div><input type="number" step="1" min="-365" max="365" value="${o.lag}" data-f="lag" aria-label="Сдвиг"${may ? '' : ' disabled'}>${sel([['w', 'р.д.'], ['c', 'дн.']], o.unit, 'data-f="unit" aria-label="Дни"')}</div></td>
        <td data-n="to">${name(to)}</td>
        <td>${sel([['0', 'двигать'], ['1', 'только предупреждать']], o.soft ? '1' : '0', 'data-f="soft" aria-label="При сдвиге"')}</td>
        <td data-n="st">${state1(from, to)}</td><td>${may ? `<button class="btn ghostbtn sm" type="button" data-pl="del" title="Удалить связь" aria-label="Удалить связь">✕</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="hint">В проекте пока нет связей — добавьте первую строкой ниже или протяните точку на конце полосы к другой полосе.</td></tr>'}
      ${may ? `<tr class="add"><td>${sel([['', '— кто —'], ...cardOpts().map(t => [t.id, marksText(t)])], '', 'id="pl-a" aria-label="Предшественник"')}</td>
        <td>${sel(Object.entries(L.LINK_TYPES).map(([k, v]) => [k, v.label]), 'FS', 'id="pl-at" aria-label="Тип"')}</td>
        <td class="pl-lag"><div><input type="number" id="pl-al" value="0" step="1" aria-label="Сдвиг">${sel([['w', 'р.д.'], ['c', 'дн.']], 'w', 'id="pl-au" aria-label="Дни"')}</div></td>
        <td>${sel([['', '— кто ждёт —'], ...cardOpts().map(t => [t.id, marksText(t)])], '', 'id="pl-b" aria-label="Последователь"')}</td>
        <td>${sel([['0', 'двигать'], ['1', 'только предупреждать']], '0', 'id="pl-as" aria-label="При сдвиге"')}</td>
        <td colspan="2"><button class="btn sm" type="button" data-pl="add">+ Добавить</button></td></tr>` : ''}</tbody></table>`;
  };
  const drawState = () => {
    root.querySelectorAll('#pl-table tr[data-to]').forEach(tr => {
      const f = tr.dataset.from, t = tr.dataset.to;
      tr.classList.toggle('bad', !!brokenOf(f, t));
      tr.querySelector('[data-n="st"]').innerHTML = state1(f, t);
      for (const [n, id] of [['from', f], ['to', t]]) { const x = after(id); tr.querySelector(`[data-n="${n}"] .hint`).textContent = `${fmtDate(x.start)}–${fmtDate(x.finish)}`; }
    });
  };
  const drawAll = (table = false) => {
    recompute();
    root.querySelectorAll('[data-pm]').forEach(x => x.classList.toggle('on', x.dataset.pm === plan.mode));
    q('#pl-keep').checked = plan.keepStarted;
    const all = list(), end0 = linkEnd(linkTasksOf(pid)), end1 = linkEnd(all.map(t => after(t.id)));
    const n = res.dates.size, nb = res.broken.length, nl = links().length;
    q('#pl-sum').innerHTML = `${nl} ${plural(nl, 'связь', 'связи', 'связей')} · ${n ? `<b>сдвинется ${n} ${plural(n, 'карточка', 'карточки', 'карточек')}</b>` : 'даты не меняются'}`
      + `${end0 && end1 && end0 !== end1 ? ` · сдача проекта ${fmtDate(end0)} → <b>${fmtDate(end1)}</b>` : end1 ? ` · сдача проекта ${fmtDate(end1)}` : ''}`
      + ` · ${nb ? `<span class="chip bad">нарушено: ${nb}</span>` : '<span class="chip ok">нарушений нет</span>'}`;
    q('#pl-prev').innerHTML = linksPreviewSvg(all, res);
    if (table) drawTable(); else drawState();
  };
  drawAll(true);
  const fieldOf = (tr, f) => tr.querySelector(`[data-f="${f}"]`);
  const fromRow = tr => ({ type: fieldOf(tr, 'type').value, lag: Math.max(-365, Math.min(365, Math.round(Number(fieldOf(tr, 'lag').value) || 0))), unit: fieldOf(tr, 'unit').value === 'c' ? 'c' : 'w', soft: fieldOf(tr, 'soft').value === '1' });
  const onRow = e => {
    const tr = e.target.closest('#pl-table tr[data-to]');
    if (!tr || !e.target.dataset.f) return;
    edit(tr.dataset.to, d => { d.depOpts[tr.dataset.from] = fromRow(tr); });
    drawAll(false);
  };
  root.addEventListener('input', onRow);
  root.addEventListener('change', e => {
    if (e.target.id === 'pl-proj') { close(); openProjectLinks(e.target.value); return; }
    if (e.target.id === 'pl-keep') { plan = { ...plan, keepStarted: e.target.checked }; drawAll(false); return; }
    onRow(e);
  });
  root.addEventListener('click', e => {
    const pm = e.target.closest('[data-pm]');
    if (pm && !pm.disabled) { plan = { ...plan, mode: pm.dataset.pm }; drawAll(false); return; }
    const k = e.target.closest('[data-pl]')?.dataset.pl;
    if (k === 'del') {
      const tr = e.target.closest('tr[data-to]');
      edit(tr.dataset.to, d => { d.dependsOn = d.dependsOn.filter(x => x !== tr.dataset.from); delete d.depOpts[tr.dataset.from]; });
      drawAll(true);
    } else if (k === 'add') {
      const a = q('#pl-a').value, b = q('#pl-b').value;
      if (!a || !b) return toast('Выберите обе карточки: кто и кто его ждёт.', true);
      if (a === b) return toast('Карточка не может ждать саму себя.', true);
      const byId = new Map(list().map(t => [t.id, t]));
      if (L.depsOf(byId.get(b)).includes(a)) return toast('Такая связь уже есть — поправьте её в строке выше.', true);
      if (L.wouldCycle(b, a, byId)) return toast('Так получится круг: эти работы уже ждут друг друга через другие.', true);
      edit(b, d => { d.dependsOn.push(a); d.depOpts[a] = { type: q('#pl-at').value, lag: Math.round(Number(q('#pl-al').value) || 0), unit: q('#pl-au').value === 'c' ? 'c' : 'w', soft: q('#pl-as').value === '1' }; });
      drawAll(true);
    } else if (k === 'ok') {
      const ops = linkWriteOps(draft, res.dates, 'перестроено по связям проекта');
      const old = linkPlanOf(p);
      if (old.mode !== plan.mode || old.keepStarted !== plan.keepStarted) ops.push(op.update('projects', pid, { linkPlan: { ...plan } }));
      close();
      if (!ops.length) return toast('Ничего не изменилось.');
      const n = res.dates.size;
      write(ops, `График «${p.name}» перестроен по связям${n ? `: сдвинуто ${n} ${plural(n, 'карточка', 'карточки', 'карточек')}` : ''}`);
    }
  });
}

// The preview inside «Связи проекта»: each card's bar where it will be, the old place dashed, the links drawn.
function linksPreviewSvg(all, res) {
  const rows = all.map(t => ({ t, x: { ...t, ...(res.dates.get(t.id) || {}) } })).filter(r => isDate(r.x.start) && isDate(r.x.finish))
    .sort((a, b) => String(a.x.start).localeCompare(String(b.x.start)) || String(a.x.finish).localeCompare(String(b.x.finish)));
  if (!rows.length) return '<p class="hint">У карточек проекта нет дат — показать график нечего.</p>';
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
    bars += `<text class="pv-n" x="8" y="${y + 11}">${esc(marksText(r.t).slice(0, 22))}</text>`;
    if (moved && isDate(r.t.start) && isDate(r.t.finish)) bars += `<rect class="pv-old" x="${X(r.t.start)}" y="${y}" width="${Math.max(2, X2(r.t.finish) - X(r.t.start))}" height="14" rx="3"><title>Было: ${fmtDate(r.t.start)}–${fmtDate(r.t.finish)}</title></rect>`;
    bars += `<rect class="pv-bar${moved ? ' moved' : ''}${r.t.status === 'done' ? ' done' : ''}" x="${X(r.x.start)}" y="${y}" width="${Math.max(2, X2(r.x.finish) - X(r.x.start))}" height="14" rx="3"><title>${esc(marksText(r.t))}: ${fmtDate(r.x.start)}–${fmtDate(r.x.finish)}${moved ? ` (было ${fmtDate(r.t.start)}–${fmtDate(r.t.finish)})` : ''}</title></rect>`;
  });
  for (const r of rows) for (const f of L.depsOf(r.t)) {
    if (!idx.has(f)) continue;
    const a = rows[idx.get(f)].x, b = r.x, o = L.linkOpts(r.t, f), y1 = Y(idx.get(f)), y2 = Y(idx.get(r.t.id));
    const bad = broken.has(`${f}>${r.t.id}`);
    lines += `<path class="pv-l${bad ? ' bad' : ''}${o.soft ? ' soft' : ''}" d="${linkPath(o.type, X(a.start), X2(a.finish), y1, X(b.start), X2(b.finish), y2)}" marker-end="url(#pv-${bad ? 'bad' : 'ar'})"/>`;
  }
  return `<svg class="pv" viewBox="0 0 ${W} ${H}" role="img" aria-label="Предпросмотр графика проекта">
    <defs><marker id="pv-ar" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L8 4L0 8z" class="pv-head"/></marker>
    <marker id="pv-bad" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L8 4L0 8z" class="pv-head bad"/></marker></defs>
    ${grid}${bars}${lines}</svg><div class="pv-key hint"><span class="pv-k old"></span>было <span class="pv-k moved"></span>станет <span class="pv-k bad"></span>нарушенная связь</div>`;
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
