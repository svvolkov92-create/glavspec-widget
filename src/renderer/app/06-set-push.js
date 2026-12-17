/* ---------- 4.90: «Настройки → Уведомления» — push notifications on this device (the web version) ---------- */
// On at once after the browser allows them (server/web/web-api.js); here they are turned off or on for this device,
// and the person chooses what comes: personal messages and @-mentions or every chat message, tasks, customers.
// Only the web version has them: the desktop's bridge answers any name (a Proxy), so «api.pushState» alone says nothing.
const pushHere = () => document.documentElement.classList.contains('web') && typeof api.pushState === 'function';
function pushSectionHtml() {
  if (!pushHere()) return '';
  return `<section class="set-sec" data-sec-id="push" data-sec-label="Уведомления"><h3>Пуш-уведомления</h3>
    <p class="hint">Приходят на этот телефон или в этот браузер, даже когда Пульт закрыт. Когда Пульт открыт перед глазами, их нет — всё видно на счётчиках.</p>
    <div id="push-box">${pushBoxCache || '<p class="hint">Проверяем…</p>'}</div></section>`;
}
let pushBoxCache = '';
async function fillPushBox() {
  if (!$('#push-box') || !pushHere()) return;
  const [st, pr] = await Promise.all([api.pushState().catch(() => null), api.pushPrefs().catch(() => null)]);
  const box = $('#push-box');
  if (!box || !st) return;
  const p = pr?.prefs || { chats: 'direct', tasks: true, cust: true };
  let head;
  if (!st.supported) head = `<p class="hint">${esc(st.hint || 'Этот браузер не умеет пуш-уведомления.')}</p>`;
  else if (st.permission === 'denied') head = '<p class="hint">Уведомления для этого сайта запрещены в браузере. Разрешите их в настройках сайта (значок замка у адреса) и нажмите «Включить».</p><div class="cab-row"><button class="btn sm" type="button" data-act="push-on">Включить</button></div>';
  else if (st.on) head = '<div class="cab-row"><span class="chip tone-ok">включены на этом устройстве</span><button class="btn sm" type="button" data-act="push-test">Проверить</button><button class="btn ghostbtn sm" type="button" data-act="push-off">Выключить здесь</button></div>';
  else head = `<div class="cab-row"><span class="chip tone-idle">выключены на этом устройстве</span><button class="btn primary sm" type="button" data-act="push-on">Включить</button></div>${st.off ? '' : '<p class="hint">Браузер спросит разрешение — ответьте «Разрешить».</p>'}`;
  const seg = [['direct', 'Личные и @упоминания'], ['all', 'Все сообщения чатов'], ['off', 'Не присылать']];
  const kinds = pr?.ok ? `<div class="vm-sec"><span class="vm-h">Чаты</span><div class="seg">${seg.map(([k, l]) => `<button class="btn sm${p.chats === k ? ' on' : ''}" type="button" data-act="push-chats" data-v="${k}">${l}</button>`).join('')}</div></div>
    <label class="chk"><input type="checkbox" data-act="push-kind" data-k="tasks"${p.tasks ? ' checked' : ''}> Задачи: поручили, вернули, ждут вашей проверки, новое в обсуждении</label>
    ${cab?.allowed && A.canUseCabinet(state.me) ? `<label class="chk"><input type="checkbox" data-act="push-kind" data-k="cust"${p.cust ? ' checked' : ''}> Сообщения заказчиков из кабинета</label>` : ''}
    <p class="hint">Что присылать — одно на все ваши устройства${pr.devices?.length ? `; уведомления включены: ${esc(pr.devices.map(d => d.device).join(', '))}` : ''}.</p>` : `<p class="hint">${esc(pr?.message || 'Сервер не ответил — что присылать, выберете позже.')}</p>`;
  pushBoxCache = head + kinds;
  box.innerHTML = pushBoxCache;
}
onAct({
  'push-on': async () => { const r = await api.pushSet(true); toast(r?.ok ? 'Уведомления включены на этом устройстве' : r?.message || 'Не получилось включить', !r?.ok); fillPushBox(); },
  'push-off': async () => { await api.pushSet(false); toast('Уведомления на этом устройстве выключены'); fillPushBox(); },
  'push-test': async () => { const r = await api.pushTest(); toast(r?.ok ? 'Проверка отправлена — сверните Пульт, через пару секунд придёт' : r?.message || 'Не отправилось', !r?.ok); },
  'push-chats': async ({ el }) => { await api.pushPrefs({ chats: el.dataset.v }); fillPushBox(); },
  'push-kind': async ({ el }) => { await api.pushPrefs({ [el.dataset.k]: !!el.checked }); fillPushBox(); },
});
