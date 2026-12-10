/* ---------- 4.47: hours, rates and the cost of a section (card «Часы и окупаемость», project «Себестоимость») ---------- */
// A person's rate, ₽ per hour (set by the GIP in «Люди»; seen only with the budget).
// 4.54: the rate on the day of the work (the history of rates); without a day — today's.
const rateOf = (userId, day) => L.rateAt(state.users.get(userId), day || state.today);
// The planned hours are priced by the executor's rate (staff), else the responsible's.
const planRateOf = t => rateOf(t.execUserId) || rateOf(t.ownerId) || 0;
const econOf = t => L.economics(t, rateOf, planRateOf(t));
const rub = n => `${money(Math.round(Number(n) || 0))}`;
const hrs = h => L.fmtHours(h || 0);
const pctTxt = n => (n === null || n === undefined ? '—' : `${n}%`);

// The fields saved with the card: the plan of hours and (with the budget) the share of the customer's contract.
function taskHoursPanel(t) {
  const edit = canEditFields();
  return `<div class="sub0"><h3 class="h3">План</h3>
    <div class="fgrid">
      <div class="f"><label for="t-plan-h">План, часов</label><input id="t-plan-h" name="planHours" inputmode="decimal" value="${t.planHours ? esc(String(t.planHours).replace('.', ',')) : ''}" placeholder="240"${edit ? '' : ' disabled'}></div>
      ${costOn(projectOf(t)) ? `<div class="f"><label for="t-share">Доля в договоре с заказчиком, ₽</label><input id="t-share" name="contractShare" inputmode="decimal" value="${t.contractShare ? esc(String(t.contractShare)) : ''}" placeholder="420 000"${edit ? '' : ' disabled'}>
        <span class="hint">Сколько из суммы договора приходится на этот раздел — для окупаемости.</span></div>` : ''}
    </div></div>
    <div class="sub" id="econ" data-transient></div>`;
}

