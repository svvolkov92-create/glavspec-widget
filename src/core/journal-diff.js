// Action journal entries: what changed in a record, in words. Pure functions shared by the Tauri window and the
// Сервер Пульта; the files themselves are written by the Rust core (Tauri) or the server.
(function (root, factory) {
  const L = typeof module === 'object' && module.exports ? require('../renderer/logic.js') : root.Logic;
  const api = factory(L);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.JournalDiff = api;
})(typeof self !== 'undefined' ? self : this, function (L) {
'use strict';

const nf = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const money = n => nf.format(Number(n) || 0) + ' ₽';
const date = v => (L.isDate(v) ? L.fmtDate(v) : '—');
const yesNo = v => (v ? 'да' : 'нет');
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function titleOf(col, doc, ctx) {
  if (!doc) return '';
  if (col === 'tasks') {
    const p = ctx.projects[doc.projectId];
    return `${L.sectionsOf(doc).join(', ') || '—'}${p ? ' · ' + p.name : ''}`;
  }
  // 4.22: a remark of the expertise and a letter.
  if (col === 'remarks' || col === 'letters') {
    const p = ctx.projects[doc.projectId];
    const what = col === 'remarks' ? `Замечание ${doc.n || ''}${doc.mark ? ' · ' + doc.mark : ''}` : `${doc.dir === 'in' ? 'Вх.' : 'Исх.'} ${doc.seq || ''} · ${doc.subject || ''}`;
    return `${what}${p ? ' · ' + p.name : ''}`;
  }
  if (col === 'checklists') return `Самопроверка «${doc.key || ''}»`;
  if (col === 'roles') return `Роль «${doc.label || ({ gip: 'ГИП', chief: 'Главспец', specialist: 'Специалист' }[doc.base] || doc.base || '')}»`;
  return doc.name || '';
}

// Field → how to label and show it. Fields not listed (history, createdAt…) are not journaled.
const FIELDS = {
  tasks: {
    status: ['Статус', v => L.STATUSES[v]?.label || '—'],
    readiness: ['Готовность', v => (v == null ? '—' : `${v} %`)],
    start: ['Старт', date],
    finish: ['Финиш', date],
    contractorId: ['Исполнитель', (v, ctx) => ctx.contractors[v]?.name || 'не назначен'],
    ownerId: ['Ответственный', (v, ctx) => ctx.users?.[v]?.name || 'не назначен'],
    coOwnerIds: ['Соисполнители', (v, ctx) => (Array.isArray(v) && v.length ? v.map(id => ctx.users?.[id]?.name || '?').join(', ') : 'нет')],
    profileOk: ['Назначено не по специальности', yesNo],
    projectId: ['Проект', (v, ctx) => ctx.projects[v]?.name || '—'],
    sections: ['Разделы', v => (Array.isArray(v) ? v.join(', ') : '—')],
    title: ['Уточнение', v => v || '—'],
    budget: ['Бюджет', money],
    contractNo: ['Договор', v => v || '—'],
    invoiceReceived: ['Счёт получен', yesNo],
    actSigned: ['Акт подписан', yesNo],
    note: ['Примечание', () => 'изменено'],
    plan: ['График платежей', v => (Array.isArray(v) && v.length ? `${v.length} платеж(а/ей)` : 'нет')],
    dependsOn: ['Зависимости', v => (Array.isArray(v) && v.length ? `${v.length}` : 'нет')],
    depOpts: ['Тип связей', () => 'изменено'], // 4.59
    selfCheck: ['Самопроверка', v => (v && Array.isArray(v.items) ? `${v.items.filter(x => x.ok).length} из ${v.items.length}${v.skip ? ' · пропуск с причиной' : ''}` : '—')], // 4.60
  },
  projects: {
    name: ['Название', v => v || '—'], code: ['Шифр', v => v || '—'], client: ['Заказчик', v => v || '—'], customerId: ['Заказчик из каталога', (v, ctx) => (v ? ctx.orgs?.[v]?.name || 'выбран' : 'не выбран')],
    gipId: ['ГИП', (v, ctx) => ctx.users?.[v]?.name || '—'],
    folder: ['Папка', v => v || '—'], archived: ['В архиве', yesNo], note: ['Примечание', () => 'изменено'],
    objType: ['Тип объекта', v => ({ house: 'жилой дом', public: 'общественное здание', school: 'школа, детский сад', warehouse: 'склад, логистика', industry: 'производство', energy: 'котельная, энергетика', linear: 'линейный объект', recon: 'реконструкция', other: 'другое' }[v] || '—')], // 4.60
    linkPlan: ['График по связям', v => ({ off: 'не трогать', push: 'только отодвигать', pull: 'отодвигать и подтягивать' }[v?.mode] || 'только отодвигать')], // 4.59
  },
  depts: {
    name: ['Отдел', v => v || '—'], headId: ['Руководитель', (v, ctx) => ctx.users?.[v]?.name || '—'], parentId: ['Входит в', () => 'изменено'],
  },
  users: {
    deptId: ['Отдел', () => 'изменён'],
    name: ['Имя', v => v || '—'],
    role: ['Роль', v => ({ gip: 'ГИП', chief: 'Главспец', specialist: 'Специалист' }[v] || '—')],
    directions: ['Направления', v => (Array.isArray(v) && v.length ? v.join(', ') : '—')],
    chiefId: ['Руководитель', (v, ctx) => ctx.users?.[v]?.name || '—'],
    canSeeBudget: ['Доступ к бюджету', yesNo],
    absences: ['Отсутствия', v => (Array.isArray(v) && v.length ? v.map(a => `${date(a.from)}–${date(a.to)}`).join(', ') : 'нет')],
    phone: ['Телефон', v => v || '—'], email: ['Почта', v => v || '—'], messenger: ['Мессенджер', v => v || '—'],
  },
  orgs: {
    name: ['Название', v => v || '—'], roles: ['Роль', v => (Array.isArray(v) && v.length ? v.map(r => ({ customer: 'заказчик', contractor: 'подрядчик', supplier: 'поставщик' }[r] || r)).join(', ') : '—')],
    fullName: ['Полное наименование', v => v || '—'], director: ['Руководитель', v => v || '—'], regStatus: ['Статус в ЕГРЮЛ', v => v || 'действующая'],
    inn: ['ИНН', v => v || '—'], kpp: ['КПП', v => v || '—'], address: ['Адрес', v => v || '—'], requisites: ['Реквизиты', () => 'изменено'],
    contacts: ['Контактные лица', v => (Array.isArray(v) ? `${v.length}` : '0')], contracts: ['Договоры', v => (Array.isArray(v) ? `${v.length}` : '0')],
    note: ['Примечание', () => 'изменено'],
  },
  remarks: {
    text: ['Замечание', () => 'изменено'], mark: ['Раздел', v => v || '—'], ownerId: ['Отвечает', (v, ctx) => ctx.users?.[v]?.name || 'не назначен'],
    due: ['Срок', date], status: ['Статус', v => ({ work: 'в работе', ready: 'ответ готов', returned: 'вернули', closed: 'закрыто' }[v] || 'в работе')],
    answer: ['Ответ', () => 'изменён'], rvi: ['Изменение (РВИ)', v => (v ? `РВИ-${String(v).padStart(2, '0')}` : '—')],
  },
  letters: {
    date: ['Дата', date], corr: ['Корреспондент', v => v || '—'], subject: ['Тема', v => v || '—'], body: ['Текст', () => 'изменён'],
    status: ['Состояние', v => ({ new: 'зарегистрировано', answer: 'нужен ответ', done: 'отработано', draft: 'черновик', sent: 'отправлено' }[v] || v || '—')],
    due: ['Ответить до', date], files: ['Вложения', v => (Array.isArray(v) ? `${v.length}` : '0')],
  },
  // 4.26: the table «роли × права».
  roles: {
    label: ['Название', v => v || '—'], perms: ['Права', () => 'изменены'],
  },
  contractors: {
    name: ['ФИО', v => v || '—'], specialty: ['Специализация', v => v || '—'], phone: ['Телефон', v => v || '—'],
    email: ['Почта', v => v || '—'], messenger: ['Мессенджер', v => v || '—'], requisites: ['Реквизиты', () => 'изменено'],
    note: ['Примечание', () => 'изменено'], orgId: ['ИП / фирма', (v, ctx) => (v ? ctx.orgs?.[v]?.name || 'указана' : 'не указана')],
  },
};

function paymentChanges(before = [], after = []) {
  const ids = new Set(before.map(p => p.id));
  const kept = new Set(after.map(p => p.id));
  const out = [];
  for (const p of after) if (!ids.has(p.id)) out.push({ f: 'payment', label: 'Платёж внесён', to: `${money(p.amount)}${p.note ? ` (${p.note})` : ''} от ${date(p.date)}` });
  for (const p of before) if (!kept.has(p.id)) out.push({ f: 'payment', label: 'Платёж удалён', from: `${money(p.amount)}${p.note ? ` (${p.note})` : ''} от ${date(p.date)}` });
  return out;
}
function milestoneChanges(before = [], after = []) {
  const prev = new Map(before.map(m => [m.id, m]));
  const out = [];
  for (const m of after) {
    const p = prev.get(m.id);
    if (!p) out.push({ f: 'milestone', label: 'Контрольная точка добавлена', to: `${m.title} — ${date(m.date)}` });
    else if (!p.done && m.done) out.push({ f: 'milestone', label: 'Контрольная точка выполнена', to: m.title });
    else if (p.date !== m.date) out.push({ f: 'milestone', label: `КТ «${m.title}»`, from: date(p.date), to: date(m.date) });
  }
  const now = new Set(after.map(m => m.id));
  for (const m of before) if (!now.has(m.id)) out.push({ f: 'milestone', label: 'Контрольная точка удалена', from: m.title });
  return out;
}

// One journal entry for a record that changed between `before` and `after` (either may be null).
function describe(col, id, before, after, ctx) {
  if (same(before, after)) return null;
  let kind;
  if (!before && after) kind = 'create';
  else if (before && !after) kind = 'delete';
  else if (!before.deletedAt && after.deletedAt) kind = 'trash';
  else if (before.deletedAt && !after.deletedAt) kind = 'restore';
  else kind = 'update';
  const entry = { col, id, kind, title: titleOf(col, after || before, ctx) };
  if (kind === 'update') {
    const changes = [];
    for (const [f, [label, show]] of Object.entries(FIELDS[col] || {})) {
      if (!same(before[f], after[f])) changes.push({ f, label, from: show(before[f], ctx), to: show(after[f], ctx) });
    }
    if (col === 'tasks') changes.push(...paymentChanges(before.payments, after.payments), ...milestoneChanges(before.milestones, after.milestones));
    if (!changes.length) return null; // only bookkeeping fields changed
    entry.changes = changes;
  }
  if (kind === 'create' && col === 'tasks') {
    const c = ctx.contractors[after.contractorId];
    entry.changes = [{ f: 'summary', label: 'Карточка', to: `${c ? c.name : 'без подрядчика'} · ${date(after.start)} → ${date(after.finish)} · ${money(after.budget)}` }];
  }
  return entry;
}

// Builds entries for a batch of ops given record states before and after.
function diffBatch(ops, beforeOf, afterOf, ctx) {
  const seen = new Set(), out = [];
  for (const o of ops) {
    const key = o.col + '/' + o.id;
    if (seen.has(key)) continue;
    seen.add(key);
    const e = describe(o.col, o.id, beforeOf(o.col, o.id), afterOf(o.col, o.id), ctx);
    if (e) out.push(e);
  }
  return out;
}

// Journal lines for one batch of entries: same timestamp and batch id, who did it and why.
function batchLines(entries, { action = '', undo = false, user = '' } = {}) {
  const ts = new Date().toISOString();
  const batch = ts + '-' + Math.random().toString(36).slice(2, 7);
  return entries.map(e => ({ ts, batch, action, user: user || undefined, undo: undo || undefined, ...e }));
}

return { describe, diffBatch, batchLines };
});
