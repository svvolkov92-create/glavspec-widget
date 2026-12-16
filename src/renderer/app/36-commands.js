/* ---------- 4.58: commands in Ctrl+K — «перенести ОВ склад на пт», «назначить Белову ВК», «гант склад», «тёмная тема» ----------
   A line that starts with a command word (or «>») shows what will be done; Enter does it. */
const CMD_WORDS = /^(?:>\s*)?(перенести|перенеси|сдвинуть|назначить|назначь|гант|открыть|открой|проект|тема|календарь|канбан|задачи|карточки|сводка|мой день|люди|тёмная тема|темная тема|светлая тема)(?=\s|$)/i; // not \b: it does not see Cyrillic letters
function cmdTask(words) {
  const q = words.filter(Boolean).join(' ').trim();
  if (!q) return null;
  return searchAll(q).find(x => x.kind === 'task') || null;
}
function cmdUser(word) {
  const w = String(word || '').toLowerCase().replace(/ё/g, 'е').replace(/(у|ю|а|я|ой|ей|ого|ему|ым|им)$/i, '');
  if (w.length < 3) return null;
  return liveUsers().find(u => u.name.toLowerCase().replace(/ё/g, 'е').replace(/^пример:\s*/, '').startsWith(w)) || null;
}
function cmdProject(words) {
  const q = words.join(' ').trim();
  return q ? searchAll(q).find(x => x.kind === 'project') || null : null;
}
function paletteCommands(text) {
  const raw = String(text || '').trim();
  const m = raw.match(CMD_WORDS);
  if (!m) return [];
  const verb = m[1].toLowerCase().replace('ё', 'е'), rest = raw.slice(m[0].length).trim(), words = rest.split(/\s+/).filter(Boolean);
  const out = [];
  const tab = (id, label) => out.push({ kind: 'cmd', title: `Открыть: ${label}`, sub: 'раздел', run: () => ACTIONS.get('tab')({ e: {}, id }) });
  if (/^(перенести|перенеси|сдвинуть)$/.test(verb)) {
    const i = words.map(w => w.toLowerCase()).lastIndexOf('на');
    const when = i >= 0 ? words.slice(i + 1).join(' ') : words.at(-1) || '';
    const iso = shortDate(when.replace(/^на\s+/, ''), state.today);
    const hit = cmdTask(i >= 0 ? words.slice(0, i) : words.slice(0, -1));
    const t = hit && state.tasks.get(hit.id);
    if (t && isDate(iso)) out.push({ kind: 'cmd', title: `↻ Перенести срок: ${marksText(t)} · ${projectOf(t)?.name || ''} → ${fmtDate(iso)}`, sub: `сейчас ${fmtDate(t.finish)} · причину спросим`, run: () => commitDates(t.id, { finish: iso }) });
    else out.push({ kind: 'cmd', title: 'Перенести срок: «перенести ОВ склад на пт»', sub: t ? 'не понял дату — 15.12, пт, завтра, +3' : 'не нашёл задачу — раздел и проект', run: () => {} , off: true });
  } else if (/^(назначить|назначь)$/.test(verb)) {
    const u = cmdUser(words[0]), hit = cmdTask(words.slice(1)), t = hit && state.tasks.get(hit.id);
    if (u && t && canEditFields()) out.push({ kind: 'cmd', title: `Назначить ответственным: ${u.name} → ${marksText(t)} · ${projectOf(t)?.name || ''}`, sub: `сейчас ${ownerOf(t)?.name || 'никто'}`, run: () => (A.profileGaps(u, t).length ? reassign(t.id, 'staff', t.ownerId || '', u.id) : write(op.update('tasks', t.id, { ownerId: u.id, coOwnerIds: (t.coOwnerIds || []).filter(x => x !== u.id) }), `${marksText(t)}: ответственный ${u.name}`)) });
    else out.push({ kind: 'cmd', title: 'Назначить: «назначить Белову ВК склад»', sub: !u ? 'не нашёл человека' : !t ? 'не нашёл задачу' : 'вам это не доступно', run: () => {}, off: true });
  } else if (verb === 'гант') {
    const p = cmdProject(words);
    out.push(p ? { kind: 'cmd', title: `Открыть: Гант проекта «${p.title}»`, sub: 'диаграмма Ганта', run: () => ACTIONS.get('project-gantt')({ e: {}, id: p.id }) } : { kind: 'cmd', title: 'Открыть: Диаграмма Ганта', sub: 'раздел', run: () => ACTIONS.get('tab')({ e: {}, id: 'gantt' }) });
  } else if (/^(открыть|открой|проект)$/.test(verb)) {
    const p = cmdProject(words);
    if (p) out.push({ kind: 'cmd', title: `Открыть проект «${p.title}»`, sub: 'страница проекта', run: () => openProjectPage(p.id) });
  } else if (verb === 'календарь') out.push({ kind: 'cmd', title: 'Открыть: Календарь сдач', sub: 'Гант → Календарь', run: () => { state.gantt.mode = 'cal'; ACTIONS.get('tab')({ e: {}, id: 'gantt' }); } });
  else if (verb === 'канбан') tab('kanban', 'Канбан');
  else if (verb === 'задачи' || verb === 'карточки') tab('tasks', 'Задачи'); // the old word still works
  else if (verb === 'сводка') tab('overview', 'Сводка');
  else if (verb === 'мой день') tab('day', 'Мой день');
  else if (verb === 'люди') tab('people', 'Люди');
  else {
    const want = /тёмн|темн/.test(raw) ? 'dark' : /светл/.test(raw) ? 'light' : /тандем/i.test(raw) ? 'tandem' : '';
    for (const [k, l] of THEMES) if (!want || k === want) out.push({ kind: 'cmd', title: `Тема: ${l}`, sub: 'вид окна', run: () => api.setTheme(k) });
  }
  return out.slice(0, 8);
}

