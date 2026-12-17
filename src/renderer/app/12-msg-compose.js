/* ---------- 4.91: the message field — «вариант 2» of the 17.12 mock-ups, with a task attached as in «вариант 3» ----------
   One rounded field with @, ✓ (a task) and 📎 inside; next to it one big round button: an empty field records a
   voice message, text, a task or a file — sends. ✓ (or «#» typed in the text) opens the list of tasks: this project,
   mine, all, with a search, ↑ ↓ Enter Esc. Attached tasks stand above the field and leave with the message as
   «[[task:<id>]]» (the reader sees a card with the status and term; a task dropped from the Kanban comes here too).
   The keys are in the field's tooltip instead of a two-line placeholder. */
msg.cards = {}; // key → [task id] attached to the next message
msg.pick = null; // the open list of tasks: { key, tab, q, cur, hash: { at } | null }
const cxCanTasks = key => !!key && !key.startsWith('c:'); // the customer does not see the team's tasks
const cxCards = key => (msg.cards[key] || []).filter(id => state.tasks.has(id));
const cxHas = key => !!(String(msg.drafts[key] || '').trim() || cxCards(key).length || (msgAtt[key] || []).length);
const cxKeys = key => `Enter — отправить, Shift+Enter — новая строка${key.startsWith('c:') ? '' : ', @ — упомянуть'}${cxCanTasks(key) ? ', # — задача' : ''}${msgfCan(key) ? ', Ctrl+V — файл' : ''}`;
const CX_MK = t => { const code = sectionsOf(t)[0] || '', k = A.markKind(code), place = placeIndex().get(t.id); const txt = place?.short || code || '—'; return `<span class="cx-mk${k ? ' k-' + k : ''}">${esc(txt.length > 7 ? txt.slice(0, 7) : txt)}</span>`; };
const cxState = t => { const tm = timing(t); return tm.overdue ? ['bad', `сорван ${tm.late} дн.`] : t.status === 'review' ? ['review', 'на проверке'] : t.status === 'done' ? ['ok', 'принята'] : isDate(t.finish) ? [tm.cls === 'warn' ? 'warn' : 'work', `до ${fmtDate(t.finish).slice(0, 5)}`] : ['idle', STATUSES[t.status]?.label || '']; };
// A task as a row: in the message, above the field and in the list.
function cxTaskRow(t, { act = 'open-task', extra = '', cls = '' } = {}) {
  const [tone, st] = cxState(t), who = executorOf(t)?.name || ownerOf(t)?.name || 'нет исполнителя';
  return `<button class="msg-card cx-tk ${cls}" type="button" data-act="${act}" data-id="${esc(t.id)}" title="${esc(marksText(t))} · ${esc(projectOf(t)?.name || '')}">${CX_MK(t)}<span class="cx-mn"><b>${esc(t.title || marksText(t) || 'Задача')}</b><small>${esc(projectOf(t)?.name || '')} · ${esc(who)}</small></span><span class="chip tone-${tone}">${esc(st)}</span>${extra}</button>`;
}

function composeHtml(key, { placeholder = 'Сообщение', send = 'Отправить' } = {}) {
  const voice = voiceCan(key), tasks = cxCanTasks(key), chat = !key.startsWith('t:') && !key.startsWith('c:');
  const cards = cxCards(key), open = msg.pick?.key === key;
  return `<div class="mc-compose cx${cxHas(key) ? ' has' : ''}${voice ? ' voice' : ''}${open ? ' open' : ''}"><div class="mc-ac" id="mc-ac" hidden></div>
    ${tasks ? `<div class="cx-pick" id="cx-pick"${open ? '' : ' hidden'}>${open ? cxPickHtml() : ''}</div>` : ''}
    <div class="cx-att" id="cx-att"${cards.length ? '' : ' hidden'}>${cxAttHtml(key)}</div>
    <div class="cx-row"><div class="cx-field"><textarea id="msg-text" rows="1" maxlength="2000" placeholder="${esc(placeholder)}" title="${esc(cxKeys(key))}" aria-label="${esc(placeholder)}">${esc(msg.drafts[key] || '')}</textarea>
      ${chat ? `<button class="cx-ib" type="button" data-act="cx-at" title="Упомянуть коллегу (@)" aria-label="Упомянуть">${icon('at')}</button>` : ''}
      ${tasks ? `<button class="cx-ib${open ? ' on' : ''}" type="button" data-act="cx-task" title="Прикрепить задачу (#)" aria-label="Прикрепить задачу" aria-expanded="${open}">${icon('taskchk')}</button>` : ''}
      ${msgfClip(key).replace('btn ghostbtn sm mc-clip', 'cx-ib mc-clip')}</div>
      <span class="cx-go">${voice ? `<button class="cx-big cx-mic" type="button" data-act="vr-start" title="Голосовое сообщение (до 5 минут)" aria-label="Записать голосовое">${icon('mic')}</button>` : ''}<button class="cx-big cx-send" type="button" data-act="mc-send" title="${esc(send)} (Enter)" aria-label="${esc(send)}">${icon('send')}</button></span></div></div>`;
}
const cxAttHtml = key => cxCards(key).map(id => cxTaskRow(state.tasks.get(id), { act: 'open-task', extra: `<span class="cx-x" role="button" tabindex="0" data-act="cx-unattach" data-id="${esc(id)}" title="Открепить" aria-label="Открепить">✕</span>` })).join('');
// The field changes without a re-render while typing: «has» decides between 🎤 and ➤, the height follows the text.
function cxSync() {
  const ta = document.getElementById('msg-text'), box = ta?.closest('.mc-compose.cx');
  if (!box) return;
  box.classList.toggle('has', !!ta.value.trim() || cxCards(msg.chatId).length > 0 || (msgAtt[msg.chatId] || []).length > 0); // the value: the draft is taken after this listener
  ta.style.height = 'auto';
  ta.style.height = Math.min(140, ta.scrollHeight) + 'px';
}

