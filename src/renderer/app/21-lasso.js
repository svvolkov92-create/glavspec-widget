/* ---------- 4.57: picking several cards with a frame ----------
   Kanban: press on an empty place of a column and draw a frame. Gantt: the same with Shift (a plain drag scrolls the
   dates). The cards inside become picked (Ctrl — add to the picked), a bar of bulk actions comes up at the bottom. */
let lasso = null, bulkFromLasso = false;
const lassoItems = zone => (zone === 'kanban' ? $$('#app .kb-card[data-id]') : $$('#gantt .tl-bar[data-bar]'));
const lassoId = el => el.dataset.id || el.dataset.bar;
document.addEventListener('pointerdown', e => {
  if (e.button !== 0 || !canEditFields() || state.drawer || phoneOn()) return;
  const kb = e.target.closest?.('#app .kb-col');
  const gt = e.target.closest?.('#gantt [data-gantt-track]');
  const zone = kb && !e.target.closest('.kb-card, button, a, input, select, summary, .kb-col-h, details') ? 'kanban'
    : gt && e.shiftKey && !e.target.closest('.tl-bar, button') ? 'gantt' : '';
  if (!zone) return;
  e.preventDefault(); e.stopPropagation();
  const box = document.createElement('div');
  box.className = 'lasso';
  document.body.append(box);
  lasso = { zone, x: e.clientX, y: e.clientY, add: e.ctrlKey || e.metaKey, box, hits: [] };
}, true);
document.addEventListener('pointermove', e => {
  if (!lasso) return;
  const l = Math.min(lasso.x, e.clientX), t = Math.min(lasso.y, e.clientY), r = Math.max(lasso.x, e.clientX), b = Math.max(lasso.y, e.clientY);
  Object.assign(lasso.box.style, { left: l + 'px', top: t + 'px', width: r - l + 'px', height: b - t + 'px' });
  lasso.hits = lassoItems(lasso.zone).filter(el => { const x = el.getBoundingClientRect(); return x.right >= l && x.left <= r && x.bottom >= t && x.top <= b; });
  for (const el of lassoItems(lasso.zone)) el.classList.toggle('lasso-hit', lasso.hits.includes(el));
});
document.addEventListener('pointerup', e => {
  if (!lasso) return;
  const { box, hits, add, x, y } = lasso;
  lasso = null; box.remove();
  $$('.lasso-hit').forEach(el => el.classList.remove('lasso-hit'));
  if (Math.abs(e.clientX - x) < 6 && Math.abs(e.clientY - y) < 6) { if (state.bulk && bulkFromLasso) lassoClear(); return; } // a click on the empty place
  const ids = hits.map(lassoId).filter(id => state.tasks.has(id));
  state.bulk = new Set([...(add && state.bulk ? state.bulk : []), ...ids]);
  bulkFromLasso = true;
  renderNow();
  if (ids.length) toast(`Выделено: ${state.bulk.size}. Снизу — что с ними сделать.`);
});
function lassoClear() { state.bulk = null; bulkFromLasso = false; renderNow(); }
// After a render of the Kanban or the Gantt: the picked cards and the bar of actions.
function lassoMark() {
  if (state.tab !== 'kanban' && state.tab !== 'gantt') return;
  if (state.bulk && !state.bulk.size && bulkFromLasso) { state.bulk = null; bulkFromLasso = false; }
  if (!state.bulk?.size) return;
  for (const el of lassoItems(state.tab)) el.classList.toggle('picked', state.bulk.has(lassoId(el)));
  $('#app').insertAdjacentHTML('beforeend', `<div class="bulk-float">${bulkBar().replace('data-act="bulk-clear"', 'data-act="lasso-clear"')}</div>`);
}
onAct({ 'lasso-clear': () => { lassoClear(); } });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && state.bulk && bulkFromLasso && !state.drawer && !document.querySelector('.modal-back')) lassoClear(); });
