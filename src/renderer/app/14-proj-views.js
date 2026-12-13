/* ---------- 4.69: «Проекты» — one table of the portfolio (light, stage, fact against plan, late, next milestone, team,
   money for those who see it), stars «мои» on top, groups; views «Лесенка этапов» and «Загрузка по месяцам» ---------- */
const PJ_SORT_KEYS = ['light', 'name', 'client', 'fact', 'late', 'ms', 'sum', 'keep'];
let projSort = (s => (Array.isArray(s) && PJ_SORT_KEYS.includes(s[0]) && Math.abs(s[1]) === 1 ? s : ['light', 1]))(loadLocal('projSort', ['light', 1]));
let projGroup = (g => (['client', 'stage'].includes(g) ? g : ''))(loadLocal('projGroup', ''));
let projStars = (s => (Array.isArray(s) ? s.filter(x => typeof x === 'string') : []))(loadLocal('projStars', []));
const PJ_LIGHT_ORDER = ['bad', 'warn', 'ok', 'idle'];

// The customer's money of a project (its contract and payments — the own GIP and the director) and the contractors'
// money of its cards (budgets and payments — who sees money). Null when the viewer sees neither.
function projMoneyRow(p, ts) {
  const cust = A.seesProjectMoney(state.me, p), mon = canMoney();
  if (!cust && !mon) return null;
  const pays = Array.isArray(p.payments) ? p.payments : [], add = st => pays.filter(x => x.status === st).reduce((s, x) => s + (Number(x.sum) || 0), 0);
  const sum = cust ? Number(p.contract?.sum) || 0 : 0, tt = mon ? totals(ts) : null;
  const cost = tt ? tt.budget : 0, keep = sum && tt ? sum - cost : null;
  return { cust, sum, got: cust ? add('paid') : 0, wait: cust ? add('invoiced') : 0, cost: tt ? cost : null, costPaid: tt ? tt.paid : 0, keep, share: keep !== null && sum ? Math.round((keep / sum) * 100) : null };
}
function projRows(projects) {
  const all = tasksArr();
  return projects.map(p => {
    const ts = all.filter(t => t.projectId === p.id), lt = projLight(p, ts);
    const c = chatById(projectChatId(p.id));
    return { p, ts, ...lt, light: p.archived || p.status === 'done' ? 'idle' : lt.light, review: ts.filter(t => t.status === 'review').length,
      chat: c ? msgUnread(c).length : 0, star: projStars.includes(p.id), m: projMoneyRow(p, ts) };
  });
}
const PJ_SORT = {
  light: r => PJ_LIGHT_ORDER.indexOf(r.light),
  name: r => r.p.name.toLowerCase(),
  client: r => (r.p.client || '￿').toLowerCase(),
  fact: r => (r.total ? r.fact - r.plan : 1e9),
  late: r => -r.late,
  ms: r => (r.now.next ? r.now.next.date : '9999'),
  sum: r => -(r.m?.sum || 0),
  keep: r => -(r.m?.keep ?? -1e15),
};
function projSorted(rows) {
  const [k, d] = projSort, kf = PJ_SORT[k];
  // Starred projects («мои») stay on top whatever the sort.
  return rows.slice().sort((a, b) => (b.star - a.star) || (() => { const x = kf(a), y = kf(b); return (x > y ? 1 : x < y ? -1 : 0) * d; })() || byName(a.p, b.p));
}
const pjLamp = l => `<span class="lt-lamp tone-${l}" title="${l === 'idle' ? 'закрыт' : LIGHT[l]}"></span>`;
const pjStar = r => `<button class="pj-star${r.star ? ' on' : ''}" type="button" data-act="proj-star" data-id="${esc(r.p.id)}" aria-pressed="${r.star}" title="${r.star ? 'Убрать из моих' : 'Мой проект: держать сверху'}">${r.star ? '★' : '☆'}</button>`;
const pjName = r => `${projIcon(r.p)}<b>${esc(r.p.name)}</b>${r.chat ? ` <span class="chip tone-work pj-chat" title="Новых сообщений в чате проекта">чат ${r.chat}</span>` : ''}${r.p.archived ? ' <span class="chip tone-idle">в архиве</span>' : ''}${r.p.code ? `<div class="hint mono pj-code">${esc(r.p.code)}</div>` : ''}`;
function pjTeam(p) {
  const ids = memberIds(p), us = ids.slice(0, 3).map(id => state.users.get(id));
  return ids.length ? `<span class="pj-team" title="${esc(ids.map(id => state.users.get(id).name).join(', '))}">${us.map(u => avatarHtml(u, 'sm')).join('')}${ids.length > 3 ? `<span class="ava sm pj-more">+${ids.length - 3}</span>` : ''}</span>` : '<span class="hint">—</span>';
}
const pjFact = r => (r.total ? `<span class="lt-bar" title="Принято ${r.fact}% разделов; по срокам должно быть ${r.plan}%"><i style="width:${r.fact}%"></i><b style="left:${r.plan}%"></b></span> <span class="num">${r.fact}%</span> <span class="num pj-dv ${r.fact < r.plan - 5 ? 'neg' : 'hint'}">${r.fact - r.plan >= 0 ? '+' : ''}${r.fact - r.plan}</span>` : '<span class="hint">разделов нет</span>');
const pjMs = r => { const n = r.now.next; return n ? `${esc(n.title || 'Веха')}<div class="hint num">${fmtDate(n.date)} · ${r.now.daysToNext ? `через ${days(r.now.daysToNext)}` : 'сегодня'}</div>` : '<span class="hint">—</span>'; };
function pjMoneyCells(r) {
  const m = r.m;
  if (!m) return '<td class="r hint">—</td><td class="r hint">—</td><td class="r hint">—</td>';
  const bar = m.sum ? `<span class="pj-mbar" title="получено ${money(m.got)} · ждём ${money(m.wait)} · впереди ${money(Math.max(0, m.sum - m.got - m.wait))}"><i style="width:${Math.min(100, (m.got / m.sum) * 100)}%"></i><b style="width:${Math.min(100, (m.wait / m.sum) * 100)}%"></b></span>` : '';
  return `<td class="r num">${m.cust ? (m.sum ? money(m.sum) : '<span class="hint">не записан</span>') : '<span class="hint">—</span>'}${bar}${m.wait ? `<div class="warnv pj-wait">ждём ${money(m.wait)}</div>` : ''}</td>
    <td class="r num">${m.cost === null ? '<span class="hint">—</span>' : `${money(m.cost)}<div class="hint">оплачено ${money(m.costPaid)}</div>`}</td>
    <td class="r num">${m.keep === null ? '<span class="hint">—</span>' : `${money(m.keep)} <span class="chip ${m.share < 0 ? 'tone-bad' : m.share < 60 ? 'tone-warn' : 'tone-ok'}">${m.share}%</span>`}</td>`;
}
function pjActs(p) {
  return `<span class="pj-acts">${p.folder ? `<button class="btn ghostbtn sm" data-act="open-folder" data-id="${esc(p.id)}" type="button" title="${esc(p.folder)}">Папка</button>` : ''}${p.archived ? `<button class="btn sm" data-act="unarchive" data-id="${esc(p.id)}" type="button">Вернуть из архива</button>` : ''}<button class="btn ghostbtn sm" data-act="open-project" data-id="${esc(p.id)}" type="button">Изменить</button></span>`;
}
function projTableHtml(projects, archived) {
  const rows = projRows(projects), arch = projRows(archived), showMoney = [...rows, ...arch].some(r => r.m);
  const [k, d] = projSort;
  const th = (key, label, cls = '') => `<th class="${cls}"><button class="th-sort${k === key ? ' on' : ''}" type="button" data-act="proj-sort" data-k="${key}" aria-sort="${k === key ? (d > 0 ? 'ascending' : 'descending') : 'none'}">${label}${k === key ? (d > 0 ? ' ↑' : ' ↓') : ''}</button></th>`;
  const ncol = showMoney ? 13 : 10;
  const row = r => `<tr class="row pj-row${r.p.archived ? ' archived' : ''}" id="p-${esc(r.p.id)}" data-act="project-page" data-id="${esc(r.p.id)}" title="Открыть страницу проекта">
      <td class="pj-st">${pjStar(r)}</td><td class="pj-lc">${pjLamp(r.light)}</td><td class="pj-nm">${pjName(r)}</td><td class="pj-cl">${r.p.client ? esc(r.p.client) : '<span class="hint">—</span>'}</td>
      <td>${r.p.archived ? '' : projectStageChip(r.p)}${r.now.current ? `<div class="hint pj-ph">${esc(r.now.current.label)}${r.now.behind ? ` · <span class="neg">отстаёт ${days(r.now.behind)}</span>` : ''}</div>` : ''}</td>
      <td class="pj-pf">${pjFact(r)}</td>
      <td>${r.late ? `<span class="chip tone-bad" title="Сорвано разделов">${r.late}</span>` : '<span class="hint">—</span>'}${r.review ? ` <span class="chip tone-review" title="На проверке">${r.review}</span>` : ''}</td>
      <td class="pj-ms">${pjMs(r)}</td><td class="pj-tm">${pjTeam(r.p)}</td>${showMoney ? pjMoneyCells(r) : ''}<td class="r">${pjActs(r.p)}</td></tr>`;
  const groupOf = r => (projGroup === 'client' ? r.p.client || 'Заказчик не указан' : L.PROJECT_STATUSES[r.p.status]?.label || 'Без стадии');
  const sorted = projSorted(rows);
  const groups = projGroup ? [...new Set(sorted.map(groupOf))].sort((a, b) => a.localeCompare(b, 'ru')).map(g => [g, sorted.filter(r => groupOf(r) === g)]) : [['', sorted]];
  const gSum = gl => { const s = gl.reduce((a, r) => a + (r.m?.sum || 0), 0); return s ? ` · договоров на ${money(s)}` : ''; };
  const body = groups.map(([g, gl]) => (g ? `<tr class="pj-gh"><td colspan="${ncol}"><b>${esc(g)}</b><span class="hint"> · ${gl.length} ${plural(gl.length, 'проект', 'проекта', 'проектов')}${gSum(gl)}</span></td></tr>` : '') + gl.map(row).join('')).join('')
    + (arch.length ? `<tr class="pj-gh"><td colspan="${ncol}"><b>Архив</b><span class="hint"> · ${arch.length}</span></td></tr>${projSorted(arch).map(row).join('')}` : '');
  const t = rows.reduce((a, r) => ({ sum: a.sum + (r.m?.sum || 0), got: a.got + (r.m?.got || 0), wait: a.wait + (r.m?.wait || 0), cost: a.cost + (r.m?.cost || 0) }), { sum: 0, got: 0, wait: 0, cost: 0 });
  const kpis = showMoney && (t.sum || t.cost) ? `<div class="pj-kpis">${t.sum ? `<span><span class="hint">Договоры с заказчиками</span><b class="num">${money(t.sum)}</b></span><span><span class="hint">Получено</span><b class="num pos">${money(t.got)}</b></span><span><span class="hint">Выставлено, ждём</span><b class="num warnv">${money(t.wait)}</b></span>` : ''}<span><span class="hint">Подрядчикам по карточкам</span><b class="num">${money(t.cost)}</b></span>${t.sum ? `<span><span class="hint">Остаётся мастерской</span><b class="num">${money(t.sum - t.cost)}</b></span>` : ''}</div>` : '';
  return `${kpis}<div class="tablewrap"><table class="staff-t pj-t"><thead><tr><th class="pj-st"><span class="pj-sr">Мой</span></th>${th('light', '<span class="pj-sr">Светофор</span>', 'pj-lc')}${th('name', 'Проект')}${th('client', 'Заказчик', 'pj-cl')}<th>Стадия · этап</th>${th('fact', 'Принято / план')}${th('late', 'Сорвано')}${th('ms', 'Ближайшая веха')}<th class="pj-tm">Команда</th>${showMoney ? `${th('sum', 'Договор', 'r')}<th class="r">Подрядчики</th>${th('keep', 'Мастерской', 'r')}` : ''}<th></th></tr></thead>
    <tbody>${body}</tbody></table></div>
    <p class="hint pj-note">Светофор — по тому же правилу, что в «Сводке». Принято — доля принятых разделов; черта — сколько должно быть по срокам.${showMoney ? ' «Мастерской» — договор с заказчиком минус бюджеты карточек, без зарплаты штата.' : ''} ☆ — мои проекты, они всегда сверху.</p>`;
}

