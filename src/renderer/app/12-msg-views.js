/* ---------- 4.64: the big messages window — sections on a rail, «Сведения» beside the conversation, a reply with a
   quote, «Входящие» (what waits for me, answered in place) and one search across every conversation ---------- */

/* ---------- a reply quotes the message: «> Петров А.С.: …» as the first line of the text ----------
   Older versions and the server see plain text; here the first lines starting with «> » are drawn as a quote. */
function quoteSplit(text) {
  const lines = String(text || '').split('\n');
  let k = 0;
  while (k < lines.length && /^>\s?/.test(lines[k])) k++;
  const rest = lines.slice(k).join('\n');
  if (!k || !rest.trim()) return { quote: '', rest: String(text || '') };
  return { quote: lines.slice(0, k).map(l => l.replace(/^>\s?/, '')).join('\n'), rest };
}
const quoteHtml = q => `<div class="mc-quote">${esc(q)}</div>`;
const replyBtn = m => `<button class="edit-msg reply-msg" type="button" data-act="mc-reply" data-id="${esc(m.id || '')}" title="Ответить с цитатой">↩</button>`;
// What the quote says: the answer part of the message, one line, no mentions (a quote must not call people again).
const quoteText = t => String(quoteSplit(t).rest).replace(CARD_TOKEN, '[задача]').replace(/@/g, '').replace(/\s+/g, ' ').trim();
const msgReplyBar = key => (msg.reply?.key === key ? `<div class="mc-replybar"><span>↩ Ответ <b>${esc(msg.reply.who)}</b>: ${esc(msg.reply.text)}</span><button class="btn ghostbtn sm" type="button" data-act="mc-reply-cancel" title="Не цитировать" aria-label="Не цитировать">✕</button></div>` : '');
function withReply(key, text) {
  if (msg.reply?.key !== key) return text;
  const r = msg.reply; msg.reply = null;
  return `> ${r.who}: ${r.text}\n${text}`.slice(0, 2000);
}

/* ---------- the rail ---------- */
const MSG_RAIL = [['inbox', 'Входящие', 'mail'], ['all', 'Все', 'chat'], ['proj', 'Проекты', 'projects'], ['task', 'Задачи', 'tasks'], ['other', 'Личные', 'people'], ['cust', 'Заказчики', 'orgs'], ['at', 'Мне', '']];
function msgRailHtml() {
  const all = msgThreads(), cur = msg.view || msg.filter;
  const n = k => (k === 'inbox' ? inboxItems().length : msgCount(all, k));
  const item = ([k, l, ic]) => { const c = n(k); return `<button class="mr-it${cur === k ? ' on' : ''}" type="button" data-act="msg-rail" data-v="${k}" aria-pressed="${cur === k}" title="${l}">${ic ? icon(ic) : '<b class="mr-at">@</b>'}<span>${l}</span>${c ? `<i class="mc-n${k === 'at' ? ' at' : ''}">${c > 99 ? '99+' : c}</i>` : ''}</button>`; };
  return `<nav class="mp-rail" aria-label="Разделы сообщений">${MSG_RAIL.filter(([k]) => k !== 'cust' || all.some(t => t.sec === 'cust')).map(item).join('')}<span class="spacer"></span>${item(['search', 'Поиск', 'find'])}</nav>`;
}
// The big window (and the messenger's own window): rail · list · conversation · «Сведения».
const msgSideOn = () => loadLocal('msgSide', true) !== false;
// rail + list + at least 380 px of conversation + «Сведения»
const msgSideFits = () => (SOLO?.kind === 'msgs' || msg.max ? innerWidth : msgBox().w) >= 72 + msgListW() + 380 + 272;
function msgFullHtml(left, right, th) {
  const rail = msgRailHtml();
  if (msg.view === 'inbox' || msg.view === 'search') return `<div class="mp-shell">${rail}<div class="mp-view">${msg.view === 'inbox' ? msgInboxHtml() : msgSearchHtml()}</div></div>`;
  const side = msgSideHtml(th);
  return `<div class="mp-shell">${rail}<div class="mp-full" style="grid-template-columns:${msgListW()}px minmax(0, 1fr)"><div class="mp-left">${left}</div><i class="mp-split" style="left:${msgListW() - 3}px" title="Потяните, чтобы поменять ширину списка" aria-hidden="true"></i><div class="mp-right${side ? ' with-side' : ''}">${right}${side}</div></div></div>`;
}

