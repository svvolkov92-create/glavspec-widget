/* ---------- 4.51: the team's neural network over MCP (server/mcp.js) ---------- */
// «Настройки → ИИ по MCP»: personal keys for a program (LM Studio and the like) that reads the projects with the
// person's rights; the GIP turns MCP on. What the network proposes waits in «Мой день → Сначала это» for the project's
// GIP: «Принять» writes it through the usual rules, «Отклонить» drops it.
let mcpFresh = null; // { name, token } — a new key, shown once until the section is redrawn
const aiProposals = () => state.remote?.server?.mcp?.proposals || [];
const AI_PROP_KIND = { task: 'новая карточка', deadline: 'новый срок', comment: 'комментарий' };
function aiProposalRows() {
  return aiProposals().slice(0, 8).map(x => `<div class="day-row ai-prop"><span class="chip tone-review">ИИ: ${esc(AI_PROP_KIND[x.kind] || 'предложение')}</span>
    <button class="linkbtn day-t" type="button" data-act="${x.taskId ? 'open-task' : 'project-page'}" data-id="${esc(x.taskId || x.projectId)}" title="${esc(x.why ? 'Зачем: ' + x.why : '')}">${esc(x.text)}<span class="hint"> — ${esc(x.by)} через «${esc(x.via)}»${x.why ? ` · ${esc(x.why.slice(0, 120))}` : ''}</span></button><span class="spacer"></span>
    ${x.canDecide ? `<button class="btn okbtn sm" type="button" data-act="ai-prop" data-id="${esc(x.id)}" data-v="1">Принять</button><button class="btn ghostbtn sm" type="button" data-act="ai-prop" data-id="${esc(x.id)}" data-v="0">Отклонить</button>` : '<span class="hint">ждёт ГИПа</span>'}</div>`);
}

function mcpSectionHtml() {
  if (!api.mcpCall || !state.remote) return '';
  return `<section class="set-sec" data-sec-id="mcp" data-sec-label="ИИ по MCP"><h3>Своя нейросеть по MCP</h3>
    <p class="hint">Программа с нейросетью (например, LM Studio) подключается к Серверу Пульта по протоколу MCP и видит проекты и карточки так же, как вы: ваши права, без денег, если их нет у вас. Сама она ничего не меняет — предлагает новую карточку, перенос срока или комментарий, а принимает их ГИП проекта в «Моём дне».</p>
    <div id="mcp-box"><p class="hint">Загружаем…</p></div></section>`;
}
const mcpAgo = iso => (iso ? `был на связи ${aiAgo(iso)}` : 'ещё не подключался');
async function fillMcpBox() {
  const box = $('#mcp-box');
  if (!box) return;
  const r = await api.mcpCall('mcpTokens').catch(e => ({ ok: false, message: e.message }));
  if (!$('#mcp-box')) return;
  if (!r?.ok) { box.innerHTML = `<p class="hint">${esc(r?.message || 'Сервер не ответил.')}</p>`; return; }
  const gip = A.isGip(state.me), url = r.url || `${state.remote?.url || 'https://pult.ваш-домен'}/mcp`;
  const row = (t, who) => `<div class="cols-row"><span>${esc(t.name)}${who ? ` <span class="hint">· ${esc(t.who)}</span>` : ''}</span><span class="hint">с ${fmtDate(t.created.slice(0, 10))} · ${esc(mcpAgo(t.used))}</span><span class="spacer"></span><button class="btn ghostbtn sm" type="button" data-act="mcp-del" data-id="${esc(t.id)}">Удалить</button></div>`;
  const conf = tok => JSON.stringify({ mcpServers: { pult: { url, headers: { Authorization: `Bearer ${tok}` } } } }, null, 2);
  box.innerHTML = `${gip ? `<label class="chk"><input type="checkbox" data-act="mcp-switch"${r.on ? ' checked' : ''}> MCP на сервере включён</label>` : r.on ? '' : '<p class="hint">ГИП ещё не включил MCP на сервере.</p>'}
    ${r.on ? `<div class="cab-row"><button class="btn primary sm" type="button" data-act="mcp-new">Новый ключ подключения…</button><span class="hint">Адрес: <code>${esc(url)}</code></span></div>` : ''}
    ${mcpFresh ? `<div class="mcp-fresh"><p><b>Ключ «${esc(mcpFresh.name)}»</b> — скопируйте его сейчас: больше он показан не будет. Это пропуск в Пульт с вашими правами — не пересылайте его.</p>
      <textarea readonly rows="9" id="mcp-conf">${esc(conf(mcpFresh.token))}</textarea>
      <div class="cab-row"><button class="btn sm" type="button" data-act="mcp-copy">Скопировать настройку</button><span class="hint">Вставьте её в файл mcp.json программы с нейросетью (в LM Studio он открывается из её настроек MCP).</span></div></div>` : ''}
    ${r.tokens.length ? `<h4>Мои подключения</h4>${r.tokens.map(t => row(t)).join('')}` : ''}
    ${gip && r.all?.some(t => t.userId !== state.me?.id) ? `<h4>Подключения команды</h4>${r.all.filter(t => t.userId !== state.me?.id).map(t => row(t, true)).join('')}` : ''}`;
}
onAct({
  'mcp-switch': async ({ el }) => {
    const r = await api.mcpCall('mcpSwitch', el.checked);
    toast(r?.ok ? (r.on ? 'MCP включён: каждый может создать свой ключ' : 'MCP выключен: ключи не работают, пока его снова не включат') : r?.message || 'Не сохранилось', !r?.ok);
    fillMcpBox();
  },
  'mcp-new': async () => {
    const name = await askText('Новый ключ подключения', 'Для какой программы', 'LM Studio на моём ПК');
    if (name === null || name === undefined) return;
    const r = await api.mcpCall('mcpTokenNew', name.trim() || 'ИИ');
    if (!r?.ok) { toast(r?.message || 'Не получилось', true); return; }
    mcpFresh = { name: name.trim() || 'ИИ', token: r.token };
    fillMcpBox();
  },
  'mcp-copy': async () => { const t = $('#mcp-conf'); if (!t) return; t.select(); try { await navigator.clipboard.writeText(t.value); toast('Настройка скопирована'); } catch { document.execCommand('copy'); } },
  'mcp-del': async ({ el }) => {
    const r = await api.mcpCall('mcpTokenDel', el.dataset.id);
    toast(r?.ok ? 'Подключение удалено: программа больше не войдёт с этим ключом' : r?.message || 'Не получилось', !r?.ok);
    mcpFresh = null;
    fillMcpBox();
  },
  'ai-prop': async ({ el }) => {
    el.disabled = true;
    const yes = el.dataset.v === '1';
    const r = await api.mcpCall('aiProposalDecide', el.dataset.id, yes);
    if (!r?.ok) { el.disabled = false; toast(r?.message || 'Не получилось', true); return; }
    toast(yes ? 'Принято — изменение записано' : 'Предложение отклонено');
    await refresh();
  },
});