/* «Лесенка этапов»: every project as the steps from the contract to the field supervision. */
const PJ_STEP_TXT = { done: 'пройден', now: 'идёт', late: 'срок прошёл', next: 'впереди', none: 'сроки не заданы' };
function projStepsHtml(projects) {
  const rows = projSorted(projRows(projects));
  if (!rows.length) return '';
  return `<section class="panel pj-steps"><div class="panel-h"><h3>Лесенка этапов</h3><span class="meta">${rows.length}</span><span class="spacer"></span><span class="pj-legend hint"><i class="pj-stp st-done"></i>пройден <i class="pj-stp st-now"></i>идёт <i class="pj-stp st-late"></i>срок прошёл <i class="pj-stp st-next"></i>впереди</span></div>
    ${rows.map(r => {
      const ph = Array.isArray(r.p.phases) ? r.p.phases : [], keys = L.PHASES.map(x => x[0]).filter(k => k !== 'contract' || ph.some(x => x.key === 'contract'));
      const steps = keys.map(k => { const f = ph.find(x => x.key === k), st = f && (isDate(f.start) || isDate(f.finish) || isDate(f.done)) ? L.phaseState(f, state.today) : 'none';
        const when = f && (isDate(f.start) || isDate(f.finish)) ? `: ${isDate(f.start) ? fmtDate(f.start) : '…'} – ${isDate(f.finish) ? fmtDate(f.finish) : '…'}` : '';
        return `<span class="pj-step st-${st}" title="${esc(L.phaseLabel(k))}${when} — ${PJ_STEP_TXT[st]}"><i class="pj-stp st-${st}">${st === 'done' ? '✓' : ''}</i><span>${esc(L.phaseLabel(k).replace('Стадия ', ''))}</span></span>`; }).join('');
      const cur = r.now.current;
      return `<div class="pj-srow" data-act="project-page" data-id="${esc(r.p.id)}" role="button" tabindex="0"><span class="pj-sname">${pjStar(r)}${pjLamp(r.light)}<span><b>${esc(r.p.name)}</b>${r.p.client ? `<span class="hint">${esc(r.p.client)}</span>` : ''}</span></span>
        <span class="pj-stps">${r.now.planned ? steps : '<span class="hint">Сроки этапов не заданы — кнопка «Сроки» на странице проекта.</span>'}</span>
        <span class="pj-snow">${cur ? `<b class="${r.now.behind ? 'neg' : ''}">${esc(cur.label)}${r.now.behind ? `: +${days(r.now.behind)}` : ''}</b>` : ''}<span class="hint">${r.now.next ? `${esc(r.now.next.title || 'Веха')} · ${fmtDate(r.now.next.date)}` : ''}</span></span></div>`;
    }).join('')}</section>`;
}

