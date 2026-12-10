/* ---------- 4.57: reactions under card comments and chat messages — 👍 принято, 👀 видел, ✅ сделано ----------
   One press puts yours, the same press takes it back; hover shows who. «＋» opens the three to choose from. */
const RX_IC = { ok: '👍', seen: '👀', done: '✅' };
function reactRow(scope, id, mid, reactions, pending = false) {
  if (pending || !mid) return '';
  const me = state.me?.id, r = reactions || {};
  const who = ids => ids.map(x => state.users.get(x)?.name || 'кто-то').join(', ');
  const chips = A.REACTIONS.filter(k => (r[k] || []).length).map(k => { const ids = r[k], mine = ids.includes(me);
    return `<button class="rx${mine ? ' on' : ''}" type="button" data-act="rx" data-scope="${scope}" data-id="${esc(id)}" data-mid="${esc(mid)}" data-kind="${k}" aria-pressed="${mine}" title="${esc(`${A.REACTION_LABEL[k]}: ${who(ids)}${mine ? ' · нажмите, чтобы убрать' : ''}`)}">${RX_IC[k]} <span class="num">${ids.length}</span></button>`; }).join('');
  const pick = A.REACTIONS.map(k => `<button class="rx-opt" type="button" data-act="rx" data-scope="${scope}" data-id="${esc(id)}" data-mid="${esc(mid)}" data-kind="${k}" title="${esc(A.REACTION_LABEL[k])}">${RX_IC[k]}<span class="rx-l">${esc(A.REACTION_LABEL[k].split(' ')[1])}</span></button>`).join('');
  return `<div class="rx-row">${chips}<button class="rx-add" type="button" data-act="rx-more" title="Отметить: принято, видел, сделано" aria-label="Добавить отметку">＋</button><span class="rx-pick" hidden>${pick}</span></div>`;
}
async function react(el) {
  const { scope, id, mid, kind } = el.dataset;
  const res = scope === 'chat' ? await api.chatReact(id, mid, kind) : await api.reactComment(id, mid, kind);
  if (!res?.ok) return toast(res?.message || 'Не удалось отметить.', true);
  await refresh();
  if (scope === 'task') renderTalk();
  renderMsg();
}
onAct({
  'rx': ({ el }) => { react(el); },
  'rx-more': ({ el }) => { const p = el.nextElementSibling; if (p) p.hidden = !p.hidden; },
});
