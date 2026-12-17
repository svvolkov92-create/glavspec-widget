/* ---------- 4.43: files, pictures and links in chats ---------- */
// A file is put the moment it is chosen (📎, dropped from Explorer, Ctrl+V of a screenshot) — the message goes
// with what is ready. A chat's files live under the scope «c~<chat id>» (files.js, the server's /api/chatfiles):
// only the people of the chat get them. In a card's discussion a file goes into the card's files.
// Pictures — thumbnails, a click opens the viewer (← → through the chat's pictures and PDF); other files — a card
// that opens the file in its program (downloads it in the web version); links — a card with the page's title
// (the server reads it, server/link-preview.js; without a server — the site only).
// 4.44: programs and scripts are never started from the Пульт (the list is the one in src/core/files.js: isRisky).
const riskyName = name => /\.(exe|com|scr|pif|msi|msp|msix|msixbundle|appx|appxbundle|bat|cmd|ps1|psm1|psd1|vbs|vbe|js|jse|wsf|wsh|hta|cpl|msc|jar|lnk|url|reg|inf|scf|chm|appref-ms|application|gadget|iso|img|vhd|vhdx)$/i.test(String(name || '').replace(/[. ]+$/, ''));
const MSGF_COUNT = 10;
const msgAtt = {}; // chat key → [{ k, name, size, type, url, status: 'up' | 'ok' | 'err', file, error }]
const msgfScope = key => (!key || key === 'new' || key.startsWith('c:') ? '' : key.startsWith('t:') ? state.tasks.get(key.slice(2))?.projectId || '' : 'c~' + key);
const msgfCan = key => !!msgfScope(key) && typeof api.attachBytes === 'function';
const msgfMax = key => (key.startsWith('t:') ? 30 : 50) * 1024 * 1024;
const EXT_COLORS = { pdf: '#d6453d', dwg: '#2f6fbf', dxf: '#2f6fbf', rvt: '#2f6fbf', ifc: '#2f6fbf', xls: '#1d7a46', xlsx: '#1d7a46', csv: '#1d7a46', doc: '#2b5797', docx: '#2b5797', rtf: '#2b5797', zip: '#7a5c1d', rar: '#7a5c1d', '7z': '#7a5c1d', ppt: '#c24f1c', pptx: '#c24f1c', txt: '#6b7785' };
const extBadge = (name, cls = 'mf-ext') => { const e = extOfName(name); return `<span class="${cls}" style="background:${EXT_COLORS[e] || '#6b7785'}" aria-hidden="true">${esc((e || 'файл').slice(0, 4).toUpperCase())}</span>`; };
const msgfName = f => (f.name && f.name !== 'image.png' ? f.name : `Скриншот ${new Date().toLocaleString('ru-RU').replace(/[:.,]/g, '-').replace(/\s+/g, ' ')}.png`);

