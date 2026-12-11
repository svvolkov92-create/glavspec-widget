/* ---------- project page: summary, participants, tasks grouped by the composition ---------- */
// Every switched-on section of the composition is a task. Missing tasks are made when the project is saved;
// an existing card of the project with the same mark (or the same title) is linked instead of a duplicate.
// With the tech card on (comp.links), assignments between sections become subtasks of the source section's task
// (seen in the recipient's task as incoming); forward assignments hold the recipient's start («начать после»).
// New tasks get preliminary dates from the stage windows (phases П and Р) split into waves.
function compTaskOps(comp, projectId, code, phases = state.draft?.phases || state.projects.get(projectId)?.phases || []) {
  if (!comp) return { ops: [], created: 0, linked: 0, assigns: 0 };
  const pTasks = [...state.tasks.values()].filter(t => t.projectId === projectId);
  const used = new Set([...(comp.nodes || []).map(n => n.taskId), ...(comp.rd || []).map(x => x.taskId)].filter(id => id && state.tasks.has(id)));
  const free = () => pTasks.filter(t => !used.has(t.id) && t.kind !== 'assign');
  const same = (t, marks) => sectionsOf(t).join(',').toUpperCase() === normalizeMarks(marks).join(',').toUpperCase();
  const now = new Date().toISOString(), today = todayStr(), ops = [], fresh = new Map(); // id → data of tasks made here
  const phase = k => phases.find(ph => ph.key === k) || {};
  const win = { pd: [phase('p').start, phase('p').finish], rd: [phase('r').start, phase('r').finish] };
  let created = 0, linked = 0, assigns = 0;
  const ensure = (ref, marks, title, note, stage, key) => {
    if (ref.taskId && state.tasks.has(ref.taskId)) return;
    // Exact marks first, then a card that carries this mark among others («ЭОМ, ЭО» → ЭОМ), then the same title.
    const want = normalizeMarks(marks).map(m => m.toUpperCase());
    const match = free().find(t => same(t, marks)) || free().find(t => want.length === 1 && sectionsOf(t).some(m => m.toUpperCase() === want[0]))
      || free().find(t => (t.title || '').trim() && t.title.trim() === title.trim());
    if (match) { ref.taskId = match.id; used.add(match.id); linked++; return; }
    const sections = normalizeMarks(marks);
    const ownerId = ref.ownerId || state.me?.id || '';
    const tid = newId();
    const dates = Techcard.waveDates(Techcard.waveOf(key), ...win[stage]);
    ref.taskId = tid; used.add(tid); created++;
    const data = { projectId, sections, section: sections.join(', '), title, contractorId: ref.contractorId || '', start: dates?.start || today, finish: dates?.finish || '', status: 'not_started', budget: 0,
      note, ownerId, coOwnerIds: [], profileOk: A.profileGaps(state.users.get(ownerId), { sections }).length > 0, milestones: [], plan: [], payments: [], dependsOn: [],
      history: [{ ts: now, date: today, type: 'status', from: null, to: 'not_started', note: 'из состава проекта' }], createdAt: now };
    fresh.set(tid, data);
    ops.push(op.set('tasks', tid, data));
  };
  const vols = Composition.volumes(comp, code), rds = Composition.rdRows(comp, code);
  for (const v of vols) ensure(comp.nodes.find(n => n.id === v.id), v.node.marks?.length ? v.node.marks : [v.abbr], v.title, `${v.code} · том ${v.tom}`, 'pd', v.key);
  for (const r of rds) ensure(r.item, [r.mark], r.title, `${r.code} · том ${r.tom} (РД)`, 'rd', r.key);

  // Assignments by the tech card, per stage: groups of tasks by tech-card key.
  const taskOf = id => fresh.get(id) || state.tasks.get(id);
  const haveKey = new Set(pTasks.filter(t => t.kind === 'assign' && !t.deletedAt).map(t => t.assignKey));
  // 4.63: task id → Map(section id → link). A forward assignment makes its receiver wait for the issuing section itself
  // (НН, as many working days after its start as the assignment is due, +1), not for the assignment card.
  const deps = new Map();
  const stageAssign = (stage, groups, labelOf) => {
    for (const pr of Techcard.pairs([...groups.keys()])) {
      const akey = `${stage}:${pr.from}>${pr.to}`;
      if (haveKey.has(akey)) continue;
      const src = groups.get(pr.from)[0], dst = groups.get(pr.to);
      const parent = taskOf(src);
      if (!parent) continue;
      const due = Techcard.assignDue(Techcard.waveOf(pr.from), Techcard.waveOf(pr.to), ...win[stage]);
      const tid = newId(), sections = sectionsOf(parent);
      ops.push(op.set('tasks', tid, { projectId, kind: 'assign', parentId: src, toTaskIds: dst, assignKey: akey, sections, section: sections.join(', '),
        title: `Задание ${labelOf(pr.from)} → ${labelOf(pr.to)}`, note: pr.what, start: due?.start || today, finish: due?.finish || '', status: 'not_started', budget: 0,
        ownerId: parent.ownerId || state.me?.id || '', contractorId: parent.contractorId || '', execUserId: parent.execUserId || '', coOwnerIds: [], profileOk: true, milestones: [], plan: [], payments: [], dependsOn: [], official: false, officialNo: '', officialBy: '',
        history: [{ ts: now, date: today, type: 'status', from: null, to: 'not_started', note: 'задание по техкарте' }], createdAt: now }));
      assigns++;
      if (pr.forward) for (const d of dst) {
        if (d === src) continue;
        if (!deps.has(d)) deps.set(d, new Map());
        const lag = isDate(parent.start) && isDate(due?.finish) && due.finish >= parent.start ? Math.min(365, L.Cal.workdaysBetween(parent.start, due.finish) + 1) : null;
        const o = lag === null ? { type: 'FS', lag: 0, unit: 'w', soft: false } : { type: 'SS', lag, unit: 'w', soft: false };
        const was = deps.get(d).get(src);
        if (!was || (o.type === 'SS' && (was.type !== 'SS' || o.lag < was.lag))) deps.get(d).set(src, o); // the earliest assignment decides
      }
    }
  };
  const group = (list, keyOf, idOf) => { const m = new Map(); for (const x of list) { const k = keyOf(x), id = idOf(x); if (!k || !id) continue; if (!m.has(k)) m.set(k, []); m.get(k).push(id); } return m; };
  if (comp.links?.pd !== false) {
    const g = group(vols, v => v.key, v => comp.nodes.find(n => n.id === v.id)?.taskId);
    stageAssign('pd', g, k => k.replace(/^ИОС(\d)$/, 'ИОС $1'));
  }
  if (comp.links?.rd !== false) {
    const g = group(rds, r => r.key, r => r.item.taskId);
    const marksOfKey = new Map([...group(rds, r => r.key, r => r.mark)].map(([k, ms]) => [k, ms.slice(0, 3).join(', ') + (ms.length > 3 ? '…' : '')]));
    stageAssign('rd', g, k => marksOfKey.get(k) || k);
  }
  for (const [tid, add] of deps) {
    const t = taskOf(tid);
    if (!t) continue;
    const have = t.dependsOn || [], depOpts = { ...(t.depOpts || {}) };
    for (const [src, o] of add) if (!have.includes(src)) depOpts[src] = o; // a link set by hand stays as it is
    const patch = { dependsOn: [...new Set([...have, ...add.keys()])], depOpts };
    if (fresh.has(tid)) Object.assign(fresh.get(tid), patch);
    else ops.push(op.update('tasks', tid, patch));
  }
  return { ops, created, linked, assigns };
}
// Assignments around a task: outgoing (subtasks of this task) and incoming (addressed to it).
function assignsOf(t) {
  if (!t) return { out: [], inc: [] };
  const list = [...state.tasks.values()].filter(x => x.kind === 'assign' && !x.deletedAt && x.projectId === t.projectId);
  return { out: list.filter(x => x.parentId === t.id), inc: list.filter(x => (x.toTaskIds || []).includes(t.id)) };
}

