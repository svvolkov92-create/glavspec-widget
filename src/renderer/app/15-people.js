/* ---------- handing a card from one person to another ---------- */
// Specialization check for giving card `t` to a staff member or an outside contractor; '' when it fits.
function misfitText(t, kind, toId) {
  if (kind === 'staff') {
    const u = state.users.get(toId), g = A.profileGaps(u, t);
    return g.length ? `Не подходит по специальности: ${g.map(x => x.mark).join(', ')}. ${u.name} делает: ${A.profileText(u)}.` : '';
  }
  const c = state.contractors.get(toId), g = A.contractorGaps(c, t);
  return g.length ? `Не подходит по специальности: ${g.join(', ')}. ${c.name} делает: ${c.specialty}.` : '';
}
// Modal: pick a recipient (unless `toId` is given) and confirm a misfit with «Всё равно назначить».
function askReassign(t, kind, fromId, toId = '') {
  return new Promise(resolve => {
    const cands = kind === 'staff'
      ? A.assignableOwners(state.me, liveUsers()).filter(u => !A.isGip(u) && u.id !== fromId).sort(byName)
      : contractorsArr().filter(c => c.id !== fromId);
    const nameOf = id => (kind === 'staff' ? state.users.get(id)?.name : state.contractors.get(id)?.name) || 'не назначен';
    const { root, close } = openModal(`<form class="modal" role="dialog" aria-modal="true" aria-labelledby="mtitle" novalidate>
      <h2 id="mtitle">Передать задачу</h2>
      <p><b>${esc(marksText(t))}</b> · ${esc(projectOf(t)?.name || '')}</p>
      <p class="hint">Сейчас: ${esc(nameOf(fromId))}</p>
      <div class="f"><label class="req" for="m-to">Кому</label><select id="m-to"><option value="">— выберите —</option>${cands.map(x => {
        const bad = misfitText(t, kind, x.id);
        return `<option value="${esc(x.id)}"${x.id === toId ? ' selected' : ''}>${esc(x.name)}${bad ? ' — не по специальности' : ''}</option>`;
      }).join('')}</select></div>
      <div class="warnline" id="m-warn" hidden><span id="m-warn-text"></span>
        <label class="chk"><input type="checkbox" id="m-force"> Всё равно назначить</label></div>
      <div class="err" id="m-err" hidden></div>
      <div class="modal-f"><button class="btn primary" type="submit">Передать</button><button class="btn" type="button" data-m="cancel">Отмена</button></div>
    </form>`, { onClose: resolve });
    const sel = root.querySelector('#m-to'), warn = root.querySelector('#m-warn');
    const sync = () => { const txt = sel.value ? misfitText(t, kind, sel.value) : ''; warn.hidden = !txt; root.querySelector('#m-warn-text').textContent = txt; root.querySelector('#m-force').checked = false; };
    sync();
    sel.addEventListener('change', sync);
    (toId ? root.querySelector('#m-force') : sel).focus();
    root.querySelector('form').addEventListener('submit', e => {
      e.preventDefault(); e.stopPropagation();
      const err = root.querySelector('#m-err');
      if (!sel.value) return modalErr(root, '#m-err', 'Выберите, кому передать.', 'select');
      const bad = misfitText(t, kind, sel.value);
      if (bad && !root.querySelector('#m-force').checked) return modalErr(root, '#m-err', 'Отметьте «Всё равно назначить» или выберите другого.', '#m-force');
      close({ toId: sel.value, forced: !!bad });
    });
  });
}
async function reassign(taskId, kind, fromId, toId = '') {
  const t = state.tasks.get(taskId);
  if (!t) return;
  const pick = await askReassign(t, kind, fromId, toId);
  if (!pick) return;
  let data;
  if (kind === 'staff') {
    const now = A.ownersOf(t);
    const owners = (now.includes(fromId) ? now.map(id => (id === fromId ? pick.toId : id)) : [pick.toId, ...now]).filter((v, i, a) => a.indexOf(v) === i);
    data = { ownerId: owners[0], coOwnerIds: owners.slice(1) };
    // The confirmation covers the card while any of its people stays out of profile.
    const anyGaps = owners.some(id => A.profileGaps(state.users.get(id), t).length);
    data.profileOk = anyGaps ? (pick.forced || !!t.profileOk) : false;
  } else data = { contractorId: pick.toId };
  const name = kind === 'staff' ? state.users.get(pick.toId)?.name : state.contractors.get(pick.toId)?.name;
  await write(op.update('tasks', taskId, data), `${marksText(t)} → ${name}${pick.forced ? ' (не по специальности)' : ''}`);
}

