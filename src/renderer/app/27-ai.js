/* ---------- 4.29: «Настройки → ИИ» — the team's neural network on the Сервер Пульта ---------- */
// The model (e.g. Qwen 8B in Ollama) runs on an office computer with a video card; the Пульт on it is the «AI node»:
// it takes the questions from the server and gives the answers (src-tauri/ui/tauri-core.js aiNodeOf, server/ai-hub.js).
// The GIP turns the node and the cabinet's assistant on; the cabinet's answers come from the project's own data (RAG).
let aiInfoCache = null, aiTestText = '', aiTestAnswer = null;
function aiSectionHtml() {
  if (!api.aiInfo || !A.isGip(state.me)) return '';
  return `<section class="set-sec" data-sec-id="ai" data-sec-label="ИИ"><h3>Нейросеть команды</h3>
    <p class="hint">Своя нейросеть (например, Qwen 8B) на офисном компьютере с видеокартой. Она отвечает заказчикам в кабинете по данным их проекта: не знает ответа или ответ не помог — вопрос уходит ГИПу. Все ответы ИИ видны в «Сообщениях».</p>
    <div id="ai-box"><p class="hint">Загружаем…</p></div></section>`;
}
const aiAgo = iso => { if (!iso) return 'ещё не был на связи'; const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? 'только что' : m < 60 ? `${m} мин назад` : cabTime(iso); };
const AI_NODE_STATE = { off: 'не обслуживает', starting: 'подключается…', ready: 'на связи, ждёт вопросов', busy: 'отвечает…', error: 'ошибка' };
async function fillAiBox() {
  const box = $('#ai-box');
  if (!box) return;
  const r = aiInfoCache = await api.aiInfo().catch(e => ({ ok: false, message: e.message }));
  if (!$('#ai-box')) return;
  if (!r?.ok) { box.innerHTML = `<p class="hint">${esc(r?.message || 'Сервер не ответил.')}</p>`; return; }
  const n = r.here;
  box.innerHTML = `<div class="ai-st"><span class="chip ${r.online ? 'tone-ok' : 'tone-idle'}">${r.online ? 'на связи' : 'не на связи'}</span>
      <span class="hint">${r.online ? `модель ${esc(r.model || '?')} · ${esc(r.node || '')}` : r.hasKey ? `ИИ-узел ${aiAgo(r.lastSeen)}` : 'ИИ-узел не включён'} · ответов ${r.answered || 0}${r.failed ? `, не ответил ${r.failed}` : ''}</span></div>
    <label class="chk"><input type="checkbox" data-act="ai-customer"${r.customer ? ' checked' : ''}> Помощник в кабинете заказчика</label>
    ${r.canNode ? `<div class="ai-node"><div><b>Этот компьютер</b> — <span class="${n.state === 'error' ? 'neg' : 'hint'}">${esc(AI_NODE_STATE[n.state] || n.state)}${n.on && n.served ? ` · ответов ${n.served}` : ''}</span></div>${n.error ? `<div class="neg small">${esc(n.error)}</div>` : ''}
      ${n.on ? `<div class="cab-row"><button class="btn sm" type="button" data-act="ai-node-leave">Перестать обслуживать здесь</button><button class="btn ghostbtn sm" type="button" data-act="ai-node-off">Отключить ИИ-узел совсем</button></div>`
      : `<div class="row-in"><input id="ai-url" value="${esc(n.url)}" placeholder="http://127.0.0.1:11434/v1" title="Адрес нейросети на этом компьютере (Ollama: http://127.0.0.1:11434/v1, LM Studio: http://127.0.0.1:1234/v1)"><input id="ai-model" value="${esc(n.model)}" placeholder="qwen3:8b" title="Имя модели, как его знает программа запуска"></div>
        <div class="cab-row"><button class="btn primary sm" type="button" data-act="ai-node-on">Этот компьютер обслуживает ИИ</button><span class="hint">Пульт проверит нейросеть и подключит её к серверу. ${r.hasKey ? 'Узел на другом компьютере при этом отключится.' : ''}</span></div>`}</div>` : ''}
    <div class="row-in ai-test"><input id="ai-q" maxlength="500" placeholder="Вопрос для проверки: ты на связи?" value="${esc(aiTestText)}"><button class="btn sm" type="button" data-act="ai-test"${r.online ? '' : ' disabled title="Нейросеть не на связи"'}>Проверить</button></div><div id="ai-a" class="${aiTestAnswer && !aiTestAnswer.ok ? 'neg' : 'hint'}">${aiTestAnswer ? esc(aiTestAnswer.ok ? `Ответ: ${aiTestAnswer.text}` : aiTestAnswer.message || 'Нет ответа') : ''}</div>
    <p class="hint">Как поставить нейросеть: установите Ollama (ollama.com), выполните <code>ollama pull qwen3:8b</code> — и нажмите «Этот компьютер обслуживает ИИ». Компьютер и Пульт на нём должны быть включены; пока они выключены, вопросы заказчиков сразу уходят ГИПу.</p>`;
}
onAct({
  'ai-customer': async ({ el }) => { const r = await api.aiCustomer(el.checked); if (!r?.ok) toast(r?.message || 'Не сохранилось', true); else toast(el.checked ? 'Помощник в кабинете включён' : 'Помощник в кабинете выключен — вопросы идут ГИПу'); fillAiBox(); },
  'ai-node-on': async ({ el }) => {
    el.disabled = true; el.textContent = 'Проверяем нейросеть…';
    const r = await api.aiNodeEnable({ url: $('#ai-url')?.value, model: $('#ai-model')?.value });
    if (!r?.ok) { toast(r?.message || 'Не получилось', true); el.disabled = false; el.textContent = 'Этот компьютер обслуживает ИИ'; return; }
    toast('Этот компьютер обслуживает ИИ');
    setTimeout(fillAiBox, 1500);
  },
  'ai-node-leave': async () => { await api.aiNodeLeave(); toast('Этот компьютер больше не обслуживает ИИ'); fillAiBox(); },
  'ai-node-off': async () => { const r = await api.aiNodeDisable(); toast(r?.ok ? 'ИИ-узел отключён: вопросы заказчиков идут ГИПу' : r?.message || 'Не получилось', !r?.ok); fillAiBox(); },
  'ai-test': async ({ el }) => {
    aiTestText = $('#ai-q')?.value || '';
    el.disabled = true; $('#ai-a').textContent = 'Ждём ответ…';
    aiTestAnswer = await api.aiTest(aiTestText);
    el.disabled = false;
    fillAiBox(); // the window may have been redrawn meanwhile: the answer is kept and shown again
  },
});
