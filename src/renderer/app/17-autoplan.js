/* ---------- 4.60: norms from history (2) and the autoplan of a project (3) ---------- */
// The section key of a card for the norms: a ПД volume — its tech-card key (АР, КР, ИОС4…), a РД set — its mark (ОВ, КЖ…),
// a card outside the composition — its first mark (ИОС 4.1 → ИОС4, ЭОМ1 → ЭОМ).
const compKeyIndex = memoData(() => {
  const m = new Map();
  for (const p of state.projects.values()) {
    const comp = p.composition;
    if (!comp) continue;
    try {
      for (const v of Composition.volumes(comp, p.code || '')) if (v.node?.taskId && v.key) m.set(v.node.taskId, v.key);
      for (const r of Composition.rdRows(comp, p.code || '')) if (r.item?.taskId && r.mark) m.set(r.item.taskId, markKey(r.mark));
    } catch { /* a damaged composition gives no keys */ }
  }
  return m;
});
function markKey(m) {
  const s = String(m || '').trim().toUpperCase();
  const ios = s.match(/^ИОС\s*(\d)/);
  return ios ? 'ИОС' + ios[1] : (s.match(/^[A-ZА-ЯЁ]+/) || [''])[0];
}
const normKeyOf = t => (t.kind === 'assign' ? '' : compKeyIndex().get(t.id) || markKey(sectionsOf(t)[0]));
const KEY_TITLE = { ИОС1: 'ИОС1 · электроснабжение', ИОС2: 'ИОС2 · водоснабжение', ИОС3: 'ИОС3 · водоотведение', ИОС4: 'ИОС4 · ОВ и тепловые сети', ИОС5: 'ИОС5 · сети связи', ИОС6: 'ИОС6 · газоснабжение' };
const keyTitle = k => KEY_TITLE[k] || k;
// Accepted cards are not in liveTasks' working set for every view — take all live cards, accepted included.
const normsNow = memoData(() => L.norms([...state.tasks.values()].filter(t => !t.deletedAt), [...state.projects.values()], normKeyOf));
const daysWord = n => plural(n, 'рабочий день', 'рабочих дня', 'рабочих дней');

/* ---------- «Нормы мастерской» ---------- */
function openNorms(type0) {
  const nm = normsNow();
  let type = type0 || [...nm.keys()][0] || 'warehouse', area = 5000;
  const { root, q } = openModal(`<div class="modal norms-modal" role="dialog" aria-modal="true" aria-labelledby="nm-t">
    <h2 id="nm-t">Нормы мастерской</h2>
    <p class="hint">По принятым карточкам закрытых проектов: сколько рабочих дней раздел шёл от старта до приёмки и сколько часов ушло на 1 000 м². Норма появляется, когда принято не меньше ${L.NORM_MIN} карточек раздела у объектов одного типа.</p>
    <div class="row nm-bar"><label>Тип объекта <select id="nm-type">${L.OBJ_TYPES.map(([k, l]) => `<option value="${k}"${k === type ? ' selected' : ''}>${l}${nm.has(k) ? ` · ${nm.get(k).size}` : ''}</option>`).join('')}</select></label>
      <label>Площадь нового объекта, м² <input id="nm-area" type="number" min="0" step="100" value="${area}"></label></div>
    <div id="nm-body"></div>
    <div class="modal-f"><span class="hint">Тип объекта задаётся в карточке проекта, площадь — в «Паспорте объекта».</span><span class="spacer"></span><button class="btn" type="button" data-m="close">Закрыть</button></div></div>`);
  const draw = () => {
    const m = nm.get(type);
    if (!m) {
      const typed = liveProjects().filter(p => p.objType === type).length;
      q('#nm-body').innerHTML = `<div class="empty-mini"><p>Для типа «${esc(L.objTypeLabel(type))}» норм пока нет.</p><p class="hint">${typed ? `Проектов этого типа: ${typed}; принятых карточек одного раздела пока меньше ${L.NORM_MIN}.` : 'Укажите тип объекта у проектов: «Проект → Основное → Тип объекта».'}</p></div>`;
      return;
    }
    const rows = [...m].sort((a, b) => a[0].localeCompare(b[0], 'ru'));
    const total = rows.reduce((s, [, r]) => s + (r.hours ? r.hours * area / 1000 : 0), 0);
    q('#nm-body').innerHTML = `<div class="tablewrap"><table class="tbl nm-tbl"><thead><tr><th>Раздел</th><th class="r">Срок, р.д.</th><th class="r">Обычно</th><th class="r">Часы на 1 000 м²</th><th class="r">Для ${esc(String(area))} м²</th><th class="r">Карточек</th></tr></thead><tbody>
      ${rows.map(([k, r]) => `<tr><td><b>${esc(keyTitle(k))}</b></td><td class="r">${r.days}</td><td class="r hint">${r.lo}–${r.hi}</td><td class="r">${r.hours ?? '—'}</td><td class="r">${r.hours ? `${Math.round(r.hours * area / 1000)} ч` : '—'}</td><td class="r hint">${r.n}</td></tr>`).join('')}
      ${total ? `<tr class="nm-total"><td><b>Итого часов</b></td><td></td><td></td><td></td><td class="r"><b>${Math.round(total)} ч</b></td><td></td></tr>` : ''}</tbody></table></div>`;
  };
  draw();
  q('#nm-type').addEventListener('change', e => { type = e.target.value; draw(); });
  q('#nm-area').addEventListener('input', e => { area = Math.max(0, Math.round(Number(e.target.value) || 0)); draw(); });
}

