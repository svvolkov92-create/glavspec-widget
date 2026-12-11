/* ---------- 4.67: «Контрагенты» — a table about the work, «Навести порядок», a dossier beside the list ----------
   The table answers «what do we have with this company»: the main contact, the customer's projects and the cards of
   the company's executors, what is late now, contracts and what is left to pay. «Навести порядок» lists what is wrong
   in the catalogue (closed by ЕГРЮЛ, the same INN twice, no INN, a contract without a sum, an overpayment…) and shows
   only when there is something. On a wide screen a company opens beside the list (a dossier) instead of the drawer. */
let orgSort = (s => (Array.isArray(s) && ['name', 'work', 'late', 'sum', 'left'].includes(s[0]) ? s : ['name', 1]))(loadLocal('orgSort', ['name', 1]));
let orgSel = '';           // the company open in the dossier (wide screen)
let orgIssAll = false;     // «Навести порядок»: all, not the first three
let orgIssShut = !!loadLocal('orgIssShut', false); // folded to one line
let orgCabAsked = false;   // the cabinet logins are asked once per session, for «был в кабинете»
const orgIssHidden = new Set(loadLocal('orgIssHidden', []));
const orgWide = () => ($('#app')?.clientWidth || 0) >= 1000;

// The company's executors (outside contractors bound to it) and their cards.
const orgExecs = o => [...state.contractors.values()].filter(c => c.orgId === o.id && !c.deletedAt).sort(byName);
function orgWork(o) {
  const ids = new Set(orgExecs(o).map(c => c.id)), cards = ids.size ? tasksArr().filter(t => ids.has(t.contractorId)) : [];
  const act = cards.filter(t => t.status !== 'done');
  return { cards, act, done: cards.length - act.length, late: act.filter(t => timing(t).overdue), projects: orgProjects(o.id).filter(p => !p.deletedAt) };
}
const orgMoneyOn = o => A.canSeeOrgContracts(state.me, o);
const orgSum = o => (orgMoneyOn(o) ? contractSum(o) : 0);
const orgPaidSum = o => (orgMoneyOn(o) ? (o.contracts || []).reduce((s, c) => s + contractPaid(c), 0) : 0);
const orgTwin = o => (o.inn ? orgsArr().find(x => x.id !== o.id && x.inn === o.inn) : null);
const orgPayBar = (sum, paid) => (sum ? `<span class="org-bar${paid > sum ? ' over' : ''}" aria-hidden="true"><i style="width:${Math.min(100, Math.round((paid / sum) * 100))}%"></i></span>` : '');
const regChip = o => (o.regStatus ? ` <span class="chip tone-bad" title="По ЕГРЮЛ${o.regCheckedAt ? ' на ' + fmtDate(o.regCheckedAt) : ''}">${esc(o.regStatus)}</span>` : '');

