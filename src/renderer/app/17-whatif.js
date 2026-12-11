/* ---------- 4.60: «Что если» — a draft over the schedule of all projects (idea 1) ---------- */
// Nothing here is written until «Применить сдвиги»: the window counts the load of directions by month before and after
// the changes of the draft — a new object (laid out by the norms and the tech card), a project moved, one more person.
const KEY_DIR = { ИОС1: 'el', ИОС2: 'vk', ИОС3: 'vk', ИОС4: 'ov', ИОС5: 'ss' };
const dirOfCard = t => KEY_DIR[t.key] || A.directionOfMark(sectionsOf(t)[0] || t.key || '')?.id || '';
const MONTH_FULL = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const MONTH_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONTH_IN = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];
const ymOf = (iso, add = 0) => { const d = new Date(iso.slice(0, 7) + '-01T00:00:00'); d.setMonth(d.getMonth() + add); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const monthIdx = ym => Number(ym.slice(5, 7)) - 1;

// The staff that carry the load: people of the directions (a person in two directions counts half in each).
function staffByDir() {
  const m = new Map(A.DIRECTIONS.map(d => [d.id, 0]));
  for (const u of liveUsers()) {
    if (A.isGip(u) || u.role === 'director') continue;
    const dirs = (u.directions || []).filter(d => m.has(d));
    for (const d of dirs) m.set(d, m.get(d) + 1 / dirs.length);
  }
  return m;
}
// Cards that take a staff member's time: active, with dates, not given to an outside executor, not assignments.
function loadCards(list) {
  return list.filter(t => ACTIVE.has(t.status) && t.kind !== 'assign' && !t.contractorId && isDate(t.start) && isDate(t.finish))
    .map(t => ({ id: t.id, projectId: t.projectId, dir: t.dir || dirOfCard({ ...t, key: t.key || compKeyIndex().get(t.id) }), start: t.start, finish: t.finish }));
}
// A new object for the draft: the sections of a typical composition laid out by the norms from the start month.
function virtualObject(ch) {
  const base = ch.objType === 'linear' ? 'linear' : ['industry', 'energy'].includes(ch.objType) ? 'prod' : 'nonprod';
  const vols = Composition.volumes(Composition.fromBase(base), '');
  const cards = vols.map((v, i) => ({ id: `wi-${ch.id}-${i}`, key: v.key, sections: [v.key], projectId: 'wi-' + ch.id, status: 'not_started', start: '', finish: '', dependsOn: [] }));
  const r = L.autoplan(cards, { start: `${ch.month}-01`, objType: ch.objType, norms: normsNow(), tc: Techcard, today: state.today });
  return r.cards.map(c => ({ ...c, dir: dirOfCard(c) }));
}
function whatifModel(changes, months) {
  const real = tasksArr().filter(t => t.status !== 'done');
  const shifted = real.map(t => {
    const ch = changes.find(c => c.kind === 'shift' && c.projectId === t.projectId);
    if (!ch || !ch.days) return t;
    if (t.status === 'not_started') return { ...t, start: isDate(t.start) ? addDays(t.start, ch.days) : t.start, finish: isDate(t.finish) ? addDays(t.finish, ch.days) : t.finish };
    return isDate(t.finish) ? { ...t, finish: addDays(t.finish, ch.days) } : t; // started: only the finish moves
  });
  const extra = changes.filter(c => c.kind === 'object').flatMap(virtualObject);
  const people = staffByDir();
  const hires = changes.filter(c => c.kind === 'person');
  const cap = (d, i) => (people.get(d) || 0) + hires.filter(h => h.dir === d && months[i] >= h.month).length;
  return {
    before: L.loadByDirection(loadCards(real), people, months),
    after: L.loadByDirection(loadCards([...shifted, ...extra]), cap, months),
    shifted, extra,
  };
}

function openWhatif() {
  if (!canEditFields()) return toast('Сценарии строят ГИП и главспецы.', true);
  const months = Array.from({ length: 6 }, (_, i) => ymOf(state.today, i));
  const projects = liveProjects().filter(p => !p.archived && tasksArr().some(t => t.projectId === p.id && t.status !== 'done'));
  const changes = [];
  const { root, q, close } = openModal(`<div class="modal links-modal wi-modal" role="dialog" aria-modal="true" aria-labelledby="wi-t">
    <div class="pl-head"><h2 id="wi-t">Что если</h2><span class="hint">черновик поверх графика всех проектов · ничего не записано</span></div>
    <div class="wi-grid">
      <div class="wi-main"><div class="pl-prev wi-spans" id="wi-spans"></div><div class="pl-table" id="wi-load"></div></div>
      <div class="wi-side">
        <section class="wi-card"><h3>Что меняем</h3><div id="wi-list"></div>
          <details class="wi-add"><summary class="btn sm">＋ Новый объект</summary><div class="wi-form">
            <input id="wi-o-name" placeholder="Название" maxlength="80">
            <select id="wi-o-type">${L.OBJ_TYPES.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
            <label>старт <select id="wi-o-month">${months.map(m => `<option value="${m}">${MONTH_FULL[monthIdx(m)]} ${m.slice(0, 4)}</option>`).join('')}</select></label>
            <button class="btn sm primary" type="button" data-wi="add-object">Добавить</button></div></details>
          <details class="wi-add"><summary class="btn sm">⇄ Сдвинуть проект</summary><div class="wi-form">
            <select id="wi-s-proj">${projects.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select>
            <label>на <input id="wi-s-days" type="number" value="14" step="1"> дн.</label>
            <button class="btn sm primary" type="button" data-wi="add-shift"${projects.length ? '' : ' disabled'}>Добавить</button></div></details>
          <details class="wi-add"><summary class="btn sm">＋ Ещё человек</summary><div class="wi-form">
            <select id="wi-p-dir">${A.DIRECTIONS.map(d => `<option value="${d.id}">${esc(d.label)}</option>`).join('')}</select>
            <label>с <select id="wi-p-month">${months.map(m => `<option value="${m}">${MONTH_FULL[monthIdx(m)]}</option>`).join('')}</select></label>
            <button class="btn sm primary" type="button" data-wi="add-person">Добавить</button></div></details></section>
        <section class="wi-card"><h3>Что будет</h3><div id="wi-out"></div></section>
      </div></div>
    <div class="modal-f"><span class="hint">Загрузка — рабочие дни карточек штатных исполнителей над рабочими днями людей направления; внештатники не считаются.</span><span class="spacer"></span>
      <button class="btn" type="button" data-m="cancel">Закрыть</button><button class="btn primary" type="button" data-wi="apply" id="wi-apply">Применить сдвиги</button></div></div>`);
  const cell = (v, was) => {
    const cls = v === null ? 'wi-na' : v > 100 ? 'wi-over' : v > 90 ? 'wi-high' : '';
    const delta = was !== undefined && was !== null && v !== null && v !== was ? ` <span class="wi-d">${v > was ? '+' : '−'}${Math.abs(v - was)}</span>` : '';
    return `<td class="r ${cls}" title="${was !== undefined && was !== null ? `было ${was}%` : ''}">${v === null ? '—' : v + '%'}${delta}</td>`;
  };
  const draw = () => {
    const m = whatifModel(changes, months);
    q('#wi-list').innerHTML = changes.length ? changes.map((c, i) => `<div class="wi-ch"><span>${c.kind === 'object' ? `＋ ${esc(c.name || 'Новый объект')} · ${esc(L.objTypeLabel(c.objType).toLowerCase())} · с ${MONTH_GEN[monthIdx(c.month)]}`
      : c.kind === 'shift' ? `⇄ ${esc(state.projects.get(c.projectId)?.name || '')} ${c.days > 0 ? '+' : ''}${c.days} дн.` : `＋ ${esc(A.DIRECTIONS.find(d => d.id === c.dir)?.label || '')}: человек с ${MONTH_GEN[monthIdx(c.month)]}`}</span><button class="btn ghostbtn sm" type="button" data-wi="del" data-i="${i}" aria-label="Убрать">✕</button></div>`).join('')
      : '<p class="hint">Пока ничего — добавьте объект, сдвиг или человека.</p>';
    // portfolio: each project's span before (dashed) and after; a new object — hatched
    const spanOf = list => { const d = list.filter(t => isDate(t.start) && isDate(t.finish)); return d.length ? [d.reduce((a, t) => (t.start < a ? t.start : a), d[0].start), d.reduce((a, t) => (t.finish > a ? t.finish : a), d[0].finish)] : null; };
    const from = `${months[0]}-01`, to = L.monthBounds(months[5]).b, span = dayNum(to) - dayNum(from) + 1;
    const pct = d => Math.max(0, Math.min(100, ((dayNum(d) - dayNum(from)) / span) * 100));
    const rows = projects.map(p => ({ name: p.name, was: spanOf(tasksArr().filter(t => t.projectId === p.id && t.status !== 'done')), now: spanOf(m.shifted.filter(t => t.projectId === p.id)), virt: false }))
      .concat(changes.filter(c => c.kind === 'object').map(c => ({ name: c.name || 'Новый объект', was: null, now: spanOf(m.extra.filter(t => t.projectId === 'wi-' + c.id)), virt: true })))
      .filter(r => r.now && r.now[1] >= from && r.now[0] <= to);
    const bar = (s, cls) => (s ? `<span class="wi-bar ${cls}" style="left:${pct(s[0])}%;width:${Math.max(0.8, pct(s[1]) - pct(s[0]))}%"></span>` : '');
    q('#wi-spans').innerHTML = `<div class="wi-gh"><div></div><div class="wi-months">${months.map(x => `<span>${MONTH_FULL[monthIdx(x)].slice(0, 3)} ${x.slice(2, 4)}</span>`).join('')}</div>
      ${rows.map(r => `<div class="wi-name" title="${esc(r.name)}">${r.virt ? '＋ ' : ''}${esc(r.name)}</div><div class="wi-trk">${r.was && (r.was[0] !== r.now[0] || r.was[1] !== r.now[1]) ? bar(r.was, 'old') : ''}${bar(r.now, r.virt ? 'virt' : r.was && r.now[1] > r.was[1] ? 'late' : '')}</div>`).join('') || '<p class="hint">В ближайшие полгода работ нет.</p>'}</div>`;
    const dirs = A.DIRECTIONS.filter(d => m.after.has(d.id) || m.before.has(d.id));
    q('#wi-load').innerHTML = `<table class="tbl pl-tbl wi-tbl"><thead><tr><th>Направление</th>${months.map(x => `<th class="r">${MONTH_FULL[monthIdx(x)].slice(0, 3)}</th>`).join('')}</tr></thead><tbody>
      ${dirs.map(d => `<tr><td>${esc(d.label)} <span class="hint">${String(Math.round((staffByDir().get(d.id) || 0) * 10) / 10).replace('.', ',')} чел.</span></td>${months.map((_, i) => cell((m.after.get(d.id) || [])[i] ?? 0, changes.length ? (m.before.get(d.id) || [])[i] ?? 0 : undefined)).join('')}</tr>`).join('')}</tbody></table>`;
    const over = dirs.flatMap(d => months.map((x, i) => ({ d, x, v: (m.after.get(d.id) || [])[i], was: (m.before.get(d.id) || [])[i] }))).filter(o => o.v > 100).sort((a, b) => b.v - a.v);
    const ends = projects.map(p => {
      const ch = changes.find(c => c.kind === 'shift' && c.projectId === p.id);
      if (!ch) return null;
      const a = spanOf(tasksArr().filter(t => t.projectId === p.id && t.status !== 'done')), b = spanOf(m.shifted.filter(t => t.projectId === p.id));
      return a && b && a[1] !== b[1] ? `<p><span class="chip ${b[1] > a[1] ? 'bad' : 'ok'}">${b[1] > a[1] ? '+' : '−'}${Math.abs(dayNum(b[1]) - dayNum(a[1]))} дн.</span> ${esc(p.name)}: сдача ${fmtDate(a[1])} → ${fmtDate(b[1])}</p>` : null;
    }).filter(Boolean);
    const newEnds = changes.filter(c => c.kind === 'object').map(c => { const s = spanOf(m.extra.filter(t => t.projectId === 'wi-' + c.id)); return s ? `<p><span class="chip">＋</span> ${esc(c.name || 'Новый объект')}: стадия П ${fmtDate(s[0])} – ${fmtDate(s[1])}</p>` : ''; });
    q('#wi-out').innerHTML = (over.length ? over.slice(0, 5).map(o => `<p><span class="chip bad">${o.v}%</span> ${esc(o.d.label)} в ${MONTH_IN[monthIdx(o.x)]}${o.was !== o.v ? ` <span class="hint">(было ${o.was ?? 0}%)</span>` : ''}</p>`).join('') : '<p><span class="chip ok">без перегруза</span></p>')
      + ends.join('') + newEnds.join('');
    const n = changes.filter(c => c.kind === 'shift').length;
    q('#wi-apply').disabled = !n;
    q('#wi-apply').textContent = n ? `Применить сдвиги (${n})` : 'Применить сдвиги';
    q('#wi-apply').title = n ? 'Новый объект и человек остаются в черновике — их нечего записывать' : 'В черновике нет сдвигов проектов';
  };
  draw();
  root.addEventListener('click', e => {
    const k = e.target.closest('[data-wi]')?.dataset.wi;
    if (!k) return;
    if (k === 'del') changes.splice(Number(e.target.closest('[data-i]').dataset.i), 1);
    if (k === 'add-object') changes.push({ id: newId(), kind: 'object', name: q('#wi-o-name').value.trim(), objType: q('#wi-o-type').value, month: q('#wi-o-month').value });
    if (k === 'add-shift') {
      const days = Math.round(Number(q('#wi-s-days').value) || 0), pid = q('#wi-s-proj').value;
      if (!days) return toast('Укажите, на сколько дней сдвинуть.', true);
      const was = changes.findIndex(c => c.kind === 'shift' && c.projectId === pid);
      if (was >= 0) changes.splice(was, 1);
      changes.push({ id: newId(), kind: 'shift', projectId: pid, days });
    }
    if (k === 'add-person') changes.push({ id: newId(), kind: 'person', dir: q('#wi-p-dir').value, month: q('#wi-p-month').value });
    if (k === 'apply') {
      const m = whatifModel(changes, months), byId = new Map(m.shifted.map(t => [t.id, t]));
      const dates = new Map();
      for (const t of tasksArr()) { const x = byId.get(t.id); if (x && (x.start !== t.start || x.finish !== t.finish)) dates.set(t.id, { start: x.start, finish: x.finish }); }
      close();
      if (!dates.size) return toast('Сдвигать нечего.');
      write(linkWriteOps(new Map(), dates, 'сценарий «что если»'), `Сценарий применён: сдвинуто ${dates.size} ${plural(dates.size, 'карточка', 'карточки', 'карточек')}`);
      return;
    }
    e.target.closest('details')?.removeAttribute('open');
    draw();
  });
}

onAct({ 'whatif': () => openWhatif() });