// A hint in a new card: how long this section usually takes on objects of this type.
function normHint(p, key) {
  const n = p?.objType && key ? L.normOf(normsNow(), p.objType, key) : null;
  return n ? `Обычно «${keyTitle(key)}» у объектов «${L.objTypeLabel(p.objType).toLowerCase()}» — ${n.days} ${daysWord(n.days)} (по ${n.n} ${plural(n.n, 'карточке', 'карточкам', 'карточкам')}).` : '';
}

/* ---------- «Предварительный график» ---------- */
// The project's section cards in the order of the composition, with their tech-card key.
// A card outside the composition gets the tech-card key of its mark's direction (ОВ → ИОС4, КЖ → КР…).
const DIR_TKEY = { kr: 'КР', el: 'ИОС1', ss: 'ИОС5', vk: 'ИОС2', ov: 'ИОС4', pos: 'ПОС' };
function techKeyOf(key, mark) {
  if (Techcard.WAVES[key]) return key;
  const d = A.directionOfMark(mark || key)?.id;
  return d === 'ar' ? (Techcard.WAVES[markKey(mark)] ? markKey(mark) : 'АР') : DIR_TKEY[d] || '';
}
function planCards(pid) {
  const keys = compKeyIndex();
  return tasksArr().filter(t => t.projectId === pid && t.kind !== 'assign' && !t.deletedAt)
    .map(t => { const key = keys.get(t.id) || normKeyOf(t); return { ...t, key, tkey: techKeyOf(key, sectionsOf(t)[0]) }; });
}
// A staff member for a card without an executor: own direction first, the least busy over the new dates.
function planExecFor(t, start, finish) {
  const dir = A.directionOfMark(sectionsOf(t)[0] || '')?.id || ({ ИОС1: 'el', ИОС2: 'vk', ИОС3: 'vk', ИОС4: 'ov', ИОС5: 'ss' })[t.key];
  if (!dir) return null;
  const can = new Set(A.assignableOwners(state.me, liveUsers()).map(u => u.id));
  const busy = u => tasksArr().filter(x => ACTIVE.has(x.status) && (x.execUserId === u.id || hasOwner(x, u.id)) && x.start <= finish && x.finish >= start).length;
  const cands = liveUsers().filter(u => can.has(u.id) && !A.isGip(u) && (u.directions || []).includes(dir) && !A.absencesOf(u).some(a => a.from <= finish && a.to >= start))
    .map(u => ({ u, n: busy(u) })).sort((a, b) => a.n - b.n || a.u.name.localeCompare(b.u.name, 'ru'));
  return cands[0] || null;
}
function openAutoplan(pid) {
  const p = state.projects.get(pid);
  if (!p) return;
  if (!canEditFields()) return toast('Предварительный график строят ГИП и главспецы.', true);
  const cards = planCards(pid);
  if (!cards.length) return toast('В проекте нет разделов: сначала сформируйте состав.', true);
  const ph = (p.phases || []).find(x => x.key === 'p');
  let objType = p.objType || '', start = isDate(ph?.start) && ph.start > state.today ? ph.start : state.today, withExec = true;
  const { root, q, close } = openModal(`<div class="modal links-modal plan-modal" role="dialog" aria-modal="true" aria-labelledby="ap-t">
    <div class="pl-head"><h2 id="ap-t">Предварительный график · ${esc(p.name)}</h2></div>
    <div class="row ap-bar"><label>Тип объекта <select id="ap-type"><option value="">— не указан —</option>${L.OBJ_TYPES.map(([k, l]) => `<option value="${k}"${k === objType ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Старт <input id="ap-start" type="date" value="${start}"></label>
      <label class="chk"><input type="checkbox" id="ap-exec" checked> предложить исполнителей по загрузке</label>
      <button class="btn ghostbtn sm" type="button" data-ap="norms">Нормы…</button></div>
    <div class="pl-sum" id="ap-sum"></div>
    <div class="pl-prev" id="ap-prev"></div>
    <div class="pl-table" id="ap-table"></div>
    <div class="modal-f"><span class="hint">Начатые и принятые разделы не двигаются. Связи, которые уже есть, остаются.</span><span class="spacer"></span>
      <button class="btn" type="button" data-m="cancel">Отмена</button><button class="btn primary" type="button" data-ap="ok">Применить</button></div></div>`);
  let res = null, execs = new Map();
  const draw = () => {
    res = L.autoplan(cards, { start, objType, norms: normsNow(), tc: Techcard, today: state.today });
    const by = new Map(res.cards.map(c => [c.id, c]));
    execs = new Map();
    if (withExec) for (const c of res.cards) if (c.status === 'not_started' && !c.execUserId && !c.contractorId && isDate(c.start)) { const x = planExecFor(c, c.start, c.finish); if (x) execs.set(c.id, x); }
    const sched = { dates: res.dates, broken: L.schedule(res.cards, { mode: 'off' }).broken };
    // the cards with their new links but old dates: the preview draws where each was (dashed) and where it goes
    const old = new Map(cards.map(c => [c.id, c]));
    q('#ap-prev').innerHTML = linksPreviewSvg(res.cards.map(c => ({ ...c, start: old.get(c.id).start, finish: old.get(c.id).finish })), sched);
    const end0 = linkEnd(cards), end1 = linkEnd(res.cards), nn = res.cards.filter(c => L.normOf(normsNow(), objType, c.key)).length;
    q('#ap-sum').innerHTML = `${res.cards.length} ${plural(res.cards.length, 'раздел', 'раздела', 'разделов')} · сроки по нормам — ${nn ? `у ${nn}` : 'ни у одного (нет норм для этого типа)'} · ${res.added.length ? `<b>${res.added.length} ${plural(res.added.length, 'новая связь', 'новые связи', 'новых связей')}</b>` : 'новых связей нет'}`
      + `${end1 ? ` · сдача ${end0 && end0 !== end1 ? `${fmtDate(end0)} → ` : ''}<b>${fmtDate(end1)}</b>` : ''}${execs.size ? ` · исполнителей: ${execs.size}` : ''}`;
    const rows = [...res.cards].sort((a, b) => String(a.start).localeCompare(String(b.start)));
    q('#ap-table').innerHTML = `<table class="tbl pl-tbl"><thead><tr><th>Раздел</th><th>Срок</th><th>Даты</th><th>Ждёт</th><th>Исполнитель</th></tr></thead><tbody>
      ${rows.map(c => {
        const n = L.normOf(normsNow(), objType, c.key), moved = res.dates.has(c.id), x = execs.get(c.id);
        const waits = L.depsOf(c).filter(f => by.has(f)).map(f => `${esc(marksText(by.get(f)))} <span class="hint">${esc(L.linkLabel(L.linkOpts(c, f)))}</span>`).join(', ');
        return `<tr><td><b>${esc(marksText(c))}</b> <span class="hint">${esc(c.key)}</span></td><td>${res.lens.get(c.id)} р.д. <span class="hint">${n ? `норма · ${n.n}` : c.status !== 'not_started' ? 'идёт' : 'своя'}</span></td>
          <td>${moved ? `<span class="hint">${fmtDate(cards.find(o => o.id === c.id).start)} →</span> ` : ''}${fmtDate(c.start)}–${fmtDate(c.finish)}</td><td>${waits || '<span class="hint">—</span>'}</td>
          <td>${x ? `${esc(x.u.name)} <span class="hint">· в работе ${x.n}</span>` : c.execUserId || c.contractorId ? `<span class="hint">${esc(executorOf(c)?.name || 'назначен')}</span>` : '<span class="hint">—</span>'}</td></tr>`;
      }).join('')}</tbody></table>`;
  };
  draw();
  q('#ap-type').addEventListener('change', e => { objType = e.target.value; draw(); });
  q('#ap-start').addEventListener('change', e => { if (isDate(e.target.value)) { start = e.target.value; draw(); } });
  q('#ap-exec').addEventListener('change', e => { withExec = e.target.checked; draw(); });
  root.addEventListener('click', e => {
    const k = e.target.closest('[data-ap]')?.dataset.ap;
    if (k === 'norms') openNorms(objType);
    if (k !== 'ok') return;
    const draft = new Map();
    for (const a of res.added) { const c = res.cards.find(x => x.id === a.to); draft.set(c.id, { dependsOn: c.dependsOn, depOpts: c.depOpts }); }
    const ops = linkWriteOps(draft, res.dates, 'предварительный график по нормам');
    for (const [id, x] of execs) {
      const i = ops.findIndex(o => o.id === id);
      if (i >= 0) ops[i] = op.update('tasks', id, { ...ops[i].data, execUserId: x.u.id, contractorId: '' });
      else ops.push(op.update('tasks', id, { execUserId: x.u.id, contractorId: '' }));
    }
    if (objType !== (p.objType || '')) ops.push(op.update('projects', pid, { objType }));
    close();
    if (!ops.length) return toast('Менять нечего: график уже такой.');
    write(ops, `«${p.name}»: предварительный график — ${res.dates.size} ${plural(res.dates.size, 'раздел', 'раздела', 'разделов')}, ${res.added.length} ${plural(res.added.length, 'связь', 'связи', 'связей')}`);
  });
}

onAct({
  'norms': () => openNorms(),
  'autoplan': ({ id }) => openAutoplan(id),
});