function taskList(ct, kind = '', holderId = '') {
  const movable = kind && canEditFields();
  const key = 'l:' + kind + holderId, lim = limitOf(key, 8), all = ct;
  ct = ct.slice(0, lim);
  return ct.length ? ct.map(t => {
    const p = projectOf(t), tm = timing(t);
    const role = kind === 'staff' && t.ownerId !== holderId ? (executorOf(t)?.u?.id === holderId ? 'исполнитель' : 'соисполнитель') : '';
    const co = role ? `<span class="chip tone-idle co-chip">${role}</span>` : '';
    return `<div class="ctask" data-act="open-task" data-id="${esc(t.id)}" role="button" tabindex="0"${movable ? ` draggable="true" data-move="${kind}:${esc(holderId)}"` : ''}>
      ${movable ? `<button class="btn ghostbtn sm ct-move" type="button" data-act="move-task" data-id="${esc(t.id)}" data-kind="${kind}" data-from="${esc(holderId)}" title="Передать другому (или перетащите задачу мышью на другого исполнителя)">⇄</button>` : ''}${co}
      <div class="l">${marksHtml(t)}<span class="num">${fmtDate(t.start)} → ${fmtDate(t.finish)}</span></div>
      <div class="r">${statusChip(t)}<span class="due ${tm.cls}">${esc(tm.text)}</span></div>
      <div class="p">${esc(p?.name || '—')}${t.title ? ' · ' + esc(t.title) : ''}</div>
    </div>`;
  }).join('') + moreBtn(key, all.length, ct.length, 30) : '<div class="none">Задач не назначено.</div>';
}
// 4.19: a short card — who, what state, the numbers; the click opens the person (profile and their work).
// Assignments do not count as cards: they show as «ждут заданий» (to this person's cards, not yet issued).
// 4.81: find a person and write to him at once — the search over «Люди» and «Написать» (a direct chat in «Сообщения»).
let pplQ = '', pplQTimer = null;
const pplText = x => [x.name, x.fullName, x.position, x.role && A.roleLabel(x), ...(x.role ? A.directionLabels(x) : []), x.email, x.phone, x.login, x.specialty, x.note]
  .filter(v => typeof v === 'string' && v).join(' ').toLowerCase();