/* ---------- «Сведения»: who is in the chat, its files, the cards spoken of; for a card's discussion — the card ---------- */
function msgSideHtml(th) {
  if (!th || !msgSideOn() || !['chat', 'task'].includes(th.type)) return '';
  if (!msgSideFits()) return ''; // too narrow: the conversation keeps its room
  return `<aside class="mc-side" aria-label="Сведения">${th.type === 'chat' ? chatSideHtml(th.c) : taskSideHtml(th.t)}</aside>`;
}
function chatSideHtml(c) {
  const people = chatPeople(c).sort(byName), files = chatFilesAll(c).slice(-5).reverse(), nFiles = msgfCount(c);
  const cards = [...new Set((c.messages || []).flatMap(m => [...String(m.text || '').matchAll(CARD_TOKEN)].map(x => x[1])))].map(id => state.tasks.get(id)).filter(Boolean).slice(-8).reverse();
  const role = u => [A.roleLabel(u), A.directionLabels(u).join(', ')].filter(Boolean).join(' · ');
  const proj = (c.kind === 'project' || c.kind === 'topic') && state.projects.get(c.projectId);
  const topics = proj ? projTopics(proj.id).filter(x => x.id !== c.id) : [];
  return `<section class="ms-sec"><h4>Участники · ${people.length}</h4><ul class="ms-people">${people.slice(0, 12).map(u => `<li><b>${esc(u.name)}</b>${role(u) ? `<span class="hint">${esc(role(u))}</span>` : ''}</li>`).join('')}${people.length > 12 ? `<li class="hint">и ещё ${people.length - 12}</li>` : ''}</ul>
      ${c.kind === 'project' ? '<p class="hint">Участники проекта меняются на его странице.</p>' : `<div class="ms-manage">${chatManageHtml(c)}</div>`}</section>
    <section class="ms-sec"><h4>Файлы и ссылки · ${nFiles}</h4>${files.length ? files.map(f => `<button class="ms-file" type="button" data-act="mc-file" data-chat="${esc(c.id)}" data-fid="${esc(f.id)}" title="${esc(`${f.name} · ${f.by || ''}`)}">${extBadge(f.name, 'mf-ext sm')}<span>${esc(f.name)}</span></button>`).join('') : '<p class="hint">Файлов в чате нет.</p>'}
      ${nFiles ? `<button class="linkbtn" type="button" data-act="mf-panel">${msg.files === c.id ? 'Скрыть список' : 'Все файлы и ссылки'} →</button>` : ''}</section>
    <section class="ms-sec"><h4>Задачи в разговоре</h4>${cards.length ? `<div class="ms-cards">${cards.map(t => `<button class="msg-card" type="button" data-act="open-task" data-id="${esc(t.id)}" title="${esc(STATUSES[t.status]?.label || '')}">${icon('tasks')}<span>${esc(marksText(t))}</span></button>`).join('')}</div>` : '<p class="hint">Перетащите задачу в переписку — она появится здесь.</p>'}</section>
    ${proj ? `<section class="ms-sec"><h4>Проект</h4><button class="linkbtn" type="button" data-act="project-page" data-id="${esc(proj.id)}">${esc(proj.name)} →</button>
      ${c.kind === 'topic' ? `<button class="ms-row" type="button" data-act="msg-chat" data-id="${esc(projectChatId(proj.id))}">Общий чат проекта</button>` : ''}${topics.map(x => `<button class="ms-row" type="button" data-act="msg-chat" data-id="${esc(x.id)}"># ${esc(chatTitle(x))}${msgUnread(x).length ? ` <i class="mc-n">${msgUnread(x).length}</i>` : ''}</button>`).join('')}</section>` : ''}`;
}
// 4.64 (6): a card's discussion has the card beside it — status, dates, readiness, people, assignments, files.
function taskSideHtml(t) {
  const st = STATUSES[t.status] || STATUSES.not_started, rd = L.readiness(t), tm = timing(t), a = assignsOf(t);
  const files = Array.isArray(t.files) ? t.files : [];
  const row = (k, v) => (v ? `<span class="hint">${k}</span><span>${v}</span>` : '');
  return `<section class="ms-sec"><div><span class="chip tone-${st.tone}">${esc(st.label)}</span>${tm.overdue ? ' <span class="chip tone-bad">срок сорван</span>' : ''}</div>
      <h3 class="ms-title">${esc(marksText(t) || t.title || 'Задача')}</h3>${t.title && marksText(t) ? `<p class="hint">${esc(t.title)}</p>` : ''}<p class="hint">${esc(projectOf(t)?.name || '')}</p>
      <div class="ms-kv">${row('Исполнитель', esc(executorOf(t)?.name || ''))}${row('Ответственный', esc(ownerOf(t)?.name || ''))}${row('Сроки', `<span class="num">${fmtDate(t.start)} → <b>${fmtDate(t.finish)}</b></span>`)}${row('Задания', a.out.length || a.inc.length ? `↗ ${a.out.length} · ↘ ${a.inc.length}` : '')}</div>
      <div class="ms-ready"><span class="hint">Готовность ${rd}%</span><span class="ms-bar"><i style="width:${rd}%"></i></span></div></section>
    <section class="ms-sec"><h4>Файлы задачи · ${files.length}</h4>${files.slice(-5).reverse().map(f => `<div class="ms-file">${extBadge(f.name || '', 'mf-ext sm')}<span>${esc(f.name || '')}</span></div>`).join('') || '<p class="hint">Файлов нет.</p>'}</section>
    <section class="ms-sec"><button class="btn sm" type="button" data-act="open-task" data-id="${esc(t.id)}">Открыть задачу</button></section>`;
}
const msgTaskEvents = () => loadLocal('msgTaskEvents', true) !== false;