/* ---------- putting files on ---------- */
async function msgfAdd(fileList, key = msg.chatId) {
  if (!msgfCan(key)) return toast('Сюда файлы не прикладываются.', true);
  const scope = msgfScope(key), list = msgAtt[key] || (msgAtt[key] = []), max = msgfMax(key);
  for (const f of [...(fileList || [])]) {
    if (!f || !f.size) continue;
    if (list.length >= MSGF_COUNT) { toast(`Не больше ${MSGF_COUNT} файлов в одном сообщении.`, true); break; }
    const name = msgfName(f);
    if (f.size > max) { toast(`«${name}» больше ${max / 1048576} МБ — такие лучше передать ссылкой.`, true); continue; }
    const item = { k: newId(), name, size: f.size, type: f.type || '', url: /^image\//.test(f.type) ? URL.createObjectURL(f) : '', status: 'up' };
    list.push(item);
    msgfDraw(key);
    const bytes = new Uint8Array(await f.arrayBuffer());
    Promise.resolve(api.attachBytes(scope, name, bytes)).then(r => {
      if (r?.ok) { item.status = 'ok'; item.file = r.file; } else { item.status = 'err'; item.error = r?.message || 'не загрузился'; }
    }).catch(e => { item.status = 'err'; item.error = e?.message || 'не загрузился'; }).finally(() => msgfDraw(key));
  }
}
function msgfDel(key, k) {
  const list = msgAtt[key] || [], i = list.findIndex(x => x.k === k);
  if (i < 0) return;
  if (list[i].url) URL.revokeObjectURL(list[i].url);
  list.splice(i, 1);
  msgfDraw(key);
}
function msgfClear(key) { for (const x of msgAtt[key] || []) if (x.url) URL.revokeObjectURL(x.url); delete msgAtt[key]; msgfDraw(key); }
// What goes with the message: null while something is still being put (the person waits a moment).
function msgfReady(key) {
  const list = msgAtt[key] || [];
  if (list.some(x => x.status === 'up')) { toast('Файлы ещё загружаются — секунду…'); return null; }
  return list.filter(x => x.status === 'ok' && x.file).map(x => ({ id: x.file.id, name: x.file.name, size: x.file.size, type: x.file.type || '' }));
}
function msgfPendingHtml(key) {
  return (msgAtt[key] || []).map(x => `<span class="mf-pend${x.status === 'err' ? ' err' : ''}" title="${esc(x.error || x.name)}">${x.url ? `<img class="mf-pthumb" src="${esc(x.url)}" alt="">` : extBadge(x.name, 'mf-ext sm')}
    <span class="mf-n"><b>${esc(x.name)}</b><span class="hint">${x.status === 'up' ? 'загружается…' : x.status === 'err' ? esc(x.error || 'не загрузился') : fileSize(x.size)}</span></span>
    <button class="mf-x" type="button" data-act="mf-del" data-k="${esc(x.k)}" aria-label="Убрать ${esc(x.name)}">×</button></span>`).join('');
}
function msgfDraw(key) {
  const box = document.getElementById('mc-att');
  if (!box || box.dataset.key !== key) return;
  box.innerHTML = msgfPendingHtml(key);
  box.hidden = !(msgAtt[key] || []).length;
  cxSync(); // 4.91: a file alone turns 🎤 into ➤
}
// Over the compose field: what is waiting to go; in it: 📎 and the hidden file picker.
const msgfAttArea = key => (msgfCan(key) ? `<div class="mc-att" id="mc-att" data-key="${esc(key)}"${(msgAtt[key] || []).length ? '' : ' hidden'}>${msgfPendingHtml(key)}</div>` : '');
const msgfClip = key => (msgfCan(key) ? `<button class="btn ghostbtn sm mc-clip" type="button" data-act="mf-pick" title="Приложить файлы (или перетащите их сюда, Ctrl+V — картинка из буфера)" aria-label="Приложить файлы">${icon('clip')}</button><input type="file" id="mc-file" multiple hidden>` : '');

/* ---------- files and links in a message ---------- */
const chatScope = cid => 'c~' + cid;
const chatFilesAll = c => (c.messages || []).flatMap(m => (m.files || []).map(f => ({ ...f, by: m.user, userId: m.userId, ts: m.ts }))).filter(f => f && f.id);
function msgfFilesHtml(c, m) {
  const files = (m.files || []).filter(f => f && f.id);
  if (!files.length) return '';
  const web = !window.__TAURI__, scope = chatScope(c.id);
  const voices = files.filter(isVoice); // 4.89
  const imgs = files.filter(f => viewKind(f) === 'img' && f.size <= THUMB_MAX), rest = files.filter(f => !imgs.includes(f) && !voices.includes(f));
  const pics = imgs.length ? `<div class="mf-imgs n${Math.min(imgs.length, 4)}">${imgs.slice(0, 4).map((f, i) => `<button class="mf-img" type="button" data-act="mc-file" data-chat="${esc(c.id)}" data-fid="${esc(f.id)}" title="${esc(f.name)}">${fileThumb(scope, f, extBadge(f.name), 'mc-file', ` data-chat="${esc(c.id)}"`)}${i === 3 && imgs.length > 4 ? `<span class="mf-more">+${imgs.length - 4}</span>` : ''}</button>`).join('')}</div>` : '';
  const cards = rest.map(f => { const risky = !web && riskyName(f.name); return `<button class="mf-file${risky ? ' mf-risky' : ''}" type="button" data-act="mc-file" data-chat="${esc(c.id)}" data-fid="${esc(f.id)}" title="${esc(f.name)}">${extBadge(f.name)}<span class="mf-n"><b>${esc(f.name)}</b><span class="hint">${fileSize(f.size)}${risky ? ' · программа: Пульт её не запускает' : viewKind(f) === 'pdf' ? ' · откроется в Пульте' : ''}</span></span><span class="mf-open">${risky ? 'Показать в папке' : viewKind(f) || !web ? 'Открыть' : 'Скачать'}</span></button>`; }).join('');
  return `<div class="mf-box">${voices.map(f => voiceHtml(scope, f, ` data-chat="${esc(c.id)}"`)).join('')}${pics}${cards}</div>`;
}

const URL_RE = /\bhttps?:\/\/[^\s<>"«»]+[^\s<>"«».,;:!?)\]]/gi;
const hostOf = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
const shortUrl = url => (url.length > 70 ? url.slice(0, 60) + '…' + url.slice(-8) : url);
// The text of a message: links clickable, the rest as msgText did it (@mentions, cards).
function msgLinkify(t, rest) {
  let out = '', at = 0;
  for (const m of String(t || '').matchAll(URL_RE)) {
    out += rest(t.slice(at, m.index));
    out += `<a class="mc-link" href="${esc(m[0])}" data-act="mc-link" data-url="${esc(m[0])}" title="${esc(m[0])}">${esc(shortUrl(m[0]))}</a>`;
    at = m.index + m[0].length;
  }
  return out + rest(String(t || '').slice(at));
}
const linkCache = new Map(); // url → { title, site, host } | null (asked, nothing)
const linkAsk = new Map();   // url → Promise
function msgfLinksHtml(text) {
  const urls = [...new Set([...String(text || '').matchAll(URL_RE)].map(m => m[0]))].slice(0, 2);
  return urls.map(u => {
    const host = hostOf(u), info = linkCache.get(u);
    return `<button class="mf-link" type="button" data-act="mc-link" data-url="${esc(u)}" data-lurl="${esc(u)}" title="${esc(u)}"><span class="mf-fav" aria-hidden="true">${esc((host[0] || '?').toUpperCase())}</span>
      <span class="mf-n"><b class="mf-lt">${esc(info?.title || host)}</b><span class="hint mf-ls">${esc(info ? [info.site, host].filter(Boolean).join(' · ') : 'откроется в браузере')}</span></span></button>`;
  }).join('');
}
// The cards fill in after the render: the server reads each page once (the window remembers the answer).
let linkQueued = false;
function fillLinks() {
  linkQueued = false;
  if (typeof api.linkPreview !== 'function') return;
  for (const el of document.querySelectorAll('.mf-link[data-lurl]:not([data-on])')) {
    el.dataset.on = '1';
    const url = el.dataset.lurl;
    if (linkCache.has(url)) continue;
    if (!linkAsk.has(url)) {
      linkAsk.set(url, Promise.resolve(api.linkPreview(url)).then(r => {
        const info = r?.ok && (r.title || r.site) ? { title: r.title || '', site: r.site || '', host: r.host || hostOf(url) } : null;
        if (linkCache.size > 300) linkCache.delete(linkCache.keys().next().value);
        linkCache.set(url, info);
        if (!info) return;
        for (const n of document.querySelectorAll('.mf-link[data-lurl]')) {
          if (n.dataset.lurl !== url) continue;
          n.querySelector('.mf-lt').textContent = info.title || info.host;
          n.querySelector('.mf-ls').textContent = [info.site, info.host].filter(Boolean).join(' · ');
        }
      }).catch(() => linkCache.set(url, null)));
    }
  }
}
new MutationObserver(() => { if (!linkQueued) { linkQueued = true; requestAnimationFrame(fillLinks); } }).observe(document.body, { childList: true, subtree: true });
// A picture of the last messages loads after the render: the conversation stays at its end.
document.addEventListener('load', e => {
  if (!e.target?.matches?.('#mc-msgs img.fthumb')) return;
  const box = document.getElementById('mc-msgs');
  if (box && box.scrollHeight - box.scrollTop - box.clientHeight < 400) box.scrollTop = box.scrollHeight;
}, true);

