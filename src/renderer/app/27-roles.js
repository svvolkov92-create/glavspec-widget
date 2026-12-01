/* ---------- 4.26: «Настройки → Права» — the table «роли × права» ---------- */
// Columns: the director (all rights, fixed), the built-in ГИП / Главспец / Специалист (tunable) and the roles made on
// them («зам ГИПа» on «ГИП»). Rows: the rights (access.js PERMS). A right that makes no sense for a base is «—».
// Kept in the base (collection `roles`), the server checks it for everyone; the director edits it (while there is none — a GIP).
const ROLE_BASE_LABEL = { gip: 'ГИП', chief: 'Главспец', specialist: 'Специалист' };
const customRoles = () => [...state.roles.values()].filter(r => !r.deletedAt && !A.ROLES[r.id] && ROLE_BASE_LABEL[r.base]).sort((a, b) => a.label.localeCompare(b.label, 'ru'));
const peopleWithRole = id => liveUsers().filter(u => (A.ROLES[id] ? u.role === id && !A.customRole(u) : u.roleId === id)).length;
function rolesSectionHtml() {
  if (!A.canEditRoles(state.me, liveUsers())) return '';
  const cols = [{ id: 'director', label: 'Директор', base: 'director' }, ...A.ROLE_BASES.map(b => ({ id: b, label: A.ROLES[b].label, base: b, tuned: state.roles.has(b) })),
    ...customRoles().map(r => ({ id: r.id, label: r.label, base: r.base, custom: true }))];
  const perms = Object.fromEntries(cols.map(c => [c.id, c.base === 'director' ? null : A.rolePerms(c.id)]));
  const head = cols.map(c => `<th class="rt-col"><b>${esc(c.label)}</b><span class="hint">${c.custom ? `на основе: ${esc(ROLE_BASE_LABEL[c.base])}<br>` : ''}людей: ${peopleWithRole(c.id)}</span>
    ${c.custom ? `<span class="rt-acts"><button class="btn ghostbtn xs" type="button" data-act="role-rename" data-id="${esc(c.id)}" title="Переименовать">✎</button><button class="btn ghostbtn xs" type="button" data-act="role-del" data-id="${esc(c.id)}" title="Удалить роль">✕</button></span>`
      : c.tuned ? `<span class="rt-acts"><button class="btn ghostbtn xs" type="button" data-act="role-reset" data-id="${esc(c.id)}" title="Вернуть права роли по умолчанию">как было</button></span>` : ''}</th>`).join('');
  const rows = A.PERMS.map(p => `<tr><th class="rt-perm">${esc(p.label)}${p.hint ? `<span class="hint">${esc(p.hint)}</span>` : ''}</th>${cols.map(c => {
    if (c.base === 'director') return '<td class="rt-c"><span class="rt-fix" title="У директора есть всё">✓</span></td>';
    if (!p.bases.includes(c.base)) return '<td class="rt-c"><span class="hint" title="Не подходит этой роли">—</span></td>';
    return `<td class="rt-c"><input type="checkbox" data-act="role-perm" data-id="${esc(c.id)}" data-key="${p.key}"${perms[c.id][p.key] ? ' checked' : ''} aria-label="${esc(c.label)}: ${esc(p.label)}"></td>`;
  }).join('')}</tr>`).join('');
  return `<section class="set-sec" data-sec-id="roles" data-sec-label="Права"><h3>Права ролей</h3>
    <p class="hint">Роль решает, что человек видит (свои проекты, свою группу, свои карточки), а галки — что он может делать. Изменение действует сразу у всех с этой ролью; сервер проверяет его сам. Роль человеку назначают в «Люди» → «Изменить».</p>
    <div class="rt-wrap"><table class="rt"><thead><tr><th></th>${head}</tr></thead><tbody>${rows}</tbody></table></div>
    <div class="rt-foot"><button class="btn sm" type="button" data-act="role-new">+ Новая роль</button><span class="hint">Например, «Зам ГИПа» на основе ГИПа — без людей и денег.</span></div></section>`;
}
function roleDoc(id) { const r = state.roles.get(id); if (!r) return { base: id, perms: {} }; const { id: _, ...rest } = r; return { ...rest, perms: { ...(r.perms || {}) } }; }
async function roleWrite(ops, msgText) { const ok = await write(ops, msgText); if (ok && document.querySelector('.settings-modal')) renderSettings(); return ok; }
function roleNameDialog(title, value = '', base = '') {
  return new Promise(resolve => {
    const { root, q, close } = openModal(`<form class="modal" role="dialog" aria-modal="true" aria-labelledby="rn-t" novalidate><h2 id="rn-t">${esc(title)}</h2>
      <div class="f"><label for="rn-name">Название</label><input id="rn-name" maxlength="60" value="${esc(value)}" placeholder="Зам ГИПа"></div>
      ${base ? '' : `<div class="f"><label for="rn-base">На основе</label><select id="rn-base">${A.ROLE_BASES.map(b => `<option value="${b}">${esc(ROLE_BASE_LABEL[b])}</option>`).join('')}</select>
        <span class="hint">Основа решает, что человек видит: ГИП — проекты; главспец — свою группу; специалист — свои карточки. Права сначала копируются с основы.</span></div>`}
      <div class="err" id="rn-err" hidden></div><div class="modal-f"><button class="btn primary" type="submit">Сохранить</button><button class="btn" type="button" data-m="cancel">Отмена</button></div></form>`, { onClose: resolve, dismissed: null });
    q('#rn-name').focus();
    q('form').addEventListener('submit', e => {
      e.preventDefault(); e.stopPropagation();
      const name = q('#rn-name').value.trim();
      if (!name) return modalErr(root, '#rn-err', 'Укажите название роли.', '#rn-name');
      if ([...Object.values(A.ROLES).map(x => x.label), ...customRoles().filter(r => r.label !== value).map(r => r.label)].some(l => l.toLowerCase() === name.toLowerCase())) return modalErr(root, '#rn-err', 'Роль с таким названием уже есть.', '#rn-name');
      close({ name, base: base || q('#rn-base').value });
    });
  });
}