/* «Загрузка по месяцам»: how many cards each project keeps in work by month; the bottom row — the whole studio. */
const PJ_MON = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
function projLoadHtml(projects) {
  const cur = state.today.slice(0, 8) + '01', months = [];
  for (let i = -1; i < 5; i++) { const [y, mo] = cur.split('-').map(Number), d = new Date(Date.UTC(y, mo - 1 + i, 1)); months.push(d.toISOString().slice(0, 10)); }
  const monEnd = m => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10); };
  const all = tasksArr().filter(t => t.kind !== 'assign' && !t.deletedAt);
  // A card is in work in a month when its dates cross the month; an accepted card counts only for the months before this one.
  const inMonth = (t, m) => isDate(t.start) && isDate(t.finish) && t.start <= monEnd(m) && t.finish >= m && (t.status !== 'done' || m < cur);
  const rows = projSorted(projRows(projects)).map(r => ({ ...r, load: months.map(m => r.ts.filter(t => inMonth(t, m)).length) }));
  const noDates = all.filter(t => projects.some(p => p.id === t.projectId) && t.status !== 'done' && !(isDate(t.start) && isDate(t.finish))).length;
  if (!rows.length) return '';
  const tot = months.map((_, i) => rows.reduce((s, r) => s + r.load[i], 0)), max = Math.max(1, ...rows.flatMap(r => r.load)), tmax = Math.max(1, ...tot);
  const peak = tot.indexOf(Math.max(...tot)), hi = Math.max(3, Math.round(tmax * 0.85));
  const mLabel = m => PJ_MON[Number(m.slice(5, 7)) - 1] + (m.slice(5, 7) === '01' ? ' ' + m.slice(2, 4) : '');
  const cell = (v, mx) => `<td class="pj-h"><span style="--pj-k:${v ? Math.round(12 + (v / mx) * 70) : 0}%"${v / mx > 0.6 ? ' class="dark"' : ''}>${v || ''}</span></td>`;
  return `<section class="panel pj-load"><div class="panel-h"><h3>Загрузка по месяцам</h3><span class="meta">карточек в работе</span></div>
    <div class="tablewrap"><table class="staff-t pj-heat"><thead><tr><th>Проект</th>${months.map(m => `<th class="c${m === cur ? ' pj-cur' : ''}">${mLabel(m)}${m === cur ? ' ●' : ''}</th>`).join('')}<th>Пик</th></tr></thead><tbody>
      ${rows.map(r => { const pk = Math.max(...r.load); return `<tr class="row" data-act="project-page" data-id="${esc(r.p.id)}"><td>${pjLamp(r.light)} <b>${esc(r.p.name)}</b></td>${r.load.map(v => cell(v, max)).join('')}<td class="hint">${pk ? mLabel(months[r.load.indexOf(pk)]) : '—'}</td></tr>`; }).join('')}
      <tr class="pj-total"><td><b>Вся мастерская</b><div class="hint">карточек в работе</div></td>${tot.map(v => `<td class="pj-h"><span class="${v >= hi ? 'hi' : ''}">${v}</span></td>`).join('')}<td class="${tot[peak] >= hi ? 'neg' : 'hint'}">${tot[peak] ? mLabel(months[peak]) + ' — пик' : '—'}</td></tr>
    </tbody></table></div>
    <p class="hint pj-note">Карточка считается в месяце, если её сроки его задевают. Принятые — только в прошедших месяцах.${noDates ? ` Без сроков (не посчитаны): ${noDates}.` : ''} Красным — месяцы, где мастерская загружена почти до пика.</p></section>`;
}

onAct({
  'proj-sort': ({ el }) => { const k = el.dataset.k; if (!PJ_SORT_KEYS.includes(k)) return; projSort = projSort[0] === k ? [k, -projSort[1]] : [k, 1]; saveLocal('projSort', projSort); renderNow(); },
  'proj-group': ({ el }) => { projGroup = ['client', 'stage'].includes(el.dataset.v) ? el.dataset.v : ''; saveLocal('projGroup', projGroup); renderNow(); },
  'proj-star': ({ id }) => { projStars = projStars.includes(id) ? projStars.filter(x => x !== id) : [...projStars, id]; saveLocal('projStars', projStars); renderNow(); },
});