/* ---- the list of tasks ---- */
function cxPickList() {
  const p = msg.pick, me = state.me?.id;
  const th = msgThread(p.key), pid = th?.type === 'task' ? th.t.projectId : th?.c?.projectId || '';
  const all = tasksArr().filter(t => t.kind !== 'assign' && (p.key !== 't:' + t.id));
  const tabs = [...(pid ? [['proj', 'Этот проект']] : []), ['mine', 'Мои'], ['all', 'Все']];
  if (!tabs.some(x => x[0] === p.tab)) p.tab = tabs[0][0];
  let list = p.tab === 'proj' ? all.filter(t => t.projectId === pid) : p.tab === 'mine' ? all.filter(t => hasOwner(t, me) || t.ownerId === me || executorOf(t)?.u?.id === me) : all;
  const q = p.q.trim().toLowerCase().replace(/ё/g, 'е');
  if (q) list = list.filter(t => `${marksText(t)} ${t.title || ''} ${projectOf(t)?.name || ''} ${executorOf(t)?.name || ownerOf(t)?.name || ''}`.toLowerCase().replace(/ё/g, 'е').includes(q));
  // Open ones first by the term, the accepted ones after.
  list = [...list].sort((a, b) => (a.status === 'done') - (b.status === 'done') || sortByDeadline(a, b));
  return { tabs, list: list.slice(0, 40), more: Math.max(0, list.length - 40) };
}
function cxPickHtml() {
  const p = msg.pick, { tabs, list, more } = cxPickList(), att = new Set(cxCards(p.key));
  p.cur = Math.max(0, Math.min(p.cur, list.length - 1));
  return `${p.hash ? '' : `<div class="cx-q">${icon('find')}<input id="cx-q" type="search" placeholder="Раздел, задача, исполнитель" value="${esc(p.q)}" autocomplete="off" aria-label="Найти задачу"></div>`}
    <div class="cx-tabs">${tabs.map(([k, l]) => `<button type="button" class="${p.tab === k ? 'on' : ''}" data-act="cx-tab" data-v="${k}">${l}</button>`).join('')}${p.hash && p.q ? `<span class="hint">«${esc(p.q)}»</span>` : ''}</div>
    <div class="cx-list" role="listbox">${list.map((t, i) => cxTaskRow(t, { act: 'cx-pick', cls: `${i === p.cur ? 'cur' : ''}${att.has(t.id) ? ' sel' : ''}` })).join('') || '<p class="hint cx-none">Ничего не нашлось</p>'}${more ? `<p class="hint cx-none">и ещё ${more} — уточните поиск</p>` : ''}</div>
    <div class="cx-foot hint"><kbd>↑↓</kbd> выбрать · <kbd>Enter</kbd> прикрепить · <kbd>Esc</kbd> закрыть</div>`;
}
function cxDrawPick() {
  const box = document.getElementById('cx-pick');
  if (!box || !msg.pick) return;
  const q = document.activeElement?.id === 'cx-q' ? document.activeElement.selectionStart : null;
  box.innerHTML = cxPickHtml();
  box.hidden = false;
  box.closest('.mc-compose')?.classList.add('open');
  document.querySelector('.mc-compose.cx [data-act="cx-task"]')?.classList.add('on');
  box.querySelector('.cx-tk.cur')?.scrollIntoView({ block: 'nearest' });
  if (q !== null) { const i = document.getElementById('cx-q'); if (i) { i.focus(); i.setSelectionRange(q, q); } }
}
function cxOpen(hash = null, q = '') {
  msg.pick = { key: msg.chatId, tab: msg.pick?.tab || '', q, cur: 0, hash };
  cxDrawPick();
  if (!hash) document.getElementById('cx-q')?.focus();
}
function cxClose(focusText = true) {
  msg.pick = null;
  const box = document.getElementById('cx-pick');
  if (box) { box.hidden = true; box.innerHTML = ''; }
  document.querySelector('.mc-compose.cx')?.classList.remove('open');
  document.querySelector('.mc-compose.cx [data-act="cx-task"]')?.classList.remove('on');
  if (focusText) document.getElementById('msg-text')?.focus();
}
function cxAttach(id, { quiet = false } = {}) {
  const key = msg.chatId, t = state.tasks.get(id);
  if (!t || !cxCanTasks(key)) return;
  const list = msg.cards[key] || (msg.cards[key] = []);
  if (!list.includes(id)) list.push(id);
  const ta = document.getElementById('msg-text');
  // «#рам» typed in the text gives way to the task.
  if (msg.pick?.hash && ta) { ta.value = ta.value.slice(0, msg.pick.hash.at) + ta.value.slice(ta.selectionStart); msg.drafts[key] = ta.value; }
  cxClose(false);
  const att = document.getElementById('cx-att');
  if (att) { att.innerHTML = cxAttHtml(key); att.hidden = false; }
  cxSync();
  ta?.focus();
  if (!quiet) toast(`Задача «${marksText(t)}» прикреплена — уйдёт с сообщением`);
}
// What leaves: the text, then the attached tasks as tokens on their own line.
const cxWithCards = (text, ids) => [text, ids.map(id => `[[task:${id}]]`).join(' ')].filter(Boolean).join('\n').slice(0, 2000);