const pplMatch = x => { const q = pplQ.trim().toLowerCase(); return !q || q.split(/\s+/).every(w => pplText(x).includes(w)); };
// on a card — the icon only (the name keeps its room); in the list — with the word
const writeBtn = (u, short = false) => (u.id === state.me?.id || !api.chatDirect ? '' : `<button class="btn ghostbtn sm ppl-write${short ? ' only-ic' : ''}" type="button" data-act="msg-direct" data-id="${esc(u.id)}" title="${esc(`Написать: ${u.name} — личная переписка в «Сообщениях»`)}" aria-label="${esc(`Написать: ${u.name}`)}">${icon('chat')}${short ? '' : '<span>Написать</span>'}</button>`);
function staffCard(u, list) {
  const work = ownedBy(u.id).filter(t => t.kind !== 'assign'), x = totals(work);
  const wait = asgWaitingFor(u.id).length, give = asgToGive(u.id).length, ab = upcomingAbsences(u)[0];
  // 4.85: a zero is greyed — the eye goes to what is there
  const stat = (k, v, cls = '', title = '') => `<div class="stat ${cls}${v ? '' : ' zero'}"${title ? ` title="${title}"` : ''}><span class="k">${k}</span><span class="v">${v}</span></div>`;
  const sub = `${u.position || A.roleLabel(u) || ''}${A.directionLabels(u).length ? ' · ' + A.directionLabels(u).join(', ') : ''}`;
  return `<article class="card staff pplcard" data-act="person-open" data-id="${esc(u.id)}"${dropAttr(u)} role="button" tabindex="0" title="Открыть: анкета и чем занят">
    <div class="card-h"><div class="row1 pplcard-row">${avatarHtml(u)}<div class="pc-name"><h3><span class="kicons">${userIcons(u)}</span>${esc(userLabel(u))}</h3>
      <span class="hint pc-sub" title="${esc(sub)}">${esc(sub)}</span></div>
      ${writeBtn(u, true)}${A.isGip(state.me) ? `<button class="btn ghostbtn sm only-ic pc-edit" data-act="open-user" data-id="${esc(u.id)}" type="button" title="Изменить: ${esc(u.name)}" aria-label="Изменить: ${esc(u.name)}">${icon('edit')}</button>` : ''}</div>
      <div class="pc-state">${A.isGip(u) ? '' : personStateChip(personState(u))}${ab ? `<span class="chip tone-warn">${esc(A.ABSENCE_KINDS[ab.kind] || 'нет')} ${fmtDate(ab.from)}–${fmtDate(ab.to)}</span>` : ''}${give ? `<span class="chip tone-idle" title="Задания смежникам, которые этот человек ещё не выдал">выдать заданий: ${give}</span>` : ''}</div></div>
    <div class="stats stats5">${stat('Задач', x.count)}${stat('В работе', x.active)}${stat('Сорвано', x.overdue, x.overdue ? 'bad' : '')}${stat('На проверке', x.review)}${stat('Ждут заданий', wait, wait ? 'waitv' : '', 'Задания от смежников к задачам этого человека, ещё не выданные')}</div>
    ${game ? gameStats(u, work) : ''}
  </article>`;
}
// «С первого раза» and thanks, counted over all the person's cards (archived projects too: history matters).
function gameStats(u, ct = null) {
  const all = ownedByAll(u.id);
  const ft = L.firstTime(all, state.today), th = L.thanksFor(all, u.id);
  if (!ft.done && !th) return '';
  return `<div class="game-line">${ft.done ? `<span title="Принято без единого круга замечаний: ${ft.clean} из ${ft.done}">✓ с первого раза <b>${ft.pct}%</b> <span class="hint">(${ft.clean} из ${ft.done})</span></span>` : ''}${th ? `<span title="Сколько раз коллеги сказали «спасибо» в обсуждениях">${icon('heart')} спасибо <b>${th}</b></span>` : ''}</div>`;
}
function contractorCard(c, list) {
    const ct = list.filter(t => t.contractorId === c.id).sort(sortByDeadline), x = totals(ct);
    const dueNow = ct.reduce((a, t) => a + L.cents(L.paymentPlan(t, state.today).dueNow), 0) / 100;
    const key = 'c:' + c.id, folded = isFolded(key);
    return `<article class="card${folded ? ' folded' : ''}" data-drop="contractor:${esc(c.id)}">
      <div class="card-h">
        <div class="row1">${foldBtn(key, folded)}<h3>${esc(c.name)}</h3><button class="btn ghostbtn sm" data-act="open-contractor" data-id="${esc(c.id)}" type="button">Изменить</button></div>
        ${c.specialty ? `<div class="spec">${esc(c.specialty)}</div>` : ''}
        <div class="contacts">
          ${contactLine('Телефон', c.phone)}${contactLine('Почта', c.email)}${contactLine('Мессенджер', c.messenger)}
          ${!c.phone && !c.email && !c.messenger ? '<div class="hint">Контакты не указаны</div>' : ''}
        </div>
        ${reliabilityHtml(c)}
        ${c.note ? `<div class="hint">${esc(c.note)}</div>` : ''}
      </div>
      <div class="stats">
        <div class="stat"><span class="k">Задач</span><span class="v">${x.count}</span></div>
        <div class="stat"><span class="k">В работе</span><span class="v">${x.active}</span></div>
        <div class="stat ${x.overdue ? 'bad' : ''}"><span class="k">Сорвано</span><span class="v">${x.overdue}</span></div>
        ${canMoney() ? `<div class="stat"><span class="k">${dueNow > 0 ? 'Пора платить' : 'К оплате'}</span><span class="v ${dueNow > 0 ? 'warnv' : ''}" title="Всего осталось ${money(x.rest)}">${money(dueNow > 0 ? dueNow : x.rest)}</span></div>`
          : `<div class="stat"><span class="k">На проверке</span><span class="v">${x.review}</span></div>`}
      </div>
      <div class="ctasks">${taskList(ct, 'contractor', c.id)}</div>
    </article>`;
}
let peopleMode = loadLocal('peopleMode', 'cards');
// Outside contractors: grouped by direction (from the marks of their specialty), groups and people open on click.
const cgOpen = new Set(loadLocal('cgOpen', []));
const coOpen = new Set(loadLocal('coOpen', []));
function toggleSet(set, key, store) { if (set.has(key)) set.delete(key); else set.add(key); saveLocal(store, [...set]); renderNow(); }
const CONTRACTOR_GROUPS = [['ar', 'Архитекторы'], ['kr', 'Конструкторы'], ['el', 'Электрики'], ['ss', 'Слаботочники'], ['water', 'Водоснабжение'], ['sewer', 'Водоотведение'], ['ov', 'Отопление и вентиляция'], ['pos', 'ПОС'], ['', 'Прочие и без специализации']];
function contractorRow(c, list) {
  const ct = list.filter(t => t.contractorId === c.id), x = totals(ct);
  const dueNow = ct.reduce((a, t) => a + L.cents(L.paymentPlan(t, state.today).dueNow), 0) / 100;
  const open = coOpen.has(c.id), r = L.reliability([...state.tasks.values()].filter(t => t.contractorId === c.id), state.today);
  const rel = r.grade === 'none' ? '<span class="hint">мало данных</span>' : `<span class="chip tone-${{ ok: 'ok', warn: 'warn', bad: 'bad' }[r.grade]}">${r.pct}% в срок</span>`;
  return `<div class="co-row${open ? ' open' : ''}" data-drop="contractor:${esc(c.id)}">
    <button class="co-line" type="button" data-act="co-toggle" data-id="${esc(c.id)}" aria-expanded="${open}">
      <span class="tree-tg">${open ? '▾' : '▸'}</span><span class="kicons">${A.contractorKinds(c).map(k => kindIcon(k)).join('')}</span>
      <b class="co-name">${esc(c.name)}</b><span class="hint co-spec">${esc(c.specialty || '')}${c.orgId && state.orgs?.get(c.orgId) ? ` · ${esc(state.orgs.get(c.orgId).name)}` : ''}</span>
      <span class="co-n" title="В работе">${x.active ? `в работе <b class="num">${x.active}</b>` : '<span class="hint">свободен</span>'}</span>
      <span class="co-n">${x.overdue ? `<span class="neg">сорвано <b class="num">${x.overdue}</b></span>` : ''}</span>
      ${canMoney() ? `<span class="co-n r">${dueNow > 0 ? `<span class="warnv">пора платить ${money(dueNow)}</span>` : ''}</span>` : `<span class="co-n">${x.review ? `на проверке ${x.review}` : ''}</span>`}
      <span class="co-rel">${rel}</span></button>
    ${open ? `<div class="co-body">${contractorCard(c, list)}</div>` : ''}
  </div>`;
}
function contractorsGrouped(people, list) {
  const groups = CONTRACTOR_GROUPS.map(([k, label]) => ({ k, label, people: people.filter(c => (A.contractorKinds(c)[0] || '') === k) })).filter(g => g.people.length);
  return `<div class="co-groups">${groups.map(g => {
    const open = cgOpen.has(g.k || '-'), active = list.filter(t => g.people.some(c => c.id === t.contractorId) && ACTIVE.has(t.status));
    const late = active.filter(t => timing(t).overdue).length;
    return `<section class="panel co-group${open ? '' : ' folded'}"><button class="panel-h co-gh" type="button" data-act="cg-toggle" data-id="${g.k || '-'}" aria-expanded="${open}">
        <span class="tree-tg">${open ? '▾' : '▸'}</span>${g.k ? kindIcon(g.k, 'big') : ''}<h3>${esc(g.label)}</h3><span class="meta">${g.people.length} · в работе ${active.length}${late ? ` · <span class="neg">сорвано ${late}</span>` : ''}</span></button>
      ${open ? `<div class="co-list">${g.people.map(c => contractorRow(c, list)).join('')}</div>` : ''}</section>`;
  }).join('')}</div>`;
}
// Compact list of staff: one line per person.
// 4.86: the width of a column — by dragging the border of its head (double click — back to auto), remembered;
// a click on a head sorts by it (again — the other way).
let pplColW = loadLocal('pplCols', {}), pplSort = loadLocal('pplSort', { k: '', d: 1 });
function staffList(staff, list) {
  const rows = staff.map(u => {
    const ct = ownedBy(u.id).filter(t => t.kind !== 'assign'), all = ownedByAll(u.id);
    return { u, x: totals(ct), wait: asgWaitingFor(u.id).length, ft: L.firstTime(all, state.today), th: L.thanksFor(all, u.id), ab: upcomingAbsences(u)[0] };
  });
  const KEY = { name: r => userLabel(r.u), role: r => A.roleLabel(r.u) || '', dirs: r => A.directionLabels(r.u).join(', '), active: r => r.x.active, overdue: r => r.x.overdue, review: r => r.x.review, wait: r => r.wait,
    first: r => r.ft.pct ?? -1, thanks: r => r.th || 0, away: r => r.ab?.from || '9999' };
  if (KEY[pplSort.k]) { const f = KEY[pplSort.k]; rows.sort((a, b) => { const x = f(a), y = f(b); return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'ru')) * pplSort.d || byName(a.u, b.u); }); }
  // a fixed layout: a narrowed column cuts its text with «…» (the full text — on hover); the buttons take what is left
  const DEF_W = { name: 210, role: 150, dirs: 170, active: 82, overdue: 82, review: 96, wait: 104, first: 110, thanks: 80, away: 140 };
  const cols = ['name', 'role', 'dirs', 'active', 'overdue', 'review', 'wait', ...(game ? ['first', 'thanks'] : []), 'away'];
  const wOf = k => pplColW[k] || DEF_W[k], tableW = cols.reduce((a, k) => a + wOf(k), 0) + 120;
  const th = (k, label, cls = '') => `<th class="${cls}${KEY[k] ? ' sortable' : ''}" data-col="${k}" style="width:${wOf(k)}px"${KEY[k] ? ` data-act="ppl-sort" data-k="${k}" aria-sort="${pplSort.k === k ? (pplSort.d > 0 ? 'ascending' : 'descending') : 'none'}" title="Сортировать"` : ''}>${label}${pplSort.k === k ? `<span class="sort-ar">${pplSort.d > 0 ? '▲' : '▼'}</span>` : ''}<span class="col-rs" data-col-rs="${k}" title="Потяните — ширина; двойной щелчок — по содержимому"></span></th>`;
  return `<div class="tablewrap"><table class="staff-t fixed" data-col-store="ppl" style="min-width:${tableW}px"><thead><tr>${th('name', 'Сотрудник')}${th('role', 'Роль')}${th('dirs', 'Направления')}${th('active', 'В работе', 'r')}${th('overdue', 'Сорвано', 'r')}${th('review', 'На проверке', 'r')}${th('wait', 'Ждут заданий', 'r')}${game ? th('first', 'С первого раза', 'r') + th('thanks', 'Спасибо', 'r') : ''}${th('away', 'Отсутствие')}<th></th></tr></thead><tbody>
    ${rows.map(({ u, x, wait, ft, th: thanks, ab }) => `<tr class="row" data-act="person-open" data-id="${esc(u.id)}"${dropAttr(u)} title="Открыть: анкета и чем занят"><td class="ellip" title="${esc(userLabel(u))}">${avatarHtml(u, 'sm')}<span class="kicons">${userIcons(u)}</span><b>${esc(userLabel(u))}</b></td><td class="hint ellip">${esc(A.roleLabel(u) || '')}${u.chiefId && state.users.get(u.chiefId) ? ` · ${esc(state.users.get(u.chiefId).name)}` : ''}</td>
        <td class="hint ellip" title="${esc(A.directionLabels(u).join(', '))}">${esc(A.directionLabels(u).join(', ')) || '—'}</td>
        <td class="r num">${x.active || '—'}</td><td class="r num ${x.overdue ? 'neg' : ''}">${x.overdue || '—'}</td><td class="r num">${x.review || '—'}</td><td class="r num">${wait || '—'}</td>
        ${game ? `<td class="r num">${ft.pct === null ? '—' : ft.pct + '%'}</td><td class="r num">${thanks ? icon('heart') + ' ' + thanks : '—'}</td>` : ''}
        <td>${ab ? `<span class="chip tone-warn">${esc(A.ABSENCE_KINDS[ab.kind] || 'нет')} ${fmtDate(ab.from)}–${fmtDate(ab.to)}</span>` : ''}</td>
        <td class="nowrap r ppl-acts">${writeBtn(u, true)}${A.canEditAbsences(state.me, u) ? `<button class="btn ghostbtn sm only-ic" type="button" data-act="absences" data-id="${esc(u.id)}" title="Отпуска и больничные: ${esc(u.name)}" aria-label="Отпуска: ${esc(u.name)}">${icon('day')}</button>` : ''}${A.isGip(state.me) ? `<button class="btn ghostbtn sm only-ic" data-act="open-user" data-id="${esc(u.id)}" type="button" title="Изменить: ${esc(u.name)}" aria-label="Изменить: ${esc(u.name)}">${icon('edit')}</button>` : ''}</td></tr>`).join('')}</tbody></table></div>`;
}

