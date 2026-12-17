/* ---------- 4.70: «Настройки» — the menu in groups, search with counts and highlights, «Подключения и здоровье» ---------- */
// 4.83: 11 sections → 7 pages; a page holds one or several sections (the sections keep their ids: links and search).
const SET_PAGES = [['look', 'Вид и меню', ['view', 'tabs', 'cols', 'tips']], ['notify', 'Уведомления', ['push']], ['team', 'Работа команды', ['ov', 'game', 'checks']], ['people', 'Люди и права', ['roles']],
  ['cust', 'Заказчики', ['cab']], ['conn', 'Подключения', ['health', 'ai', 'mcp']], ['data', 'Данные и копии', ['data']], ['about', 'О программе', ['about']]];
const SET_GROUPS = [['Для вас', ['look', 'notify']], ['Для всей команды', ['team', 'people', 'cust']], ['Система', ['conn', 'data', 'about']]];
const setPageOf = id => SET_PAGES.find(p => p[0] === id || p[2].includes(id))?.[0] || 'look';
const SET_SCOPE = { roles: 'team', checks: 'team', cab: 'team', ai: 'team', mcp: 'team', health: 'sys', data: 'sys', about: 'sys' };
const SET_SCOPE_CHIP = { me: ['только у вас', 'Хранится на этом компьютере — коллеги не заметят'], team: ['у всей команды', 'Меняется сразу у всех, кого касается'], sys: ['система', 'Состояние Пульта и его подключений'] };
// Words people use for a setting, by the beginning of the word → the section and what it is there.
const SET_SYN = [['крупн', 'view', 'масштаб'], ['мелк', 'view', 'масштаб'], ['не вид', 'view', 'масштаб'], ['увелич', 'view', 'масштаб'], ['ноч', 'view', 'тема'], ['глаз', 'view', 'тема'], ['цвет', 'view', 'тема'],
  ['строк', 'view', 'плотность'], ['мешает', 'view', 'положение окна'], ['тормоз', 'view', 'анимации'], ['сбоку', 'tabs', 'где меню'], ['вкладк', 'tabs', 'где меню'],
  ['бэкап', 'data', 'копи'], ['резерв', 'data', 'копи'], ['копи', 'data', 'копи'], ['импорт', 'data', 'импорт'], ['excel', 'data', 'импорт'], ['корзин', 'data', 'корзина'], ['удален', 'data', 'корзина'], ['журнал', 'data', 'журнал'], ['истори', 'data', 'журнал'], ['связ', 'health', 'Сервер Пульта'], ['не работает', 'health', 'Сервер Пульта'], ['обнов', 'health', 'Этот Пульт'], ['верси', 'health', 'Этот Пульт'],
  ['деньг', 'roles', 'права ролей'], ['доступ', 'roles', 'права ролей'], ['чек', 'checks', 'самопроверка'], ['заказчик', 'cab', 'кабинет заказчика'], ['уведомл', 'push', 'уведомления'], ['пуш', 'push', 'уведомления']];
