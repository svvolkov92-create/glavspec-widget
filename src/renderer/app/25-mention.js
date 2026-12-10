/* ---------- 4.58: «@» in a card's discussion — a list of people as you type; the person gets «Новое для вас» ---------- */
const atSurname = n => String(n || '').replace(/^Пример:\s*/, '').split(/\s+/)[0] || '';
function atBox() { let b = $('#at-pick'); if (!b) { b = document.createElement('div'); b.id = 'at-pick'; b.className = 'menu at-pick'; b.setAttribute('role', 'listbox'); document.body.append(b); } return b; }
function atClose() { $('#at-pick')?.remove(); }
function atCandidates(q) {
  const t = state.tasks.get(state.drawer?.id), w = q.toLowerCase().replace(/ё/g, 'е');
  const near = new Set(t ? [...A.ownersOf(t), ...A.reviewersOf(t, [...state.users.values()], [...state.projects.values()]), ...(t.comments || []).map(c => c.userId)] : []);
  return liveUsers().filter(u => u.id !== state.me?.id && atSurname(u.name).toLowerCase().replace(/ё/g, 'е').startsWith(w))
    .sort((a, b) => near.has(b.id) - near.has(a.id) || a.name.localeCompare(b.name, 'ru')).slice(0, 6);
}
function atUpdate(ta) {
  const upto = ta.value.slice(0, ta.selectionStart), m = upto.match(/(^|\s)@([\p{L}-]{0,20})$/u);
  if (!m) return atClose();
  const list = atCandidates(m[2]);
  if (!list.length) return atClose();
  const b = atBox(), r = ta.getBoundingClientRect();
  b.innerHTML = list.map((u, i) => `<button type="button" class="at-opt${i === 0 ? ' act' : ''}" data-at="${esc(atSurname(u.name))}"><b>${esc(u.name)}</b><span class="hint">${esc(A.roleLabel(u) || '')}</span></button>`).join('');
  b.style.left = `${Math.max(6, r.left)}px`;
  b.style.top = `${Math.max(6, r.top - b.offsetHeight - 4)}px`;
  b.dataset.for = ta.id;
}
function atPick(ta, sur) {
  const pos = ta.selectionStart, upto = ta.value.slice(0, pos).replace(/@([\p{L}-]{0,20})$/u, `@${sur} `);
  ta.value = upto + ta.value.slice(pos);
  ta.setSelectionRange(upto.length, upto.length);
  ta.focus();
  atClose();
}
document.addEventListener('input', e => { if (e.target.id === 'talk-text') atUpdate(e.target); });
document.addEventListener('keydown', e => {
  const b = $('#at-pick');
  if (!b || e.target.id !== b.dataset.for) return;
  const opts = $$('.at-opt', b), i = opts.findIndex(o => o.classList.contains('act'));
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const j = Math.max(0, Math.min(opts.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))); opts.forEach((o, k) => o.classList.toggle('act', k === j)); }
  else if ((e.key === 'Enter' || e.key === 'Tab') && !e.ctrlKey && opts[i]) { e.preventDefault(); e.stopPropagation(); atPick(e.target, opts[i].dataset.at); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); atClose(); }
}, true);
document.addEventListener('mousedown', e => { const o = e.target.closest?.('#at-pick .at-opt'); if (o) { e.preventDefault(); const ta = document.getElementById($('#at-pick').dataset.for); if (ta) atPick(ta, o.dataset.at); } else if (!e.target.closest?.('#at-pick')) atClose(); });
