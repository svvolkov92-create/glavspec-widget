/* ---------- 4.56: «Запуск мастерской» in «Мой день» of the GIP — what to set up after the server, each step leads there ----------
   The server, accounts, updates and the cabinet are asked in the background (at most every 5 minutes); the card hides
   itself when every step is done, or by «Скрыть» (remembered on this computer). */
let launchInfo = null, launchAt = 0, launchBusy = false;
async function launchRefresh(force = false) {
  if (launchBusy || (!force && Date.now() - launchAt < 5 * 60 * 1000)) return;
  launchBusy = true;
  try {
    const remote = !!state.remote?.url;
    const [acc, upd, legal] = await Promise.all([
      remote ? api.serverCall('accounts').catch(() => null) : null,
      remote ? api.serverCall('updStatus').catch(() => null) : null,
      cab?.url && api.cabinetLegal ? api.cabinetLegal().catch(() => null) : null,
    ]);
    launchInfo = { remote, acc: acc?.ok ? acc.accounts : null, token: upd?.ok ? !!upd.token : null, legal: legal?.ok ? !!legal.ready : null };
    launchAt = Date.now();
  } finally { launchBusy = false; }
  // Only the card itself is redrawn: a whole render would drop the introduction's highlight and the like.
  const slot = $('#launch-slot'); if (slot) slot.innerHTML = launchInner();
}
function launchSteps() {
  const info = launchInfo || {};
  const team = liveUsers().filter(u => !u.demo);
  const staff = team;
  const noRate = staff.filter(u => !(Number(u.rate) > 0) && !(Array.isArray(u.rates) && u.rates.some(r => Number(r.rate) > 0)));
  const projects = liveProjects().filter(p => !p.demo && !p.archived);
  const noBase = projects.filter(p => !baselinesOf(p).length);
  const accs = (info.acc || []).filter(a => team.some(u => u.id === a.userId));
  const invited = accs.filter(a => a.login || a.invite).length;
  const steps = [
    { done: !!info.remote, label: 'База на сервере', hint: 'вся команда работает с одними данными', act: 'data-act="server"' },
    info.remote ? { done: info.token === true, unknown: info.token === null, label: 'Обновления с GitHub', hint: 'Пульт у всех обновляется сам', act: 'data-act="server"' } : null,
    info.remote ? { done: info.acc ? accs.length > 0 && invited === accs.length : false, unknown: !info.acc, label: `Люди приглашены${info.acc ? ` (${invited} из ${accs.length})` : ''}`, hint: 'у каждого свой логин', act: 'data-act="server"' } : null,
    A.canSeeCost(state.me) ? { done: !!staff.length && !noRate.length, label: `Ставки у всех штатных${noRate.length ? ` (нет у ${noRate.length})` : ''}`, hint: 'для себестоимости', act: noRate[0] ? `data-act="open-user" data-id="${esc(noRate[0].id)}"` : 'data-act="tab" data-id="people"' } : null,
    projects.length ? { done: !noBase.length, label: `Базовый план по проектам${noBase.length ? ` (нет у ${noBase.length})` : ''}`, hint: 'чтобы видеть сдвиг сроков', act: noBase[0] ? `data-act="project-gantt" data-id="${esc(noBase[0].id)}"` : 'data-act="tab" data-id="gantt"' } : null,
    cab?.url ? { done: info.legal === true, unknown: info.legal === null, label: 'Кабинет: согласие и политика', hint: 'без них заказчик не войдёт', act: 'data-act="cab-legal"' } : null,
  ].filter(Boolean);
  return steps;
}
function launchCardHtml() {
  if (!A.isGip(state.me) || SOLO || loadLocal('launchHide', false)) return '';
  launchRefresh();
  return `<div id="launch-slot">${launchInner()}</div>`;
}
function launchInner() {
  if (!launchInfo || !A.isGip(state.me) || loadLocal('launchHide', false)) return '';
  const steps = launchSteps(), done = steps.filter(s => s.done).length;
  if (!steps.length || done === steps.length) return '';
  return `<section class="panel launch"><div class="panel-h"><h3>Запуск мастерской</h3><span class="meta">${done} из ${steps.length}</span><span class="spacer"></span><button class="btn ghostbtn sm" type="button" data-act="launch-hide" title="Убрать карточку с «Моего дня»">Скрыть</button></div>
    <div class="launch-bar"><i style="width:${Math.round((done / steps.length) * 100)}%"></i></div>
    <ol class="launch-list">${steps.map(s => `<li class="${s.done ? 'done' : ''}"><span class="launch-ic" aria-hidden="true">${s.done ? '✓' : '○'}</span>${s.done ? `<span>${esc(s.label)}</span>` : `<button class="linkbtn" type="button" ${s.act}>${esc(s.label)} →</button>`}<span class="hint">${s.unknown ? 'сервер не ответил — проверим позже' : esc(s.hint)}</span></li>`).join('')}</ol></section>`;
}
onAct({ 'launch-show': () => { saveLocal('launchHide', false); launchAt = 0; renderNow(); toast('«Запуск мастерской» снова в «Моём дне».'); },
  'launch-hide': () => { saveLocal('launchHide', true); renderNow(); toast('«Запуск мастерской» скрыт. Вернуть: «Настройки» → «Внешний вид».'); } });
