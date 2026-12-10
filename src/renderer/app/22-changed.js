/* ---------- 4.58: «Что изменилось с прошлого раза» ----------
   When a card is opened again, the fields others changed since your last look (on this computer) are lit, with
   «было … · кто, когда». Taken from the journal; the first look at a card lights nothing. */
let lastSeen = loadLocal('lastSeen', {}) || {};
const CHG_FIELD = { finish: '#t-finish', start: '#t-start', ownerId: '#t-owner', contractorId: '#t-exec-q', status: '.status-ro', readiness: '#t-ready', note: '#t-note', budget: '#t-budget', sections: '[name="marksExtra"]', title: '#t-title', projectId: '#t-project' };
async function markChanges(id) {
  const me = state.me?.id, key = `${me}:${id}`, prev = lastSeen[key];
  lastSeen[key] = new Date().toISOString();
  const keys = Object.keys(lastSeen);
  if (keys.length > 600) for (const k of keys.sort((a, b) => lastSeen[a].localeCompare(lastSeen[b])).slice(0, keys.length - 500)) delete lastSeen[k];
  saveLocal('lastSeen', lastSeen);
  if (!prev) return;
  let list = [];
  try { list = (await api.getJournal(prev)).filter(e => e.col === 'tasks' && e.id === id && e.ts > prev && !e.undo && e.user !== state.me?.name); } catch { return; }
  if (state.drawer?.id !== id || !list.length) return;
  const byField = new Map();
  for (const e of list.sort((a, b) => a.ts.localeCompare(b.ts))) for (const c of e.changes || []) {
    if (!CHG_FIELD[c.f]) continue;
    const was = byField.get(c.f);
    byField.set(c.f, { label: c.label, from: was ? was.from : c.from, to: c.to, user: e.user, ts: e.ts });
  }
  if (!byField.size) return;
  const when = ts => { const d = new Date(ts), today = todayStr(); return todayStr(d) === today ? `сегодня ${d.toTimeString().slice(0, 5)}` : todayStr(d) === addDays(today, -1) ? 'вчера' : fmtDate(todayStr(d)); };
  for (const [f, x] of byField) {
    const el = $(`#dform ${CHG_FIELD[f].split(', ').join(', #dform ')}`);
    const box = el?.closest('.f, .exec-pick, fieldset');
    if (!box || box.querySelector('.chg-chip')) continue;
    box.classList.add('changed');
    const chip = document.createElement('span');
    chip.className = 'chg-chip';
    chip.textContent = `${x.from !== undefined && f !== 'note' ? `было ${x.from}` : 'изменено'} · ${x.user || 'кто-то'}, ${when(x.ts)}`;
    chip.title = `${x.label}: ${x.from ?? '—'} → ${x.to ?? '—'}`;
    (box.querySelector('label, .lbl, legend') || box.firstChild)?.after(chip);
    const closed = box.closest('details:not([open])'); if (closed) closed.open = true;
  }
  const head = $('#dform .drawer-b');
  if (head && !$('#chg-note')) head.insertAdjacentHTML('afterbegin', `<div class="note-box chg-note" id="chg-note">С вашего прошлого просмотра (${esc(when(prev))}) изменили: <b>${esc([...byField.values()].map(x => x.label.toLowerCase()).join(', '))}</b> — подсвечено ниже.</div>`);
}