onAct({
  'role-perm': ({ el }) => {
    const id = el.dataset.id, doc = roleDoc(id);
    doc.perms[el.dataset.key] = el.checked;
    const label = A.ROLES[id]?.label || doc.label;
    roleWrite(op.set('roles', id, { ...doc, updatedAt: new Date().toISOString() }), `Права роли «${label}» изменены`);
  },
  'role-new': async () => {
    const r = await roleNameDialog('Новая роль');
    if (!r) return;
    const id = newId();
    await roleWrite(op.set('roles', id, { label: r.name, base: r.base, perms: A.rolePerms(r.base), createdAt: new Date().toISOString() }), `Роль «${r.name}» создана — назначьте её людям в «Люди» → «Изменить»`);
  },
  'role-rename': async ({ id }) => {
    const doc = roleDoc(id), r = await roleNameDialog('Переименовать роль', doc.label, doc.base);
    if (r) await roleWrite(op.set('roles', id, { ...doc, label: r.name }), 'Роль переименована');
  },
  'role-del': async ({ id }) => {
    const n = peopleWithRole(id);
    if (n) return toast(`У роли людей: ${n}. Сначала назначьте им другую роль в «Люди».`, true);
    await roleWrite(op.del('roles', id), `Роль «${state.roles.get(id)?.label || ''}» удалена`);
  },
  'role-reset': ({ id }) => { roleWrite(op.del('roles', id), `Права роли «${A.ROLES[id]?.label}» — как было`); },
});

/* ---------- 4.30: what the person may not do is seen before pressing — grey, with the reason ---------- */
// The buttons that need a right of the table «роли × права». The server (and the core) refuse anyway; this only tells it
// in advance. A button hidden by its own screen stays hidden — this touches only those shown.
const ACT_PERM = {
  'new-task': 'createTasks',
  'bulk-trash': 'deleteTasks',
  'bulk-shift': 'editTasks', 'bulk-owner': 'editTasks', 'bulk-contr': 'editTasks', 'cm-plus1': 'editTasks', 'cm-assign': 'editTasks', 'move-task': 'editTasks',
  'new-project': 'catalog', 'new-contractor': 'catalog', 'archive': 'catalog', 'unarchive': 'catalog', 'member-add': 'catalog', 'member-del': 'catalog',
  'rvi-new': 'catalog', 'ex-new': 'catalog', 'ex-cycle-new': 'catalog', 'let-new': 'catalog',
  'new-user': 'users', 'org-add': 'orgStructure',
  'import': 'dataTools', 'do-import': 'dataTools', 'backup-save': 'dataTools', 'backup-restore': 'dataTools', 'delete-all-projects': 'dataTools',
  'cab-publish': 'cabinet', 'cab-unpublish': 'cabinet', 'cab-add': 'cabinet',
};
const ACT_SEL = Object.keys(ACT_PERM).map(a => `[data-act="${a}"]`).join(',');
function noRightText(key) {
  const p = A.PERMS.find(x => x.key === key);
  const who = liveUsers().some(u => u.role === 'director') ? 'директор' : 'ГИП';
  return `Нет права «${p?.label || key}» у роли «${A.roleLabel(state.me) || 'вашей'}». Права ролей меняет ${who}: «Настройки → Права».`;
}
// Is this action closed to me? '' — open.
const actDenied = act => (state.me && ACT_PERM[act] && !A.can(state.me, ACT_PERM[act]) ? noRightText(ACT_PERM[act]) : '');
let rightsQueued = false;
function markRights() {
  rightsQueued = false;
  if (!state.me) return;
  for (const el of document.querySelectorAll(ACT_SEL)) {
    const why = actDenied(el.dataset.act);
    if (why && !el.classList.contains('no-right')) { el.classList.add('no-right'); el.setAttribute('aria-disabled', 'true'); el.dataset.why = why; el.title = why; }
    else if (!why && el.classList.contains('no-right')) { el.classList.remove('no-right'); el.removeAttribute('aria-disabled'); delete el.dataset.why; el.removeAttribute('title'); }
  }
}
new MutationObserver(() => { if (!rightsQueued) { rightsQueued = true; requestAnimationFrame(markRights); } }).observe(document.body, { childList: true, subtree: true });