/* ---------- the table ---------- */
const ORG_SORT = {
  name: o => o.name.replace(/^(ООО|АО|ПАО|ЗАО|ОАО|ИП|МКУ|МУП|ГУП|ФГУП)\s*/i, '').replace(/[«»"]/g, '').toLowerCase(),
  work: o => { const w = orgWork(o); return w.projects.length + w.act.length; },
  late: o => orgWork(o).late.length,
  sum: o => orgSum(o),
  left: o => orgSum(o) - orgPaidSum(o),
};
function orgTableHtml(list, showMoney, compact) {
  const [k, d] = orgSort, kf = ORG_SORT[k];
  list = list.slice().sort((a, b) => { const x = kf(a), y = kf(b); return (x > y ? 1 : x < y ? -1 : 0) * d || byName(a, b); });
  if (compact) return orgListHtml(list);
  const th = (key, label, cls = '') => `<th class="${cls}"><button class="th-sort${k === key ? ' on' : ''}" type="button" data-act="org-sort" data-k="${key}" aria-sort="${k === key ? (d > 0 ? 'ascending' : 'descending') : 'none'}">${label}${k === key ? (d > 0 ? ' ↑' : ' ↓') : ''}</button></th>`;
  return `<div class="tablewrap"><table class="staff-t org-t"><thead><tr>${th('name', 'Организация')}<th>Главный контакт</th>${th('work', 'Работа с нами')}${th('late', 'Сорвано')}${showMoney ? `${th('sum', 'Договоры', 'r')}<th>Оплачено</th>${th('left', 'Остаток', 'r')}` : ''}</tr></thead><tbody>
    ${list.map(o => {
      const card = A.orgCard(state.me, o), k0 = (o.contacts || [])[0], w = orgWork(o), mOn = showMoney && orgMoneyOn(o), sum = mOn ? contractSum(o) : 0, paid = mOn ? orgPaidSum(o) : 0;
      const work = [w.projects.length ? `${w.projects.length} ${plural(w.projects.length, 'проект', 'проекта', 'проектов')} заказчика` : '', w.cards.length ? `${w.act.length} в работе · ${w.done} сдано` : ''].filter(Boolean).join('<br>');
      return `<tr class="row${o.id === orgSel ? ' picked' : ''}" data-act="open-org" data-id="${esc(o.id)}" title="Открыть"><td><b>${esc(o.name)}</b> ${orgChips(o)}${regChip(o)}${card && orgTwin(o) ? ` <span class="chip tone-warn" title="Тот же ИНН у «${esc(orgTwin(o).name)}»">дубль?</span>` : ''}
          ${card ? `<div class="hint num org-inn">${o.inn ? `ИНН ${esc(o.inn)}` : '<span class="warnv">ИНН не записан</span>'}</div>` : ''}</td>
        <td class="org-ct">${k0 ? `${esc(k0.name)}<div class="hint">${[k0.position, k0.phone].filter(Boolean).map(esc).join(' · ')}${o.contacts.length > 1 ? ` · ещё ${o.contacts.length - 1}` : ''}</div>` : '<span class="hint">—</span>'}</td>
        <td class="org-wk">${work || '<span class="hint">—</span>'}</td>
        <td>${w.late.length ? `<span class="chip tone-bad" title="${esc(w.late.map(t => `${marksText(t)} · ${projectOf(t)?.name || ''}`).join('; '))}">${w.late.length}</span>` : '<span class="hint">—</span>'}</td>
        ${showMoney ? (mOn && o.contracts?.length ? `<td class="r num">${sum ? money(sum) : '<span class="warnv">без суммы</span>'}<div class="hint">${o.contracts.length} ${plural(o.contracts.length, 'договор', 'договора', 'договоров')}</div></td>
          <td>${sum ? `${orgPayBar(sum, paid)}<span class="num hint">${Math.round((paid / sum) * 100)}%</span>` : ''}</td>
          <td class="r num">${!sum ? '—' : paid > sum ? `<span class="neg">переплата ${money(paid - sum)}</span>` : money(sum - paid)}</td>` : '<td class="r hint">—</td><td></td><td class="r hint">—</td>') : ''}</tr>`;
    }).join('')}</tbody></table></div>`;
}
// The narrow list beside the dossier.
function orgListHtml(list) {
  return `<div class="org-list" role="listbox" aria-label="Контрагенты">${list.map(o => {
    const w = orgWork(o), warn = o.regStatus || w.late.length;
    return `<button class="org-li${o.id === orgSel ? ' on' : ''}" type="button" role="option" aria-selected="${o.id === orgSel}" data-act="open-org" data-id="${esc(o.id)}"><span class="org-av" aria-hidden="true">${esc(orgInitials(o.name))}</span><span class="grow"><b>${esc(o.name)}</b><span class="hint">${A.orgRoles(o).map(r => A.ORG_ROLES[r].toLowerCase()).join(', ')}</span></span>${warn ? `<span class="chip tone-bad" title="${o.regStatus ? esc(o.regStatus) : `сорвано: ${w.late.length}`}">!</span>` : ''}</button>`;
  }).join('')}</div>`;
}
const orgInitials = n => String(n || '').replace(/^(ООО|АО|ПАО|ЗАО|ОАО|ИП|МКУ|МУП|ГУП|ФГУП)\s*/i, '').replace(/[«»"]/g, '').split(/[\s-]+/).filter(Boolean).slice(0, 2).map(x => x[0]).join('').toUpperCase() || '?';

/* ---------- the dossier ---------- */
function orgDossierHtml(o) {
  const card = A.orgCard(state.me, o), w = orgWork(o), mOn = orgMoneyOn(o);
  const head = `<div class="org-dh"><div class="grow"><div>${orgChips(o)}${regChip(o)}</div><h2>${esc(o.name)}</h2>${card && (o.director || o.fullName) ? `<div class="hint">${esc(o.director || o.fullName)}</div>` : ''}</div>
    ${card ? '<button class="btn sm" type="button" data-act="org-copy-req">Скопировать реквизиты</button>' : ''}<button class="btn sm" type="button" data-act="open-org" data-id="${esc(o.id)}" data-edit="1">${card ? 'Изменить' : 'Открыть'}</button><button class="icon" type="button" data-act="org-close" title="Закрыть (Esc)" aria-label="Закрыть">✕</button></div>`;
  if (!card) return `<section class="panel org-dos" aria-label="${esc(o.name)}">${head}<p class="hint">Реквизиты и контакты этой организации открыты ГИПу и тем, кому он дал доступ ${A.isCustomerOrg(o) ? 'к заказчикам и их контактам' : 'к бюджету'}.</p>${orgDosProjects(w)}${orgDosWork(o, w)}</section>`;
  const kv = (label, v) => (v ? `<span>${label}</span><div>${v}</div>` : '');
  const cabOf = k => (k.cabinetId && typeof cabCustomer === 'function' ? cabCustomer(k.cabinetId) : null);
  const contacts = (o.contacts || []).map(k => {
    const c = cabOf(k);
    const cabChip = c ? ` <span class="chip tone-${c.disabled ? 'bad' : c.lastLoginAt ? 'ok' : 'idle'}" title="Вход в кабинет заказчика: ${esc(c.login)}">${c.disabled ? 'вход закрыт' : c.lastLoginAt ? `кабинет · был ${fmtDate(c.lastLoginAt.slice(0, 10))}` : 'кабинет · не заходил'}</span>` : k.cabinetId ? ' <span class="chip tone-idle">кабинет</span>' : '';
    return `<div class="org-k"><span class="org-av sm" aria-hidden="true">${esc(orgInitials(k.name))}</span><div class="grow"><b>${esc(k.name)}</b>${k.position ? ` <span class="hint">${esc(k.position)}</span>` : ''}${cabChip}<div class="hint num">${esc(k.phone || 'телефона нет')} · ${esc(k.email || 'почты нет')}</div></div>
      ${k.phone ? `<button class="icon" type="button" data-act="org-copy" data-v="${esc(k.phone)}" data-w="Телефон" title="Скопировать телефон" aria-label="Скопировать телефон">☏</button>` : ''}${k.email ? `<button class="icon" type="button" data-act="org-copy" data-v="${esc(k.email)}" data-w="Почта" title="Скопировать почту" aria-label="Скопировать почту">✉</button>` : ''}</div>`;
  }).join('');
  const contracts = mOn && (o.contracts || []).length ? `<div class="sub"><h3>Договоры · ${money(contractSum(o))} · оплачено ${money(orgPaidSum(o))}</h3>${o.contracts.map(c => {
    const paid = contractPaid(c), sum = money0(c.sum) || 0, p = c.projectId && state.projects.get(c.projectId);
    return `<div class="org-c"><b>№ ${esc(c.no || '—')}</b>${c.date ? ` <span class="hint">от ${fmtDate(c.date)}</span>` : ''} <span>${esc(c.subject || '')}</span>${p ? ` <span class="chip tone-idle">${esc(p.name)}</span>` : ''}<span class="spacer"></span>${orgPayBar(sum, paid)}<span class="num">${sum ? `${money(paid)} / ${money(sum)}` : '<span class="warnv">сумма не записана</span>'}</span></div>`;
  }).join('')}</div>` : '';
  return `<section class="panel org-dos" aria-label="${esc(o.name)}">${head}
    <div class="org-kv">${kv('ИНН / КПП', `<span class="num">${esc(o.inn || '—')} / ${esc(o.kpp || '—')}</span>`)}${kv('ОГРН', o.ogrn ? `<span class="num">${esc(o.ogrn)}</span>` : '')}${kv('Адрес', esc(o.address || ''))}
      ${kv('Телефон, почта', [o.phone, o.email].filter(Boolean).map(esc).join(' · '))}${kv('Сайт', esc(o.site || ''))}${kv('Банк', o.requisites ? `<span class="pre">${esc(o.requisites)}</span>` : '')}
      ${kv('ЕГРЮЛ', o.regCheckedAt ? `сверено ${fmtDate(o.regCheckedAt)}${o.regStatus ? ` — <b class="neg">${esc(o.regStatus)}</b>` : ''}` : '')}${kv('Примечание', o.note ? `<span class="pre">${esc(o.note)}</span>` : '')}</div>
    <div class="sub"><h3>Контактные лица</h3>${contacts || '<p class="hint">Пока никого.</p>'}</div>
    ${orgDosProjects(w)}${orgDosWork(o, w)}${contracts}</section>`;
}
function orgDosProjects(w) {
  if (!w.projects.length) return '';
  return `<div class="sub"><h3>Проекты заказчика</h3>${w.projects.map(p => {
    const ts = tasksArr().filter(t => t.projectId === p.id), pr = L.progress(ts.filter(t => t.kind !== 'assign'), state.today), late = ts.filter(t => timing(t).overdue).length;
    return `<button class="org-p" type="button" data-act="project-page" data-id="${esc(p.id)}">${p.code ? `<span class="num hint">${esc(p.code)}</span>` : ''}<b>${esc(p.name)}</b>${p.archived ? ' <span class="hint">в архиве</span>' : ''}<span class="spacer"></span>${late ? `<span class="chip tone-bad">сорвано ${late}</span>` : ''}<span class="num">${String(pr.readyPct).replace('.', ',')}%</span></button>`;
  }).join('')}</div>`;
}
function orgDosWork(o, w) {
  const people = orgExecs(o);
  if (!people.length) return '';
  return `<div class="sub"><h3>Исполнители фирмы и их работа</h3><div class="org-projs">${people.map(c => `<button class="linkbtn" type="button" data-act="open-contractor" data-id="${esc(c.id)}">${esc(c.name)}${c.specialty ? ` <span class="hint">${esc(c.specialty)}</span>` : ''}</button>`).join('')}</div>
    ${w.act.length ? sortTasks(w.act.slice()).map(t => `<button class="org-p" type="button" data-act="open-task" data-id="${esc(t.id)}">${marksHtml(t)}<span>${esc(projectOf(t)?.name || '')}</span><span class="spacer"></span>${dueMini(t)}${statusPlain(t)}</button>`).join('') : '<p class="hint">Сейчас в работе ничего нет.</p>'}
    ${w.done ? `<p class="hint">Сдано раньше: ${w.done}.</p>` : ''}</div>`;
}

/* ---------- «Навести порядок» ---------- */
function orgIssues() {
  const out = [], seen = new Set();
  const add = (sev, o, key, text, hint, btn) => { const k = `${o.id}:${key}`; if (!orgIssHidden.has(k)) out.push({ sev, o, k, text, hint, btn }); };
  for (const o of orgsArr()) {
    if (!A.orgCard(state.me, o)) continue;
    if (o.regStatus) add(0, o, 'reg', `по ЕГРЮЛ ${o.regStatus}`, 'Проверьте договоры и действующие карточки, прежде чем работать дальше.', 'Открыть');
    const tw = orgTwin(o);
    if (tw && !seen.has(o.inn)) { seen.add(o.inn); add(1, o, 'twin:' + tw.id, `тот же ИНН ${o.inn}, что у «${tw.name}» — похоже на дубль`, 'Перенесите контакты и договоры в одну карточку, лишнюю — в корзину.', 'Открыть'); }
    if (!o.inn) add(1, o, 'inn', 'ИНН не записан', 'Без ИНН не сверить с ЕГРЮЛ и не заметить дубль.', 'Вписать ИНН');
    if (orgMoneyOn(o)) for (const c of o.contracts || []) {
      const sum = money0(c.sum) || 0, paid = contractPaid(c);
      if (!sum) add(1, o, 'nosum:' + (c.id || c.no), `договор № ${c.no || '—'} без суммы`, 'Он не попадает в остаток к оплате.', 'Вписать сумму');
      else if (paid > sum) add(0, o, 'over:' + (c.id || c.no), `договор № ${c.no || '—'}: переплата ${money(paid - sum)}`, 'Проверьте оплаты или допсоглашение.', 'Открыть');
    }
    if (!(o.contacts || []).length) add(2, o, 'nocontact', 'нет ни одного контакта', '', 'Добавить');
    for (const k of o.contacts || []) {
      if (!k.phone && !k.email) add(2, o, 'kph:' + k.id, `у «${k.name}» нет ни телефона, ни почты`, '', 'Добавить');
      const c = k.cabinetId && typeof cabCustomer === 'function' ? cabCustomer(k.cabinetId) : null;
      if (c && !c.disabled && !c.lastLoginAt) add(2, o, 'cab:' + k.id, `${k.name}: вход в кабинет заказчика выдан, но ни разу не заходил(а)`, 'Можно ещё раз отправить адрес, логин и новый пароль.', 'Открыть');
    }
  }
  return out.sort((a, b) => a.sev - b.sev || byName(a.o, b.o));
}
function orgIssuesHtml() {
  const list = orgIssues();
  if (!list.length) return '';
  const shown = orgIssShut ? [] : orgIssAll ? list : list.slice(0, 3), SEV = [['bad', 'важно'], ['warn', 'стоит'], ['idle', 'мелочь']];
  const bad = list.filter(x => !x.sev).length;
  return `<section class="panel org-iss${orgIssShut ? ' shut' : ''}" aria-label="Навести порядок"><div class="panel-h"><h3>Навести порядок</h3><span class="meta">${list.length}${bad ? ` · <span class="neg">важных ${bad}</span>` : ''}</span><span class="spacer"></span><button class="btn ghostbtn sm" type="button" data-act="org-iss-shut" aria-expanded="${!orgIssShut}">${orgIssShut ? 'Показать' : 'Свернуть'}</button></div>
    ${shown.map(x => `<div class="org-is"><span class="chip tone-${SEV[x.sev][0]}">${SEV[x.sev][1]}</span><span class="grow"><b>${esc(x.o.name)}</b> — ${esc(x.text)}${x.hint ? `<span class="hint">${esc(x.hint)}</span>` : ''}</span>
      <button class="btn sm" type="button" data-act="open-org" data-id="${esc(x.o.id)}" data-edit="1">${esc(x.btn)}</button><button class="btn ghostbtn sm" type="button" data-act="org-iss-hide" data-k="${esc(x.k)}" title="Больше не показывать это замечание">Не показывать</button></div>`).join('')}
    ${!orgIssShut && list.length > 3 ? `<div class="org-is-more"><button class="linkbtn" type="button" data-act="org-iss-all">${orgIssAll ? 'Оставить три первых' : `Показать все ${list.length}`}</button></div>` : ''}</section>`;
}

/* ---------- glue ---------- */
// The cabinet logins (with the last visit) for the dossier and «Навести порядок» — asked once, quietly.
function orgCabLoad() {
  if (orgCabAsked || !cab?.allowed || !cab.configured || !A.canSeeContacts(state.me) || cabCustomers) return;
  orgCabAsked = true;
  loadCabCustomers().then(() => { if (state.tab === 'orgs') renderNow(); });
}
function orgReqText(o) {
  return [o.fullName || o.name, o.inn && `ИНН ${o.inn}`, o.kpp && `КПП ${o.kpp}`, o.ogrn && `ОГРН ${o.ogrn}`, o.address && `Адрес: ${o.address}`, o.requisites, o.director, o.phone && `Тел.: ${o.phone}`, o.email && `Почта: ${o.email}`].filter(Boolean).join('\n');
}
async function orgCopy(text, what) {
  if (await copyText(text)) toast(`${what} скопировано`); else toast('Не удалось скопировать.', true);
}
document.addEventListener('keydown', e => {
  if (state.tab !== 'orgs' || !orgSel || state.drawer || document.querySelector('.modal-back') || e.target.closest?.('input, textarea, select')) return;
  if (e.key === 'Escape') { e.preventDefault(); orgSel = ''; renderNow(); return; }
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const ids = $$('.org-list .org-li').map(b => b.dataset.id), i = ids.indexOf(orgSel), n = ids[i + (e.key === 'ArrowDown' ? 1 : -1)];
  if (!n) return;
  e.preventDefault(); orgSel = n; noteRecent('org', n); renderNow();
  $('.org-li.on')?.focus({ preventScroll: true }); $('.org-li.on')?.scrollIntoView({ block: 'nearest' });
});
onAct({
  'org-sort': ({ el }) => { const k = el.dataset.k; orgSort = orgSort[0] === k ? [k, -orgSort[1]] : [k, k === 'name' ? 1 : -1]; saveLocal('orgSort', orgSort); renderNow(); },
  'org-close': () => { orgSel = ''; renderNow(); },
  'org-copy-req': () => { const o = state.orgs.get(orgSel); if (o) orgCopy(orgReqText(o), 'Реквизиты'); },
  'org-copy': ({ el }) => { orgCopy(el.dataset.v, el.dataset.w || 'Текст'); },
  'org-iss-hide': ({ el }) => { orgIssHidden.add(el.dataset.k); saveLocal('orgIssHidden', [...orgIssHidden]); toast('Замечание скрыто'); renderNow(); },
  'org-iss-all': () => { orgIssAll = !orgIssAll; renderNow(); },
  'org-iss-shut': () => { orgIssShut = !orgIssShut; saveLocal('orgIssShut', orgIssShut); renderNow(); },
});
