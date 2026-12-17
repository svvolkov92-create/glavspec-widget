// Roles and permissions. Pure functions shared by the window, the main process and (later) a server.
// Locally they shape the interface; they are not a security boundary while all data sits in one file.
// @ts-check — the types are in types/pult.d.ts (4.29).
(function (/** @type {any} */ root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Access = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 4.12: several GIPs and a director above them. The director sees and manages everything; a GIP manages the
  // common things (people, catalogue, server, trash) like the director, but sees his own projects (and those without
  // a GIP) in full and others' only when invited to them (project.members) — without the customer's money.
  const ROLES = {
    director: { label: 'Директор', title: 'Пульт директора' },
    gip: { label: 'ГИП', title: 'Пульт ГИПа' },
    chief: { label: 'Главспец', title: 'Пульт главспеца' },
    specialist: { label: 'Специалист', title: 'Пульт специалиста' },
  };

  // Directions a chief can lead (any combination). Marks link a direction to the card's sections.
  // 4.1 (the user's list, 11.11): ПОС separate (ПОД is part of it), ПБ and ОДИ with the architects, АСКУЭ with low current,
  // ООС and the rest — «Прочие» (no direction). ЭЭ is not a section.
  const DIRECTIONS = [
    { id: 'ar', label: 'Архитекторы', marks: ['АР', 'АС', 'ГП', 'ПЗУ', 'ПБ', 'ОДИ', 'АИ'] },
    { id: 'kr', label: 'Конструкторы', marks: ['КР', 'КЖ', 'КМ', 'КЖО', 'КМД', 'КД'] },
    { id: 'el', label: 'Электрики', marks: ['ЭОМ', 'ЭС', 'ЭМ', 'ЭО', 'ЭН', 'КЭ'] },
    { id: 'ss', label: 'Слаботочники', marks: ['СС', 'СКС', 'АПС', 'СОУЭ', 'СОТ', 'СКУД', 'ОС', 'ДС', 'АСКУЭ'] },
    { id: 'vk', label: 'Водоснабжение и канализация', marks: ['ВК', 'НВК', 'НВ', 'НК', 'АУПТ'] },
    { id: 'ov', label: 'Отопление и вентиляция', marks: ['ОВ', 'ТС', 'ИТП', 'ТМ'] },
    { id: 'pos', label: 'ПОС', marks: ['ПОС', 'ПОД'] },
  ];

  // Icon and colour of a mark: the direction, with water split into supply (tap) and sewerage (drops).
  const SEWER_MARKS = new Set(['К', 'НК', 'К1', 'К2', 'К3', 'КН']);
  function markKind(m) {
    // ПП 87 codes of the stage «П»: ИОС1 электроснабжение … ИОС5 сети связи.
    const ios = String(m || '').trim().toUpperCase().match(/^ИОС([1-5])/);
    if (ios) return ['el', 'water', 'sewer', 'ov', 'ss'][Number(ios[1]) - 1];
    const b = baseMark(m);
    if (SEWER_MARKS.has(b) || /^Н?К\d*$/.test(String(m || '').trim().toUpperCase())) return 'sewer';
    if (['В', 'НВ', 'В1', 'В2'].includes(b)) return 'water';
    const d = directionOfMark(m);
    return d ? (d.id === 'vk' ? 'water' : d.id) : '';
  }
  // A person's main kind (for the office and people lists): the first direction.
  const userKind = u => ((u?.directions || [])[0] === 'vk' ? 'water' : (u?.directions || [])[0] || '');
  // An outside contractor's directions, from the marks in the specialty text.
  function contractorKinds(c) {
    const kinds = [];
    for (const m of String(c?.specialty || '').split(/[,;\n/]+/).map(x => x.trim()).filter(Boolean)) { const k = markKind(m); if (k && !kinds.includes(k)) kinds.push(k); }
    return kinds;
  }

  // Fields that reveal money. Hidden from users without budget access and never writable by them.
  const MONEY_FIELDS = ['budget', 'payments', 'plan', 'invoiceReceived', 'invoiceDate', 'actSigned', 'actDate', 'contractNo', 'contractDate', 'contractShare'];
  // What a specialist may change on own cards.
  const SPECIALIST_FIELDS = ['status', 'history', 'milestones', 'note', 'timeLog', 'files', 'selfCheck']; // selfCheck — 4.60

  /** @type {(u: User | null | undefined) => RoleBase | null} */
  const roleOf = u => (u && ROLES[u.role] ? /** @type {RoleBase} */ (u.role) : null);

  // 4.26: the table «роли × права». Every role keeps its base (director / gip / chief / specialist) — the base decides
  // WHAT a person sees (own projects, own group, own cards); the table decides what he may DO with it. The built-in roles
  // may be tuned (a record in `roles` with the base's id), new ones made on a base («зам ГИПа» on «ГИП»): a person gets
  // `roleId`, his `role` stays the base. Nothing in the table — everything as before 4.26.
  //   bases: the bases where the right makes sense (elsewhere it is off and not shown); the director has all, fixed.
  /** @type {Perm[]} */
  const PERMS = [
    { key: 'allProjects', label: 'Видит все проекты', hint: 'не только свои и куда пригласили', bases: ['gip'], def: { gip: false } },
    { key: 'customerMoney', label: 'Договор, оплаты и счета заказчика', hint: 'в своих проектах', bases: ['gip'], def: { gip: true } },
    { key: 'money', label: 'Бюджет и оплаты задач', hint: 'главспецу можно открыть и галкой в карточке человека', bases: ['gip', 'chief', 'specialist'], def: { gip: true, chief: false, specialist: false } },
    { key: 'contacts', label: 'Заказчики и их контакты', hint: 'контрагенты, кабинет; главспецу — и галкой в карточке человека', bases: ['gip', 'chief', 'specialist'], def: { gip: true, chief: false, specialist: false } },
    { key: 'createTasks', label: 'Создаёт задачи', bases: ['gip', 'chief'], def: { gip: true, chief: true } },
    { key: 'editTasks', label: 'Меняет сроки, разделы и исполнителей задач', hint: 'без права — только статус, контрольные точки и примечание', bases: ['gip', 'chief'], def: { gip: true, chief: true } },
    { key: 'deleteTasks', label: 'Удаляет задачи', bases: ['gip', 'chief'], def: { gip: true, chief: true } },
    { key: 'catalog', label: 'Ведёт проекты и внештатных', hint: 'создаёт и меняет проекты, замечания, письма', bases: ['gip', 'chief'], def: { gip: true, chief: true } },
    { key: 'cabinet', label: 'Кабинет заказчика', hint: 'публикация, ответы заказчику', bases: ['gip', 'chief'], def: { gip: true, chief: true } },
    { key: 'users', label: 'Люди и входы', hint: 'состав команды, роли, приглашения и пароли', bases: ['gip'], def: { gip: true } },
    { key: 'orgStructure', label: 'Оргструктура', hint: 'отделы и руководители', bases: ['gip'], def: { gip: true } },
    { key: 'dataTools', label: 'Импорт, копии базы, восстановление', bases: ['gip'], def: { gip: true } },
  ];
  const PERM_BY = Object.fromEntries(PERMS.map(p => [p.key, p]));
  /** @type {TunableBase[]} */
  const ROLE_BASES = ['gip', 'chief', 'specialist']; // a new role is made on one of these; the director is not tuned
  let roleSource = () => null;
  // Where the table is: the window and the server pass a getter (the live `roles` collection).
  const setRoleSource = fn => { roleSource = typeof fn === 'function' ? fn : () => null; };
  /** @type {() => Record<string, RoleDoc>} */
  const roleTable = () => { const t = roleSource(); return t instanceof Map ? Object.fromEntries(t) : Array.isArray(t) ? Object.fromEntries(t.map(r => [r.id, r])) : t && typeof t === 'object' ? t : {}; };
  /** @type {(u: User | null | undefined) => RoleDoc | null} */
  const customRole = u => { const r = u?.roleId && roleTable()[u.roleId]; return r && !r.deletedAt && !ROLES[u.roleId] && r.base === u.role ? r : null; };
  /**
   * May this person do this? The director — always; otherwise his own role, the tuning of his base, the default.
   * @param {User | null | undefined} u
   * @param {PermKey} key
   * @returns {boolean}
   */
  function can(u, key) {
    const base = roleOf(u), perm = PERM_BY[key];
    if (!base || !perm) return false;
    if (base === 'director') return true;
    if (!perm.bases.includes(base)) return false;
    const t = roleTable();
    for (const r of [customRole(u), t[base]]) if (r && !r.deletedAt && typeof r.perms?.[key] === 'boolean') return r.perms[key];
    return !!perm.def[base];
  }
  // The rights of a role as the table shows them (a built-in id or a custom role's id).
  /** @param {string} roleId @returns {Record<PermKey, boolean>} */
  function rolePerms(roleId) {
    const t = roleTable(), r = t[roleId], base = ROLES[roleId] ? roleId : r?.base;
    return /** @type {Record<PermKey, boolean>} */ (Object.fromEntries(PERMS.map(p => [p.key, can({ role: base, roleId: ROLES[roleId] ? '' : roleId }, p.key)])));
  }
  const roleLabel = u => customRole(u)?.label || ROLES[u?.role]?.label || '';
  // The table is kept by the director; while there is none — by a GIP with «Люди и входы» (as the director's role is given).
  const canEditRoles = (user, users) => isDirector(user) || (isGipOnly(user) && can(user, 'users') && !liveUsers(users || []).some(isDirector));
  // 4.60: a list of the self-check: the section key, its points (one line each).
  function checklistDataError(c) {
    if (!c) return null;
    if (typeof c.key !== 'string' || !c.key.trim() || c.key.length > 20) return 'Укажите раздел списка самопроверки.';
    if (!Array.isArray(c.items) || !c.items.length || c.items.length > 40 || c.items.some(x => typeof x !== 'string' || !x.trim() || x.length > 200)) return 'В списке самопроверки — от 1 до 40 пунктов, каждый до 200 знаков.';
    return null;
  }
  function roleDataError(id, r, users) {
    if (!r) {
      if (ROLES[id]) return null; // a built-in role back to its defaults
      return liveUsers(users).some(u => u.roleId === id) ? 'У этой роли есть люди — сначала назначьте им другую роль.' : null;
    }
    if (ROLES[id] ? r.base !== id || id === 'director' : !ROLE_BASES.includes(r.base)) return 'Роль повреждена.';
    if (!ROLES[id] && (typeof r.label !== 'string' || !r.label.trim() || r.label.length > 60)) return 'Название роли — от 1 до 60 знаков.';
    if (!ROLES[id] && Object.values(roleTable()).some(x => x !== r && !x.deletedAt && x.label && x.label.trim().toLowerCase() === r.label.trim().toLowerCase() && x !== roleTable()[id])) return 'Роль с таким названием уже есть.';
    if (r.perms !== undefined && (!r.perms || typeof r.perms !== 'object' || Object.entries(r.perms).some(([k, v]) => !PERM_BY[k] || typeof v !== 'boolean'))) return 'Права роли повреждены.';
    return null;
  }
  const isDirector = u => roleOf(u) === 'director';
  // «ГИП» in the rules below means the managing roles: a GIP or the director.
  const isGip = u => roleOf(u) === 'gip' || isDirector(u);
  const isGipOnly = u => roleOf(u) === 'gip';
  // How a managing user stands to a project: 'own' — everything, money included; 'member' — invited to another GIP's
  // project: sees and works in it, without the customer's contract and the cards' money; null — not his.
  function projectRole(user, p) {
    if (!user || !p || !isGip(user)) return null;
    if (isDirector(user) || can(user, 'allProjects') || !p.gipId || p.gipId === user.id) return 'own';
    return Array.isArray(p.members) && p.members.includes(user.id) ? 'member' : null;
  }
  const findProject = (projects, id) => (!projects || !id ? null : projects instanceof Map ? projects.get(id) || null
    : Array.isArray(projects) ? projects.find(p => p.id === id) || null : projects[id] ? { ...projects[id], id } : null);
  // A GIP's look at a card through its project: no projects given (the window's own view) or a card without a known
  // project — as before.
  function taskProjectRole(user, task, projects) {
    if (!isGipOnly(user) || !projects || !task?.projectId) return 'own';
    const p = findProject(projects, task.projectId);
    return p ? projectRole(user, p) : 'own';
  }
  const seesProjectMoney = (user, p) => isGip(user) && can(user, 'customerMoney') && (!p || projectRole(user, p) === 'own');
  const canSeeTaskMoney = (user, task, projects) => canSeeMoney(user) && taskProjectRole(user, task, projects) === 'own';
  // 4.54: the cost of sections (hours × rates, the share of the customer's contract, the margin) and the people's rates
  // are for the director and the GIP of the project with «Бюджет и оплаты задач» — not for chiefs (even with «видит
  // бюджет») or specialists, and not for a GIP invited into another GIP's project.
  const canSeeCost = u => isGip(u) && can(u, 'money');
  const seesProjectCost = (u, p) => canSeeCost(u) && (!p || projectRole(u, p) === 'own');
  const COST_FIELDS = ['contractShare'];
  const isChief = u => roleOf(u) === 'chief';
  const isSpecialist = u => roleOf(u) === 'specialist';
  const titleFor = u => (customRole(u) ? `Пульт · ${customRole(u).label}` : roleOf(u) ? ROLES[u.role].title : 'Пульт');
  const directionLabels = u => DIRECTIONS.filter(d => (u?.directions || []).includes(d.id)).map(d => d.label);

  const asList = users => (users instanceof Map ? [...users.values()] : Array.isArray(users) ? users : Object.entries(users || {}).map(([id, u]) => ({ ...u, id })));
  const liveUsers = users => asList(users).filter(u => !u.deletedAt);

  // People whose cards the user sees: everyone for the GIP, self + own specialists for a chief, self otherwise.
  function teamIds(user, users) {
    if (!user) return new Set();
    if (isGip(user)) return new Set(liveUsers(users).map(u => u.id).concat(['']));
    if (isChief(user)) return new Set([user.id, ...liveUsers(users).filter(u => isSpecialist(u) && u.chiefId === user.id).map(u => u.id)]);
    return new Set([user.id]);
  }

  // What a person does, for the «doesn't fit» message.
  const profileText = u => (directionLabels(u).length ? directionLabels(u).join(', ') : 'направления не заданы');
  // Outside contractor: specialty is free text with marks («ЭОМ, ЭС, ЭН»). Empty specialty is not checked.
  function contractorGaps(c, task) {
    const own = new Set(String(c?.specialty || '').split(/[,;\n/]+/).map(baseMark).filter(Boolean));
    if (!own.size) return [];
    return marksOf(task).filter(m => !own.has(baseMark(m)));
  }

  // Card marks a person may take: those of their directions. Marks outside the catalogue (АР, КЖ…) are not limited.
  // Numbered variants («ЭОМ1», «ОВ.2») count as the base mark.
  const baseMark = m => String(m || '').trim().toUpperCase().replace(/[\s.\-]*\d+$/, '');
  const directionOfMark = m => DIRECTIONS.find(d => d.marks.includes(baseMark(m))) || null;
  const marksOf = t => (Array.isArray(t?.sections) && t.sections.length ? t.sections : String(t?.section || '').split(/[,;\n]+/)).map(x => String(x).trim()).filter(Boolean);
  // Marks of `task` outside the directions of `user`: [{ mark, direction }]. The GIP is not limited.
  function profileGaps(user, task) {
    if (!user || isGip(user)) return [];
    const own = new Set(user.directions || []);
    return marksOf(task).map(mark => ({ mark, direction: directionOfMark(mark) })).filter(x => x.direction && !own.has(x.direction.id));
  }
  function profileMessage(user, gaps) {
    const dirs = [...new Set(gaps.map(g => g.direction.label))].join(', ');
    return `${user.name} не подходит по специальности для ${gaps.map(g => g.mark).join(', ')} (нужно направление «${dirs}»). ${user.name} делает: ${profileText(user)}.`;
  }

  // 4.26: from the table «роли × права» (the defaults are the rules before 4.26).
  const canSeeMoney = u => can(u, 'money') || (isChief(u) && !!u.canSeeBudget);
  const canCreateTasks = u => can(u, 'createTasks');
  const canManageCatalog = u => can(u, 'catalog');       // projects and outside contractors
  const canManageUsers = u => can(u, 'users');
  const canUseDataTools = u => can(u, 'dataTools');      // import, backup, restore
  const canEditTaskFields = u => can(u, 'editTasks');    // dates, marks, owner, contractor…
  const canUseCabinet = u => can(u, 'cabinet');

  // Counterparties (4.9): one catalogue of companies with roles. Customers and their contacts — the GIP and a chief with
  // «видит заказчиков и их контакты»; contractors and suppliers with their contracts — the GIP and a chief with the budget.
  // The rest of the team sees only names and roles (a project's customer is no secret).
  const ORG_ROLES = { customer: 'Заказчик', contractor: 'Подрядчик', supplier: 'Поставщик' };
  const orgRoles = o => (Array.isArray(o?.roles) ? o.roles.filter(r => ORG_ROLES[r]) : []);
  const isCustomerOrg = o => orgRoles(o).includes('customer');
  const canSeeContacts = u => can(u, 'contacts') || (isChief(u) && !!u.canSeeContacts);
  // The whole counterparty catalogue as before 4.26: a GIP with both the contacts and the money.
  const fullOrgs = u => isGip(u) && canSeeContacts(u) && canSeeMoney(u);
  const canSeeOrgs = u => canSeeContacts(u) || canSeeMoney(u);
  const ORG_BASE = ['name', 'roles'];
  const ORG_CARD = ['fullName', 'director', 'regCheckedAt', 'regStatus', 'inn', 'kpp', 'ogrn', 'address', 'phone', 'email', 'site', 'requisites', 'contacts', 'note', 'createdAt', 'createdBy', 'deletedAt'];
  // Whether `user` works with the whole card of `o` (contacts, requisites), and the fields open to them; null — all (GIP).
  function orgCard(user, o) {
    if (fullOrgs(user)) return true;
    const c = isCustomerOrg(o), w = orgRoles(o).some(r => r !== 'customer');
    return (c && canSeeContacts(user)) || (w && canSeeMoney(user)) || (!c && !w && canSeeOrgs(user));
  }
  // Contracts of a contractor or supplier: the budget people. A customer's contract is the project's «Договор» — the GIP's.
  const canSeeOrgContracts = (user, o) => fullOrgs(user) || (canSeeMoney(user) && !isCustomerOrg(o));
  function orgFields(user, o) {
    if (fullOrgs(user)) return null;
    if (!orgCard(user, o)) return [];
    return [...ORG_BASE, ...ORG_CARD, ...(canSeeOrgContracts(user, o) ? ['contracts'] : [])];
  }
  function orgView(user, o) {
    const f = orgFields(user, o);
    if (!f) return o;
    const out = { id: o.id };
    for (const k of (f.length ? f : ORG_BASE)) if (k in o) out[k] = o[k];
    if (o.deletedAt) out.deletedAt = o.deletedAt;
    return out;
  }
  function orgDataError(o) {
    if (!o) return null;
    if (typeof o.name !== 'string' || !o.name.trim() || o.name.length > 200) return 'Укажите название контрагента (до 200 знаков).';
    if (o.roles !== undefined && (!Array.isArray(o.roles) || o.roles.some(r => !ORG_ROLES[r]))) return 'Роль контрагента: заказчик, подрядчик или поставщик.';
    if (o.fullName !== undefined && (typeof o.fullName !== 'string' || o.fullName.length > 500)) return 'Полное наименование — до 500 знаков.';
    if (o.inn && !/^\d{10}$|^\d{12}$/.test(String(o.inn))) return 'ИНН — 10 цифр у организации или 12 у ИП.';
    for (const k of ['kpp', 'ogrn', 'phone', 'email', 'site', 'director', 'regStatus', 'regCheckedAt']) if (o[k] !== undefined && (typeof o[k] !== 'string' || o[k].length > 200)) return 'Проверьте реквизиты контрагента.';
    if (o.contacts !== undefined && (!Array.isArray(o.contacts) || o.contacts.length > 50 || o.contacts.some(x => !x || typeof x.id !== 'string' || typeof x.name !== 'string' || x.name.length > 160 || (x.cabinetId !== undefined && typeof x.cabinetId !== 'string')))) return 'Список контактных лиц повреждён.';
    if (o.contracts !== undefined && (!Array.isArray(o.contracts) || o.contracts.length > 200 || o.contracts.some(x => !x || typeof x.id !== 'string' || String(x.no ?? '').length > 80 || !isDateStr(x.date) || !(Number(x.sum ?? 0) >= 0)
      || (x.payments !== undefined && (!Array.isArray(x.payments) || x.payments.length > 500 || x.payments.some(y => !y || !isDateStr(y.date) || !(Number(y.sum) > 0))))))) return 'Проверьте договоры контрагента и оплаты по ним.';
    return null;
  }

  // Responsible staff of a card: the main one plus co-owners (one job shared by several people).
  const ownersOf = t => [...new Set([t?.ownerId, ...(Array.isArray(t?.coOwnerIds) ? t.coOwnerIds : [])].filter(Boolean))];

  function canSeeTask(user, task, users, team = null, projects = null) {
    if (!user || !task) return false;
    if (isGip(user)) return !!taskProjectRole(user, task, projects);
    team = team || teamIds(user, users);
    const owners = ownersOf(task);
    return owners.length ? owners.some(id => team.has(id)) : team.has('');
  }

  // Who a card can be handed down to. The GIP: anyone; a chief: self and own specialists.
  function assignableOwners(user, users) {
    if (isGip(user)) return liveUsers(users);
    if (isChief(user)) return liveUsers(users).filter(u => u.id === user.id || (isSpecialist(u) && u.chiefId === user.id));
    return user ? [user] : [];
  }

  function redactTask(task) {
    const out = { ...task };
    for (const f of MONEY_FIELDS) delete out[f];
    out.moneyHidden = true;
    return out;
  }

  // The slice of the database a user may see. `snapshot` has arrays with `id` on each record.
  // Who reads and writes the project chat: the GIP and the participants (project.members).
  const canChat = (user, p) => !!user && !!p && (!!projectRole(user, p) || (Array.isArray(p.members) && p.members.includes(user.id)));
  // Messenger (3.8): a project chat is the project's (GIP and participants); personal and group chats — their members.
  const canSeeChat = (user, chat, projects) => {
    if (!user || !chat) return false;
    // 4.35: a topic chat inside a project («Чаты проекта») is seen by the same people as the project chat.
    if (chat.kind === 'project' || chat.kind === 'topic') return canChat(user, (projects || []).find(p => p.id === chat.projectId && !p.deletedAt));
    return Array.isArray(chat.members) && chat.members.includes(user.id);
  };
  function viewFor(user, snapshot) {
    const users = snapshot.users || [];
    const money = canSeeMoney(user);
    const team = teamIds(user, users); // once, not per card
    const all = snapshot.projects || [];
    const tasks = (snapshot.tasks || []).filter(t => canSeeTask(user, t, users, team, all)).map(t => (money && canSeeTaskMoney(user, t, all) ? t : redactTask(t)))
      .map(t => { if (seesProjectCost(user, findProject(all, t.projectId)) || !COST_FIELDS.some(f => f in t)) return t; const out = { ...t }; for (const f of COST_FIELDS) delete out[f]; return out; });
    let projects = isGipOnly(user) ? all.filter(p => projectRole(user, p)) : all;
    let contractors = snapshot.contractors || [];
    if (isSpecialist(user)) {
      const pids = new Set(tasks.map(t => t.projectId)), cids = new Set(tasks.map(t => t.contractorId));
      projects = projects.filter(p => pids.has(p.id) || (Array.isArray(p.members) && p.members.includes(user.id))); // participants see the project
      contractors = contractors.filter(c => cids.has(c.id)).map(c => { const { requisites, ...rest } = c; return rest; });
    }
    const chats = (snapshot.chats || []).filter(c => canSeeChat(user, c, all));
    // «Договор» in the project plan and the customer's contract, payments and bills are for GIPs only
    // («видит бюджет» opens the cards' budgets, not the customer's contract).
    projects = projects.map(p => { if (seesProjectMoney(user, p)) return p; const { contract, payments, bills, ...rest } = p; return Array.isArray(p.phases) ? { ...rest, phases: p.phases.filter(ph => ph.key !== 'contract') } : rest; });
    // The org structure is seen by every staff member (4.1).
    const depts = (snapshot.depts || []).filter(d => !d.deletedAt);
    const orgs = (snapshot.orgs || []).filter(o => isGip(user) || !o.deletedAt).map(o => orgView(user, o));
    // 4.22: the expertise's remarks and the letters go with their project.
    const seen = new Set(projects.map(p => p.id));
    const remarks = (snapshot.remarks || []).filter(r => seen.has(r.projectId));
    const letters = (snapshot.letters || []).filter(l => seen.has(l.projectId));
    const roles = (snapshot.roles || []).filter(r => !r.deletedAt);
    const checklists = (snapshot.checklists || []).filter(c => !c.deletedAt); // 4.60: lists of the self-check, for everyone
    // 4.47: a person's rate (₽ per hour) and (4.54) its history are the cost: only for the director and GIPs with money.
    const people = canSeeCost(user) ? users : users.map(u => { if (u.rate === undefined && u.rates === undefined) return u; const { rate, rates, ...rest } = u; return rest; });
    return { projects, contractors, tasks, users: people, chats, depts, orgs, remarks, letters, roles, checklists };
  }
  // A non-GIP saves the plan without the hidden «Договор» row: keep the stored one.
  function keepHiddenPhases(user, before, data) {
    if (seesProjectMoney(user, before) || !data || !Array.isArray(data.phases)) return data;
    const hidden = (before?.phases || []).filter(ph => ph.key === 'contract');
    return { ...data, phases: [...hidden, ...data.phases.filter(ph => ph.key !== 'contract')] };
  }
  // Shape of the customer-page data on a project (written from the page, so checked here).
  const isDateStr = v => v === '' || v == null || /^\d{4}-\d{2}-\d{2}$/.test(v);
  function projectDataError(p) {
    if (!p) return null;
    const list = (v, max) => v === undefined || (Array.isArray(v) && v.length <= max);
    if (!list(p.phases, 20) || !list(p.milestones, 50) || !list(p.requests, 50) || !list(p.docs, 50)) return 'Слишком много строк в данных для заказчика.';
    if (!list(p.members, 200) || (p.members || []).some(m => typeof m !== 'string' || m.length > 40)) return 'Список участников проекта повреждён.';
    if (!list(p.ird, 150) || !list(p.meetings, 150) || !list(p.payments, 60) || !list(p.bills, 150)) return 'Слишком много строк в данных для заказчика.';
    for (const x of [...(p.ird || []), ...(p.meetings || []), ...(p.payments || []), ...(p.bills || [])]) if (!x || typeof x !== 'object' || String(x.title ?? '').length > 300 || !isDateStr(x.date ?? x.due ?? '')) return 'Проверьте исходные данные, встречи и финансы проекта.';
    for (const x of p.ird || []) if (!isDateStr(x.due)) return 'Проверьте сроки исходных данных.';
    if (p.contract !== undefined && p.contract !== null && (typeof p.contract !== 'object' || !isDateStr(p.contract.date) || !(Number(p.contract.sum) >= 0))) return 'Проверьте договор проекта.';
    for (const ph of p.phases || []) if (!ph || typeof ph.key !== 'string' || ![ph.start, ph.finish, ph.done].every(isDateStr)) return 'Проверьте даты этапов проекта.';
    for (const m of [...(p.milestones || []), ...(p.requests || [])]) if (!m || typeof m.title !== 'string' || m.title.length > 300 || !isDateStr(m.date ?? m.due)) return 'Проверьте вехи и запросы заказчику.';
    for (const r of p.requests || []) if (r.files !== undefined && (!Array.isArray(r.files) || r.files.length > 20 || r.files.some(f => !f || typeof f.id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(f.id) || typeof f.name !== 'string' || f.name.length > 200 || !(Number(f.size) >= 0)))) return 'Файлы запроса повреждены.';
    for (const d of p.docs || []) if (!d || typeof d.title !== 'string' || !isDateStr(d.until)) return 'Проверьте сроки документов.';
    if (p.protocol !== undefined && p.protocol !== null && (typeof p.protocol !== 'object' || !list(p.protocol.items, 60))) return 'Протокол повреждён.';
    // 4.24: the team's replies in the customer chat.
    if (p.custChat !== undefined && (!list(p.custChat, 300) || p.custChat.some(x => !x || typeof x.text !== 'string' || !x.text || x.text.length > 2000 || String(x.user ?? '').length > 120 || String(x.role ?? '').length > 60 || typeof x.ts !== 'string'))) return 'Переписка с заказчиком повреждена.';
    // 4.40: the expertise is a link to an outside table of remarks.
    if (p.expertise !== undefined && p.expertise !== null && p.expertise.url !== undefined && (typeof p.expertise.url !== 'string' || p.expertise.url.length > 2000 || !/^https?:\/\/\S+$/i.test(p.expertise.url))) return 'Ссылка на таблицу замечаний экспертизы должна начинаться с https://';
    // 4.46: the baselines — saved snapshots of the schedule: { id, name, at, by, items: { cardId: { s, f } } }.
    if (p.baselines !== undefined && p.baselines !== null) {
      if (!list(p.baselines, 20)) return 'Базовых планов у проекта может быть не больше 20 — удалите старые.';
      for (const b of p.baselines) {
        if (!b || typeof b !== 'object' || typeof b.id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(b.id) || typeof b.name !== 'string' || !b.name.trim() || b.name.length > 120
          || typeof b.at !== 'string' || b.at.length > 40 || String(b.by ?? '').length > 64 || !b.items || typeof b.items !== 'object' || Array.isArray(b.items)) return 'Базовый план проекта повреждён.';
        const items = Object.entries(b.items);
        if (items.length > 3000 || items.some(([k, x]) => k.length > 64 || !x || typeof x !== 'object' || !isDateStr(x.s) || !isDateStr(x.f) || !x.s || !x.f)) return 'Даты базового плана повреждены.';
      }
    }
    // 4.17: the object's passport.
    if (p.passport !== undefined && p.passport !== null) {
      const pp = p.passport;
      if (typeof pp !== 'object' || Object.keys(pp).length > 20 || Object.entries(pp).some(([k, v]) => k !== 'tep' && (typeof v !== 'string' || v.length > 300))) return 'Паспорт объекта повреждён.';
      if (pp.tep !== undefined && (!list(pp.tep, 40) || pp.tep.some(x => !x || String(x.k ?? '').length > 80 || String(x.v ?? '').length > 80))) return 'Проверьте показатели паспорта объекта.';
    }
    // 4.15: the expertise's remarks by cycles.
    if (p.expertise !== undefined && p.expertise !== null) {
      const ex = p.expertise;
      if (typeof ex !== 'object' || !list(ex.cycles, 30) || String(ex.org ?? '').length > 160) return 'Данные экспертизы повреждены.';
      for (const c of ex.cycles || []) {
        if (!c || typeof c.id !== 'string' || !list(c.remarks, 1000) || !isDateStr(c.date) || !isDateStr(c.due)) return 'Проверьте циклы экспертизы.';
        for (const r of c.remarks || []) if (!r || typeof r.id !== 'string' || typeof r.text !== 'string' || r.text.length > 4000 || String(r.answer ?? '').length > 4000 || !isDateStr(r.due)) return 'Проверьте замечания экспертизы.';
      }
    }
    return null;
  }

  // 4.22: one remark of the expertise and one letter (records of their own since 4.22).
  const REMARK_STATUS = ['work', 'ready', 'returned', 'closed'];
  const LETTER_FILE_RE = /^[A-Za-z0-9_-]{1,40}$/;
  function remarkDataError(r) {
    if (!r) return null;
    const str = (v, max) => v === undefined || v === null || (typeof v === 'string' && v.length <= max);
    if (typeof r.projectId !== 'string' || typeof r.cycleId !== 'string' || typeof r.text !== 'string' || r.text.length > 4000) return 'Проверьте замечание экспертизы.';
    if (!str(r.answer, 4000) || !str(r.n, 20) || !str(r.mark, 40) || !str(r.ownerId, 64) || !isDateStr(r.due) || (r.status !== undefined && !REMARK_STATUS.includes(r.status))) return 'Проверьте замечание экспертизы.';
    if (r.rvi !== undefined && r.rvi !== null && !(Number.isInteger(Number(r.rvi)) && Number(r.rvi) >= 0)) return 'Проверьте номер изменения (РВИ).';
    return null;
  }
  function letterDataError(l) {
    if (!l) return null;
    const str = (v, max) => v === undefined || v === null || (typeof v === 'string' && v.length <= max);
    if (typeof l.projectId !== 'string' || !['in', 'out'].includes(l.dir) || !isDateStr(l.date) || !isDateStr(l.due)) return 'Проверьте письмо.';
    if (!str(l.subject, 300) || !str(l.body, 6000) || !str(l.corr, 160) || !str(l.email, 200)) return 'Проверьте письмо.';
    if (l.files !== undefined && (!Array.isArray(l.files) || l.files.length > 30 || l.files.some(f => !f || !LETTER_FILE_RE.test(String(f.id)) || String(f.name ?? '').length > 200))) return 'Вложения письма повреждены.';
    return null;
  }
  // Who may change remarks and letters: those who keep the project (the GIP of it or a participant GIP, chiefs);
  // the person answering a remark — only its answer, РВИ and «ответ готов».
  function docWriteError(user, col, before, after, projects) {
    const doc = after || before;
    if (before && after && before.projectId !== after.projectId) return 'Перенести запись в другой проект нельзя.';
    const p = findProject(projects, doc.projectId);
    if (!p || p.deletedAt) return 'Проект не найден.';
    const keeps = canManageCatalog(user) && (!isGipOnly(user) || !!projectRole(user, p));
    if (keeps) return col === 'remarks' ? remarkDataError(after) : letterDataError(after);
    if (col === 'remarks' && before && after && before.ownerId === user.id) {
      const keys = changedKeys(before, after).filter(k => k !== 'updatedAt');
      if (keys.every(k => ['answer', 'rvi', 'status'].includes(k)) && (!keys.includes('status') || (before.status !== 'closed' && ['work', 'ready'].includes(after.status)))) return remarkDataError(after);
      return 'Вы можете вписать ответ, изменение (РВИ) и отметить «ответ готов»; остальное в замечании меняют ГИП и главспецы.';
    }
    return col === 'remarks' ? 'Замечания экспертизы ведут ГИП и главспецы.' : 'Письма ведут ГИП и главспецы.';
  }

  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const changedKeys = (before, after) => {
    const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
    return [...keys].filter(k => !same(before?.[k], after?.[k]));
  };

  /**
   * Returns null when `user` may turn `before` into `after` (either may be null), otherwise a message.
   * `col` is the collection; `users` the current users (array or map).
   */
  // Absences (vacation, sick leave) of a person may be kept by the GIP, the person's chief and the person.
  function canEditAbsences(user, target) {
    if (!user || !target) return false;
    return isGip(user) || user.id === target.id || (isChief(user) && isSpecialist(target) && target.chiefId === user.id);
  }
  // 4.19: what a person may change in their own profile, and the shape of the profile fields.
  const SELF_FIELDS = ['photo', 'about', 'phone', 'email', 'messenger', 'programs', 'birthday', 'absences'];
  const PHOTO_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
  const PHOTO_MAX = 200 * 1024;
  const isDay = v => v === undefined || v === '' || (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v));
  function userDataError(u) {
    if (!u) return null;
    if (u.photo !== undefined && u.photo !== '' && (typeof u.photo !== 'string' || u.photo.length > PHOTO_MAX || !PHOTO_RE.test(u.photo))) return 'Фото повреждено или слишком большое.';
    if (u.about !== undefined && (typeof u.about !== 'string' || u.about.length > 1500)) return '«О себе» — не длиннее 1500 знаков.';
    if (u.position !== undefined && (typeof u.position !== 'string' || u.position.length > 120)) return 'Должность — не длиннее 120 знаков.';
    if (u.programs !== undefined && (!Array.isArray(u.programs) || u.programs.length > 40 || u.programs.some(x => typeof x !== 'string' || !x || x.length > 80))) return 'Проверьте список программ.';
    for (const k of ['phone', 'email', 'messenger']) if (u[k] !== undefined && u[k] !== null && (typeof u[k] !== 'string' || u[k].length > 120)) return 'Проверьте контакты.';
    if (!isDay(u.birthday) || !isDay(u.hireDate)) return 'Проверьте даты в анкете.';
    // 4.47: the rate, ₽ per hour — prices the hours logged on cards.
    if (u.rate !== undefined && u.rate !== null && u.rate !== '' && !(Number.isFinite(Number(u.rate)) && Number(u.rate) >= 0 && Number(u.rate) <= 100000)) return 'Ставка — число от 0 до 100 000 ₽ в час.';
    // 4.54: the history of rates: from a date (or '' — since always), each date once.
    if (u.rates !== undefined && u.rates !== null) {
      const r = u.rates;
      if (!Array.isArray(r) || r.length > 60 || r.some(x => !x || typeof x !== 'object' || !(x.from === '' || (typeof x.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.from))) || !(Number.isFinite(Number(x.rate)) && Number(x.rate) >= 0 && Number(x.rate) <= 100000))) return 'Ставки: дата и число от 0 до 100 000 ₽ в час.';
      if (new Set(r.map(x => x.from)).size !== r.length) return 'Две ставки с одной датой — оставьте одну.';
    }
    return null;
  }
  const photoOf = u => (typeof u?.photo === 'string' && u.photo.length <= PHOTO_MAX && PHOTO_RE.test(u.photo) ? u.photo : '');
  /**
   * Why this change may not be written (a message for the person), or null when it may.
   * @param {User | null} user
   * @param {Collection} col
   * @param {any} before
   * @param {any} after
   * @param {User[] | Record<string, User>} users
   * @param {string} [id]
   * @param {any} [projects]
   * @returns {string | null}
   */
  function checkWrite(user, col, before, after, users, id = '', projects = null) {
    if (!user) return 'Не выбран пользователь.';
    if (col === 'users') {
      // The director's role is given and taken by a director; while there is none, by a GIP (to appoint the first one).
      const director = liveUsers(users).some(u => isDirector(u) && u.id !== id);
      if ((before?.role === 'director' || after?.role === 'director') && before?.role !== after?.role && !isDirector(user) && director) return 'Роль «Директор» назначает директор.';
      if (after?.roleId && !customRole({ ...after })) return 'Роль не найдена или не подходит — выберите роль заново.';
      if (canManageUsers(user)) {
        if (after && ['rate', 'rates'].some(k => changedKeys(before, after).includes(k)) && !canSeeCost(user)) return 'Ставки людей ведёт ГИП с доступом к деньгам.';
        return userDataError(after);
      }
      const target = before && { ...before, id }, keys = before && after ? changedKeys(before, after).filter(k => k !== 'updatedAt') : [];
      if (before && after && keys.every(k => k === 'absences') && canEditAbsences(user, target)) return null;
      // 4.19: the person keeps their own profile — photo, «о себе», contacts, programs; the birthday only the first time.
      if (before && after && user.id === id && keys.every(k => SELF_FIELDS.includes(k))) {
        if (keys.includes('birthday') && before.birthday) return 'Дату рождения после первого заполнения меняет ГИП.';
        return userDataError(after);
      }
      if (before && after && user.id === id) return 'Должность, дату приёма, роль и направления меняет ГИП.';
      return 'Состав команды меняет только ГИП.';
    }
    if (col === 'depts') return can(user, 'orgStructure') ? null : 'Оргструктуру ведёт ГИП.';
    if (col === 'roles') return !canEditRoles(user, users) ? 'Права ролей настраивает директор (пока директора нет — ГИП).' : roleDataError(id, after, users);
    if (col === 'remarks' || col === 'letters') return docWriteError(user, col, before, after, projects);
    if (col === 'checklists') return !canManageCatalog(user) ? 'Списки самопроверки ведут ГИП и главспецы.' : checklistDataError(after);
    if (col === 'orgs') {
      if (fullOrgs(user)) return orgDataError(after);
      if (!canSeeOrgs(user)) return 'Контрагентов ведёт ГИП и те, кому открыты заказчики или бюджет.';
      if (!after) return 'Контрагента насовсем удаляет ГИП.';
      const was = orgRoles(before), now = orgRoles(after);
      const flip = [...was.filter(r => !now.includes(r)), ...now.filter(r => !was.includes(r))];
      if (flip.includes('customer') && !canSeeContacts(user)) return 'Отметить заказчика может ГИП или тот, кому открыты заказчики и их контакты.';
      if (flip.some(r => r !== 'customer') && !canSeeMoney(user)) return 'Отметить подрядчика или поставщика может ГИП или тот, кому открыт бюджет.';
      const may = new Set(orgFields(user, before || after));
      if (changedKeys(before, after).some(k => k !== 'updatedAt' && !may.has(k))) return 'Эти сведения о контрагенте вам не открыты.';
      return orgDataError(after);
    }
    // 4.92: a project is never deleted, not even into the trash — it goes to the archive and comes back from it.
    // (A project already in the trash may come out of it. The samples go with «Удалить примеры», past these rules.)
    if (col === 'projects' && before && (!after || (after.deletedAt && !before.deletedAt))) return 'Проект нельзя удалить — его можно убрать в архив и вернуть оттуда.';
    if (col === 'projects' && isGipOnly(user) && before) {
      const role = projectRole(user, before);
      if (!role) return 'Это проект другого ГИПа — он может пригласить вас в участники.';
      if (role === 'member') {
        if (['contract', 'payments', 'bills', 'gipId'].some(k => k in after && !same(before[k], after[k]))) return 'Договор, деньги и ГИПа проекта меняет его ГИП.';
      }
    }
    // 4.46: the baselines (the plan the project is measured against) are fixed and removed by the project's GIP.
    if (col === 'projects' && before && after && !same(before.baselines, after.baselines) && projectRole(user, before) !== 'own') return 'Базовый план фиксирует ГИП проекта.';
    if (col === 'projects' || col === 'contractors') return !canManageCatalog(user) ?'Проекты и внештатных исполнителей ведут ГИП и главспецы.' : col === 'projects' ? projectDataError(after) : null;
    if (col !== 'tasks') return 'Неизвестный раздел данных.';
    // A card cannot be handed to someone without its direction unless the assigner confirmed it
    // («всё равно назначить» → profileOk). Checked for everyone, the GIP included.
    if (after && !after.deletedAt && !after.profileOk) {
      const k = changedKeys(before, after);
      if (!before || k.some(x => ['ownerId', 'coOwnerIds', 'sections', 'section', 'profileOk'].includes(x))) {
        for (const id of ownersOf(after)) {
          const owner = liveUsers(users).find(u => u.id === id);
          const gaps = profileGaps(owner, after);
          if (gaps.length) return profileMessage(owner, gaps);
        }
      }
    }
    // 4.47: the plan of hours and the share of the customer's contract are numbers; hours are added for someone else
    // only by those who edit the cards (a specialist logs his own time).
    if (after && changedKeys(before, after).includes('planHours') && after.planHours !== '' && after.planHours !== null && !(Number(after.planHours) >= 0 && Number(after.planHours) <= 100000)) return 'План часов — число от 0 до 100 000.';
    if (after && changedKeys(before, after).includes('contractShare') && after.contractShare !== '' && after.contractShare !== null && !(Number(after.contractShare) >= 0)) return 'Доля в договоре — неотрицательная сумма.';
    if (after && changedKeys(before, after).includes('contractShare') && !seesProjectCost(user, findProject(projects, (after || before)?.projectId))) return 'Долю раздела в договоре ведёт ГИП проекта.';
    // 4.50: the issues of a section («Выпуск №N»: date, what changed, the files frozen in it, shown to the customer or not).
    if (after && changedKeys(before, after).includes('issues')) {
      const list = after.issues;
      if (list !== undefined && (!Array.isArray(list) || list.length > 50 || list.some(x => !x || typeof x !== 'object' || typeof x.id !== 'string' || x.id.length > 40 || !Number.isInteger(Number(x.n)) || Number(x.n) < 1
        || !isDateStr(x.date) || String(x.note ?? '').length > 500 || !Array.isArray(x.files) || x.files.length > 100
        || x.files.some(f => !f || typeof f.id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(f.id) || typeof f.name !== 'string' || f.name.length > 200)))) return 'Выпуски раздела повреждены.';
    }
    // 4.60: the self-check of a section handed in: what was ticked and why something was skipped.
    if (after && changedKeys(before, after).includes('selfCheck') && after.selfCheck !== undefined && after.selfCheck !== null) {
      const sc = after.selfCheck, items = sc && sc.items;
      if (typeof sc !== 'object' || !Array.isArray(items) || items.length > 60 || items.some(x => !x || typeof x.text !== 'string' || x.text.length > 300 || typeof x.ok !== 'boolean')
        || String(sc.skip ?? '').length > 1000 || String(sc.by ?? '').length > 64 || String(sc.at ?? '').length > 40) return 'Самопроверка раздела повреждена.';
    }
    if (after && changedKeys(before, after).includes('timeLog')) {
      const log = after.timeLog;
      if (log !== undefined && (!Array.isArray(log) || log.length > 500 || log.some(x => !x || typeof x !== 'object' || typeof x.from !== 'string' || typeof x.to !== 'string' || String(x.userId ?? '').length > 64 || String(x.note ?? '').length > 200))) return 'Учёт времени задачи повреждён.';
      const had = new Set((Array.isArray(before?.timeLog) ? before.timeLog : []).map(x => JSON.stringify(x)));
      if (!canEditTaskFields(user) && (log || []).some(x => !had.has(JSON.stringify(x)) && x.userId !== user.id)) return 'Часы можно добавить только себе.';
    }
    // Hand-set readiness is 1…90 %: 90 comes with review, 100 with acceptance (checked for everyone).
    if (after && after.readiness !== undefined && after.readiness !== null && changedKeys(before, after).includes('readiness')) {
      const r = Number(after.readiness);
      if (!Number.isInteger(r) || r < 1 || r > 90) return 'Готовность в работе — целое число от 1 до 90 %.';
    }
    // 4.26: the rights of the role (the table) for every base.
    if (!before && after && !canCreateTasks(user)) return isSpecialist(user) ? 'Специалист не создаёт задачи — их спускает главспец или ГИП.' : 'Вашей роли не открыто создание задач.';
    // Deleting is «в корзину» (deletedAt) as well as the final removal; taking a card back from the trash too.
    if (before && (!after || !!after.deletedAt !== !!before.deletedAt) && !can(user, 'deleteTasks')) return isSpecialist(user) ? 'Специалист не удаляет задачи.' : 'Вашей роли не открыто удаление задач.';
    if (before && after && !isSpecialist(user) && !canEditTaskFields(user) && changedKeys(before, after).some(k => k !== 'updatedAt' && !SPECIALIST_FIELDS.includes(k) && !['comments', 'notify', 'seen', 'readiness', 'timeLog', 'deletedAt'].includes(k)))
      return 'Вашей роли открыты только статус, контрольные точки и примечание задач.';
    if (isGip(user)) {
      const was = before ? taskProjectRole(user, before, projects) : 'own', now = after ? taskProjectRole(user, after, projects) : 'own';
      if (!was || !now) return 'Эта задача — в проекте другого ГИПа.';
      if ((was !== 'own' || now !== 'own') && changedKeys(before, after).some(k => MONEY_FIELDS.includes(k))) return 'Бюджет задач чужого проекта ведёт его ГИП.';
      if (!canSeeMoney(user) && changedKeys(before, after).some(k => MONEY_FIELDS.includes(k))) return 'Нет доступа к бюджету и оплатам.';
      return null;
    }
    if (before && !canSeeTask(user, before, users)) return 'Эта задача вне вашей зоны доступа.';
    if (!after) return null; // deletion is checked above
    const keys = changedKeys(before, after);
    if (!canSeeMoney(user) && keys.some(k => MONEY_FIELDS.includes(k))) return 'Нет доступа к бюджету и оплатам.';

    if (isSpecialist(user)) {
      const extra = keys.filter(k => !SPECIALIST_FIELDS.includes(k));
      return extra.length ? 'Специалист может менять только статус, контрольные точки и примечание своих задач.' : null;
    }
    // A chief hands cards down only to self or own specialists.
    if (keys.includes('ownerId') || keys.includes('coOwnerIds') || !before) {
      const can = new Set(assignableOwners(user, users).map(u => u.id));
      const was = new Set(before ? ownersOf(before) : []);
      if (!can.has(after.ownerId) && (!before || keys.includes('ownerId'))) return 'Главспец может спускать задачи только своим специалистам.';
      if (ownersOf(after).some(id => !was.has(id) && !can.has(id))) return 'Главспец может спускать задачи только своим специалистам.';
    }
    return null;
  }

  /* ---------- absences, inbox, activity ---------- */
  const ABSENCE_KINDS = { vacation: 'отпуск', sick: 'больничный', other: 'отсутствует' };
  const absencesOf = u => (Array.isArray(u?.absences) ? u.absences : []).filter(a => a && a.from && a.to && a.from <= a.to);
  // Absences of the card's people that overlap its work period (start…finish, or just finish).
  // `onFinish`: the deadline itself falls into the absence.
  // 4.57: reactions under comments and chat messages: { ok: [userIds], seen: [...], done: [...] }.
  const REACTIONS = ['ok', 'seen', 'done'];
  const REACTION_LABEL = { ok: '👍 принято', seen: '👀 видел', done: '✅ сделано' };
  function toggleReaction(reactions, kind, userId) {
    const out = {};
    for (const k of REACTIONS) {
      const list = Array.isArray(reactions?.[k]) ? reactions[k].filter(x => typeof x === 'string') : [];
      if (list.length) out[k] = [...new Set(list)];
    }
    const has = (out[kind] || []).includes(userId);
    out[kind] = has ? out[kind].filter(x => x !== userId) : [...(out[kind] || []), userId];
    if (!out[kind].length) delete out[kind];
    return { reactions: out, on: !has };
  }
  function absenceHits(task, users) {
    const end = task?.finish;
    if (!end || task.status === 'done') return [];
    const start = task.start && task.start <= end ? task.start : end;
    const all = liveUsers(users);
    const out = [];
    for (const id of ownersOf(task)) {
      const u = all.find(x => x.id === id);
      for (const a of absencesOf(u)) if (a.from <= end && a.to >= start) out.push({ user: u, absence: a, onFinish: a.from <= end && a.to >= end });
    }
    return out;
  }
  const absenceText = h => `${h.user.name}: ${ABSENCE_KINDS[h.absence.kind] || 'отсутствует'} ${h.absence.from.split('-').reverse().join('.')}–${h.absence.to.split('-').reverse().join('.')}`;
  // A card is «new» for a person while something addressed to them (assignment, comment, submission) is unread.
  const isUnread = (task, uid) => !!(uid && task?.notify?.[uid] && task.notify[uid] > (task.seen?.[uid] || ''));
  // Last time anything happened on a card: an edit, a status change, a comment.
  function lastActivity(task) {
    const ts = [task?.updatedAt, task?.createdAt, ...(task?.history || []).map(h => h.ts), ...(task?.comments || []).map(c => c.ts)].filter(Boolean);
    return ts.sort().at(-1) || '';
  }
  // Who should hear about a card: its people and their chiefs (the GIP for cards led by a chief or nobody).
  // 4.12: with several GIPs — the GIP of the card's project (projects given), else every GIP and the director.
  function reviewersOf(task, users, projects = null) {
    const all = liveUsers(users), out = new Set();
    const p = findProject(projects, task?.projectId), pg = p?.gipId && all.find(u => u.id === p.gipId && isGip(u));
    const gips = pg ? [pg] : all.filter(isGip);
    for (const id of ownersOf(task)) {
      const u = all.find(x => x.id === id);
      if (isSpecialist(u) && u.chiefId) out.add(u.chiefId);
      else gips.forEach(g => out.add(g.id));
    }
    if (!ownersOf(task).length) gips.forEach(g => out.add(g.id));
    return [...out];
  }

  return {
    ROLES, ABSENCE_KINDS, REACTIONS, REACTION_LABEL, toggleReaction, absencesOf, absenceHits, absenceText, isUnread, lastActivity, reviewersOf, canEditAbsences, DIRECTIONS, MONEY_FIELDS, SPECIALIST_FIELDS,
    roleOf, isGip, isDirector, isGipOnly, projectRole, seesProjectMoney, canSeeTaskMoney, isChief, isSpecialist, titleFor, directionLabels,
    PERMS, ROLE_BASES, setRoleSource, roleTable, can, rolePerms, roleLabel, customRole, canEditRoles, roleDataError, canUseCabinet,
    canSeeCost, seesProjectCost, COST_FIELDS,
    SELF_FIELDS, userDataError, photoOf,
    teamIds, canSeeMoney, canCreateTasks, canManageCatalog, canManageUsers, canUseDataTools, canEditTaskFields,
    ORG_ROLES, orgRoles, isCustomerOrg, canSeeContacts, canSeeOrgs, orgCard, canSeeOrgContracts, orgView,
    canSeeTask, assignableOwners, redactTask, viewFor, canChat, canSeeChat, checkWrite, keepHiddenPhases, projectDataError,
    baseMark, directionOfMark, markKind, userKind, contractorKinds, marksOf, profileGaps, profileMessage, profileText, contractorGaps, ownersOf,
  };
});