// 4.86: the filters of «Карточки», «Список» and «Загрузка» — role, direction, state; remembered.
let pplF = { role: '', dir: '', st: '', ...loadLocal('pplF', {}) };
const PPL_ST = { late: 'Срок сорван', work: 'В работе', review: 'Проверка', free: 'Свободен', away: 'Отсутствует' };
const pplStateOf = u => ({ late: 'late', work: 'work', idle: 'work', revision: 'work', checking: 'review', carry: 'review', free: 'free', away: 'away' })[personState(u).state] || '';
const pplFMatch = u => (!pplF.role || (pplF.role === 'gip' ? A.isGip(u) : u.role === pplF.role && !A.isGip(u)))
  && (!pplF.dir || (u.directions || []).includes(pplF.dir)) && (!pplF.st || pplStateOf(u) === pplF.st);
const pplFOn = () => !!(pplF.role || pplF.dir || pplF.st);
function pplFilterBar(all) {
  const dirs = A.DIRECTIONS.filter(d => all.some(u => (u.directions || []).includes(d.id)));
  const sel = (k, label, opts) => `<select class="ppl-f" data-f="${k}" aria-label="${label}"${pplF[k] ? ' data-on="1"' : ''}><option value="">${label}</option>${opts.map(([v, l]) => `<option value="${v}"${pplF[k] === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  return `<div class="ppl-fbar">${sel('role', 'Все роли', [['gip', 'ГИП и директор'], ['chief', 'Главспецы'], ['specialist', 'Специалисты']])}
    ${dirs.length ? sel('dir', 'Все направления', dirs.map(d => [d.id, d.label])) : ''}${sel('st', 'Любое состояние', Object.entries(PPL_ST))}
    ${pplFOn() ? '<button class="btn ghostbtn sm" type="button" data-act="ppl-f-reset">Сбросить</button>' : ''}</div>`;
}
// «Люди» (4.1, backlog item 17): the GIP sees all staff and all outside people; a chief — all staff and own outside
// people (added by him or working on his team's cards); a specialist — staff only.
// 4.25: the GIPs and the director are staff too — shown first (they were left out as «not executors»).
const STAFF_ORDER = { director: 0, gip: 1, chief: 2, specialist: 3 };
function peopleStaff() {
  return liveUsers().sort((a, b) => (STAFF_ORDER[a.role] ?? 9) - (STAFF_ORDER[b.role] ?? 9) || byName(a, b));
}
// Cards dropped on a person are given to him; a GIP is not given cards that way (as in the executor pickers).
const dropAttr = u => A.isGip(u) ? '' : ` data-drop="staff:${esc(u.id)}"`;
function peopleOutside() {
  if (A.isGip(state.me)) return contractorsArr();
  if (isSpec()) return [];
  const used = new Set(tasksArr().flatMap(t => [t.contractorId, String(t.coExecRef || '').startsWith('c:') ? t.coExecRef.slice(2) : '']).filter(Boolean));
  return contractorsArr().filter(c => c.createdBy === state.me?.id || used.has(c.id));
}
function viewPeople() {
  if (isEmpty()) return emptyState();
  const list = tasksArr(), allStaff = peopleStaff(), allOut = peopleOutside(), people = allOut.filter(pplMatch);
  const flat = ['cards', 'list', 'load'].includes(peopleMode), staff = allStaff.filter(u => pplMatch(u) && (!flat || pplFMatch(u)));
  const gip = A.isGip(state.me);
  const head = (title, hint, btn) => `<div class="people-h"><h2>${title}</h2>${hint}<span class="spacer"></span>${btn}</div>`;
  const mode = ['cards', 'list', 'load', 'tree', 'org'].includes(peopleMode) && !(peopleMode === 'tree' && isSpec()) ? peopleMode : 'cards';
  const modeSeg = `<span class="seg"><button class="btn sm ${mode === 'cards' ? 'on' : ''}" type="button" data-act="people-mode" data-v="cards" title="Коротко: кто чем занят — щелчок по карточке откроет человека">Карточки</button><button class="btn sm ${mode === 'list' ? 'on' : ''}" type="button" data-act="people-mode" data-v="list" title="Одна строка на человека">Список</button><button class="btn sm ${mode === 'load' ? 'on' : ''}" type="button" data-act="people-mode" data-v="load" title="Сколько задач у каждого по неделям вперёд и где отпуска (4.58)">Загрузка</button><button class="btn sm ${mode === 'tree' ? 'on' : ''}" type="button" data-act="people-mode" data-v="tree" title="Структура: ГИП → главспецы → специалисты, цифры по группам, доступ к бюджету"${isSpec() ? ' hidden' : ''}>Структура</button><button class="btn sm ${mode === 'org' ? 'on' : ''}" type="button" data-act="people-mode" data-v="org" title="Оргструктура: отделы и группы с руководителями — видна всем штатным">Оргструктура</button></span>`;
  const searchable = mode !== 'tree' && mode !== 'org', q = pplQ.trim();
  const find = searchable ? `<input id="ppl-q" class="org-q" type="search" placeholder="Найти: фамилия, должность, раздел" value="${esc(pplQ)}" aria-label="Найти человека" title="Enter — написать, если найден один человек">` : '';
  const cnt = (n, all) => `<span class="cnt">${n}${(q || pplFOn()) && searchable && n !== all ? ` из ${all}` : ''}</span>`;
  return head(`Штатные ${cnt(staff.length, allStaff.length)}`, tip('people-staff', 'У каждого штатного свой пульт — войти можно, выбрав имя в заголовке.', 'inline'),
      find + modeSeg + (gip && mode !== 'tree' && mode !== 'org' ? '<button class="btn sm" data-act="new-user" data-role="specialist" type="button">+ Сотрудник</button>' : ''))
    + (searchable ? pplFilterBar(allStaff) : '')
    + (mode === 'org' ? viewOrg() : mode === 'tree' ? viewTeam()
      : (q || pplFOn()) && !staff.length ? `<p class="hint people-empty">Никого не нашли${q ? ` по «${esc(q)}»` : ''}${pplFOn() ? ' с такими отборами — <button class="linkbtn" type="button" data-act="ppl-f-reset">сбросить</button>' : ''}.</p>`
      : !staff.length ? `<p class="hint people-empty">${gip ? 'Штатных сотрудников пока нет.' : 'Специалистов в вашей команде пока нет — их добавляет ГИП.'}</p>`
      : mode === 'list' ? staffList(staff, list)
      : mode === 'load' ? loadGrid(staff, list)
      : `<div class="cards pplcards">${staff.map(u => staffCard(u, list)).join('')}</div>`)
    + (isSpec() ? '' : head(`Подрядчики ${cnt(people.length, allOut.length)}`, tip('people-outside', 'Внештатные, без доступа к программе — сроки и оплату по ним ведёт главспец. Сгруппированы по направлениям из специализации.', 'inline'),
      `${people.length ? `<button class="btn ghostbtn sm" type="button" data-act="cg-all" data-on="1">▾ Раскрыть группы</button><button class="btn ghostbtn sm" type="button" data-act="cg-all" data-on="0">▸ Свернуть</button>` : ''}<button class="btn sm" data-act="new-contractor" type="button">+ Подрядчик</button>`)
    + (people.length ? contractorsGrouped(people, list)
      : `<p class="hint people-empty">${A.isGip(state.me) ? 'Добавьте подрядчиков с контактами — затем их можно будет назначать на задачи.' : 'Здесь — ваши подрядчики: добавленные вами и работающие по задачам вашей группы.'}</p>`));
}

// 4.58: «Загрузка» — people × the next weeks: how many cards of each run in that week; absences marked.
let loadWeeks = loadLocal('loadWeeks', 8);
function loadGrid(staff, list) {
  const LOAD_WEEKS = [4, 8, 12].includes(loadWeeks) ? loadWeeks : 8;
  const mon = (() => { const d = new Date(state.today + 'T00:00:00'); return addDays(state.today, -((d.getDay() + 6) % 7)); })();
  const weeks = Array.from({ length: LOAD_WEEKS }, (_, i) => { const a = addDays(mon, i * 7); return { a, b: addDays(a, 6) }; });
  const weekNo = iso => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7)); const y = new Date(d.getFullYear(), 0, 4); return 1 + Math.round(((d - y) / 864e5 - 3 + ((y.getDay() + 6) % 7)) / 7); };
  const active = list.filter(t => ACTIVE.has(t.status) && (isDate(t.finish) || isDate(t.start)));
  const tone = n => (n >= 5 ? 'hi' : n >= 3 ? 'mid' : n ? 'lo' : 'zero');
  const rows = staff.map(u => {
    const mine = active.filter(t => t.ownerId === u.id || executorOf(t)?.u?.id === u.id || hasOwner(t, u.id));
    const cells = weeks.map(w => {
      const away = A.absencesOf(u).find(a => a.from <= w.b && a.to >= w.a);
      const n = mine.filter(t => { const s = isDate(t.start) ? t.start : t.finish, f = isDate(t.finish) ? t.finish : t.start; return s <= w.b && f >= w.a; }).length;
      const late = mine.filter(t => isDate(t.finish) && t.finish >= w.a && t.finish <= w.b).length;
      return `<td class="ld ld-${tone(n)}${away ? ' away' : ''}"><button class="ld-b" type="button" data-act="load-cell" data-id="${esc(u.id)}" title="${esc(`${u.name}, неделя ${fmtDate(w.a).slice(0, 5)}–${fmtDate(w.b).slice(0, 5)}: в работе ${n}${late ? `, сдач ${late}` : ''}${away ? ` · ${A.ABSENCE_KINDS[away.kind] || 'отсутствует'} ${fmtDate(away.from)}–${fmtDate(away.to)}` : ''}`)}">${away && !n ? 'отп.' : n}${away && n ? '<i class="ld-away">отп.</i>' : ''}</button></td>`;
    }).join('');
    return `<tr><th scope="row"><button class="linkbtn" type="button" data-act="open-user" data-id="${esc(u.id)}">${esc(u.name)}</button><span class="hint"> · ${esc(A.roleLabel(u) || '')}</span></th>${cells}</tr>`;
  }).join('');
  const wseg = `<span class="seg" role="group" aria-label="Сколько недель">${[4, 8, 12].map(n => `<button class="btn sm${n === LOAD_WEEKS ? ' on' : ''}" type="button" data-act="load-weeks" data-v="${n}">${n} нед.</button>`).join('')}</span>`;
  return `<section class="panel"><div class="panel-h"><h3>Загрузка по неделям</h3><span class="meta">сколько задач у человека идёт в эту неделю</span><span class="spacer"></span>${wseg}</div>
    <div class="tablewrap"><table class="load-t"><thead><tr><th>Кто</th>${weeks.map(w => `<th class="r" title="${fmtDate(w.a)} – ${fmtDate(w.b)}">${weekNo(w.a)}<span class="hint"> · ${fmtDate(w.a).slice(0, 5)}</span></th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
    <div class="tl-legend hint"><span class="ld-key ld-zero"></span>свободен <span class="ld-key ld-lo"></span>1–2 <span class="ld-key ld-mid"></span>3–4 <span class="ld-key ld-hi"></span>5 и больше <span class="ld-key away"></span>отпуск или больничный · щелчок — задачи человека</div></section>`;
}
// Staff have their own panel in the program; outside contractors do not and are tracked by the chief.
function staffArr() {
  const all = liveUsers().filter(u => !A.isGip(u));
  const mine = A.isGip(state.me) ? all : all.filter(u => u.id === state.me?.id || (u.role === 'specialist' && u.chiefId === state.me?.id));
  return mine.sort((a, b) => (a.role === b.role ? byName(a, b) : a.role === 'chief' ? -1 : 1));
}

/* ---------- buttons and links of this part: data-act → handler (dispatched in 38-events.js) ---------- */
onAct({
  'set-game': ({ el }) => { game = el.dataset.v === '1'; saveLocal('game', game); renderNow(); },
  'load-cell': ({ id }) => { openCounter('active'); state.filters.owner = id; renderNow(); },
  'people-mode': ({ el }) => { peopleMode = el.dataset.v; saveLocal('peopleMode', peopleMode); renderNow(); },
  'ppl-sort': ({ el }) => { const k = el.dataset.k; pplSort = { k, d: pplSort.k === k ? -pplSort.d : 1 }; saveLocal('pplSort', pplSort); renderNow(); },
  'load-weeks': ({ el }) => { loadWeeks = Number(el.dataset.v) || 8; saveLocal('loadWeeks', loadWeeks); renderNow(); },
  'ppl-f-reset': () => { pplF = { role: '', dir: '', st: '' }; saveLocal('pplF', pplF); renderNow(); },
  'cg-toggle': ({ id }) => { toggleSet(cgOpen, id, 'cgOpen'); },
  'co-toggle': ({ id }) => { toggleSet(coOpen, id, 'coOpen'); },
  'cg-all': ({ el }) => { if (el.dataset.on === '1') CONTRACTOR_GROUPS.forEach(([k]) => cgOpen.add(k || '-')); else cgOpen.clear(); saveLocal('cgOpen', [...cgOpen]); renderNow(); },
  'move-task': ({ e, el, id }) => { e.stopPropagation(); reassign(id, el.dataset.kind, el.dataset.from); },
});

// 4.86: a filter of «Люди» changed
document.addEventListener('change', e => {
  const f = e.target.closest?.('select.ppl-f[data-f]');
  if (!f) return;
  pplF = { ...pplF, [f.dataset.f]: f.value }; saveLocal('pplF', pplF); renderNow();
});