/* ---------- 4.64 (2): «Входящие» — what waits for me: customers, mentions, answers; done right here ----------
   «Прочитано» hides an item until something new comes; «Напомнить завтра» — until tomorrow. Kept per person, on
   this computer. */
const ibStore = k => `${k}:${state.me?.id || ''}`;
const ibDismissed = () => loadLocal(ibStore('msgDismiss'), {}) || {};
const ibSnoozed = () => loadLocal(ibStore('msgSnooze'), {}) || {};
function inboxItems() {
  const dis = ibDismissed(), sn = ibSnoozed();
  return msgThreads().filter(t => (t.wait || t.at > 0 || (t.sec === 'cust' && t.unread)) && !(dis[t.key] && t.last <= dis[t.key]) && !(sn[t.key] && sn[t.key] > state.today))
    .sort((a, b) => (b.urgent ? 1 : 0) - (a.urgent ? 1 : 0) || a.last.localeCompare(b.last)); // the longest waiting first
}
function ageText(ts) {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(ts)) / 60000));
  return m < 60 ? `${m} мин` : m < 60 * 24 ? `${Math.round(m / 60)} ч` : `${Math.round(m / 1440)} д`;
}
function msgInboxHtml() {
  const items = inboxItems();
  const groups = [['Заказчики', items.filter(t => t.sec === 'cust')], ['Упомянули вас', items.filter(t => t.sec !== 'cust' && t.at > 0)], ['Ждут вашего ответа', items.filter(t => t.sec !== 'cust' && !t.at)]].filter(g => g[1].length);
  const custLast = key => { const th = msgThread(key); return th?.type === 'cust' ? [...th.list].reverse().find(m => !m.read) || th.list.at(-1) : null; };
  const item = t => {
    const open = msg.ibOpen === t.key, cl = t.sec === 'cust' ? custLast(t.key) : null;
    return `<article class="ib-item${t.urgent ? ' urgent' : ''}" data-key="${esc(t.key)}"><div class="ib-h">${t.icon}<b>${esc(t.title)}</b><span class="hint">· ${timeOf(t.last)} · ждёт ${ageText(t.last)}</span><span class="spacer"></span>${t.urgent ? '<span class="chip tone-bad">срочно</span>' : t.at ? '<span class="chip tone-review">@ вам</span>' : ''}</div>
      <div class="ib-text">${t.prev}</div>
      ${open ? `<div class="ib-reply"><textarea id="ib-text" rows="2" maxlength="2000" placeholder="Ответ… Enter — отправить, Shift+Enter — новая строка" aria-label="Ответ">${esc(msg.ibDraft?.[t.key] || '')}</textarea><button class="btn primary sm" type="button" data-act="ib-send" data-id="${esc(t.key)}">Ответить</button></div>` : ''}
      <div class="ib-acts">${open ? '' : `<button class="btn sm" type="button" data-act="ib-reply" data-id="${esc(t.key)}">↩ Ответить</button>`}<button class="btn sm" type="button" data-act="ib-read" data-id="${esc(t.key)}" title="Убрать из «Входящих», пока не придёт новое">✓ Прочитано</button><button class="btn sm" type="button" data-act="ib-snooze" data-id="${esc(t.key)}" title="Убрать до завтра — утром вернётся сюда">⏰ Напомнить завтра</button>${cl ? `<button class="btn sm" type="button" data-act="cust-ctl" data-id="${esc(cl.id)}" title="Новая задача «на контроль» с этим сообщением">▣ Сделать задачей</button>` : ''}<button class="btn ghostbtn sm" type="button" data-act="ib-open" data-id="${esc(t.key)}">Открыть разговор →</button></div></article>`;
  };
  return `<div class="ib"><div class="ib-top"><h3>Входящие</h3><span class="hint">${items.length ? `требуют вас: ${items.length}` : ''}</span></div>
    ${groups.length ? groups.map(([title, list]) => `<h4 class="ib-g">${title} · ${list.length}</h4>${list.map(item).join('')}`).join('') : '<div class="ib-empty"><b>Всё разобрано.</b><p class="hint">Здесь появится то, что ждёт вас: сообщения заказчиков, упоминания «@», личные сообщения и обсуждения задач без вашего ответа.</p></div>'}</div>`;
}
async function inboxSend(key) {
  const ta = document.getElementById('ib-text'), text = String(ta?.value || '').trim().slice(0, 2000);
  if (!text) return ta?.focus();
  let ok = false;
  if (key.startsWith('t:')) { const r = await api.addComment(key.slice(2), text); ok = !!r?.ok; if (!ok) toast(r?.message || 'Не отправлено', true); }
  else if (key.startsWith('c:')) {
    const pid = key.slice(2);
    if (!canCustReply(pid)) return toast('Отвечать заказчику можно тем, кому открыт кабинет заказчика.', true);
    ok = await custReplySend(pid, text);
    const th = msgThread(key), ids = th?.type === 'cust' ? th.list.filter(m => !m.read).map(m => m.id) : [];
    if (ok && ids.length) await api.cabinetRead?.(ids);
  } else {
    const c = chatById(key);
    if (!c) return;
    const r = await api.chatSend(c.id, text, c.kind === 'project' ? c.projectId : undefined);
    ok = !!r?.ok; if (!ok) toast(r?.message || 'Не отправлено', true);
  }
  if (!ok) return;
  msg.ibOpen = ''; if (msg.ibDraft) delete msg.ibDraft[key];
  await refresh();
  if (!key.startsWith('c:')) toast('Ответ отправлен');
}
function inboxRead(key) {
  const th = msgThread(key), t = msgThreads().find(x => x.key === key);
  if (th?.type === 'chat') api.chatSeen(th.c.id);
  else if (th?.type === 'task') api.taskSeen(th.t.id);
  else if (th?.type === 'cust') { const ids = th.list.filter(m => !m.read).map(m => m.id); if (ids.length) api.cabinetRead?.(ids); }
  if (t?.last) saveLocal(ibStore('msgDismiss'), { ...ibDismissed(), [key]: t.last });
  if (msg.ibOpen === key) msg.ibOpen = '';
  renderMsg();
}

