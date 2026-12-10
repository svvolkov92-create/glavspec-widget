/* ---------- 4.58: personal marks on this computer — ★ favourites (11) and «Напомнить мне» (10); «Создать похожую» (12) ---------- */
let favs = new Set(loadLocal('favs', []));
let snoozes = loadLocal('snooze', {}) || {}; // task id → ГГГГ-ММ-ДД: out of «Мой день» until that day
const isFav = (kind, id) => favs.has(`${kind}:${id}`);
function toggleFav(kind, id) {
  const k = `${kind}:${id}`;
  if (favs.has(k)) favs.delete(k); else favs.add(k);
  saveLocal('favs', [...favs]);
  toast(favs.has(k) ? '★ В избранном — первым в «Моём дне» и в поиске' : 'Убрано из избранного');
  renderNow();
  for (const el of $$(`.fav-star[data-kind="${kind}"][data-id="${CSS.escape(id)}"]`)) el.outerHTML = favStar(kind, id); // the open card is not re-rendered
}
const favStar = (kind, id) => `<button class="fav-star${isFav(kind, id) ? ' on' : ''}" type="button" data-act="fav" data-kind="${kind}" data-id="${esc(id)}" aria-pressed="${isFav(kind, id)}" title="${isFav(kind, id) ? 'Убрать из избранного' : 'В избранное — первым в «Моём дне» и в поиске Ctrl+K'}">${isFav(kind, id) ? '★' : '☆'}</button>`;
const snoozedNow = t => !!(t && snoozes[t.id] && snoozes[t.id] > state.today);
const snoozeDue = () => Object.entries(snoozes).filter(([id, d]) => d <= state.today && state.tasks.has(id) && state.tasks.get(id).status !== 'done').map(([id, d]) => ({ t: state.tasks.get(id), d }));
function setSnooze(id, day) {
  if (day) snoozes[id] = day; else delete snoozes[id];
  // Dropped: the cards that are gone or accepted.
  for (const k of Object.keys(snoozes)) if (!state.tasks.has(k) || state.tasks.get(k).status === 'done') delete snoozes[k];
  saveLocal('snooze', snoozes);
  renderNow();
}
function nextMonday(iso) { const d = new Date(iso + 'T00:00:00'); const add = ((8 - d.getDay()) % 7) || 7; return addDays(iso, add); }
async function askSnooze(t) {
  const opts = [['Завтра', nextWorkDay(state.today)], ['В понедельник', nextMonday(state.today)], ['Через неделю', addDays(state.today, 7)]];
  const { root, close } = openModal(`<div class="modal" role="dialog" aria-modal="true" aria-labelledby="sn-t"><h2 id="sn-t">Напомнить: ${esc(marksText(t))}</h2>
    <p class="hint">Карточка уйдёт из «Моего дня» и вернётся в выбранный день с пометкой «напоминание». Помнит этот компьютер.</p>
    <div class="row-in">${opts.map(([l, d]) => `<button class="btn" type="button" data-sn="${d}">${l} <span class="hint">${fmtDate(d)}</span></button>`).join('')}</div>
    <div class="row-in"><input type="date" id="sn-date" value="${addDays(state.today, 3)}" min="${addDays(state.today, 1)}"><button class="btn primary" type="button" data-sn="pick">Напомнить в этот день</button></div>
    <div class="modal-f">${snoozes[t.id] ? '<button class="btn ghostbtn" type="button" data-sn="off">Не напоминать</button>' : ''}<button class="btn" type="button" data-m="cancel">Отмена</button></div></div>`);
  root.addEventListener('click', e => {
    const v = e.target.closest('[data-sn]')?.dataset.sn;
    if (!v) return;
    const day = v === 'pick' ? root.querySelector('#sn-date').value : v === 'off' ? '' : v;
    if (v === 'pick' && !(isDate(day) && day > state.today)) return toast('Выберите день после сегодняшнего.', true);
    close();
    setSnooze(t.id, day);
    toast(day ? `Напомню ${fmtDate(day)} — до тех пор карточки нет в «Моём дне»` : 'Напоминание снято');
  });
}
// «Создать похожую»: the same project, sections, people; dates go right after this one, as long as it.
function createSimilar(t) {
  const dur = isDate(t.start) && isDate(t.finish) ? Math.max(0, dayNum(t.finish) - dayNum(t.start)) : 14;
  const start = isDate(t.finish) ? nextWorkDay(t.finish) : state.today;
  const draft = { sections: [...sectionsOf(t)], title: t.title || '', ownerId: t.ownerId || '', execUserId: t.execUserId || '', contractorId: t.contractorId || '', coExecRef: t.coExecRef || '', coOwnerIds: [...(t.coOwnerIds || [])], profileOk: !!t.profileOk, start, finish: addDays(start, dur), kind: t.kind === 'assign' ? 'assign' : undefined };
  if (!draft.kind) delete draft.kind;
  openTask(null, { projectId: t.projectId, draft });
  toast('Похожая карточка: поправьте уточнение и сроки, затем «Сохранить»');
  setTimeout(() => { const el = $('#t-title'); el?.closest('details')?.setAttribute('open', ''); el?.focus(); el?.select?.(); }, 60);
}
onAct({
  'fav': ({ el }) => { toggleFav(el.dataset.kind, el.dataset.id); },
  'cm-fav': ({ el }) => { closeCardMenu(); toggleFav('t', el.dataset.id); },
  'cm-snooze': ({ el }) => { closeCardMenu(); const t = state.tasks.get(el.dataset.id); if (t) askSnooze(t); },
  'cm-similar': ({ el }) => { closeCardMenu(); const t = state.tasks.get(el.dataset.id); if (t) createSimilar(t); },
  'snooze-done': ({ el }) => { setSnooze(el.dataset.id, ''); },
});
