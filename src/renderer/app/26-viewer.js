/* ---------- 4.28: pictures and PDF open in the window (preview); thumbnails of pictures in lists ---------- */
// Other files (DWG, Word, Excel…) open as before: in their program on the computer, downloaded in the web version.
const VIEW_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', pdf: 'application/pdf' };
const extOfName = n => (String(n || '').match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();
const viewKind = f => { const e = extOfName(f?.name); return !VIEW_TYPES[e] ? '' : e === 'pdf' ? 'pdf' : 'img'; };
const THUMB_MAX = 8 * 1024 * 1024; // bigger pictures get no thumbnail (the web version downloads each one)
const bytesFrom = d => (typeof d === 'string' ? Uint8Array.from(atob(d), c => c.charCodeAt(0)) : d instanceof Uint8Array ? d : Uint8Array.from(Object.values(d || {})));
// A file never changes under its id: its blob address is kept (the last 60).
const viewUrls = new Map();
async function viewUrl(pid, fid, name) {
  if (viewUrls.has(fid)) return viewUrls.get(fid);
  if (!api.attachRead) throw new Error('Просмотр здесь недоступен.');
  const r = await api.attachRead(pid, fid);
  if (!r?.ok) throw new Error(r?.message || 'Не удалось прочитать файл.');
  const url = URL.createObjectURL(new Blob([bytesFrom(r.data)], { type: VIEW_TYPES[extOfName(name || r.name)] || 'application/octet-stream' }));
  if (viewUrls.size >= 60) { const [k, u] = viewUrls.entries().next().value; URL.revokeObjectURL(u); viewUrls.delete(k); }
  viewUrls.set(fid, url);
  return url;
}
const openInProgram = (pid, fid) => api.attachOpen(pid, fid).then(r => { if (!r?.ok) toast(r?.message || 'Не удалось открыть файл.', true); });
// A picture's thumbnail (filled after render), or `fallback` for any other file. `act` and `attrs` — those of its link.
function fileThumb(pid, f, fallback, act, attrs = '') {
  if (viewKind(f) !== 'img' || !(f.size <= THUMB_MAX)) return fallback;
  return `<img class="fthumb" alt="" data-thumb="${esc(pid)}|${esc(f.id)}|${esc(f.name)}" data-act="${act}" data-fid="${esc(f.id)}"${attrs} title="${esc(f.name)}">`;
}
let thumbQueued = false;
function fillThumbs() {
  thumbQueued = false;
  for (const img of document.querySelectorAll('img.fthumb[data-thumb]:not([data-on])')) {
    img.dataset.on = '1';
    const [pid, fid, name] = img.dataset.thumb.split('|');
    viewUrl(pid, fid, name).then(u => { img.src = u; }).catch(() => img.classList.add('none'));
  }
}
new MutationObserver(() => { if (!thumbQueued) { thumbQueued = true; requestAnimationFrame(fillThumbs); } }).observe(document.body, { childList: true, subtree: true });

// Opens a file: a picture or PDF in the viewer (← → through the others of the same list), anything else in its program.
function openFile(pid, fid, list = []) {
  const f = list.find(x => x?.id === fid);
  if (!f || !viewKind(f) || !api.attachRead) return openInProgram(pid, fid);
  showViewer(pid, list.filter(x => x && viewKind(x)), fid);
}
function showViewer(pid, files, fid) {
  let i = Math.max(0, files.findIndex(x => x.id === fid));
  const web = !window.__TAURI__;
  const { root, q } = openModal(`<div class="modal fv" role="dialog" aria-modal="true" aria-labelledby="fv-t" tabindex="-1">
    <div class="fv-h"><b id="fv-t" class="fv-name"></b><span class="hint fv-meta"></span><span class="spacer"></span>
      ${files.length > 1 ? '<button class="btn ghostbtn sm" type="button" data-fv="prev" title="Предыдущий (←)" aria-label="Предыдущий">‹</button><button class="btn ghostbtn sm" type="button" data-fv="next" title="Следующий (→)" aria-label="Следующий">›</button>' : ''}
      <button class="btn sm" type="button" data-fv="ext">${web ? 'Скачать' : 'Открыть в программе'}</button><button class="btn ghostbtn sm" type="button" data-m="close" aria-label="Закрыть">✕</button></div>
    <div class="fv-body"></div></div>`);
  const body = q('.fv-body');
  async function show() {
    const f = files[i];
    q('.fv-name').textContent = f.name;
    q('.fv-meta').textContent = `${fileSize(f.size)}${files.length > 1 ? ` · ${i + 1} из ${files.length}` : ''}`;
    body.innerHTML = '<p class="hint fv-wait">Загружаем…</p>';
    let url;
    try { url = await viewUrl(pid, f.id, f.name); } catch (e) { if (files[i] === f) body.innerHTML = `<p class="neg fv-wait">${esc(e.message)}</p>`; return; }
    if (files[i] !== f) return; // moved on meanwhile
    if (viewKind(f) === 'img') {
      body.innerHTML = `<img class="fv-img" alt="${esc(f.name)}" title="Щелчок — в натуральную величину">`;
      body.firstChild.src = url;
    } else if (navigator.pdfViewerEnabled === false) {
      body.innerHTML = `<p class="hint fv-wait">Здесь PDF внутри окна не показывается — нажмите «${web ? 'Скачать' : 'Открыть в программе'}».</p>`;
    } else {
      body.innerHTML = `<iframe class="fv-pdf" title="${esc(f.name)}"></iframe>`;
      body.firstChild.src = url;
    }
  }
  const go = d => { if (files.length < 2) return; i = (i + d + files.length) % files.length; show(); };
  root.addEventListener('click', e => {
    const b = e.target.closest('[data-fv]');
    if (b?.dataset.fv === 'prev') go(-1);
    else if (b?.dataset.fv === 'next') go(1);
    else if (b?.dataset.fv === 'ext') openInProgram(pid, files[i].id);
    else if (e.target.classList?.contains('fv-img')) e.target.classList.toggle('zoom');
  });
  root.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') go(-1); else if (e.key === 'ArrowRight') go(1); });
  q('.fv').focus();
  show();
}
