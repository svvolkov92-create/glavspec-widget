/* ---------- 4.58: a short look at a card when the mouse rests on it — Gantt bar, Kanban card, table row ----------
   Who, dates, readiness, the last comment; no click needed. Off while dragging or with a menu open. */
let peekTimer = 0, peekFor = '';
const PEEK_SEL = '#gantt .tl-bar[data-bar], #app .kb-card[data-id], #app tr.row[data-act="open-task"][data-id]';
function peekHtml(t) {
  const p = projectOf(t), tm = timing(t), o = ownerOf(t), e = executorOf(t), last = (t.comments || []).at(-1);
  return `<div class="pk-h">${marksHtml(t)}<span class="pk-p">${esc(p?.name || '—')}</span></div>
    <div class="pk-r">${statusChip(t)}<span class="num">${L.readiness(t)} %</span></div>
    <div class="pk-r"><span class="hint">Отв.</span> ${esc(o?.name || 'не назначен')}${e ? ` <span class="hint">· исп.</span> ${esc(e.name)}` : ''}</div>
    <div class="pk-r"><span class="num">${fmtDate(t.start)} → ${fmtDate(t.finish)}</span> <span class="due ${tm.cls}">${esc(tm.text)}</span></div>
    ${last ? `<div class="pk-c">«${esc(String(last.text).slice(0, 140))}» <span class="hint">— ${esc(atSurname(last.user || ''))}, ${fmtDate(String(last.ts).slice(0, 10)).slice(0, 5)}</span></div>` : ''}`;
}
function peekHide() { clearTimeout(peekTimer); peekFor = ''; $('#peek')?.remove(); for (const el of $$('[data-peek-title]')) { el.title = el.dataset.peekTitle; delete el.dataset.peekTitle; } }
document.addEventListener('mouseover', e => {
  const el = e.target.closest?.(PEEK_SEL);
  if (!el || phoneOn() || document.body.classList.contains('bar-dragging') || document.body.classList.contains('panning') || $('#card-menu') || $('.lasso')) { if (!el) peekHide(); return; }
  const id = el.dataset.bar || el.dataset.id;
  if (id === peekFor) return;
  peekHide();
  peekFor = id;
  // The browser's own tooltip would cover the look.
  if (el.title) { el.dataset.peekTitle = el.title; el.title = ''; }
  peekTimer = setTimeout(() => {
    const t = state.tasks.get(id);
    if (!t || peekFor !== id || !el.isConnected) return;
    const box = document.createElement('div');
    box.id = 'peek'; box.className = 'peek'; box.setAttribute('role', 'tooltip');
    box.innerHTML = peekHtml(t);
    document.body.append(box);
    const r = el.getBoundingClientRect(), b = box.getBoundingClientRect();
    const below = r.bottom + 8 + b.height < innerHeight;
    box.style.left = `${Math.max(6, Math.min(innerWidth - b.width - 6, (el.matches('tr') ? e.clientX : r.left)))}px`;
    box.style.top = `${below ? r.bottom + 6 : Math.max(6, r.top - b.height - 6)}px`;
  }, 550);
});
document.addEventListener('pointerdown', peekHide, true);
document.addEventListener('wheel', peekHide, { passive: true, capture: true });
document.addEventListener('keydown', peekHide, true);
