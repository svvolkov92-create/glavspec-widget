/* ---------- roles: header markup, user switch, team ---------- */
// data-role-hide="spec" — hidden from specialists; "gip" — shown to the GIP only.
function roleAllows(spec) {
  if (spec === 'gip') return A.isGip(state.me);
  if (spec === 'spec') return !isSpec();
  return true;
}
const liveUsers = () => [...(state.users?.values() || [])];
const usersByRole = r => liveUsers().filter(u => u.role === r).sort(byName);
const userTag = u => `${A.roleLabel(u) || ''}${A.directionLabels(u).length ? ' · ' + A.directionLabels(u).join(', ') : ''}`;

function setUserMenu(open) {
  const menu = $('#user-menu');
  if (open) {
    const item = u => `<button role="menuitem" type="button" data-act="switch-user" data-id="${esc(u.id)}"${u.id === state.me?.id ? ' aria-current="true"' : ''}>
      <b>${esc(u.name)}</b><small>${esc(userTag(u))}</small></button>`;
    if (state.remote) {
      menu.innerHTML = `<div class="menu-h">${esc(state.me?.name || '')}</div><p class="role-hint">${esc(userTag(state.me || {}))} · общая база ${esc(state.remote.url || '')}, вход «${esc(state.remote.login || '')}»</p>
        <button role="menuitem" type="button" data-act="my-profile"><b>Моя анкета</b><small>Фото, о себе, контакты, программы</small></button>
        ${PHONE_MQ?.matches && document.documentElement.classList.contains('web') && loadLocal('phoneOff', false) ? '<button role="menuitem" type="button" data-act="ph-phone"><b>Версия для телефона</b><small>Свои экраны: Мой день, проверка, карточки, проекты</small></button>' : ''}
        <button role="menuitem" type="button" data-act="server"><b>Сервер Пульта…</b><small>Связь, пароль${A.isGip(state.me) ? ', кто может входить' : ''}</small></button>`;
      menu.hidden = !open; $('#btn-user').setAttribute('aria-expanded', String(open)); return;
    }
    menu.innerHTML = [['director', 'Директор'], ['gip', 'ГИП'], ['chief', 'Главспецы'], ['specialist', 'Специалисты']]
      .map(([r, l]) => usersByRole(r).length ? `<div class="menu-h">${l}</div>${usersByRole(r).map(item).join('')}` : '').join('')
      + (state.me ? '<button role="menuitem" type="button" data-act="my-profile"><b>Моя анкета</b><small>Фото, о себе, контакты, программы</small></button>' : '')
      + '<p class="role-hint">Локальная версия: вход без пароля, роли разделяют интерфейс, но не защищают файл данных.</p>'
      + (api.serverInfo ? '<button role="menuitem" type="button" data-act="server"><b>Сервер Пульта…</b><small>Общая база команды: подключиться или перенести</small></button>' : '');
  }
  menu.hidden = !open;
  $('#btn-user').setAttribute('aria-expanded', String(open));
  if (open) menu.querySelector('[aria-current]')?.focus();
}
// «Свой вид» (3.6): each person on this computer keeps their own tab, columns, sorting, folded blocks, Gantt and
// view settings. Switching the user stores the current set under the old user and brings back the new one's.
const VIEW_KEYS = ['tab', 'cols', 'sort', 'folded', 'gantt', 'kbLanes', 'overview', 'peopleMode', 'presets', 'dense', 'teamCollapsed', 'progWeight', 'quietDays', 'tabOrder', 'hiddenTabs', 'nav', 'scroll'];
function swapView(fromId, toId) {
  try {
    if (fromId) localStorage.setItem('glavspec.view:' + fromId, JSON.stringify(Object.fromEntries(VIEW_KEYS.map(k => [k, localStorage.getItem('glavspec.' + k)]))));
    const saved = JSON.parse(localStorage.getItem('glavspec.view:' + toId) || 'null');
    if (!saved) return false; // first visit: keep the current view as a start
    for (const k of VIEW_KEYS) { if (saved[k] == null) localStorage.removeItem('glavspec.' + k); else localStorage.setItem('glavspec.' + k, saved[k]); }
    return true;
  } catch { return false; }
}
async function switchUser(id) {
  setUserMenu(false);
  if (id === state.me?.id) return;
  if (state.drawer) closeDrawer();
  const from = state.me?.id;
  const res = await api.switchUser(id);
  if (!res?.ok) return toast(res?.message || 'Не удалось сменить пользователя.', true);
  const u = state.users.get(id);
  const msg = `Вы вошли как ${u ? u.name : 'другой пользователь'} — ${A.titleFor(u)}`;
  if (swapView(from, id)) { try { sessionStorage.setItem('glavspec.toast', msg + ' · свой вид восстановлен'); } catch { /* optional */ } api.reloadWindow(); return; }
  toast(msg);
}

