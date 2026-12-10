/* ---------- 4.57: card tables from the keyboard ----------
   ↑ ↓ or J K — along the rows, Enter — open, S — status, D — finish, A — executor, X — tick for bulk actions,
   Esc — drop the highlight. Keys by their place on the keyboard, so the Russian layout works too. */
let kbRow = '';
const kbRows = () => $$('#app tr.row[data-act="open-task"][data-id]').filter(r => r.offsetParent);
function kbMark(scroll = true) {
  $$('#app tr.kb-cur').forEach(r => r.classList.remove('kb-cur'));
  if (!kbRow) return;
  const r = kbRows().find(x => x.dataset.id === kbRow);
  if (!r) { kbRow = ''; return; }
  r.classList.add('kb-cur');
  if (scroll) r.scrollIntoView({ block: 'nearest' });
}
function kbMove(d) {
  const rows = kbRows();
  if (!rows.length) return false;
  const i = rows.findIndex(r => r.dataset.id === kbRow);
  const j = i < 0 ? (d > 0 ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, i + d));
  kbRow = rows[j].dataset.id;
  kbMark();
  if (document.activeElement?.matches?.('button, a')) document.activeElement.blur(); // Enter now opens the row, not the last pressed button
  return true;
}
function kbCell(field) {
  const td = kbRows().find(x => x.dataset.id === kbRow)?.querySelector(`td[data-edit="${field}"]`);
  if (!td) { toast(field === 'status' ? 'Статус этой карточки здесь не меняется.' : 'Этот столбец скрыт или вам его не изменить. «⚙ Столбцы» — показать.', true); return; }
  startCellEdit(td);
}
document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
  if (e.target.matches?.('input, textarea, select, [contenteditable]')) return;
  if ((e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') && e.target.matches?.('button, a, [role="button"]')) return; // the focused button keeps its Enter
  if (state.drawer || SOLO || state.win.compact || phoneOn() || document.querySelector('.modal-back, .palette-back, .help-modal') || e.target.closest?.('.msg-panel, .mc-chat')) return;
  const code = e.code;
  if (code === 'ArrowDown' || code === 'KeyJ' || code === 'ArrowUp' || code === 'KeyK') {
    if ((code === 'ArrowDown' || code === 'ArrowUp') && !kbRow && !kbRows().length) return;
    if (kbMove(code === 'ArrowDown' || code === 'KeyJ' ? 1 : -1)) e.preventDefault();
    return;
  }
  if (!kbRow || !kbRows().some(r => r.dataset.id === kbRow)) return;
  if (code === 'Enter' || code === 'NumpadEnter') { e.preventDefault(); openTask(kbRow); return; }
  if (code === 'Escape') { kbRow = ''; kbMark(false); return; }
  if (code === 'KeyS') { e.preventDefault(); kbCell('status'); return; }
  if (code === 'KeyD') { e.preventDefault(); kbCell('finish'); return; }
  if (code === 'KeyA') { e.preventDefault(); kbCell('contractor'); return; }
  if (code === 'KeyX' && canEditFields()) {
    e.preventDefault();
    if (!state.bulk) state.bulk = new Set();
    if (state.bulk.has(kbRow)) state.bulk.delete(kbRow); else state.bulk.add(kbRow);
    renderNow();
  }
});
// A click on a row moves the highlight there, so the keys go on from it.
document.addEventListener('pointerdown', e => { const r = e.target.closest?.('#app tr.row[data-act="open-task"][data-id]'); if (r) { kbRow = r.dataset.id; kbMark(false); } }, true);