function openProjectPage(id) {
  noteRecent('project', id);
  if (SOLO) { if (id !== SOLO.id) api.windowMain?.({ kind: 'project', id }); return; } // other projects open in the main window
  docTabAdd(id);
  state.openProjectId = id;
  if (state.tab !== 'projects') state.tab = 'projects';
  render();
  const app = $('#app'); if (app) app.scrollTop = 0;
}
async function setMembers(p, ids, msg) {
  await write(op.update('projects', p.id, { members: [...new Set(ids)] }), msg);
}
// One line of the tree: a heading (section with nested parts) or a task row.
function ptTaskCells(t) {
  if (!t) return '<td colspan="4" class="hint">задача появится после сохранения состава</td>';
  const owner = state.users.get(t.ownerId), c = t.contractorId && state.contractors.get(t.contractorId);
  return `<td>${esc(owner?.name || '—')}${c ? `<br><span class="hint">${esc(c.name)}</span>` : ''}</td><td class="nowrap${timing(t).overdue ? ' neg' : ''}">${t.finish ? fmtDate(t.finish) : '<span class="hint">срок не задан</span>'}</td><td>${readyHtml(t)}</td><td>${statusChip(t)}</td>`;
}
function ptProgress(tasks) {
  if (!tasks.length) return '';
  const done = tasks.filter(t => t.status === 'done').length, late = tasks.filter(t => timing(t).overdue).length;
  return `<span class="pt-agg" title="Сдано задач из всех"><span class="rd-bar"><i style="width:${Math.round((done / tasks.length) * 100)}%"></i></span>сдано ${done} из ${tasks.length}${late ? ` · <span class="neg">сорвано ${late}</span>` : ''}</span>`;
}
function ptRow({ depth, label, title, code, task, heading, agg }) {
  const attrs = task ? ` class="row pt-task" data-act="open-task" data-id="${esc(task.id)}" tabindex="0"` : ` class="pt-head lvl${depth}"`;
  return `<tr${attrs}><td><div class="pt-name" style="--d:${depth}">${label ? `<span class="comp-k">${esc(label)}</span>` : ''}<span>${esc(title)}</span></div></td><td class="mono nowrap">${esc(code || '')}</td>${heading ? `<td colspan="4">${agg || ''}</td>` : ptTaskCells(task)}</tr>${task ? ptAssignRows(task, depth + 1) : ''}`;
}
// Assignments of a section task, under it: a folded summary line, opened — outgoing (subtasks) and incoming.
function ptAssignRows(t, depth) {
  const { out, inc } = assignsOf(t);
  if (!out.length && !inc.length) return '';
  const key = 'pao:' + t.id, open = isFolded(key); // stored as «opened»: assignments are folded by default
  const done = l => l.filter(x => x.status === 'done').length;
  const late = [...out, ...inc].filter(x => timing(x).overdue).length;
  const sum = `<tr class="pt-asg-sum"><td colspan="6"><div class="pt-name" style="--d:${depth}"><button class="tree-tg" type="button" data-act="fold" data-key="${esc(key)}" aria-expanded="${open}">${open ? '▾' : '▸'}</button>
    <span class="hint">Задания смежникам: ${out.length ? `исходящих ${out.length} (выдано ${done(out)})` : 'исходящих нет'} · ${inc.length ? `входящих ${inc.length} (получено ${done(inc)})` : 'входящих нет'}${late ? ` · <span class="neg">сорвано ${late}</span>` : ''}</span></div></td></tr>`;
  if (!open) return sum;
  const row = (x, dir) => `<tr class="row pt-task pt-asg" data-act="open-task" data-id="${esc(x.id)}" tabindex="0"><td><div class="pt-name" style="--d:${depth}"><span class="chip ${dir === 'out' ? 'tone-work' : 'tone-idle'} asg-dir">${dir === 'out' ? 'исх.' : 'вх.'}</span><span>${esc(x.title)}</span></div></td><td class="hint">${x.official ? `офиц.${x.officialNo ? ' № ' + esc(x.officialNo) : ''}` : ''}</td>${ptTaskCells(x)}</tr>`;
  // 4.36: outgoing ones to one direction — one line («ОВ → электрикам · 3»), opened by a click.
  const grow = g => `<tr class="row pt-task pt-asg" data-act="open-task" data-id="${esc(g.id)}" tabindex="0"><td><div class="pt-name" style="--d:${depth}"><span class="chip tone-work asg-dir">исх.</span><span>${esc(g.title)}</span> <span class="hint">(${esc(g.group.members.flatMap(asgTo).map(marksText).join(', '))})</span></div></td><td></td>${ptTaskCells(g)}</tr>`;
  return sum + asgCompact(out).map(x => (x.group ? grow(x) : row(x, 'out'))).join('') + inc.map(x => row(x, 'in')).join('');
}
function ptBlock(key, title, count, body, extra = '') {
  const fold = isFolded(key);
  return `<section class="panel pt-block${fold ? ' folded' : ''}"><div class="panel-h">${foldBtn(key, fold)}<h3>${esc(title)}</h3>${count}<span class="spacer"></span>${extra}</div>${fold ? '' : body}</section>`;
}
function viewProjectPage(p) {
  const code = p.code || '', comp = p.composition;
  const tasks = [...state.tasks.values()].filter(t => t.projectId === p.id);
  const byId = id => (id ? state.tasks.get(id) : null);
  const linked = new Set();
  // Project documentation: the tree exactly as in the composition (Раздел 5 → ИОС1…6 → книги → части).
  let pdHtml = '';
  if (comp) {
    const rows = Composition.rowsFor(comp, code).filter(r => !r.disabled);
    const vols = new Set(Composition.volumes(comp, code).map(v => v.id));
    const under = id => { const out = []; const rec = pid => rows.filter(r => r.node.parentId === pid).forEach(r => { if (vols.has(r.node.id)) { const t = byId(r.node.taskId); if (t) out.push(t); } rec(r.node.id); }); rec(id); return out; };
    const html = rows.map(r => {
      const n = r.node, no = n.kind === 'section' ? (n.num ?? r.idx[0]) : r.idx.at(-1), label = `${Composition.KINDS[n.kind]} ${no}`;
      if (vols.has(n.id)) { const t = byId(n.taskId); if (t) linked.add(t.id); return ptRow({ depth: r.depth, label, title: n.title, code: r.code, task: t }); }
      return ptRow({ depth: r.depth, label, title: n.title, code: '', heading: true, agg: ptProgress(under(n.id)) });
    });
    const all = [...vols].map(id => byId(comp.nodes.find(n => n.id === id)?.taskId)).filter(Boolean);
    pdHtml = ptBlock('pp:' + p.id, 'Проектная документация', ptProgress(all), ptTable(html));
  }
  // Working documentation: grouped by the section of the project documentation it belongs to.
  let rdHtml = '';
  const rd = comp ? Composition.rdRows(comp, code) : [];
  if (rd.length) {
    const groups = new Map();
    for (const r of rd) { const k = r.item.pdId || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
    const html = [], all = [];
    for (const [pdId, list] of groups) {
      const n = pdId && comp.nodes.find(x => x.id === pdId);
      const ts = list.map(r => byId(r.item.taskId)).filter(Boolean);
      all.push(...ts);
      html.push(ptRow({ depth: 0, label: n ? n.abbr : '', title: n ? n.title : 'Прочие комплекты', heading: true, agg: ptProgress(ts) }));
      for (const r of list) { const t = byId(r.item.taskId); if (t) linked.add(t.id); html.push(ptRow({ depth: 1, label: r.mark, title: r.title, code: r.code, task: t })); }
    }
    rdHtml = ptBlock('pr:' + p.id, 'Рабочая документация', ptProgress(all), ptTable(html));
  }
  // Assignments live under their sections (and under recipients), not among the other tasks.
  const other = tasks.filter(t => !linked.has(t.id) && !(t.kind === 'assign' && state.tasks.has(t.parentId))).sort(sortByDeadline);
  const otherHtml = ptBlock('po:' + p.id, 'Прочие задачи', `<span class="meta">${other.length}</span>`,
    taskTable(other, { showProject: false, empty: 'Задачи вне состава проекта: согласования, изыскания, сбор исходных данных…', limitKey: 'po:' + p.id }),
    p.archived ? '' : `<button class="btn sm" type="button" data-act="new-task" data-project="${esc(p.id)}">+ задача</button>`);

  // Summary.
  const x = totals(tasks), now = L.projectNow(p, state.today);
  const reqOpen = (p.requests || []).filter(r => !r.done);
  // 4.56: a number with `go` opens its cards (or what it counts); the rest are plain tiles.
  const tile = (num, label, tone = '', go = '') => (go ? `<button type="button" class="pt-kpi go${tone ? ' ' + tone : ''}" ${go} title="Открыть"><b>${num}</b><span>${label}</span></button>` : `<div class="pt-kpi${tone ? ' ' + tone : ''}"><b>${num}</b><span>${label}</span></div>`);
  const goF = f => `data-act="kpi-go" data-f="${f}" data-p="${esc(p.id)}"`;
  const firstCard = !tasks.length && !p.archived && A.canCreateTasks(state.me) ? `<section class="panel empty-big">${EMPTY_IC}<div><h3>Здесь будут карточки проекта</h3><p class="hint">Разделы, задания смежникам, согласования, сбор исходных данных — всё, что делаем по проекту. Карточку можно сделать из состава проекта или с нуля.</p>
    <div class="row-in"><button class="btn primary" type="button" data-act="new-task" data-project="${esc(p.id)}">+ Создать первую карточку</button></div></div></section>` : '';
  const summary = firstCard + `<section class="panel pt-sum"><div class="pt-kpis">
      ${tile(`${x.done} из ${x.count}`, 'задач сдано', '', goF('done'))}
      ${tile(taskCounts(tasks).idle, 'не начато', '', goF('grp:idle'))}
      ${tile(taskCounts(tasks).work, 'в работе', '', goF('grp:work'))}
      ${tile(x.review, 'на проверке', '', goF('review'))}
      ${tile(x.overdue, 'сорвано сроков', x.overdue ? 'bad' : '', goF('overdue'))}
      ${now.current ? tile(esc(L.phaseLabel(now.current.key)), now.behind ? `текущий этап · отставание ${now.behind} дн.` : 'текущий этап', now.behind ? 'bad' : '') : ''}
      ${now.next ? tile(now.daysToNext != null ? `${now.daysToNext} дн.` : '—', `до вехи «${esc(now.next.title)}»`) : ''}
      ${reqOpen.length ? tile(reqOpen.length, 'ждём от заказчика', 'warn', `data-act="goto-req" data-id="${esc(p.id)}"`) : ''}
      ${(rs => (rs.length ? tile(`★ ${(rs.reduce((a, m) => a + m.score, 0) / rs.length).toFixed(1).replace('.', ',')}`, `оценка заказчика · ${rs.length} ${plural(rs.length, 'оценка', 'оценки', 'оценок')}`, rs.some(m => m.score <= 3) ? 'warn' : '') : ''))((cab?.messages || []).filter(m => m.projectId === p.id && m.kind === 'rating' && m.score))}
      ${forecastTile(tasks, tile)}
      ${canMoney() ? tile(money(x.rest), 'остаток к оплате') : ''}
    </div>${goalHtml(tasks)}</section>`;

  // Participants: who works on the project (the future project chat is made from them).
  const members = memberIds(p);
  const inTasks = [...new Set(tasks.flatMap(t => [t.ownerId, ...(t.coOwnerIds || [])]))].filter(id => id && state.users.has(id) && !members.includes(id));
  const canEdit = A.canManageCatalog(state.me);
  const roleOf = u => A.roleLabel(u) || '';
  const addable = liveUsers().filter(u => !members.includes(u.id)).sort(byName);
  // 4.41: compact — small pills in one flow (ГИП first, then by role and name), «＋ участник» opens a search (memberPick).
  const order = u => (p.gipId === u.id || u.role === 'gip' || u.role === 'director' ? 0 : u.role === 'chief' ? 1 : u.role === 'specialist' ? 2 : 3);
  const SHORT_ROLE = { chief: 'главспец', specialist: 'спец.', director: 'директор' };
  const shortRole = u => (p.gipId === u.id || u.role === 'gip' ? 'ГИП' : (!u.roleId && SHORT_ROLE[u.role]) || roleOf(u).toLowerCase());
  const shown = members.map(id => state.users.get(id)).filter(Boolean).sort((a, b2) => order(a) - order(b2) || byName(a, b2));
  const people = `<section class="panel pt-people"><div class="panel-h"><h3>Участники</h3><span class="meta">${members.length}</span><span class="spacer"></span><span class="hint">из них будет собран чат проекта</span></div>
    <div class="pt-members">${shown.map(u => { const contact = p.contactId === u.id; return `<span class="pt-member${order(u) === 0 ? ' gip' : ''}" title="${esc(`${u.name} — ${roleOf(u)}${contact ? ', контакт для заказчика' : ''}`)}"><span class="pt-ava">${esc(initials(u.name))}</span>${esc(u.name)}<span class="pt-role">${esc(shortRole(u))}${contact ? ' · контакт' : ''}</span>${canEdit ? `<button class="pt-x" type="button" data-act="member-del" data-id="${esc(u.id)}" aria-label="Убрать ${esc(u.name)} из проекта">×</button>` : ''}</span>`; }).join('') || '<span class="hint">Пока никого. Добавьте тех, кто так или иначе задействован в проекте.</span>'}
      ${canEdit && addable.length ? '<button class="pt-plus" type="button" data-act="member-pick">＋ участник</button>' : ''}</div>
    ${canEdit && inTasks.length ? `<div class="row-in pt-add"><span class="hint">Работают в задачах, но не в участниках: ${inTasks.map(id => esc(state.users.get(id).name)).join(', ')}</span><button class="btn ghostbtn sm" type="button" data-act="member-add-tasks">Добавить их</button></div>` : ''}</section>`;

  const head = `<div class="pt-top">${SOLO ? '' : '<button class="btn ghostbtn sm" type="button" data-act="project-back">← Все проекты</button>'}
    ${projIcon(p).replace('proj-ic', 'proj-ic big')}<h2>${esc(p.name)}</h2>${favStar('p', p.id)}${p.archived ? '<span class="chip tone-idle">в архиве</span>' : projectStageChip(p)}${code ? `<span class="pcode mono">${esc(code)}</span>` : ''}${p.client ? `<span class="meta">${esc(p.client)}</span>` : ''}${projectGip(p) ? `<span class="meta">ГИП: ${esc(projectGip(p).name)}</span>` : ''}
    <span class="spacer"></span>${winBtn('project', p.id)}
    ${p.folder ? `<button class="btn ghostbtn sm" data-act="open-folder" data-id="${esc(p.id)}" type="button" title="${esc(p.folder)}">Папка проекта</button>` : ''}
    <button class="btn ghostbtn sm" type="button" data-act="techcard" title="Этапы, волны, задания смежникам">Техкарта</button>
    ${SOLO ? '' : `<button class="btn ghostbtn sm" type="button" data-act="project-gantt" data-id="${esc(p.id)}" title="Диаграмма Ганта только этого проекта: сроки разделов, критический путь, базовый план">${icon('gantt')} Гант проекта</button>`}
    ${canEdit ? `<button class="btn sm" type="button" data-act="project-timeline" data-id="${esc(p.id)}">Сроки</button>${comp ? `<button class="btn sm" type="button" data-act="autoplan" data-id="${esc(p.id)}" title="Сроки разделов по нормам мастерской, связи по техкарте, исполнители по загрузке — с предпросмотром">Предварительный график…</button>` : ''}<button class="btn sm" type="button" data-act="assign-board" data-id="${esc(p.id)}">Назначить исполнителей</button><button class="btn sm" type="button" data-act="ask-customer" data-id="${esc(p.id)}" title="ТУ, письма, согласования, решения — заказчик увидит в «Нужно от вас»">Запросить у заказчика</button>${A.canChat(state.me, p) ? (() => { const c = chatById(projectChatId(p.id)), n = c ? msgUnread(c).length : 0; return `<button class="btn sm" type="button" data-act="msg-project" data-id="${esc(p.id)}">Чат проекта${n ? ` <span class="cnt bad">${n}</span>` : ''}</button>`; })() : ''}<button class="btn sm" type="button" data-act="open-project-tab" data-id="${esc(p.id)}" data-tab="comp">Состав проекта</button><button class="btn sm" type="button" data-act="open-project-tab" data-id="${esc(p.id)}" data-tab="cust">Для заказчика</button><button class="btn sm" type="button" data-act="open-project" data-id="${esc(p.id)}">Изменить</button>` : ''}</div>`;
  const noComp = !comp ? `<section class="panel"><div class="empty-in"><p>Состав проекта ещё не сформирован. Генератор предложит разделы по ПП РФ № 87 и рабочую документацию к ним; каждый раздел станет задачей.</p>${canEdit ? `<button class="btn primary" type="button" data-act="open-project-tab" data-id="${esc(p.id)}" data-tab="comp">Открыть генератор состава</button>` : ''}</div></section>` : '';
  // 4.47: «Себестоимость» — for those who see the budget.
  const top = blocksHtml('pt', ['sum', 'people', ...(costOn(p) ? ['cost'] : [])], k => (k === 'sum' ? summary : k === 'cost' ? costBlock(p) : people), { wide: () => true });
  return `<div class="pt-page">${head}${top}${noComp}${pdHtml}${rdHtml}${otherHtml}${irdBlock(p)}${surveysBlock(p)}${assignmentsBlock(p)}${expertiseBlock(p)}${lettersBlock(p)}</div>`;
}

// 4.41: «＋ участник» — a small list with a search over the people not in the project yet (Enter — the first, Esc — close).
function memberPickClose() { document.querySelector('.pt-pick')?.remove(); }
function memberPick(btn) {
  if (document.querySelector('.pt-pick')) return memberPickClose();
  const p = state.projects.get(state.openProjectId); if (!p) return;
  const members = memberIds(p), list = liveUsers().filter(u => !members.includes(u.id)).sort(byName);
  const norm = v => String(v ?? '').toLowerCase().replace(/ё/g, 'е');
  const box = document.createElement('div');
  box.className = 'pt-pick';
  box.innerHTML = `<input id="pt-member-q" type="search" placeholder="Фамилия…" aria-label="Найти человека" autocomplete="off">
    <div class="pt-pick-l">${list.map(u => `<button type="button" data-act="member-add" data-id="${esc(u.id)}" data-q="${esc(norm(u.name))}"><span class="pt-ava">${esc(initials(u.name))}</span>${esc(u.name)}<span class="pt-role">${esc(A.roleLabel(u) || '')}</span></button>`).join('')}</div>`;
  document.body.append(box);
  const r = btn.getBoundingClientRect();
  box.style.left = `${Math.max(8, Math.min(r.left, innerWidth - box.offsetWidth - 8))}px`;
  box.style.top = `${r.bottom + 4 + box.offsetHeight > innerHeight ? Math.max(8, r.top - box.offsetHeight - 4) : r.bottom + 4}px`;
  const q = box.querySelector('input');
  q.focus();
  q.addEventListener('input', () => { const v = norm(q.value); for (const b of box.querySelectorAll('[data-q]')) b.hidden = !!v && !b.dataset.q.includes(v); });
  q.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.stopPropagation(); memberPickClose(); btn.focus(); }
    if (e.key === 'Enter') { e.preventDefault(); box.querySelector('[data-q]:not([hidden])')?.click(); }
  });
  const away = e => { if (!box.isConnected) return document.removeEventListener('pointerdown', away, true); if (!box.contains(e.target) && e.target !== btn) { memberPickClose(); document.removeEventListener('pointerdown', away, true); } };
  document.addEventListener('pointerdown', away, true);
  const onScroll = e => { if (!box.isConnected) return removeEventListener('scroll', onScroll, true); if (!box.contains(e.target)) { memberPickClose(); removeEventListener('scroll', onScroll, true); } };
  addEventListener('scroll', onScroll, true);
}