function ownerStats(uid) {
  const list = tasksArr().filter(t => hasOwner(t, uid));
  const active = list.filter(t => L.ACTIVE.has(t.status));
  return { total: list.length, active: active.length, overdue: active.filter(t => timing(t).overdue).length, review: list.filter(t => t.status === 'review').length };
}
// Tree: GIP → chiefs → their specialists. Specialists without a chief hang under «Без главспеца».
const teamCollapsed = new Set(loadLocal('teamCollapsed', []));
function toggleTeamNode(id) {
  if (teamCollapsed.has(id)) teamCollapsed.delete(id); else teamCollapsed.add(id);
  saveLocal('teamCollapsed', [...teamCollapsed]);
  renderNow();
}
function viewTeam() {
  const gip = A.isGip(state.me);
  const visible = gip ? liveUsers() : liveUsers().filter(u => u.id === state.me.id || (u.role === 'specialist' && u.chiefId === state.me.id));
  const subsOf = id => visible.filter(u => u.role === 'specialist' && u.chiefId === id).sort(byName);
  const budgetCell = u => u.role === 'chief' ? (gip
    ? `<label class="chk"><input type="checkbox" data-act="toggle-budget" data-id="${esc(u.id)}"${u.canSeeBudget ? ' checked' : ''}> видит бюджет</label>`
    : (u.canSeeBudget ? 'видит бюджет' : 'бюджет скрыт')) : A.isDirector(u) ? 'полный доступ' : u.role === 'gip' ? 'свои проекты и где участник' : 'без бюджета';
  // depth: 0 GIP, 1 chief, 2 specialist; `kids` — ids under this node, for branch totals and collapsing.
  const row = (u, depth, kids = [], last = false, trunk = false) => {
    const own = ownerStats(u.id);
    const branch = kids.reduce((a, id) => { const x = ownerStats(id); return { active: a.active + x.active, overdue: a.overdue + x.overdue, review: a.review + x.review }; }, own);
    const s = kids.length && u.role === 'chief' ? branch : own;
    const open = !teamCollapsed.has(u.id);
    const toggle = kids.length ? `<button class="tree-tg" type="button" data-act="team-toggle" data-id="${esc(u.id)}" aria-expanded="${open}" title="${open ? 'Свернуть' : 'Развернуть'}">${open ? '▾' : '▸'}</button>` : '<span class="tree-tg ph"></span>';
    const addSub = gip && u.role === 'chief' ? `<button class="btn ghostbtn sm" data-act="new-user" data-role="specialist" data-chief="${esc(u.id)}" type="button" title="Добавить специалиста в группу">+ специалист</button>` : '';
    return `<tr class="tree d${depth}${last ? ' last' : ''}${trunk ? ' trunk' : ''}" style="--d:${depth}">
      <td><div class="tree-cell" style="--d:${depth}">${toggle}<span class="tree-dot r-${u.role}"></span><span class="kicons">${userIcons(u)}</span>
        <span><b>${esc(userLabel(u))}</b>${kids.length && u.role === 'chief' ? `<div class="hint">в группе ${kids.length + 1} · цифры по группе</div>` : ''}</span></div></td>
      <td>${esc(userTag(u))}</td>
      <td class="r num">${s.active}</td><td class="r num${s.overdue ? ' neg' : ''}">${s.overdue}</td><td class="r num">${s.review}</td>
      <td>${budgetCell(u)}</td>
      <td class="nowrap">${addSub}${gip ? `<button class="btn ghostbtn sm" data-act="open-user" data-id="${esc(u.id)}" type="button">Изменить</button>` : ''}</td></tr>`;
  };
  // `lastChief`: no sibling below, so the GIP's line stops at this chief.
  const chiefBranch = (c, depth, lastChief = true) => {
    const subs = subsOf(c.id);
    return row(c, depth, subs.map(x => x.id), lastChief) + (teamCollapsed.has(c.id) ? '' : subs.map((x, i) => row(x, depth + 1, [], i === subs.length - 1, !lastChief)).join(''));
  };
  let body;
  if (gip) {
    const chiefs = visible.filter(u => u.role === 'chief').sort(byName);
    const orphans = visible.filter(u => u.role === 'specialist' && !chiefs.some(c => c.id === u.chiefId)).sort(byName);
    const gips = visible.filter(A.isGip).sort((a, b) => A.isDirector(b) - A.isDirector(a) || byName(a, b));
    const top = gips[0];
    const under = chiefs.map((c, i) => chiefBranch(c, 1, i === chiefs.length - 1 && !orphans.length)).join('')
      + (orphans.length ? `<tr class="tree d1 last orphan-h" style="--d:1"><td colspan="7"><div class="tree-cell" style="--d:1"><span class="tree-tg ph"></span><span class="hint">Без главспеца — ${orphans.length}: назначьте руководителя в карточке сотрудника</span></div></td></tr>`
        + orphans.map((x, i) => row(x, 2, [], i === orphans.length - 1)).join('') : '');
    body = (top ? row(top, 0, chiefs.map(c => c.id).concat(orphans.map(o => o.id))) : '')
      + (top && teamCollapsed.has(top.id) ? '' : under)
      + gips.slice(1).map(g => row(g, 0)).join('');
  } else {
    body = chiefBranch(state.me, 0);
  }
  return `<section class="panel team">
    <div class="panel-h"><h3>Структура команды</h3><span class="spacer"></span>${gip ? '<button class="btn primary sm" data-act="new-user" type="button">+ Сотрудник</button>' : ''}</div>
    ${tip('team', gip ? 'Структура: ГИП → главспецы → их специалисты. Цифры у главспеца — по всей его группе. Подрядчики (внештатные) — ниже на этой же вкладке.'
      : 'Вы и ваши специалисты. Состав команды и доступ к бюджету меняет ГИП.', 'team-hint')}
    <div class="tablewrap"><table class="tree-tbl"><thead><tr><th>Сотрудник</th><th>Роль и направления</th><th class="r">В работе</th><th class="r">Сорвано</th><th class="r">На проверке</th><th>Бюджет</th><th></th></tr></thead>
    <tbody>${body}</tbody></table></div>
    ${visible.some(u => u.role === 'specialist') ? '' : `<div class="empty-hint">${gip
      ? '<b>Специалистов пока нет.</b> Нажмите «+ Сотрудник» или «+ специалист» в строке главспеца — каждому сразу создаётся свой пульт. Затем карточки можно спускать им, а здесь будет видна загрузка группы.'
      : '<b>В вашей группе пока нет специалистов.</b> Их добавляет ГИП; после этого вы сможете спускать им карточки и видеть их работу здесь.'}</div>`}</section>`;
}
async function toggleBudget(id, on) {
  const u = state.users.get(id);
  if (!u) return;
  await write(op.update('users', id, { canSeeBudget: on }), on ? `${u.name} теперь видит бюджет` : `${u.name} больше не видит бюджет`);
}