function openLink(url) {
  if (!/^https?:\/\//i.test(String(url || ''))) return;
  if (typeof api.openExternal === 'function') Promise.resolve(api.openExternal(url)).catch(e => toast(e?.message || 'Не удалось открыть ссылку.', true));
  else window.open(url, '_blank', 'noopener');
}

/* ---------- «Файлы чата» ---------- */
function msgfCount(c) { return chatFilesAll(c).length + new Set((c.messages || []).flatMap(m => [...String(m.text || '').matchAll(URL_RE)].map(x => x[0]))).size; }
const msgfPanelBtn = c => { const n = msgfCount(c); return n ? `<button class="btn ghostbtn sm mf-pbtn${msg.files === c.id ? ' on' : ''}" type="button" data-act="mf-panel" aria-pressed="${msg.files === c.id}" aria-label="Файлы чата: ${n}" title="Файлы чата — все файлы, картинки и ссылки (${n})">${icon('clip')} ${n}</button>` : ''; };
function msgfPanelList(c) {
  const q = String(msg.filesQ || '').trim().toLowerCase().replace(/ё/g, 'е');
  const hit = s => !q || String(s).toLowerCase().replace(/ё/g, 'е').includes(q);
  const when = ts => `${fmtDate(localTs(ts).slice(0, 10))} ${localTs(ts).slice(11, 16)}`;
  const all = chatFilesAll(c).reverse(), scope = chatScope(c.id);
  const tab = msg.filesTab || 'img';
  if (tab === 'img') {
    const imgs = all.filter(f => viewKind(f) === 'img' && hit(f.name));
    return imgs.length ? `<div class="mf-grid">${imgs.map(f => `<button class="mf-img" type="button" data-act="mc-file" data-chat="${esc(c.id)}" data-fid="${esc(f.id)}" title="${esc(`${f.name} · ${f.by || ''} · ${when(f.ts)}`)}">${fileThumb(scope, f, extBadge(f.name), 'mc-file', ` data-chat="${esc(c.id)}"`)}</button>`).join('')}</div>` : '<p class="hint mf-none">Картинок нет.</p>';
  }
  if (tab === 'file') {
    const files = all.filter(f => viewKind(f) !== 'img' && hit(f.name));
    return files.length ? files.map(f => `<button class="mf-row" type="button" data-act="mc-file" data-chat="${esc(c.id)}" data-fid="${esc(f.id)}">${extBadge(f.name, 'mf-ext sm')}<span class="mf-n"><b>${esc(f.name)}</b><span class="hint">${esc(f.userId === state.me?.id ? 'Вы' : f.by || '')} · ${when(f.ts)} · ${fileSize(f.size)}</span></span></button>`).join('') : '<p class="hint mf-none">Файлов нет.</p>';
  }
  const seen = new Set(), links = [];
  for (const m of [...(c.messages || [])].reverse()) for (const x of String(m.text || '').matchAll(URL_RE)) if (!seen.has(x[0])) { seen.add(x[0]); links.push({ url: x[0], m }); }
  const list = links.filter(l => hit(l.url) || hit(linkCache.get(l.url)?.title || ''));
  return list.length ? list.map(({ url, m }) => `<button class="mf-row" type="button" data-act="mc-link" data-url="${esc(url)}"><span class="mf-fav" aria-hidden="true">${esc((hostOf(url)[0] || '?').toUpperCase())}</span><span class="mf-n"><b>${esc(linkCache.get(url)?.title || shortUrl(url))}</b><span class="hint">${esc(m.userId === state.me?.id ? 'Вы' : m.user || '')} · ${when(m.ts)} · ${esc(hostOf(url))}</span></span></button>`).join('') : '<p class="hint mf-none">Ссылок нет.</p>';
}
function msgfPanelHtml(c) {
  if (msg.files !== c.id) return '';
  const all = chatFilesAll(c), nImg = all.filter(f => viewKind(f) === 'img').length;
  const nLinks = new Set((c.messages || []).flatMap(m => [...String(m.text || '').matchAll(URL_RE)].map(x => x[0]))).size;
  const tab = msg.filesTab || 'img';
  const t = (k, label, n) => `<button class="mf-tab${tab === k ? ' on' : ''}" type="button" data-act="mf-tab" data-v="${k}" aria-pressed="${tab === k}">${label} · ${n}</button>`;
  return `<div class="mf-panel" role="region" aria-label="Файлы чата"><div class="mf-ph"><b>Файлы чата</b><span class="spacer"></span><input id="mf-q" type="search" placeholder="по названию" value="${esc(msg.filesQ || '')}" aria-label="Найти файл по названию"><button class="btn ghostbtn sm" type="button" data-act="mf-panel" aria-label="Закрыть">✕</button></div>
    <div class="mf-tabs">${t('img', 'Картинки', nImg)}${t('file', 'Файлы', all.length - nImg)}${t('link', 'Ссылки', nLinks)}</div><div class="mf-plist" id="mf-plist">${msgfPanelList(c)}</div></div>`;
}

/* ---------- a file of a chat into a card ---------- */
async function msgfToTask(cid, fid) {
  const c = chatById(cid), f = c && chatFilesAll(c).find(x => x.id === fid);
  if (!f) return;
  const pid = c.kind === 'project' || c.kind === 'topic' ? c.projectId : '';
  const list = tasksArr().filter(t => (!pid || t.projectId === pid) && t.kind !== 'assign' && t.status !== 'done')
    .sort((a, b) => (projectOf(a)?.name || '').localeCompare(projectOf(b)?.name || '', 'ru') || sortByDeadline(a, b)).slice(0, 400);
  if (!list.length) return toast(pid ? 'В проекте нет открытых задач.' : 'Открытых задач нет.');
  const { q, close } = openModal(`<form class="modal" role="dialog" aria-modal="true" aria-labelledby="mft-t" novalidate><h2 id="mft-t">Файл в задачу</h2>
    <p class="hint">${esc(f.name)} · ${fileSize(f.size)}</p><div class="f"><label for="mft-task">Задача</label><select id="mft-task">${list.map(t => `<option value="${esc(t.id)}">${esc(marksText(t))}${t.title ? ' — ' + esc(t.title) : ''}${pid ? '' : ' · ' + esc(projectOf(t)?.name || '')}</option>`).join('')}</select></div>
    <div class="modal-f"><button class="btn primary" type="submit">Приложить</button><button class="btn" type="button" data-m="cancel">Отмена</button></div></form>`);
  q('form').addEventListener('submit', async e => {
    e.preventDefault(); e.stopPropagation();
    const tid = q('#mft-task').value, t = state.tasks.get(tid);
    close();
    if (!t) return;
    const r = await api.attachRead(chatScope(cid), fid);
    if (!r?.ok) return toast(r?.message || 'Файл не прочитался.', true);
    const put = await api.attachBytes(t.projectId, f.name, bytesFrom(r.data));
    if (!put?.ok) return toast(put?.message || 'Не приложилось.', true);
    const cur = state.tasks.get(tid);
    if (await write(op.update('tasks', tid, { files: [...(Array.isArray(cur.files) ? cur.files : []), put.file] }), `${marksText(t)}: приложен «${f.name}» из чата`)) toast(`«${f.name}» — в задаче «${marksText(t)}»`);
  });
}
function msgfMenu(el, x, y) {
  document.getElementById('mf-menu')?.remove();
  const m = document.createElement('div');
  m.className = 'menu card-menu'; m.id = 'mf-menu'; m.setAttribute('role', 'menu');
  m.innerHTML = `<button type="button" role="menuitem" data-mf="open">Открыть</button><button type="button" role="menuitem" data-mf="task">В задачу задачи…</button>`;
  document.body.append(m);
  const r = m.getBoundingClientRect();
  m.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 6))}px`;
  m.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 6))}px`;
  m.addEventListener('click', e => {
    const b = e.target.closest('[data-mf]'); if (!b) return;
    m.remove();
    if (b.dataset.mf === 'open') msgfOpen(el.dataset.chat, el.dataset.fid);
    else msgfToTask(el.dataset.chat, el.dataset.fid);
  });
  m.querySelector('button').focus();
}
function msgfOpen(cid, fid) {
  const c = chatById(cid);
  if (!c) return;
  openFile(chatScope(cid), fid, chatFilesAll(c));
}