const setNorm = s => String(s).toLowerCase().replace(/ё/g, 'е');
const setWords = () => setNorm(setQuery).trim().split(/\s+/).filter(Boolean);
const setSyn = () => { const q = setNorm(setQuery).trim(); return q ? SET_SYN.filter(([w]) => q.includes(w)) : []; };
// The rows a hit is counted by (and highlighted).
const SET_ROW = '.vm-sec, .cols-row, .cab-row, label.chk, tr, .about-row, .hl-card, .ai-st, .ai-node, p.hint';
function setTextNodes(root) {
  const out = [], w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => (n.parentElement.closest('select, option, textarea, script, style') || !n.nodeValue.trim() ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
  for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n);
  return out;
}
// Hits of the query in a section: every word somewhere in it, counted by the rows that hold a word.
function setHits(sec) {
  const ws = setWords();
  if (!ws.length) return 0;
  const all = setNorm(sec.dataset.secLabel + ' ' + sec.textContent);
  const syn = setSyn().some(s => s[1] === sec.dataset.secId);
  const terms = ws.every(w => all.includes(w)) ? ws : syn ? setSynTerms(sec) : [];
  if (!terms.length) return 0;
  const rows = new Set();
  for (const n of setTextNodes(sec)) if (terms.some(w => setNorm(n.nodeValue).includes(w))) { const r = n.parentElement.closest(SET_ROW); if (r && sec.contains(r)) rows.add(r); }
  return Math.max(1, rows.size);
}
// What a word people use means in this section («крупнее» → «масштаб»): marked instead of the word itself.
const setSynTerms = sec => setSyn().filter(s => s[1] === sec.dataset.secId).map(s => setNorm(s[2]));
function setHighlight(sec) {
  const all = setNorm(sec.dataset.secLabel + ' ' + sec.textContent), direct = setWords().every(w => all.includes(w));
  const ws = (direct ? setWords() : setSynTerms(sec)).filter(w => w.length > 1);
  if (!ws.length) return;
  const re = new RegExp(`(${ws.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/е/g, '[её]')).join('|')})`, 'gi');
  for (const n of setTextNodes(sec)) {
    const parts = n.nodeValue.split(re);
    if (parts.length < 2) continue;
    const f = document.createDocumentFragment();
    parts.forEach((x, i) => { if (!x) return; if (i % 2) { const m = document.createElement('mark'); m.className = 'set-mark'; m.textContent = x; f.append(m); } else f.append(x); });
    const row = n.parentElement.closest(SET_ROW);
    if (row && sec.contains(row) && !row.closest('h3')) row.classList.add('set-hit');
    n.replaceWith(f);
  }
}
// The menu in groups (pages); while searching — the number of hits, the pages without them dimmed (still open on a click).
function setNavHtml(pages, cur, hits) {
  const q = setWords().length > 0, lamp = healthWorst();
  return SET_GROUPS.map(([g, list]) => { const v = list.filter(id => pages.includes(id)); return v.length ? `<div class="set-g">${g}</div>${v.map(id => { const label = SET_PAGES.find(p => p[0] === id)[1];
    return `<button class="set-cat${id === cur ? ' on' : ''}${q && !hits[id] ? ' off' : ''}" type="button" data-act="set-cat" data-v="${id}" aria-current="${id === cur}">${esc(label)}${q && hits[id] ? `<span class="set-n">${hits[id]}</span>` : id === 'conn' && ['bad', 'warn'].includes(lamp) ? `<span class="lt-lamp tone-${lamp}" title="${lamp === 'bad' ? 'нужно действие' : 'проверьте'}"></span>` : ''}</button>`; }).join('')}` : ''; }).join('');
}
// The head of the open page: «← Все разделы», the scope of each section, what the search found here and elsewhere.
function setPageHead(shown, pages, hits, cur) {
  for (const sec of shown) {
    const sc = SET_SCOPE[sec.dataset.secId] || 'me', [cl, ct] = SET_SCOPE_CHIP[sc];
    sec.querySelector('h3')?.insertAdjacentHTML('beforeend', ` <span class="set-scope sc-${sc}" title="${ct}">${cl}</span>`);
  }
  const first = shown[0];
  if (!first) return;
  first.insertAdjacentHTML('afterbegin', '<button class="set-back" type="button" data-act="set-back">← Все разделы</button>');
  if (!setWords().length) return;
  const others = pages.filter(id => id !== cur && hits[id]), syn = setSyn().find(s => setPageOf(s[1]) === cur) || setSyn()[0];
  const label = id => SET_PAGES.find(p => p[0] === id)[1];
  const html = hits[cur] || others.length
    ? `<div class="set-found">${hits[cur] ? `<b>Здесь: ${hits[cur]}</b>` : '<b>Здесь не нашлось</b>'}${syn ? `<span class="hint">«${esc(setQuery.trim())}» — это ${esc(setNorm(syn[2]))}</span>` : ''}${others.length ? `<span class="hint">ещё в разделах:</span>${others.map(id => `<button class="btn sm" type="button" data-act="set-cat" data-v="${id}">${esc(label(id))} · ${hits[id]}</button>`).join('')}` : ''}</div>`
    : '<div class="set-found"><b>Ничего не нашлось</b><span class="hint">Попробуйте иначе: «крупнее», «ночью», «копии», «права».</span></div>';
  first.querySelector('h3')?.insertAdjacentHTML('afterend', html);
}