/* ---------- 4.64 (9): one search across chats, card discussions, files and cards ---------- */
const msNorm = s => String(s || '').toLowerCase().replace(/ё/g, 'е');
function msgSearchFind() {
  const q = msNorm(String(msg.sq || '').trim()), f = msg.sf || {};
  if (q.length < 2) return null;
  const since = f.when === 'week' ? addDays(state.today, -7) : f.when === 'month' ? addDays(state.today, -31) : '';
  const where = pid => !f.where || (f.where === 'personal' ? !pid : pid === f.where);
  const out = { msgs: [], files: [], cards: [] };
  for (const c of chatsAll()) {
    const pid = c.kind === 'project' || c.kind === 'topic' ? c.projectId : '';
    if (!where(pid)) continue;
    const place = c.kind === 'topic' ? `# ${chatTitle(c)} · ${state.projects.get(c.projectId)?.name || ''}` : chatTitle(c);
    for (const m of c.messages || []) {
      if ((since && localTs(m.ts).slice(0, 10) < since) || (f.who && m.userId !== f.who)) continue;
      const files = Array.isArray(m.files) ? m.files : [];
      if (f.files && !files.length) continue;
      if (msNorm(m.text).includes(q)) out.msgs.push({ key: c.id, mid: m.id, who: m.user, ts: m.ts, text: quoteSplit(m.text).rest, place });
      for (const x of files) if (x?.id && msNorm(x.name).includes(q)) out.files.push({ chat: c.id, fid: x.id, name: x.name, who: m.user, ts: m.ts, place });
    }
  }
  for (const t of tasksArr()) {
    if (!where(t.projectId || '')) continue;
    const place = `${marksText(t) || t.title || 'Задача'} · ${projectOf(t)?.name || ''}`;
    if (!f.files) for (const m of t.comments || []) {
      if ((since && localTs(m.ts).slice(0, 10) < since) || (f.who && m.userId !== f.who)) continue;
      if (msNorm(m.text).includes(q)) out.msgs.push({ key: 't:' + t.id, mid: m.id, who: m.user || '—', ts: m.ts, text: quoteSplit(m.text).rest, place });
    }
    if (!f.who) {
      for (const x of Array.isArray(t.files) ? t.files : []) if (msNorm(x?.name).includes(q)) out.files.push({ task: t.id, name: x.name, place });
      if (!f.files && msNorm(`${marksText(t)} ${t.title || ''} ${t.note || ''}`).includes(q)) out.cards.push(t);
    }
  }
  out.msgs.sort((a, b) => String(b.ts).localeCompare(String(a.ts)));
  return out;
}
// A piece of text around the first match, the matches lit (escaped first, then marked).
function msSnippet(text, q) {
  const s = String(text || '').replace(CARD_TOKEN, '[задача]').replace(/\s+/g, ' ');
  const at = msNorm(s).indexOf(q), from = Math.max(0, at - 60), cut = s.slice(from, from + 220);
  const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/е/g, '[её]'), 'gi');
  return `${from ? '…' : ''}${esc(cut).replace(rx, x => `<mark class="mc-hit">${x}</mark>`)}${from + 220 < s.length ? '…' : ''}`;
}
function msgSearchHtml() {
  const f = msg.sf || {}, r = msgSearchFind(), q = msNorm(String(msg.sq || '').trim());
  const projs = liveProjects().filter(p => A.canChat(state.me, p)).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  const sel = (id, v, opts, label) => `<select id="${id}" aria-label="${label}">${opts.map(([k, l]) => `<option value="${esc(k)}"${k === (v || '') ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const when = ts => `${fmtDate(localTs(ts).slice(0, 10))} ${localTs(ts).slice(11, 16)}`;
  const head = `<div class="ms-search"><div class="ms-q">${icon('find')}<input id="ms-q" type="search" value="${esc(msg.sq || '')}" placeholder="Что искать: слово, номер ТП, название файла…" aria-label="Поиск по всем сообщениям" autocomplete="off"></div>
    <div class="ms-filters">${sel('ms-where', f.where, [['', 'Где: везде'], ['personal', 'Личные и группы'], ...projs.map(p => [p.id, p.name])], 'Где искать')}${sel('ms-who', f.who, [['', 'Кто: любой'], ...liveUsers().sort(byName).map(u => [u.id, u.name])], 'Кто писал')}${sel('ms-when', f.when, [['', 'Когда: всё время'], ['month', 'за месяц'], ['week', 'за неделю']], 'Когда')}<label class="chk"><input type="checkbox" id="ms-files"${f.files ? ' checked' : ''}> только с файлами</label></div></div>`;
  if (!r) return `<div class="ms-wrap">${head}<p class="hint ms-empty">Наберите хотя бы два знака — Пульт найдёт их во всех чатах, обсуждениях задач, файлах, задачах и среди людей.</p></div>`;
  // 4.90: people by name or position — a personal chat opens at once, even with no messages before.
  const people = liveUsers().filter(u => u.id !== state.me?.id && msNorm(`${u.name} ${u.position || ''} ${A.roleLabel(u) || ''}`).includes(q)).sort(byName).slice(0, 8);
  const n = r.msgs.length + r.files.length + r.cards.length + people.length;
  return `<div class="ms-wrap">${head}<div class="ms-res">${!n ? `<p class="hint ms-empty">Ничего не нашлось по «${esc(msg.sq)}»${Object.values(f).some(Boolean) ? ' с этими фильтрами' : ''}.</p>` : ''}
    ${people.length ? `<h4 class="ib-g">Люди · ${people.length}</h4>${people.map(u => `<button class="ms-hit ms-person" type="button" data-act="msg-direct" data-id="${esc(u.id)}">${avatarHtml(u, 'sm')}<span><b>${msSnippet(u.name, q)}</b><span class="hint"> · ${esc(u.position || A.roleLabel(u) || '')} · написать</span></span></button>`).join('')}` : ''}
    ${r.msgs.length ? `<h4 class="ib-g">Сообщения · ${r.msgs.length}</h4>${r.msgs.slice(0, 60).map(x => `<button class="ms-hit" type="button" data-act="ms-open" data-key="${esc(x.key)}" data-mid="${esc(x.mid || '')}"><span class="hint"><b>${esc(x.who || '—')}</b> · ${esc(x.place)} · ${when(x.ts)}</span><span>${msSnippet(x.text, q)}</span></button>`).join('')}${r.msgs.length > 60 ? `<p class="hint">и ещё ${r.msgs.length - 60} — уточните запрос или фильтры</p>` : ''}` : ''}
    ${r.files.length ? `<h4 class="ib-g">Файлы · ${r.files.length}</h4>${r.files.slice(0, 30).map(x => x.chat
      ? `<button class="ms-hit ms-f" type="button" data-act="mc-file" data-chat="${esc(x.chat)}" data-fid="${esc(x.fid)}">${extBadge(x.name, 'mf-ext sm')}<span><b>${msSnippet(x.name, q)}</b><span class="hint"> · ${esc(x.who || '')} · ${esc(x.place)}</span></span></button>`
      : `<button class="ms-hit ms-f" type="button" data-act="open-task" data-id="${esc(x.task)}">${extBadge(x.name, 'mf-ext sm')}<span><b>${msSnippet(x.name, q)}</b><span class="hint"> · в задаче ${esc(x.place)}</span></span></button>`).join('')}` : ''}
    ${r.cards.length ? `<h4 class="ib-g">Задачи · ${r.cards.length}</h4><div class="ms-cards">${r.cards.slice(0, 20).map(t => `<button class="msg-card" type="button" data-act="open-task" data-id="${esc(t.id)}">${icon('tasks')}<span>${esc(marksText(t))} · ${esc(projectOf(t)?.name || '')}</span></button>`).join('')}</div>` : ''}</div></div>`;
}

/* ---------- events ---------- */
document.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'ms-q') { msg.sq = t.value; renderMsg(); return; }
  if (t.id === 'ib-text') { const key = msg.ibOpen; if (key) (msg.ibDraft ||= {})[key] = t.value; }
});
document.addEventListener('change', e => {
  const t = e.target, k = { 'ms-where': 'where', 'ms-who': 'who', 'ms-when': 'when', 'ms-files': 'files' }[t.id];
  if (!k) return;
  msg.sf = { ...(msg.sf || {}), [k]: t.type === 'checkbox' ? t.checked : t.value };
  renderMsg();
});
document.addEventListener('keydown', e => {
  if (e.target.id === 'ib-text' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (msg.ibOpen) inboxSend(msg.ibOpen); }
});
onAct({
  'msg-rail': ({ el }) => {
    const v = el.dataset.v;
    if (v === 'inbox' || v === 'search') msg.view = msg.view === v && v === 'search' ? '' : v;
    else { msg.view = ''; msg.filter = v; msg.proj = ''; }
    renderMsg();
    if (msg.view === 'search') setTimeout(() => document.getElementById('ms-q')?.focus(), 20);
  },
  'mc-reply': ({ id }) => {
    const m = threadMessages().find(x => x.id === id);
    if (!m) return;
    const text = quoteText(m.text);
    msg.reply = { key: msg.chatId, who: m.user || (m.userId === state.me?.id ? state.me.name : '—'), text: text.length > 140 ? text.slice(0, 139) + '…' : text || '(файл)' };
    renderMsg();
    document.getElementById('msg-text')?.focus();
  },
  'mc-reply-cancel': () => { msg.reply = null; renderMsg(); document.getElementById('msg-text')?.focus(); },
  'mc-events': () => { saveLocal('msgTaskEvents', !msgTaskEvents()); renderMsg(); },
  'ib-reply': ({ id }) => { msg.ibOpen = id; renderMsg(); setTimeout(() => document.getElementById('ib-text')?.focus(), 20); },
  'ib-send': ({ id }) => { inboxSend(id); },
  'ib-read': ({ id }) => { inboxRead(id); },
  'ib-snooze': ({ id }) => { saveLocal(ibStore('msgSnooze'), { ...ibSnoozed(), [id]: addDays(state.today, 1) }); if (msg.ibOpen === id) msg.ibOpen = ''; renderMsg(); toast('Вернётся во «Входящие» завтра'); },
  'ib-open': ({ id }) => { msgOpen(id); },
  'ms-open': ({ el }) => { const key = el.dataset.key; msgOpen(key); msg.find = { key, q: String(msg.sq || '').trim(), i: null, mid: el.dataset.mid || '' }; renderMsg(); },
});