// The live part: fact against the plan, the people with their hours (and money), the payback of the section.
function renderEcon() {
  const box = $('#econ');
  const t = state.tasks.get(state.drawer?.id);
  if (!box || !t) return;
  const e = econOf(t), m = costOn(projectOf(t));
  const name = id => state.users.get(id)?.name || 'кто-то';
  const over = e.planH && e.overH > 0.05 ? ` <span class="neg">+${hrs(e.overH)}</span>` : e.planH && e.overH < -0.05 ? ` <span class="pos">−${hrs(-e.overH)}</span>` : '';
  const pay = m && (e.share || e.now) ? `<div class="econ-pay ${e.loss ? 'loss' : e.low ? 'low' : ''}"><h3>Окупаемость раздела</h3>
      <div class="econ-kpis">
        <div><span class="k">${term('share', 'Доля в договоре')}</span><b>${e.share ? rub(e.share) : '—'}</b></div>
        <div><span class="k">${term('costNow', 'Себестоимость сейчас')}</span><b>${rub(e.now)}</b><span class="hint">часы ${rub(e.lab.cost)}${e.ext ? ` + внештат ${rub(e.ext)}` : ''}</span></div>
        <div><span class="k">${term('costFc', 'Прогноз себестоимости')}</span><b>${rub(e.fc)}</b><span class="hint">${e.byPlan ? 'по плану часов' : 'при текущем темпе'}</span></div>
        <div><span class="k">${term('margin', 'Маржа (прогноз)')}</span><b class="${e.loss ? 'neg' : e.low ? 'warn' : 'pos'}">${e.margin === null ? '—' : `${rub(e.margin)} · ${pctTxt(e.pct)}`}</b>${e.loss ? '<span class="neg">убыток</span>' : e.low ? `<span class="warn">ниже ${L.MARGIN_MIN}%</span>` : ''}</div>
      </div>
      ${e.share ? '' : '<p class="hint">Укажите долю раздела в договоре с заказчиком — появится маржа.</p>'}
      ${e.lab.rows.some(r => !r.rate) && e.lab.min ? '<p class="hint">У части людей не указана ставка — их часы пока не стоят ничего («Люди» → «Изменить» → «Ставки…»; часы до первой ставки тоже не стоят ничего).</p>' : ''}</div>` : '';
  box.innerHTML = `${pay}<h3>Трудозатраты</h3>
    <div class="econ-kpis">
      <div><span class="k">План</span><b>${e.planH ? hrs(e.planH) : '—'}</b></div>
      <div><span class="k">По готовности ${Math.round(e.ready * 100)}% должно быть</span><b>${e.planH ? hrs(e.dueH) : '—'}</b></div>
      <div><span class="k">Факт</span><b>${hrs(e.factH)}${over}</b></div>
      <div><span class="k">Прогноз</span><b>${e.planH || e.factH ? hrs(e.fcH) : '—'}</b>${e.byPlan ? '<span class="hint">по плану</span>' : ''}</div>
    </div>
    ${e.lab.rows.length ? `<table class="econ-t"><thead><tr><th>Кто</th><th class="num">Часы</th>${m ? '<th class="num">Ставка</th><th class="num">Сумма</th>' : ''}</tr></thead><tbody>
      ${e.lab.rows.sort((a, b) => b.min - a.min).map(r => `<tr><td>${esc(name(r.userId))}</td><td class="num">${hrs(r.hours)}</td>${m ? `<td class="num">${r.rates?.length > 1 ? `<span title="Часы разных дней — по ставкам этих дней: ${esc(r.rates.map(x => rub(x)).join(', '))}">${rub(r.rates[0])}–${rub(r.rates[r.rates.length - 1])}/ч</span>` : r.rate ? `${rub(r.rate)}/ч` : '<span class="hint">нет ставки</span>'}</td><td class="num">${rub(r.cost)}</td>` : ''}</tr>`).join('')}
      <tr class="tot"><td>Итого</td><td class="num">${hrs(e.factH)}</td>${m ? `<td></td><td class="num">${rub(e.lab.cost)}</td>` : ''}</tr></tbody></table>`
      : '<p class="hint">Часов пока нет. Они копятся по таймеру «Фокус» в карточке, или добавьте их вручную.</p>'}
    <div class="row-in"><button class="btn sm" type="button" data-act="hours-add" data-id="${esc(t.id)}">+ часы вручную</button><span class="hint">Часы сохраняются сразу.</span></div>`;
}

// «+ часы вручную»: who (oneself; editors pick anyone of the staff), the day, hours, a note → an entry of the card's time log.
function addHoursDialog(t) {
  const editor = canEditFields();
  const people = editor ? staffArr().sort(byName) : [state.me];
  const { root, q, close } = openModal(`<form class="modal" role="dialog" aria-modal="true" aria-labelledby="hh-t" novalidate><h2 id="hh-t">Часы по карточке</h2>
    <p>${esc(marksText(t))} · ${esc(projectOf(t)?.name || '')}</p>
    <div class="fgrid">
      <div class="f"><label for="hh-who">Кто работал</label><select id="hh-who"${editor ? '' : ' disabled'}>${people.map(u => `<option value="${esc(u.id)}"${u.id === state.me.id ? ' selected' : ''}>${esc(u.name)}</option>`).join('')}</select></div>
      <div class="f"><label for="hh-day">День</label><input id="hh-day" type="date" value="${state.today}" max="${state.today}"></div>
      <div class="f"><label class="req" for="hh-h">Часов</label><input id="hh-h" inputmode="decimal" placeholder="2,5"></div>
    </div>
    <div class="f"><label for="hh-note">Что делали</label><input id="hh-note" maxlength="200" placeholder="Например: расчёт каркаса"></div>
    <div class="err" id="hh-err" hidden></div>
    <div class="modal-f"><button class="btn primary" type="submit">Добавить</button><button class="btn" type="button" data-m="cancel">Отмена</button></div></form>`);
  q('#hh-h').focus();
  q('form').addEventListener('submit', async e => {
    e.preventDefault();
    e.stopPropagation();
    const h = Number(String(q('#hh-h').value).replace(',', '.').replace(/\s/g, ''));
    if (!(h > 0 && h <= 24)) return modalErr(root, '#hh-err', 'Часов — число от 0,1 до 24 за день.', '#hh-h');
    const day = isDate(q('#hh-day').value) ? q('#hh-day').value : state.today;
    if (day > state.today) return modalErr(root, '#hh-err', 'Будущий день — часы вносятся за прошедшую работу.', '#hh-day');
    const from = new Date(`${day}T09:00:00`), to = new Date(from.getTime() + Math.round(h * 60) * 60000);
    const who = editor ? q('#hh-who').value : state.me.id;
    const entry = { userId: who, from: from.toISOString(), to: to.toISOString(), manual: true, ...(q('#hh-note').value.trim() ? { note: q('#hh-note').value.trim() } : {}) };
    const cur = state.tasks.get(t.id) || t;
    close();
    await write(op.update('tasks', t.id, { timeLog: [...(Array.isArray(cur.timeLog) ? cur.timeLog : []), entry].slice(-500) }), `${marksText(t)}: +${hrs(h)}${who !== state.me.id ? ` — ${state.users.get(who)?.name || ''}` : ''}`);
  });
}