/* ---------- «Подключения и здоровье»: the server, this Пульт, copies of the base, the cabinet, the neural networks ---------- */
let healthAsync = null, healthBusy = false, healthAt = 0;
const HL_TONE = { ok: 'работает', warn: 'проверьте', bad: 'нужно действие', idle: 'не используется' };
const HL_ORDER = ['bad', 'warn', 'ok', 'idle'];
async function healthFetch() {
  if (healthBusy) return;
  healthBusy = true;
  if (document.querySelector('.settings-modal')) renderSettings();
  const [bak, ai, mcp] = await Promise.all([
    A.canUseDataTools(state.me) && api.autoBackupGet ? api.autoBackupGet().catch(() => null) : null,
    api.aiInfo && A.isGip(state.me) && state.remote ? api.aiInfo().catch(e => ({ ok: false, message: e.message })) : null,
    api.mcpCall && state.remote ? api.mcpCall('mcpTokens').catch(e => ({ ok: false, message: e.message })) : null,
  ]);
  healthAsync = { bak, ai, mcp };
  healthBusy = false; healthAt = Date.now();
  if (document.querySelector('.settings-modal')) renderSettings();
}
function healthCards() {
  const r = state.remote, out = [], app = setAbout.version || r?.app || '';
  if (r) {
    const old = r.outdated ? (r.outdated.who === 'server' ? 'Сервер устарел — обновите Сервер Пульта' : 'Пульт устарел — обновите Пульт') : '';
    const st = r.authLost || old || !r.online ? 'bad' : r.pending ? 'warn' : 'ok';
    out.push({ id: 'srv', name: 'Сервер Пульта', st, note: r.authLost ? 'Сеанс закончился — войдите заново.' : old || (!r.online ? `Нет связи${r.pending ? ` · ждут отправки ${r.pending}` : ''}` : r.pending ? `Ждут отправки: ${r.pending}` : ''),
      kv: [['Адрес', r.url], ['Сервер', r.server ? `${r.server.name ? r.server.name + ' · ' : ''}версия ${r.server.version || '—'}` : ''], ['Сохранено', r.savedAt ? savedAgo(r.savedAt) : '']], btn: ['Окно сервера…', 'server'], btn2: ['Проверить связь', 'health-check'] });
  } else out.push({ id: 'local', name: 'Данные', st: 'ok', kv: [['Где', 'на этом компьютере'], ['Общий доступ', 'нет — подключите Сервер Пульта']], btn: ['Сервер Пульта…', 'server'] });
  const next = [r?.server?.pult, r?.server?.pultNext].find(x => x && app && newerVersion(x.version, app));
  out.push({ id: 'app', name: 'Этот Пульт', st: next ? 'warn' : 'ok', note: next ? `Есть версия ${next.version} — Пульт скачает её и предложит перезапуск.` : '', kv: [['Версия', app ? `${app}${setAbout.platform ? ` (${setAbout.platform})` : ''}` : setAbout.web ? 'веб-версия' : ''], ['Пользователь', state.me ? `${state.me.name} — ${A.roleLabel(state.me) || ''}` : '']] });
  const h = healthAsync;
  if (h?.bak) {
    const b = h.bak, days = b.last ? Math.floor((Date.now() - Date.parse(b.last)) / 864e5) : null;
    const st = b.error ? 'bad' : !b.dir ? 'warn' : days === null || days > 2 ? 'warn' : 'ok';
    out.push({ id: 'bak', name: 'Копии базы', st, note: b.error ? `Последняя попытка не удалась: ${b.error}` : !b.dir ? 'Автокопия выключена — копий никто не делает.' : days > 2 ? `Последней копии ${days} дн.` : '',
      kv: [['Автокопия', b.dir ? `раз в день, хранятся 14 последних` : 'выключена'], ['Папка', b.dir], ['Последняя', b.last ? `${cabTime(b.last)}` : b.dir ? 'ещё не было' : '']], btn: b.dir ? ['Сделать копию сейчас', 'backup-save'] : ['Включить автокопию…', 'autobackup'] });
  }
  if (cab?.allowed) {
    const st = cab.local ? 'ok' : cab.configured ? (cab.lastError ? 'bad' : 'ok') : 'idle';
    out.push({ id: 'cab', name: 'Кабинет заказчика', st, note: cab.lastError && cab.configured ? cab.lastError : '', sec: 'cab',
      kv: [['Где работает', cab.local ? 'на этом компьютере' : cab.configured ? 'на отдельном сервере' : 'не запущен'], ['Адрес', cab.local ? cab.publicUrl : cab.configured ? cab.url : ''], ['Связь', cab.lastSync && cab.configured ? cabTime(cab.lastSync) : '']] });
  }
  if (h?.ai) {
    const a = h.ai, st = !a.ok ? 'warn' : a.online ? 'ok' : a.hasKey ? 'warn' : 'idle';
    out.push({ id: 'ai', name: 'Нейросеть команды', st, note: !a.ok ? a.message || 'Сервер не ответил.' : '', sec: 'ai',
      kv: [['Состояние', a.ok ? (a.online ? 'на связи' : a.hasKey ? `не на связи · ИИ-узел ${aiAgo(a.lastSeen)}` : 'не включена') : ''], ['Модель', a.online ? [a.model, a.node].filter(Boolean).join(' · ') : '']] });
  }
  if (h?.mcp) {
    const m = h.mcp, n = Array.isArray(m.tokens) ? m.tokens.length : 0, st = !m.ok ? 'warn' : m.on && n ? 'ok' : 'idle';
    out.push({ id: 'mcp', name: 'Нейросеть по MCP', st, note: !m.ok ? m.message || 'Сервер не ответил.' : '', sec: 'mcp', kv: [['MCP на сервере', m.ok ? (m.on ? 'включён' : 'выключен') : ''], ['Ключей подключения', m.ok ? String(n) : '']] });
  }
  return out.sort((a, b) => HL_ORDER.indexOf(a.st) - HL_ORDER.indexOf(b.st));
}
const healthWorst = () => { const l = healthCards().map(c => c.st); return HL_ORDER.find(k => l.includes(k)) || 'ok'; };
function healthSectionHtml() {
  const list = healthCards(), cnt = k => list.filter(c => c.st === k).length;
  return `<section class="set-sec" data-sec-id="health" data-sec-label="Подключения и здоровье"><h3>Подключения и здоровье</h3>
    <p class="hint">Всё, от чего зависит работа Пульта. Щелчок по кнопке на задаче — сразу к делу.</p>
    <div class="hl-sum">${HL_ORDER.filter(cnt).map(k => `<span><span class="lt-lamp tone-${k === 'idle' ? 'idle' : k}"></span>${HL_TONE[k]}: <b>${cnt(k)}</b></span>`).join('')}<span class="spacer"></span>
      <span class="hint">${healthBusy ? 'проверяем…' : healthAt ? `проверено ${savedAgo(healthAt)}` : ''}</span><button class="btn sm" type="button" data-act="health-check"${healthBusy ? ' disabled' : ''}>Проверить всё</button></div>
    <div class="hl-grid">${list.map(c => `<div class="hl-card hl-${c.st}" data-hl="${c.id}"><div class="hl-top"><span class="lt-lamp tone-${c.st}"></span><b>${esc(c.name)}</b><span class="spacer"></span><span class="chip tone-${c.st === 'idle' ? 'idle' : c.st}">${HL_TONE[c.st]}</span></div>
      ${c.note ? `<p class="hl-note ${c.st === 'bad' ? 'neg' : 'warnv'}">${esc(c.note)}</p>` : ''}
      <div class="hl-kv">${c.kv.filter(x => x[1]).map(([k, v]) => `<span class="hint">${esc(k)}</span><span>${esc(v)}</span>`).join('')}</div>
      ${c.btn || c.sec ? `<div class="hl-acts">${c.btn ? `<button class="btn sm" type="button" data-act="${c.btn[1]}">${esc(c.btn[0])}</button>` : ''}${c.btn2 ? `<button class="btn ghostbtn sm" type="button" data-act="${c.btn2[1]}">${esc(c.btn2[0])}</button>` : ''}${c.sec ? `<button class="btn ghostbtn sm" type="button" data-act="set-cat" data-v="${c.sec}">Настройки →</button>` : ''}</div>` : ''}</div>`).join('')}</div></section>`;
}