/* ---------- 4.82: Ctrl+K finds the places too — sections (those taken off the menu as well), settings, reports, copies ---------- */
// [title, where, extra words, how to open, who may]. The words: what people call it.
const SET_PLACES = [['view', 'Внешний вид', 'тема масштаб шрифт плотность анимации тёмная'], ['tabs', 'Меню', 'пункты меню порядок убрать вернуть'], ['game', 'Поощрения', ''],
  ['ov', 'Панели сводки', ''], ['cols', 'Столбцы таблиц', 'колонки'], ['roles', 'Права ролей', 'доступ роли деньги'], ['checks', 'Самопроверка', 'чек-лист'], ['cab', 'Кабинет заказчика', 'заказчик согласие политика'],
  ['ai', 'ИИ', 'нейросеть'], ['health', 'Подключения и здоровье', 'сервер связь обновления'], ['data', 'Данные и копии', 'резервная копия бэкап импорт корзина журнал'], ['about', 'О программе', 'версия']];
function placeList() {
  const out = [], spec = isSpec(), gip = roleAllows('gip');
  const run = (act, data = {}) => () => ACTIONS.get(act)?.({ e: {}, el: { dataset: data, checked: false }, id: data.id || '', act });
  for (const t of orderedTabs()) {
    if (t.act ? SOLO : !visibleTabs().includes(t)) continue;
    out.push({ title: tabLabel(t), sub: tabHidden(t.id) ? 'раздел · не в меню' : 'раздел', tag: 'раздел', words: t.id === 'gantt' ? 'гант график сроки' : t.id === 'tasks' ? 'задачи список' : '', run: t.act ? run(t.act) : run('tab', { id: t.id }) });
  }
  const setOk = { cols: !spec, roles: !!A.canEditRoles?.(state.me, liveUsers()), checks: !!(A.canManageCatalog?.(state.me) ?? canEditFields()), cab: !!cab?.allowed, ai: !!api.aiInfo && A.isGip(state.me) };
  for (const [id, label, words] of SET_PLACES) if (setOk[id] ?? true) out.push({ title: label, sub: 'Настройки', tag: 'настройка', words, run: () => openSettings(id) });
  const act = (title, sub, words, a, data, ok = true) => { if (ok && !actDenied(a)) out.push({ title, sub, tag: 'действие', words, run: run(a, data) }); };
  act('Отчёты: Excel, Word, MS Project', 'меню «Отчёты»', 'отчёт выгрузить печать акт сверки страница для заказчика', 'file-menu', {}, !spec);
  act('Сводка за неделю', 'меню «Отчёты»', 'отчёт планёрка руководство', 'weekly');
  act('Автокопия в папку…', 'Настройки → Данные и копии', 'резервная копия бэкап флешка', 'autobackup', {}, gip);
  act('Сохранить резервную копию…', 'Настройки → Данные и копии', 'бэкап копия базы', 'backup-save', {}, gip);
  act('Восстановить из копии…', 'Настройки → Данные и копии', 'бэкап откат', 'backup-restore', {}, gip);
  act('Импорт из Excel или CSV…', 'Настройки → Данные и копии', 'таблица загрузить', 'import', {}, gip);
  act('Журнал действий', 'Настройки → Данные и копии', 'история кто изменил ctrl+j', 'open-journal');
  act('Корзина', 'Настройки → Данные и копии', 'удалённое восстановить', 'open-trash');
  act('Окно сервера', 'Сервер Пульта', 'сервер подключиться пароль вход люди приглашение токен обновления', 'server', {}, !!api.serverInfo);
  act('Горячие клавиши и словарь', 'Справка «?»', 'клавиши f1 термины помощь', 'help');
  act('Знакомство с Пультом', 'Справка «?»', 'тур помощь', 'tour');
  act('Техкарта проектирования', 'Справка «?»', 'этапы волны задания пд рд', 'techcard');
  act('Статистика использования', 'Настройки → О программе', 'разработчик', 'usage');
  return out;
}
function placeItems(query) {
  const norm = v => String(v || '').toLowerCase().replace(/ё/g, 'е');
  const words = norm(query).replace(/^>\s*/, '').split(/\s+/).filter(Boolean);
  if (!words.length || words.join('').length < 2) return [];
  // Every word starts a word of the place; the place whose title starts with the query goes before cards and projects.
  const starts = (hay, w) => hay.startsWith(w) || hay.includes(' ' + w) || hay.includes('«' + w);
  return placeList().filter(p => { const hay = norm(`${p.title} ${p.sub} ${p.words}`); return words.every(w => starts(hay, w)); })
    .slice(0, 5).map(p => ({ kind: 'cmd', tag: p.tag, title: p.title, sub: p.sub, run: p.run, top: starts(norm(p.title), words[0]) }));
}