/* ---------- buttons and links of this part: data-act → handler (dispatched in 38-events.js) ---------- */
onAct({
  'project-page': ({ id }) => { openProjectPage(id); },
  'project-back': () => { state.openProjectId = null; render(); },
  // 4.52: the Gantt of this project only (the filter «Проект» over the chart, the works grouped by project).
  'project-gantt': ({ id }) => {
    if (!state.projects.has(id)) return;
    state.ganttFilter = { project: id, mark: '' };
    Object.assign(state.gantt, { mode: 'work', group: 'project' });
    saveLocal('gantt', { days: state.gantt.days, nameW: state.gantt.nameW, group: state.gantt.group, mode: 'work' });
    ACTIONS.get('tab')({ e: {}, id: 'gantt' });
  },
  'member-add': ({ id }) => { const p = state.projects.get(state.openProjectId), uid = id || $('#pt-member')?.value; memberPickClose(); if (p && uid) setMembers(p, [...memberIds(p), uid], `${state.users.get(uid)?.name} — в участниках`); },
  'member-pick': ({ el }) => memberPick(el),
  'member-del': ({ id }) => { const p = state.projects.get(state.openProjectId); if (p) setMembers(p, memberIds(p).filter(x => x !== id), 'Убран из участников'); },
  'member-add-tasks': () => { const p = state.projects.get(state.openProjectId); if (p) { const tasks = [...state.tasks.values()].filter(t => t.projectId === p.id); setMembers(p, [...memberIds(p), ...tasks.flatMap(t => [t.ownerId, ...(t.coOwnerIds || [])]).filter(x => x && state.users.has(x))], 'Участники добавлены'); } },
});