/* ---------- the project page: «Себестоимость» by sections ---------- */
// The project's sections (no assignments) with their economics and the totals; the customer's contract when it is seen.
function projectEconomics(p) {
  const rows = tasksArr().filter(t => t.projectId === p.id && t.kind !== 'assign').map(t => ({ t, e: econOf(t) }))
    .sort((a, b) => sectionsOf(a.t).join(', ').localeCompare(sectionsOf(b.t).join(', '), 'ru'));
  const sum = k => rows.reduce((a, r) => a + (Number(r.e[k]) || 0), 0);
  const share = sum('share'), fc = sum('fc');
  const withShare = rows.filter(r => r.e.share);
  const fcShared = withShare.reduce((a, r) => a + r.e.fc, 0);
  return { rows, planH: sum('planH'), factH: sum('factH'), ext: sum('ext'), now: sum('now'), fc, share,
    margin: share ? share - fcShared : null, pct: share ? Math.round(((share - fcShared) / share) * 100) : null, contract: Number(p.contract?.sum) || 0 };
}
let costLowOnly = false;
function costBlock(p) {
  const x = projectEconomics(p);
  const wrap = body => `<section class="panel pt-cost"><div class="panel-h"><h3>Себестоимость</h3><span class="spacer"></span><span class="hint">часы × ставки + внештат; видят те, кому открыт бюджет</span></div><div class="pt-cost-in">${body}</div></section>`;
  if (!x.rows.length) return wrap('<p class="hint">В проекте пока нет разделов.</p>');
  const list = costLowOnly ? x.rows.filter(r => r.e.low || r.e.loss) : x.rows;
  const flag = e => (e.loss ? '<span class="chip tone-bad">убыток</span>' : e.low ? `<span class="chip tone-warn">ниже ${L.MARGIN_MIN}%</span>` : '');
  const share = x.contract && Math.abs(x.contract - x.share) > 1 ? `<span class="hint">распределено ${rub(x.share)} из ${rub(x.contract)}</span>` : '';
  return wrap(`<div class="econ-kpis wide">
      ${x.contract ? `<div><span class="k">Договор с заказчиком</span><b>${rub(x.contract)}</b>${share}</div>` : `<div><span class="k">${term('share', 'Доли разделов')}</span><b>${rub(x.share)}</b></div>`}
      <div><span class="k">${term('costNow', 'Себестоимость сейчас')}</span><b>${rub(x.now)}</b></div>
      <div><span class="k">${term('costFc', 'Прогноз себестоимости')}</span><b>${rub(x.fc)}</b></div>
      <div class="main"><span class="k">${term('margin', 'Маржа (прогноз)')}</span><b class="${x.margin !== null && x.margin < 0 ? 'neg' : x.pct !== null && x.pct < L.MARGIN_MIN ? 'warn' : ''}">${x.margin === null ? '—' : `${rub(x.margin)} · ${pctTxt(x.pct)}`}</b>${x.share ? '' : '<span class="hint">укажите доли разделов в карточках</span>'}</div>
    </div>
    <div class="row-in"><span class="seg"><button class="btn sm ${costLowOnly ? '' : 'on'}" type="button" data-act="cost-low" data-v="0">Все</button><button class="btn sm ${costLowOnly ? 'on' : ''}" type="button" data-act="cost-low" data-v="1">Маржа ниже ${L.MARGIN_MIN}%</button></span>
      <span class="hint">Прогноз: часы ÷ готовность; до 25% готовности — по плану часов.</span><span class="spacer"></span>
      ${api.exportCost ? `<button class="btn ghostbtn sm" type="button" data-act="cost-xlsx" data-id="${esc(p.id)}">Excel</button>` : ''}</div>
    <div class="tablewrap tall sticky1"><table class="econ-t proj"><thead><tr><th>Раздел</th><th>Исполнитель</th><th class="num">Готовность</th><th class="num">Часы план / факт</th><th class="num">Внештат</th><th class="num">Себест. сейчас</th><th class="num">Прогноз</th><th class="num">Доля договора</th><th class="num">Маржа (прогноз)</th></tr></thead><tbody>
      ${list.map(({ t, e }) => `<tr class="${e.low || e.loss ? 'low' : ''}"><td><button class="linklike" type="button" data-act="open-task" data-id="${esc(t.id)}" data-tab="hours">${esc(marksText(t))}</button></td><td class="hint">${esc(executorOf(t)?.name || '—')}</td>
        <td class="num">${Math.round(e.ready * 100)}%</td><td class="num">${e.planH || e.factH ? `${e.planH ? Math.round(e.planH) : '—'} / ${Math.round(e.factH)} ч` : '—'}</td><td class="num">${e.ext ? rub(e.ext) : '—'}</td>
        <td class="num">${rub(e.now)}</td><td class="num">${rub(e.fc)}${e.byPlan ? ' <span class="hint">по плану</span>' : ''}</td><td class="num">${e.share ? rub(e.share) : '—'}</td>
        <td class="num">${e.margin === null ? '—' : `<b class="${e.loss ? 'neg' : e.low ? 'warn' : 'pos'}">${rub(e.margin)} · ${pctTxt(e.pct)}</b>`} ${flag(e)}</td></tr>`).join('') || `<tr><td colspan="9" class="hint">Разделов с маржой ниже ${L.MARGIN_MIN}% нет.</td></tr>`}
      <tr class="tot"><td>Итого</td><td></td><td></td><td class="num">${Math.round(x.planH)} / ${Math.round(x.factH)} ч</td><td class="num">${rub(x.ext)}</td><td class="num">${rub(x.now)}</td><td class="num">${rub(x.fc)}</td><td class="num">${rub(x.share)}</td><td class="num">${x.margin === null ? '—' : `${rub(x.margin)} · ${pctTxt(x.pct)}`}</td></tr>
    </tbody></table></div>`);
}

/* ---------- buttons and links of this part: data-act → handler (dispatched in 38-events.js) ---------- */
onAct({
  'hours-add': ({ id }) => { const t = state.tasks.get(id); if (t) addHoursDialog(t); },
  'cost-low': ({ el }) => { costLowOnly = el.dataset.v === '1'; renderNow(); },
  'cost-xlsx': async ({ id }) => {
    const res = await api.exportCost(id);
    if (res.canceled) return;
    if (!res.ok) return toast(res.message, true);
    toast(`Сохранено: ${res.name}`, false, { label: 'Открыть', run: api.openLastReport });
  },
});