/* ---------- drag, paste, the picker ---------- */
const mfHasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
const mfChatEl = e => e.target.closest?.('#msg-root .mc-chat');
document.addEventListener('dragover', e => {
  if (!mfHasFiles(e) || !mfChatEl(e) || !msgfCan(msg.chatId)) return;
  e.preventDefault(); e.stopPropagation();
  e.dataTransfer.dropEffect = 'copy';
  const el = mfChatEl(e);
  if (!el.classList.contains('mf-drop')) { el.classList.add('mf-drop'); el.dataset.n = String(e.dataTransfer.items?.length || ''); }
}, true);
document.addEventListener('dragleave', e => { if (mfHasFiles(e) && (!e.relatedTarget || !e.relatedTarget.closest?.('.mc-chat'))) document.querySelectorAll('.mc-chat.mf-drop').forEach(x => x.classList.remove('mf-drop')); }, true);
document.addEventListener('drop', e => {
  if (!mfHasFiles(e) || !mfChatEl(e) || !msgfCan(msg.chatId)) return;
  e.preventDefault(); e.stopPropagation();
  document.querySelectorAll('.mc-chat.mf-drop').forEach(x => x.classList.remove('mf-drop'));
  msgfAdd(e.dataTransfer.files);
}, true);
// Ctrl+V in the message field: a picture or files without text (Win+Shift+S) are put on; text pastes as text.
document.addEventListener('paste', e => {
  if (e.target?.id !== 'msg-text' || !msgfCan(msg.chatId)) return;
  const files = [...(e.clipboardData?.files || [])];
  if (!files.length || e.clipboardData.getData('text/plain')) return;
  e.preventDefault(); e.stopPropagation();
  msgfAdd(files);
}, true);
document.addEventListener('change', e => {
  if (e.target?.id !== 'mc-file') return;
  msgfAdd(e.target.files);
  e.target.value = '';
});
document.addEventListener('input', e => {
  if (e.target?.id !== 'mf-q') return;
  msg.filesQ = e.target.value;
  const c = chatById(msg.chatId), box = document.getElementById('mf-plist');
  if (c && box) box.innerHTML = msgfPanelList(c);
});
document.addEventListener('contextmenu', e => {
  const el = e.target.closest?.('[data-act="mc-file"][data-chat][data-fid]');
  if (!el) return;
  e.preventDefault(); e.stopPropagation();
  msgfMenu(el, e.clientX, e.clientY);
}, true);
document.addEventListener('pointerdown', e => { if (!e.target.closest?.('#mf-menu')) document.getElementById('mf-menu')?.remove(); }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.getElementById('mf-menu')) { e.stopPropagation(); document.getElementById('mf-menu').remove(); } }, true);

onAct({
  'mf-pick': () => document.getElementById('mc-file')?.click(),
  'mf-del': ({ el }) => msgfDel(msg.chatId, el.dataset.k),
  'mc-file': ({ el, e }) => { e?.preventDefault?.(); const b = el.closest('[data-chat][data-fid]') || el; msgfOpen(b.dataset.chat, b.dataset.fid); },
  'mc-link': ({ el, e }) => { e?.preventDefault?.(); openLink(el.dataset.url); },
  'mf-panel': () => { const id = msg.chatId; msg.files = msg.files === id ? '' : id; renderMsg(); },
  'mf-tab': ({ el }) => { msg.filesTab = el.dataset.v; renderMsg(); },
});