/* ---------- 4.82: «Данные и копии» — what was in «Отчёты и данные» besides the reports ---------- */
function dataSectionHtml() {
  const row = (act, title, note, extra = '') => `<div class="cab-row"><button class="btn sm" type="button" data-act="${act}"${extra}>${title}</button><span class="hint">${note}</span></div>`;
  const gip = roleAllows('gip'), bak = healthAsync?.bak, n = trashCount();
  const auto = bak?.web ? 'на сервере копии делает Сервер Пульта' : bak?.dir ? `включена: раз в день в «${esc(bak.dir)}»${bak.last ? `, последняя ${esc(cabTime(bak.last))}` : ''}` : 'выключена — копий никто не делает';
  return `<section class="set-sec" data-sec-id="data" data-sec-label="Данные и копии"><h3>Данные и копии</h3>
    ${gip ? `<div class="vm-sec"><span class="vm-h">Копии базы</span>${bak?.web ? '' : row('autobackup', 'Автокопия в папку…', auto)}${row('backup-save', 'Сохранить копию…', 'вся база одним файлом — на флешку или для переноса на другой ПК')}${row('backup-restore', 'Восстановить из копии…', 'текущие данные перед заменой сохраняются в папку backups')}</div>
      <div class="vm-sec"><span class="vm-h">Перенос</span>${row('import', 'Импорт из Excel или CSV…', 'проекты и задачи из своей таблицы', ' data-close-set')}</div>` : ''}
    <div class="vm-sec"><span class="vm-h">История</span>${row('open-journal', 'Журнал действий', 'что создано, перенесено, оплачено — по дням (Ctrl+J)', ' data-close-set')}${row('open-trash', n ? `Корзина (${n})` : 'Корзина', 'удалённое хранится 30 дней', ' data-close-set')}${api.openDataFolder && !setAbout.web ? row('open-data-folder', 'Папка с данными', 'файл базы и ежедневные копии') : ''}</div>
    ${gip ? `<details class="set-more"><summary>Дополнительно</summary>${row('delete-all-projects', 'Удалить все проекты…', 'проекты и их задачи — в корзину, 30 дней можно восстановить', ' data-close-set')}</details>` : ''}</section>`;
}

onAct({
  'health-check': async () => { if (state.remote) await refresh(); healthFetch(); },
  'set-back': () => { setPage = false; renderSettings(); },
});
let setPage = false; // narrow window: the list of sections, or the open page
