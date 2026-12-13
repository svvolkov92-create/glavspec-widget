/* ---------- 4.58 (40): movement that shows what happened — a Kanban card rides to its new column, a Gantt bar to its
   new dates, a row to its new place (150–200 ms). Off with «Анимации выключены», while dragging and on big re-orders. ---------- */
const FLIP_SEL = '#app [data-kb-id], #gantt .tl-bar[data-bar], #app tr.row[data-id]';
const flipKey = el => (el.dataset.kbId ? 'k' + el.dataset.kbId : el.dataset.bar ? 'g' + el.dataset.bar : 'r' + el.dataset.id);
function flipBefore() {
  if (!anim || document.body.classList.contains('panning') || document.body.classList.contains('bar-dragging')) return null;
  const m = new Map(), els = document.querySelectorAll(FLIP_SEL);
  // 4.74: on a big Gantt or table (hundreds of bars and rows) measuring every one before and after a redraw cost more
  // than the movement is worth — and more than 12 moves are not shown anyway.
  if (els.length > 400) return null;
  for (const el of els) { const r = el.getBoundingClientRect(); if (r.width) m.set(flipKey(el), r); }
  return m.size ? m : null;
}
function flipAfter(before) {
  if (!before) return;
  const moves = [];
  for (const el of document.querySelectorAll(FLIP_SEL)) {
    const a = before.get(flipKey(el));
    if (!a) continue;
    const b = el.getBoundingClientRect(), dx = a.left - b.left, dy = a.top - b.top;
    if (Math.abs(dx) < 2 && Math.abs(dy) < 2) continue;
    if (Math.abs(dy) > innerHeight || Math.abs(dx) > innerWidth) continue;
    moves.push([el, dx, dy]);
  }
  if (!moves.length || moves.length > 12) return; // a filter, a sort, a scroll — not one thing that moved
  for (const [el, dx, dy] of moves) el.animate?.([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 190, easing: 'cubic-bezier(.2,.7,.3,1)' });
}