function openUser(id, role = 'specialist', chiefId = '') {
  const chief = chiefId && state.users.get(chiefId);
  const u = id ? state.users.get(id) : { role: A.ROLES[role] ? role : 'specialist', chiefId: chief ? chiefId : '', directions: chief ? [...(chief.directions || [])] : [] };
  if (!u) return toast('Сотрудник не найден.', true);
  state.drawer = { kind: 'user', id };
  // 4.54: the history of rates is edited in its own window («Ставки…») and saved with the person (the draft).
  state.draft = A.canSeeCost(state.me) ? { rates: ratesOfUser(u) } : null;
  const chiefs = usersByRole('chief');
  const owned = id ? [...state.tasks.values()].filter(t => hasOwner(t, id)).length : 0;
  drawerShell({
    title: id ? 'Штатный сотрудник' : 'Новый сотрудник',
    body: `${id ? '' : kindSwitch('staff')}<div class="fgrid">
      <div class="f wide"><label class="req" for="u-name">Имя</label><input id="u-name" name="name" value="${esc(u.name || '')}" maxlength="120" placeholder="Иванов И. И."></div>
      <div class="f"><label for="u-role">Роль</label><select id="u-role" name="role"${id === state.me.id ? ' disabled' : ''}>
        ${Object.entries(A.ROLES).map(([r, x]) => `<option value="${r}"${u.role === r && !A.customRole(u) ? ' selected' : ''}>${x.label}</option>`).join('')}
        ${customRoles().length ? `<optgroup label="Свои роли (Настройки → Права)">${customRoles().map(r => `<option value="r:${esc(r.id)}"${A.customRole(u)?.id === r.id ? ' selected' : ''}>${esc(r.label)}</option>`).join('')}</optgroup>` : ''}</select></div>
      <p class="hint wide" id="u-role-custom" hidden></p>
      <p class="hint wide" data-for-role="director">Директор видит все проекты, деньги и людей, назначает других директоров.</p>
      <p class="hint wide" data-for-role="gip">ГИП видит свои проекты и проекты без ГИПа полностью, чужие — только если его пригласили участником (без договора и денег). Людей, контрагентов и сервер ведёт наравне с директором.</p>
      <div class="f" data-for-role="specialist"><label for="u-chief">Главспец</label><select id="u-chief" name="chiefId">
        <option value="">— не назначен —</option>${chiefs.map(c => `<option value="${esc(c.id)}"${u.chiefId === c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
      <div class="f wide" data-for-role="chief specialist"><span class="lbl">Направления</span><div class="chk-row">
        ${A.DIRECTIONS.map(d => `<label class="chk"><input type="checkbox" name="dir" value="${d.id}"${(u.directions || []).includes(d.id) ? ' checked' : ''}> ${esc(d.label)}</label>`).join('')}</div></div>
      <div class="f wide" data-for-role="chief"><label class="chk"><input type="checkbox" name="canSeeContacts"${u.canSeeContacts ? ' checked' : ''}> Видит заказчиков и их контакты (кабинет заказчика)</label></div>
      <div class="f wide" data-for-role="chief"><label class="chk"><input type="checkbox" name="canSeeBudget"${u.canSeeBudget ? ' checked' : ''}> Видит бюджет и оплаты своих карточек</label></div>
      <div class="f"><label for="u-phone">Телефон</label><input id="u-phone" name="phone" type="tel" value="${esc(u.phone || '')}" maxlength="40"></div>
      <div class="f"><label for="u-email">Почта</label><input id="u-email" name="email" type="email" value="${esc(u.email || '')}" maxlength="120"></div>
      <div class="f"><label for="u-msg">Мессенджер</label><input id="u-msg" name="messenger" value="${esc(u.messenger || '')}" maxlength="120"></div>
      <div class="f"><label for="u-pos">Должность</label><input id="u-pos" name="position" value="${esc(u.position || '')}" maxlength="120" placeholder="Ведущий инженер"></div>
      ${A.canSeeCost(state.me) ? `<div class="f"><span class="lbl">Ставка, ₽ в час</span><div class="rate-now" id="u-rates">${ratesSummary(state.draft?.rates)}</div><button class="btn sm" type="button" data-act="rates-edit">Ставки…</button><span class="hint">Для себестоимости разделов: часы × ставка дня работы. Видят директор и ГИПы с доступом к деньгам.</span></div>` : ''}
      <div class="f"><label for="u-hire">Дата приёма</label><input id="u-hire" name="hireDate" type="date" value="${esc(u.hireDate || '')}"></div>
      <div class="f"><label for="u-bday">День рождения</label><input id="u-bday" name="birthday" type="date" value="${esc(u.birthday || '')}"><span class="hint">Сотрудник указывает его сам один раз; исправить можно здесь. Год не показывается.</span></div>
    </div>
    ${id ? '<p class="hint">Фото, «о себе» и программы сотрудник заполняет сам — «Моя анкета» в меню под своим именем.</p>' : ''}
    <p class="hint">${id ? 'Пульт сотрудника' : 'Пульт для сотрудника создаётся автоматически'}: войти в него — щелчок по имени в заголовке программы.</p>
    <div class="err" id="form-err" hidden></div>
    ${id ? `<p class="hint">Карточек на сотруднике: ${owned}.</p>` : ''}`,
    footer: `<button class="btn primary" type="submit">${id ? 'Сохранить' : 'Добавить'}</button>
      <button class="btn" data-act="discard" type="button">Отмена</button>
      <span class="spacer"></span>
      ${id && id !== state.me.id ? '<button class="btn danger" data-act="ask-delete" type="button">Удалить</button>' : ''}`,
  });
  syncUserForm();
  markClean();
  if (!id) $('#u-name').focus();
}
// 4.54: rates with the date they act from. A person without a history but with the single rate of 4.47 starts with
// it «since always»; the hours of a day are priced by the rate of that day, so a new rate does not change the past.
const ratesOfUser = u => (Array.isArray(u?.rates) ? u.rates.map(x => ({ from: x.from || '', rate: Number(x.rate) || 0 }))
  : Number(u?.rate) > 0 ? [{ from: '', rate: Number(u.rate) }] : []).sort((a, b) => a.from.localeCompare(b.from));
function ratesSummary(list) {
  if (!list?.length) return '<span class="hint">не указана</span>';
  const now = L.rateAt({ rates: list }, todayStr()), cur = [...list].reverse().find(x => !x.from || x.from <= todayStr());
  const next = list.find(x => x.from > todayStr());
  return `<b>${now ? `${rub(now)}/ч` : '—'}</b> <span class="hint">${cur?.from ? `с ${fmtDate(cur.from)}` : cur ? 'с самого начала' : 'ещё не действует'}${list.length > 1 ? ` · ставок в истории: ${list.length}` : ''}${next ? ` · с ${fmtDate(next.from)} — ${rub(next.rate)}/ч` : ''}</span>`;
}
function ratesDialog() {
  const draft = state.draft;
  if (!draft) return;
  const rows = draft.rates.length ? draft.rates.map(x => ({ ...x })) : [{ from: '', rate: 0 }];
  const rowHtml = (x, i) => `<tr data-i="${i}"><td>${x.from === '' && i === 0 ? '<span class="hint">с самого начала</span><input type="hidden" name="from" value="">' : `<input type="date" name="from" value="${esc(x.from)}" aria-label="С даты">`}</td>
    <td><input name="rate" inputmode="decimal" value="${x.rate ? esc(String(x.rate)) : ''}" placeholder="1 200" aria-label="Ставка, ₽ в час"></td>
    <td><button class="icon" type="button" data-rm="${i}" title="Убрать эту ставку" aria-label="Убрать эту ставку">✕</button></td></tr>`;
  const { root, q, close } = openModal(`<form class="modal" role="dialog" aria-modal="true" aria-labelledby="rt-t" novalidate><h2 id="rt-t">Ставки · ${esc(val('name') || 'сотрудник')}</h2>
    <p class="hint">Часы считаются по ставке, которая действовала в день работы. Новая ставка с новой даты не пересчитывает прошлое.</p>
    <table class="rates-t"><thead><tr><th>Действует с</th><th>₽ в час</th><th></th></tr></thead><tbody></tbody></table>
    <button class="btn sm" type="button" data-add>+ Новая ставка</button>
    <div class="err" id="rt-err" hidden></div>
    <div class="modal-f"><button class="btn primary" type="submit">Готово</button><button class="btn" type="button" data-m="cancel">Отмена</button></div></form>`);
  const body = q('tbody');
  const read = () => [...body.querySelectorAll('tr')].map(tr => ({ from: tr.querySelector('[name="from"]').value, rate: tr.querySelector('[name="rate"]').value }));
  const draw = list => { body.innerHTML = list.map(rowHtml).join(''); };
  draw(rows);
  root.addEventListener('click', e => {
    const rm = e.target.closest('[data-rm]');
    if (rm) { const list = read(); list.splice(Number(rm.dataset.rm), 1); draw(list); }
    if (e.target.closest('[data-add]')) { const list = read(); list.push({ from: todayStr(), rate: '' }); draw(list); body.querySelector('tr:last-child [name="rate"]').focus(); }
  });
  q('form').addEventListener('submit', e => {
    e.preventDefault(); e.stopPropagation();
    const list = [];
    for (const x of read()) {
      if (x.from === '' && x.rate === '') continue; // an empty «since always» row: no rate before the first date
      if (x.from !== '' && !isDate(x.from)) return modalErr(root, '#rt-err', 'Укажите дату, с которой действует ставка.');
      const r = x.rate === '' ? NaN : parseMoney(x.rate);
      if (Number.isNaN(r) || r < 0 || r > 100000) return modalErr(root, '#rt-err', 'Ставка — число от 0 до 100 000 ₽ в час.');
      list.push({ from: x.from, rate: r });
    }
    if (new Set(list.map(x => x.from)).size !== list.length) return modalErr(root, '#rt-err', 'Две ставки с одной датой — оставьте одну.');
    draft.rates = list.sort((a, b) => a.from.localeCompare(b.from));
    const box = $('#u-rates');
    if (box) box.innerHTML = ratesSummary(draft.rates);
    close();
  });
}
// 4.26: a role of the table («Зам ГИПа») is «r:<id>» in the list; the person gets its base as `role` and its id as `roleId`.
const roleChoice = v => (String(v || '').startsWith('r:') ? { role: state.roles.get(v.slice(2))?.base || '', roleId: v.slice(2) } : { role: v || '', roleId: '' });
function syncUserForm() {
  const pick = roleChoice($('#u-role')?.value), role = pick.role;
  const note = $('#u-role-custom');
  if (note) { note.hidden = !pick.roleId; note.textContent = pick.roleId ? `Видит как ${ROLE_BASE_LABEL[role] || ''}; что может делать — «Настройки → Права».` : ''; }
  $$('[data-for-role]').forEach(el => { el.hidden = !el.dataset.forRole.split(' ').includes(role); });
}
async function submitUser() {
  const { id } = state.drawer;
  const pick = id === state.me.id ? { role: state.me.role, roleId: state.me.roleId || '' } : roleChoice(val('role'));
  const role = pick.role;
  const data = { name: val('name'), role, roleId: pick.roleId, directions: $$('input[name="dir"]:checked').map(i => i.value), phone: val('phone'), email: val('email'), messenger: val('messenger'), birthday: isDate(val('birthday')) ? val('birthday') : '', position: val('position'), hireDate: isDate(val('hireDate')) ? val('hireDate') : '' };
  if (!data.name) return formError('Укажите имя сотрудника.', '', 'name');
  if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) return formError('Проверьте адрес почты.', '', 'email');
  if (!A.ROLES[role]) return formError('Выберите роль.', '', 'role');
  data.chiefId = role === 'specialist' ? val('chiefId') : '';
  if ($('#u-rates') && state.draft?.rates) {
    data.rates = state.draft.rates.map(x => ({ from: x.from, rate: x.rate }));
    data.rate = L.rateAt({ rates: data.rates }, todayStr()); // today's rate — for older Пульты on the same server
  }
  data.canSeeBudget = role === 'chief' && checked('canSeeBudget');
  data.canSeeContacts = role === 'chief' && checked('canSeeContacts');
  if (role === 'gip' || role === 'director') data.directions = [];
  if (id && role !== 'chief' && state.users.get(id)?.role === 'chief' && usersByRole('specialist').some(s => s.chiefId === id))
    return formError('У этого главспеца есть специалисты — сначала переведите их к другому главспецу.');
  const left = id ? [...state.tasks.values()].filter(t => hasOwner(t, id) && t.status !== 'done' && A.profileGaps({ ...state.users.get(id), ...data }, t).length).length : 0;
  const ok = id ? await write(op.update('users', id, data), left ? `Сохранено. Внимание: карточек не по профилю — ${left}, они в сводке` : 'Сотрудник сохранён')
    : await write(op.set('users', newId(), { ...data, createdAt: new Date().toISOString() }), `${data.name}: штатный сотрудник добавлен, пульт создан`);
  if (ok) closeDrawer();
  return ok;
}

/* ---------- buttons and links of this part: data-act → handler (dispatched in 38-events.js) ---------- */
onAct({
  'user-menu': () => { setUserMenu($('#user-menu').hidden); },
  'switch-user': ({ id }) => { switchUser(id); },
  'server': () => { setUserMenu(false); setFileMenu(false); serverDialog(); },
  'open-user': ({ id }) => { openUser(id); },
  'rates-edit': () => { ratesDialog(); },
  'new-user': ({ el }) => { setCreateMenu(false); openUser(null, el.dataset.role, el.dataset.chief); },
  'team-toggle': ({ id }) => { toggleTeamNode(id); },
});