/* ---- events ---- */
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'cx-q' && msg.pick) { msg.pick.q = t.value; msg.pick.cur = 0; cxDrawPick(); return; }
  if (t.id !== 'msg-text') return;
  cxSync();
  if (!cxCanTasks(msg.chatId)) return;
  const before = t.value.slice(0, t.selectionStart), m = /(^|\s)#([\p{L}\d.-]*)$/u.exec(before);
  if (m) { const at = before.length - m[2].length - 1; if (msg.pick?.hash) { msg.pick.q = m[2]; msg.pick.cur = 0; msg.pick.hash.at = at; cxDrawPick(); } else cxOpen({ at }, m[2]); }
  else if (msg.pick?.hash) cxClose(false);
});
// Before the messenger's own keys (Enter sends): the list takes ↑ ↓ Enter Tab Esc while it is open.
document.addEventListener('keydown', e => {
  if (!msg.pick || !['msg-text', 'cx-q'].includes(e.target.id)) return;
  if (e.target.id === 'msg-text' && !msg.pick.hash) return;
  if (!['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(e.key) || e.isComposing) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const { list } = cxPickList();
  if (e.key === 'Escape') return cxClose();
  if (e.key === 'Enter' || e.key === 'Tab') { if (list[msg.pick.cur]) cxAttach(list[msg.pick.cur].id); return; }
  msg.pick.cur = Math.max(0, Math.min(list.length - 1, msg.pick.cur + (e.key === 'ArrowDown' ? 1 : -1)));
  cxDrawPick();
}, true);
document.addEventListener('mousedown', e => { if (msg.pick && !e.target.closest?.('#cx-pick, [data-act="cx-task"]')) cxClose(false); });
onAct({
  'cx-task': () => { if (msg.pick) cxClose(); else cxOpen(); },
  'cx-tab': ({ el }) => { if (!msg.pick) return; msg.pick.tab = el.dataset.v; msg.pick.cur = 0; cxDrawPick(); if (!msg.pick.hash) document.getElementById('cx-q')?.focus(); else document.getElementById('msg-text')?.focus(); },
  'cx-pick': ({ id }) => cxAttach(id),
  'cx-unattach': ({ e, id }) => { e?.stopPropagation?.(); const key = msg.chatId; msg.cards[key] = (msg.cards[key] || []).filter(x => x !== id); const att = document.getElementById('cx-att'); if (att) { att.innerHTML = cxAttHtml(key); att.hidden = !cxCards(key).length; } cxSync(); document.getElementById('msg-text')?.focus(); },
  'cx-at': () => {
    const ta = document.getElementById('msg-text');
    if (!ta) return;
    const at = ta.selectionStart ?? ta.value.length, before = ta.value.slice(0, at);
    ta.value = `${before}${before && !/\s$/.test(before) ? ' ' : ''}@${ta.value.slice(at)}`;
    const pos = at + (before && !/\s$/.test(before) ? 2 : 1);
    ta.focus(); ta.setSelectionRange(pos, pos);
    msg.drafts[msg.chatId] = ta.value; cxSync(); msgAutocomplete(ta);
  },
});
