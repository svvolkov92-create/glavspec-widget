/* ---------- 4.57: «Сейчас открыто у …» — who else has this card open (with the Сервер Пульта) ----------
   Every 15 s while a card is open the Пульт tells the server «I am here» (and whether the card has unsaved edits)
   and shows the others in a line under the card's title. Closing the card says «gone». */
let presTimer = 0, presTask = '', presOthers = [];
const presOn = () => !!state.remote?.url && !SOLO?.kind?.startsWith?.('tray');
const presEditing = () => !!(state.dirtyBase && formSnapshot() !== state.dirtyBase);
async function presencePing() {
  const id = state.drawer?.kind === 'task' ? state.drawer.id : '';
  if (!presOn()) return;
  if (id !== presTask) { presTask = id; presOthers = []; }
  if (!id) return;
  const r = await api.serverCall('presence', id, presEditing()).catch(() => null);
  if (!r?.ok || state.drawer?.id !== id) return;
  presOthers = Array.isArray(r.others) ? r.others : [];
  renderPresence();
}
function presenceStart() {
  clearInterval(presTimer);
  if (!presOn() || state.drawer?.kind !== 'task' || !state.drawer.id) return;
  presencePing();
  presTimer = setInterval(() => { if (document.visibilityState === 'visible') presencePing(); }, 15000);
}
function presenceStop() {
  clearInterval(presTimer); presTimer = 0;
  if (presTask && presOn()) api.serverCall('presence', '', false).catch(() => null);
  presTask = ''; presOthers = [];
}
function renderPresence() {
  const head = $('#dform .drawer-h');
  if (!head) return;
  let box = $('#presence');
  if (!box) { box = document.createElement('div'); box.id = 'presence'; box.className = 'presence'; head.after(box); }
  const list = presOthers;
  box.hidden = !list.length;
  if (!list.length) { box.innerHTML = ''; return; }
  const edit = list.filter(x => x.editing);
  box.innerHTML = `<span class="pr-l">Сейчас открыто у</span>${list.map(x => `<span class="pr-who${x.editing ? ' editing' : ''}" title="${esc(x.editing ? `${x.name} меняет эту карточку и ещё не сохранил` : `${x.name} смотрит эту карточку`)}"><i class="pr-av" aria-hidden="true">${esc(initials(x.name))}</i>${esc(x.name)}${x.editing ? ' — <b>редактирует</b>' : ''}</span>`).join('')}
    ${edit.length ? `<div class="pr-warn">${esc(edit.map(x => x.name).join(', '))} ${edit.length > 1 ? 'сейчас меняют' : 'сейчас меняет'} эту карточку. Ваши правки сохранятся, но могут пересечься — Пульт спросит, чьё оставить.
      <button class="btn xs" type="button" data-act="msg-direct" data-id="${esc(edit[0].userId)}">Написать ${edit.length > 1 ? esc(edit[0].name) : 'ему'}</button></div>` : ''}`;
}
