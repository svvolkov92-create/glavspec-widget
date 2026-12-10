/* ---------- 4.58: recurring cards — a monthly report of the author's supervision, a weekly meeting ----------
   «Повторять» on the card: when it is accepted, the next one is made with the dates moved by the period. */
const REPEAT = { week: 'каждую неделю', month: 'каждый месяц', quarter: 'каждый квартал' };
function repeatAdd(iso, kind) {
  if (!isDate(iso)) return iso || '';
  if (kind === 'week') return addDays(iso, 7);
  const d = new Date(iso + 'T00:00:00'), day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + (kind === 'quarter' ? 3 : 1));
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return todayStr(d);
}
const repeatField = t => `<div class="f"><label for="t-repeat">Повторять</label><select id="t-repeat" name="repeat">${[['', 'не повторять'], ...Object.entries(REPEAT)].map(([k, l]) => `<option value="${k}"${(t.repeat || '') === k ? ' selected' : ''}>${l}</option>`).join('')}</select><span class="hint">Принята — Пульт сам создаст следующую с новыми сроками.</span></div>`;
// After acceptance: the next card of a recurring one (once — the accepted card remembers it).
async function afterAccept(id) {
  const t = state.tasks.get(id);
  if (!t || t.status !== 'done' || !REPEAT[t.repeat] || t.repeatNext) return;
  const nid = newId(), now = new Date().toISOString();
  const next = {
    projectId: t.projectId, sections: [...sectionsOf(t)], section: sectionsOf(t).join(', '), title: t.title || '', note: t.note || '', folder: t.folder || '',
    ownerId: t.ownerId || '', execUserId: t.execUserId || '', contractorId: t.contractorId || '', coExecRef: t.coExecRef || '', coOwnerIds: [...(t.coOwnerIds || [])], profileOk: !!t.profileOk,
    start: repeatAdd(t.start, t.repeat), finish: repeatAdd(t.finish, t.repeat), status: 'not_started', repeat: t.repeat, repeatFrom: t.id,
    budget: t.budget || 0, milestones: [], plan: [], payments: [], dependsOn: [], history: [{ ts: now, date: todayStr(), type: 'status', from: null, to: 'not_started', note: `повтор «${marksText(t)}» (${REPEAT[t.repeat]})` }], createdAt: now,
  };
  if (await write([op.set('tasks', nid, next), op.update('tasks', t.id, { repeatNext: nid })], `${marksText(t)}: следующая — до ${fmtDate(next.finish)}`))
    toast(`↻ Создана следующая: ${marksText(t)} до ${fmtDate(next.finish)}`, false, { label: 'Открыть', run: () => openTask(nid) });
}
