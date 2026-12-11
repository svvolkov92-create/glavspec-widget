/* ---------- views ---------- */
// 54: an empty list says what to do next — reset the filters, or create the first card.
function tasksEmpty() {
  const base = { tall: true, limitKey: 'tasks', select: canEditFields() };
  if (!sameFilters(state.filters, EMPTY_FILTERS)) return { ...base, empty: 'Под фильтр ничего не попало.', emptyActs: '<button class="btn sm" type="button" data-act="preset-reset">Сбросить фильтры</button>' };
  const can = A.canCreateTasks(state.me);
  return { ...base, empty: can ? 'Карточек пока нет. Создайте первую или загрузите список из Excel.' : 'Вам пока не назначено ни одной карточки.',
    emptyActs: can ? '<button class="btn primary sm" type="button" data-act="new-task">+ Карточка</button><button class="btn sm" type="button" data-act="import">Импорт из Excel</button>' : '' };
}
function emptyState() {
  return `<section class="empty">
    <h2>Здесь пока пусто</h2>
    <p class="hint">Пульт собирает проекты, карточки работ и подрядчиков в одном окне. Начните так:</p>
    <ol>
      <li>Добавьте исполнителей с контактами.</li>
      <li>Заведите проект (объект, шифр, заказчик).</li>
      <li>Добавьте в проект карточки: выберите разделы из состава проекта (ИОС1, АР, ЭОМ…), назначьте ответственного, подрядчика, сроки и бюджет.</li>
      <li>По мере оплаты вносите платежи — остаток посчитается сам.</li>
    </ol>
    <div class="acts">
      <button class="btn primary" data-act="new-contractor" type="button">Добавить исполнителя</button>
      <button class="btn" data-act="new-project" type="button">Добавить проект</button>
      <button class="btn" data-act="import" type="button">Импорт из Excel или CSV</button>
      <button class="btn ghostbtn" data-act="seed-demo" type="button">Показать на примере</button>
    </div>
    <p class="hint">«Показать на примере» добавит несколько записей с пометкой «Пример»; их можно удалить одной кнопкой внизу.</p>
  </section>`;
}
const isEmpty = () => !state.tasks.size && !state.projects.size && !state.contractors.size;

/* ---------- project stage and goal ---------- */
const projectStageChip = p => { const s = L.PROJECT_STATUSES[p?.status]; return s ? `<span class="chip tone-${s.tone} stage">${esc(s.label)}</span>` : '<span class="hint">стадия не задана</span>'; };
// «6 из 9 марок»: the shared goal of a project — every mark accepted. With encouragement off it is a plain count.
function goalHtml(list, compact = false) {
  const g = L.projectGoal(list);
  if (!g.total) return compact ? '<span class="hint">—</span>' : '';
  return `<span class="goal${g.complete ? ' done' : ''}" title="Принято разделов: ${g.done} из ${g.total}${g.complete ? ' — комплект готов' : ''}"><span class="goal-bar"><i style="width:${g.pct}%"></i></span><b class="num">${g.done}/${g.total}</b>${compact ? '' : ` <span class="hint">разделов принято</span>`}${g.complete && game ? '<span class="goal-flag" aria-hidden="true">⚑</span>' : ''}</span>`;
}

/* ---------- completion dashboard (GIP) ---------- */
// Fact = accepted share; plan = share whose finish has already passed. The gap shows who is behind.
let progWeight = loadLocal('progWeight', 'count');
// Two layers: the thin top line is readiness, the bar below — what share of work is in which status.
function progBar(p) {
  const seg = (k, v) => v > 0 ? `<i class="pg-${k}" style="width:${v}%"></i>` : '';
  return `<div class="pg-wrap" title="Готовность ${p.readyPct}% · принято ${p.parts.done}% · на проверке ${p.parts.review}% · в работе ${p.parts.work}% · не начато ${p.parts.idle}% · по плану к сегодня ${p.plan}%">
    <div class="pg-ready"><i style="width:${p.readyPct}%"></i></div>
    <div class="pg-bar">${seg('done', p.parts.done)}${seg('review', p.parts.review)}${seg('work', p.parts.work)}${seg('idle', p.parts.idle)}
    ${p.plan > 0 ? `<b class="pg-plan" style="left:${Math.min(100, p.plan)}%"></b>` : ''}</div></div>`;
}
const lagCls = p => (p.lag >= 15 ? 'neg' : p.lag >= 5 ? 'warnv' : 'okv');
const lagText = p => (p.lag > 0 ? `отставание ${String(p.lag).replace('.', ',')} п.п.` : p.lag < 0 ? `опережение ${String(-p.lag).replace('.', ',')} п.п.` : 'по плану');
// 4.61: «Выполнение» in four views — readiness against plan, who is behind (centred on the plan), tiles with a ring,
// a matrix of statuses — by projects, directions or chiefs' groups; both choices are remembered per computer.
let pgView = loadLocal('pgView', 'plan'), pgBy = loadLocal('pgBy', 'proj');
const PG_VIEWS = [['plan', 'План и факт'], ['lag', 'Кто отстаёт'], ['tiles', 'Плитки'], ['matrix', 'Статусы']];
const pgNum = v => String(v).replace('.', ',');
const lagChip = p => `<span class="pg-lag ${lagCls(p)}">${lagText(p)}</span>`;
// «сорвано N»: for a project — a link to its overdue cards; otherwise plain text.
const pgLate = (x, cls = 'neg') => !x.p.late ? '' : x.act ? `<button class="linkbtn ${cls}" type="button" data-act="kpi-go" data-f="overdue" data-p="${esc(x.id)}" title="Открыть сорванные карточки проекта">сорвано ${x.p.late}</button>` : `<span class="${cls}">сорвано ${x.p.late}</span>`;
const pgRowAttrs = x => (x.act ? ` data-act="${x.act}" data-id="${esc(x.id)}" title="Открыть проект"` : '');
function pgViewPlan(items) {
  return `<div class="tablewrap"><table class="pg-t pg-v-plan"><thead><tr><th>Объект</th><th>Готовность <span class="pg-legend"><b class="pg-plan-l"></b>план к сегодня</span></th><th class="r">Готовность</th><th class="r">План</th><th>Разница</th></tr></thead><tbody>
    ${items.map(x => `<tr${x.act ? ' class="row"' : ''}${pgRowAttrs(x)}><td><b>${esc(x.label)}</b><div class="hint">${x.c.count} карт. · принято ${x.c.done} · на проверке ${x.c.review} · в работе ${x.c.work}${x.p.late ? ' · ' + pgLate(x) : ''}</div></td>
      <td class="pg-cell"><div class="pgb" title="Готовность ${pgNum(x.p.readyPct)}% · план к сегодня ${pgNum(x.p.plan)}%"><i class="${lagCls(x.p)}" style="width:${Math.min(100, x.p.readyPct)}%"></i>${x.p.plan > 0 ? `<b class="pg-plan" style="left:${Math.min(100, x.p.plan)}%"></b>` : ''}</div></td>
      <td class="r num"><b>${pgNum(x.p.readyPct)}%</b></td><td class="r num hint">${pgNum(x.p.plan)}%</td><td>${lagChip(x.p)}</td></tr>`).join('')}
  </tbody></table></div>`;
}
function pgViewLag(items) {
  const max = Math.max(10, ...items.map(x => Math.abs(x.p.lag)));
  const half = (x, side) => {
    const l = x.p.lag, w = Math.round((Math.abs(l) / max) * 900) / 10;
    if (side === 'l') return l > 0 ? `<i style="width:${w}%"></i><span class="num" style="right:calc(${w}% + 6px)">−${pgNum(l)}</span>` : '';
    return l < 0 ? `<i style="width:${w}%"></i><span class="num" style="left:calc(${w}% + 6px)">+${pgNum(-l)}</span>` : l === 0 ? '<span class="num" style="left:6px">0</span>' : '';
  };
  return `<div class="pgd"><div class="pgd-row pgd-h"><span>Объект</span><span class="r">← отставание, п.п.</span><span>опережение →</span><span class="r">Готовность</span></div>
    ${items.map(x => `<div class="pgd-row${x.act ? ' row' : ''}"${pgRowAttrs(x)}><span class="pgd-nm"><b>${esc(x.label)}</b>${x.p.late ? ' ' + pgLate(x) : ''}</span><span class="pgd-l">${half(x, 'l')}</span><span class="pgd-r">${half(x, 'r')}</span><span class="r num">${pgNum(x.p.readyPct)}%</span></div>`).join('')}
  </div>`;
}
function pgRing(p) {
  const R = 34, C = 2 * Math.PI * R, a = (Math.min(100, p.plan) / 100) * 2 * Math.PI - Math.PI / 2;
  const at = r => [(43 + r * Math.cos(a)).toFixed(1), (43 + r * Math.sin(a)).toFixed(1)], [x1, y1] = at(R - 8), [x2, y2] = at(R + 8);
  return `<svg class="pgr" width="86" height="86" viewBox="0 0 86 86" aria-hidden="true"><circle class="pgr-bg" cx="43" cy="43" r="${R}"/>
    <circle class="pgr-fg ${lagCls(p)}" cx="43" cy="43" r="${R}" stroke-dasharray="${((Math.min(100, p.readyPct) / 100) * C).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 43 43)"/>
    ${p.plan > 0 ? `<line class="pgr-plan" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>` : ''}<text x="43" y="48" text-anchor="middle">${Math.round(p.readyPct)}%</text></svg>`;
}
function pgViewTiles(items) {
  const n = (k, v, label) => `<span><span><i class="pg-${k}"></i>${label}</span><b class="num">${v}</b></span>`;
  return `<div class="pg-tiles">${items.map(x => `<div class="pg-tile${x.p.lag >= 15 ? ' late' : ''}${x.act ? ' row' : ''}"${pgRowAttrs(x)} title="Готовность ${pgNum(x.p.readyPct)}% · план к сегодня ${pgNum(x.p.plan)}%">${pgRing(x.p)}
    <div><h4>${esc(x.label)}</h4><div class="pg-tile-lag">${lagChip(x.p)}</div>
    <div class="pg-counts">${n('done', x.c.done, 'принято')}${n('review', x.c.review, 'проверка')}${n('work', x.c.work, 'в работе')}${n('idle', x.c.idle, 'не начато')}</div>
    ${x.p.late ? `<div class="pg-tile-late">${pgLate(x)}</div>` : ''}</div></div>`).join('')}</div>`;
}
function pgViewMatrix(items) {
  const cols = [['idle', 'Не начато', x => x.c.idle], ['work', 'В работе', x => x.c.work], ['review', 'На проверке', x => x.c.review], ['done', 'Принято', x => x.c.done], ['late', 'Сорвано', x => x.p.late]];
  const max = Math.max(1, ...items.flatMap(x => cols.map(c => c[2](x))));
  const cell = (k, v) => { if (!v) return '<td class="num z">0</td>'; const a = Math.round(15 + 85 * (v / max)); return `<td class="num pgm-${k}${a > 55 ? ' strong' : ''}" style="--a:${a}%">${v}</td>`; };
  return `<div class="tablewrap"><table class="pg-hm"><thead><tr><th>Объект</th>${cols.map(c => `<th>${c[1]}</th>`).join('')}<th>Всего</th></tr></thead><tbody>
    ${items.map(x => `<tr${x.act ? ' class="row"' : ''}${pgRowAttrs(x)}><td class="nm">${esc(x.label)}</td>${cols.map(c => cell(c[0], c[2](x))).join('')}<td class="num hint">${x.c.count}</td></tr>`).join('')}
  </tbody></table></div><p class="hint pg-note">Число карточек по статусам; чем гуще цвет, тем больше.</p>`;
}
const PG_RENDER = { plan: pgViewPlan, lag: pgViewLag, tiles: pgViewTiles, matrix: pgViewMatrix };
function progressDashboard(list) {
  const today = state.today, wgt = canMoney() ? progWeight : 'count';
  const P = l => L.progress(l, today, wgt);
  const item = (id, label, l, act = '') => { const p = P(l); return { id, label, act, p, c: wgt === 'count' ? p : L.progress(l, today, 'count') }; };
  const all = P(list);
  const projects = liveProjects().map(pr => item(pr.id, pr.name, list.filter(t => t.projectId === pr.id), 'goto-project')).filter(x => x.p.count);
  const dirOf = t => A.directionOfMark(sectionsOf(t)[0])?.id || '';
  const dirs = [...A.DIRECTIONS.map(d => ({ id: d.id, label: d.label })), { id: '', label: 'Прочие' }]
    .map(d => item(d.id, d.label, list.filter(t => dirOf(t) === d.id))).filter(x => x.p.count);
  const chiefOf = t => { const o = ownerOf(t); return !o ? '' : o.role === 'specialist' ? o.chiefId || '' : o.role === 'chief' ? o.id : ''; };
  const groups = [...usersByRole('chief').map(c => ({ id: c.id, label: `Группа: ${c.name}` })), { id: '', label: 'ГИП / без группы' }]
    .map(g => item(g.id, g.label, list.filter(t => chiefOf(t) === g.id))).filter(x => x.p.count);
  const behind = projects.filter(x => x.p.lag >= 15).length;
  const BY = [['proj', 'По проектам', projects], ['dir', 'По направлениям', dirs], ...(groups.length > 1 ? [['chief', 'По группам главспецов', groups]] : [])];
  const by = BY.find(b => b[0] === pgBy) || BY[0], view = PG_RENDER[pgView] ? pgView : 'plan';
  const items = [...by[2]].sort((a, b) => b.p.lag - a.p.lag);
  const seg = (act, cur, opts) => `<span class="seg">${opts.map(([v, label]) => `<button class="btn sm ${v === cur ? 'on' : ''}" type="button" data-act="${act}" data-v="${v}" aria-pressed="${v === cur}">${label}</button>`).join('')}</span>`;
  const f = isFolded('o:progress');
  return `<section class="panel pg${f ? ' folded' : ''}" data-ov="progress"><div class="panel-h">${foldBtn('o:progress', f)}<h3>Выполнение</h3>
      <span class="meta">${canMoney() ? (wgt === 'budget' ? 'по бюджету' : 'по количеству карточек') : 'по количеству карточек'}</span><span class="spacer"></span>
      ${canMoney() ? `<span class="seg"><button class="btn sm ${wgt === 'count' ? 'on' : ''}" type="button" data-act="prog-weight" data-v="count">По карточкам</button><button class="btn sm ${wgt === 'budget' ? 'on' : ''}" type="button" data-act="prog-weight" data-v="budget">По бюджету</button></span>` : ''}</div>
    ${f ? '' : `<div class="pg-top">
      <div class="pg-big"><span class="k">${term('ready', 'Готовность')}</span><b>${pgNum(all.readyPct)}%</b><span class="hint">принято ${pgNum(all.fact)}% · ${wgt === 'budget' ? `${money(all.done)} из ${money(all.total)}` : `${all.done} из ${all.total} карточек`}</span></div>
      <div class="pg-big"><span class="k">${term('planToday', 'По плану к сегодня')}</span><b>${pgNum(all.plan)}%</b><span class="hint">срок финиша уже наступил</span></div>
      <div class="pg-big"><span class="k">Разница</span><b class="${lagCls(all)}">${all.lag > 0 ? '−' : all.lag < 0 ? '+' : ''}${pgNum(Math.abs(all.lag))} п.п.</b><span class="hint">${lagText(all)}</span></div>
      <div class="pg-big"><span class="k">Проектов отстают</span><b class="${behind ? 'neg' : 'okv'}">${behind}</b><span class="hint">отставание ≥ 15 п.п.</span></div>
      <div class="pg-wide">${progBar(all)}</div></div>
    ${trendStrip(list)}
    <div class="pg-tools">${seg('pg-by', by[0], BY)}${seg('pg-view', view, PG_VIEWS)}<span class="hint">сначала отстающие</span></div>
    ${items.length ? PG_RENDER[view](items) : '<p class="hint pg-note">Нет карточек.</p>'}`}</section>`;
}

// 4.58 (35): mini-charts for 8 weeks — accepted (share of the cards that existed), overdue at the week's end, shifts in the week.
function trendSeries(list) {
  const weeks = Array.from({ length: 8 }, (_, i) => addDays(state.today, -7 * (7 - i)));
  const accOf = new Map(list.map(t => [t.id, t.status === 'done' ? L.reviewStats(t, state.today).accepted || '' : '']));
  const made = t => String(t.createdAt || t.start || '').slice(0, 10) || '0000';
  const shifts = list.flatMap(t => (t.history || []).filter(h => h && h.type === 'finish' && isDate(h.date)).map(h => h.date));
  return weeks.map(end => {
    const alive = list.filter(t => made(t) <= end);
    const acc = alive.filter(t => accOf.get(t.id) && accOf.get(t.id) <= end).length;
    const late = alive.filter(t => isDate(t.finish) && t.finish < end && !(accOf.get(t.id) && accOf.get(t.id) <= end) && !(t.status === 'review' && (t.history || []).some(h => h.type === 'status' && h.to === 'review' && h.date <= end))).length;
    return { end, acc: alive.length ? Math.round((acc / alive.length) * 100) : 0, late, shifts: shifts.filter(d => d > addDays(end, -7) && d <= end).length };
  });
}
function spark(values, tone = '') {
  const max = Math.max(1, ...values), min = Math.min(0, ...values), w = 96, h = 26;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - 2 - ((v - min) / (max - min || 1)) * (h - 4)}`).join(' ');
  return `<svg class="spark ${tone}" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${w}" cy="${pts.split(' ').at(-1).split(',')[1]}" r="2.4" fill="currentColor"/></svg>`;
}
function trendStrip(list) {
  if (!list.length) return '';
  const s = trendSeries(list), last = s.at(-1), first = s[0];
  const item = (label, key, fmt, goodUp) => {
    const v = s.map(x => x[key]), d = last[key] - first[key], tone = d === 0 ? '' : (d > 0) === goodUp ? 'up-good' : 'up-bad';
    return `<div class="trend" title="${esc(`${label} по неделям: ${s.map(x => `${fmtDate(x.end).slice(0, 5)} — ${fmt(x[key])}`).join(', ')}`)}"><span class="k">${label}</span><b class="num">${fmt(last[key])}</b>${spark(v, tone)}<span class="hint ${tone}">${d === 0 ? 'без изменений' : `${d > 0 ? '+' : '−'}${fmt(Math.abs(d))} за 8 нед.`}</span></div>`;
  };
  return `<div class="trends">${item('Принято', 'acc', x => `${x} %`, true)}${item('Сорвано на конец недели', 'late', x => String(x), false)}${item('Переносов за неделю', 'shifts', x => String(x), false)}</div>`;
}
function kpiStrip(list) {
  const tt = totals(list);
  if (!canMoney()) return trendStrip(list) + `<div class="kpis">
    <button type="button" class="kpi" data-act="kpi-go" data-f="active" title="Открыть эти карточки"><span class="k">В работе</span><span class="v">${tt.active}</span></button>
    <button type="button" class="kpi ${tt.overdue ? 'bad' : ''}" data-act="kpi-go" data-f="overdue" title="Открыть эти карточки"><span class="k">Срок сорван</span><span class="v">${tt.overdue}</span></button>
    <button type="button" class="kpi ${tt.review ? 'review' : ''}" data-act="kpi-go" data-f="review" title="Открыть эти карточки"><span class="k">На проверке</span><span class="v">${tt.review}</span></button>
    <button type="button" class="kpi ok" data-act="kpi-go" data-f="done" title="Открыть эти карточки"><span class="k">Принято</span><span class="v">${tt.done}</span></button>
    <button type="button" class="kpi" data-act="kpi-go" data-f="" title="Открыть все карточки"><span class="k">Всего карточек</span><span class="v">${tt.count}</span></button>
  </div>`;
  const dueNow = list.reduce((a, t) => a + L.cents(L.paymentPlan(t, state.today).dueNow), 0) / 100;
  return trendStrip(list) + `<div class="kpis">
    <button type="button" class="kpi" data-act="kpi-go" data-f="active" title="Открыть эти карточки"><span class="k">В работе</span><span class="v">${tt.active}</span></button>
    <button type="button" class="kpi ${tt.overdue ? 'bad' : ''}" data-act="kpi-go" data-f="overdue" title="Открыть эти карточки"><span class="k">Срок сорван</span><span class="v">${tt.overdue}</span></button>
    <button type="button" class="kpi ${tt.review ? 'review' : ''}" data-act="kpi-go" data-f="review" title="Открыть эти карточки"><span class="k">На проверке</span><span class="v">${tt.review}</span></button>
    <button type="button" class="kpi" data-act="kpi-go" data-f="" title="Открыть все карточки"><span class="k">Бюджет</span><span class="v" title="${money(tt.budget)}">${money(tt.budget)}</span></button>
    <button type="button" class="kpi ok" data-act="kpi-go" data-f="" title="Открыть все карточки"><span class="k">Оплачено</span><span class="v" title="${money(tt.paid)}">${money(tt.paid)}</span></button>
    <button type="button" class="kpi ${dueNow > 0 ? 'warn' : ''}" data-act="kpi-go" data-f="att:pay" title="Открыть эти карточки"><span class="k">Пора платить</span><span class="v" title="${money(dueNow)}">${money(dueNow)}</span></button>
    <button type="button" class="kpi" data-act="kpi-go" data-f="" title="Открыть все карточки"><span class="k">Всего осталось</span><span class="v" title="${money(tt.rest)}">${money(tt.rest)}</span></button>
  </div>`;
}

const panel = (title, items, emptyText, side) => `<section class="panel"><div class="panel-h"><h3>${title}</h3><span class="meta">${items.length}</span></div>
  <div>${items.length ? items.map(t => attItem(t, side)).join('') : `<div class="none">${emptyText}</div>`}</div></section>`;
/* ---------- long lists: draw the first part, «Показать ещё» for the rest ---------- */
// Building thousands of rows at once is what makes tabs slow; nobody reads past the first screens anyway.
const shownLimits = new Map();
const limitOf = (key, def) => shownLimits.get(key) || def;
function moreBtn(key, total, shown, step) {
  return total > shown ? `<button class="btn ghostbtn sm more-btn" type="button" data-act="show-more" data-key="${esc(key)}" data-step="${step}" data-shown="${shown}">Показать ещё ${Math.min(step, total - shown)} из ${total - shown}</button>` : '';
}
// Overview panel that can be folded (key → «o:key» in the folded set).
const panelK = (key, title, items, emptyText, side, extra = '') => {
  const f = isFolded('o:' + key);
  const lim = limitOf('o:' + key, 12);
  return `<section class="panel${f ? ' folded' : ''}" data-ov="${key}"><div class="panel-h">${foldBtn('o:' + key, f)}<h3>${title}</h3><span class="meta">${items.length}</span>${extra ? `<span class="spacer"></span>${extra}` : ''}</div>
  ${f ? '' : `<div>${items.length ? items.slice(0, lim).map(t => attItem(t, side)).join('') + moreBtn('o:' + key, items.length, Math.min(lim, items.length), 30) : `<div class="none">${emptyText}</div>`}</div>`}</section>`;
};

/* ---------- 4.1.1 (item 21): analytics in «Сводка» — from what Пульт already records ---------- */
// 4.62: four views — «Динамика» (the figures with 12 months and «лучше или хуже, чем было»), «Табель» (by directions),
// «Куда уходят дни» (shift days by reason, the longest shifts), «Выводы» (the main points in words, to copy).
let anView = loadLocal('anView', 'trend');
const AN_VIEWS = [['trend', 'Динамика'], ['table', 'Табель'], ['days', 'Куда уходят дни'], ['story', 'Выводы']];
const anPct = (x, n) => (n ? Math.round((x / n) * 100) : 0);
const anF1 = v => v.toFixed(1).replace('.', ',');
const anTone = p => (p >= 80 ? 'ok' : p >= 60 ? 'warn' : 'bad');
const anRoundsTone = r => (r <= 0.6 ? 'ok' : r <= 1 ? 'warn' : 'bad');
const anHours = m => Math.round(m / 60);
const anPerWork = b => (b.doneTimed ? Math.round(b.doneMinutes / b.doneTimed / 60) : null);
const anReason = r => SHIFT_REASONS[r] || 'не указана';
// A change against the 90 days before: ▲/▼ and the amount, green when it is better, red when worse.
function anDelta(now, was, better, fmt = v => String(Math.round(v)), unit = '') {
  if (now === null || was === null) return '<span class="hint">за 3 мес. мало данных для сравнения</span>';
  const d = Number(fmt(now - was).replace(',', '.'));
  const tone = !d || !better ? 'n' : (d > 0) === (better === 'up') ? 'ok' : 'bad';
  return `<span class="an-d ${tone}">${d > 0 ? '▲' : d < 0 ? '▼' : '='} ${fmt(Math.abs(now - was))}${unit}</span><span class="hint">к прошлым 3 мес.</span>`;
}
function anTrend(a) {
  const M = a.months, R = a.recent, P = a.prev;
  // A month with nothing to measure keeps the previous value, so the line does not drop to zero.
  const ser = f => { let last = 0; return M.map(m => { const v = f(m); if (v !== null) last = v; return last; }); };
  const title = (label, f) => esc(`${label} по месяцам: ${M.map(m => `${MONTHS[Number(m.key.slice(5)) - 1]} — ${f(m) ?? '—'}`).join(', ')}`);
  const card = (label, val, tone, sparkHtml, foot, tip) => `<div class="an-kpi an-kc"${tip ? ` title="${tip}"` : ''}><span class="hint">${label}</span><b class="num ${tone}">${val}</b>${sparkHtml}<span class="an-foot">${foot}</span></div>`;
  const okOf = b => (b.acc ? anPct(b.ok, b.acc) : null), rOf = b => (b.acc ? b.rounds / b.acc : null), sOf = b => (b.shifts ? Math.round(b.days / b.shifts) : null);
  const pw = anPerWork(a);
  return `<div class="an-kpis an-k6">
    ${card('Сдано в срок', a.acc ? anPct(a.ok, a.acc) + '%' : '—', a.acc ? 'kv-' + anTone(anPct(a.ok, a.acc)) : '', spark(ser(okOf), 'an-sp-ok'), a.acc ? `${a.ok} из ${a.acc} принятых · ${anDelta(okOf(R), okOf(P), 'up', undefined, ' п.п.')}` : 'принятых пока нет', title('Сдано в срок, %', okOf))}
    ${card('Кругов замечаний', a.acc ? anF1(a.rounds / a.acc) : '—', a.acc ? 'kv-' + anRoundsTone(a.rounds / a.acc) : '', spark(ser(rOf), 'an-sp-rev'), `в среднем на работу · ${anDelta(rOf(R), rOf(P), 'down', anF1)}`, title('Кругов замечаний на работу', m => (m.acc ? anF1(m.rounds / m.acc) : null)))}
    ${card('Средний перенос', a.shifts ? `${Math.round(a.days / a.shifts)} дн.` : '—', '', spark(ser(sOf), 'an-sp-warn'), a.shifts ? `переносов: ${a.shifts} · ${anDelta(sOf(R), sOf(P), 'down', undefined, ' дн.')}` : 'переносов не было', title('Средний перенос, дн.', sOf))}
    ${card('Переносов финиша', a.shifts, '', spark(M.map(m => m.shifts), 'an-sp-bad'), anDelta(R.shifts || P.shifts ? R.shifts : null, R.shifts || P.shifts ? P.shifts : null, 'down'), title('Переносов', m => m.shifts))}
    ${card('Часов по «Фокусу»', anHours(a.minutes) || '—', '', spark(M.map(m => anHours(m.minutes)), ''), `по таймеру в карточках · ${anHours(R.minutes)} ч за 3 мес.`, title('Часов', m => anHours(m.minutes)))}
    ${card('Часов на принятую работу', pw ?? '—', '', '', pw === null ? 'нет принятых карточек с таймером' : `по ${a.doneTimed} принятым с таймером «Фокус»`, '')}
  </div><p class="hint an-note">Кривая — последние 12 месяцев, сравнение — последние 3 месяца против трёх до них.</p>`;
}
function anTable(a) {
  const cls = (v, good, mid, lowIsGood = false) => (v === null ? '' : lowIsGood ? (v <= good ? 'g' : v <= mid ? 'y' : 'r') : v >= good ? 'g' : v >= mid ? 'y' : 'r');
  const row = (g, tot = false) => {
    const ok = g.acc ? anPct(g.ok, g.acc) : null, first = g.acc ? anPct(g.first, g.acc) : null, r = g.acc ? g.rounds / g.acc : null;
    const avg = g.shifts ? Math.round(g.days / g.shifts) : null, per = g.acc ? g.shifts / g.acc : null, pw = anPerWork(g);
    const td = (v, c) => `<td class="num ${tot ? '' : c}">${v}</td>`;
    return `<tr${tot ? ' class="tot"' : ''}><td>${tot ? 'Всего' : esc(g.label || 'Прочие')}</td><td class="num n">${g.acc || '—'}</td>
      ${td(ok === null ? '—' : ok + '%', cls(ok, 80, 60))}${td(first === null ? '—' : first + '%', cls(first, 60, 45))}${td(r === null ? '—' : anF1(r), cls(r, 0.6, 1, true))}
      ${td(g.shifts || '—', cls(per, 0.3, 0.6, true))}${td(avg === null ? '—' : avg + ' дн.', cls(avg, 5, 7, true))}<td class="num n">${anHours(g.minutes) || '—'}</td><td class="num n">${pw ?? '—'}</td></tr>`;
  };
  const rows = [...a.groups].filter(g => g.acc || g.shifts || g.minutes).sort((x, y) => (y.acc ? y.ok / y.acc : -1) - (x.acc ? x.ok / x.acc : -1) || y.acc - x.acc);
  return `<div class="tablewrap"><table class="an-sc"><thead><tr><th>Направление</th><th>Принято</th><th>В срок</th><th>С первого раза</th><th>Кругов</th><th>Переносов</th><th>Ср. перенос</th><th>Часов</th><th>Ч / работу</th></tr></thead><tbody>
    ${rows.map(g => row(g)).join('')}${row(a, true)}</tbody></table></div>
    <p class="hint an-note">Зелёный — хорошо, жёлтый — так себе, красный — плохо. В срок: от 80% / 60–79%; с первого раза: от 60% / 45–59%; кругов: до 0,6 / до 1; переносов на принятую работу: до 0,3 / до 0,6; средний перенос: до 5 / до 7 дн. «Ч / работу» — по принятым карточкам с таймером.</p>`;
}
function anDays(a, tasks) {
  if (!a.shifts) return '<p class="hint an-note">Переносов не было.</p>';
  const reasons = Object.entries(a.reasons).sort((x, y) => y[1].days - x[1].days || y[1].n - x[1].n);
  const max = Math.max(1, ...reasons.map(r => r[1].days));
  const ext = (a.reasons.customer?.days || 0) + (a.reasons.input?.days || 0);
  return `<div class="an-lost"><div><span class="hint">Потеряно на переносах</span><div class="an-big num">${a.days} <small>дн.</small></div>
      <span class="hint">${a.shifts} ${plural(a.shifts, 'перенос', 'переноса', 'переносов')} · в среднем ${Math.round(a.days / a.shifts)} дн.</span>
      ${ext ? `<p><b>${anPct(ext, a.days)}%</b> дней — из-за заказчика и задержки исходных данных.</p>` : ''}</div>
    <div>${reasons.map(([r, x]) => `<button class="an-go" type="button" data-act="shift-list" data-v="${esc(r)}" title="Список переносов по этой причине"><div class="an-row an-rrow"><span class="an-l">${esc(anReason(r))}</span><span class="an-b"><i class="sr-${SHIFT_TONE[r] || 'o'}" style="width:${Math.round((x.days / max) * 100)}%"></i></span><span class="an-v num"><b>${x.days} дн.</b> · ${x.n} пер.</span></div></button>`).join('')}
      <h4 class="an-sub">Самые длинные переносы</h4><div class="an-top">${a.longest.map(({ t, h, days }) => `<button class="an-go" type="button" data-act="open-task" data-id="${esc(t.id)}" title="Открыть карточку"><span class="an-tl"><b>${esc(marksText(t))}</b><span>${esc(projectOf(t)?.name || '—')}${h.note ? ` — <span class="hint">«${esc(h.note)}»</span>` : ''}</span><span class="hint">${esc(anReason(h.reason || ''))} · ${fmtDate(h.date)}</span><b class="num neg">+${days} дн.</b></span></button>`).join('')}</div>
      ${shiftMonths(tasks)}</div></div>`;
}
// The main points in words; each needs enough data, otherwise it is left out.
function anStoryLines(a) {
  const lines = [], R = a.recent, P = a.prev;
  if (a.acc) {
    let l = `Сдано в срок <b>${anPct(a.ok, a.acc)}%</b> работ (${a.ok} из ${a.acc}).`;
    if (R.acc && P.acc) { const r = anPct(R.ok, R.acc), d = r - anPct(P.ok, P.acc); l += ` За последние 3 месяца — <b>${r}%</b>, ${d ? `на <b class="${d > 0 ? 'okv' : 'neg'}">${Math.abs(d)} п.п. ${d > 0 ? 'лучше' : 'хуже'}</b>, чем` : 'столько же, сколько'} за 3 месяца до них.`; }
    lines.push(l);
  }
  const big = a.groups.filter(g => g.acc >= 3 && g.label);
  if (big.length >= 2) {
    const by = [...big].sort((x, y) => x.ok / x.acc - y.ok / y.acc), worst = by[0], best = by.at(-1);
    if (worst.ok / worst.acc < best.ok / best.acc) lines.push(`Чаще всего срок срывается у направления <b>«${esc(worst.label)}»</b>: в срок только <b class="neg">${anPct(worst.ok, worst.acc)}%</b>. Лучше всех — «${esc(best.label)}» (${anPct(best.ok, best.acc)}%).`);
    const rr = [...big].sort((x, y) => y.rounds / y.acc - x.rounds / x.acc)[0];
    if (a.acc && rr.rounds && rr.rounds / rr.acc > a.rounds / a.acc) lines.push(`Больше всего кругов замечаний — <b>«${esc(rr.label)}»</b>: <b class="neg">${anF1(rr.rounds / rr.acc)}</b> на работу при среднем ${anF1(a.rounds / a.acc)}.`);
  }
  if (a.shifts) {
    const [r, x] = Object.entries(a.reasons).sort((p, q) => q[1].days - p[1].days)[0];
    lines.push(`Главная причина переносов — <b>${esc(anReason(r).toLowerCase())}</b>: ${x.n} ${plural(x.n, 'перенос', 'переноса', 'переносов')}, <b>${x.days} дн.</b> из ${a.days}.`);
    const ext = (a.reasons.customer?.days || 0) + (a.reasons.input?.days || 0);
    if (ext) lines.push(`<b>${anPct(ext, a.days)}%</b> дней переносов — из-за заказчика и задержки исходных данных.`);
  }
  const pw = anPerWork(a);
  if (pw !== null) lines.push(`На одну принятую работу уходит в среднем <b>${pw} ч</b> по таймеру «Фокус» (${a.doneTimed} ${plural(a.doneTimed, 'карточка', 'карточки', 'карточек')} с таймером).`);
  return lines;
}
function anStory(a) {
  const lines = anStoryLines(a);
  if (!lines.length) return '<p class="hint an-note">Пока мало данных для выводов.</p>';
  return `<div class="an-story"><ol>${lines.map(l => `<li>${l}</li>`).join('')}</ol>
    <div class="an-side"><b>Для планёрки или письма</b><span class="hint">Те же пункты простым текстом — вставить в мессенджер или письмо.</span>
      <button class="btn sm" type="button" data-act="an-copy">Скопировать текст</button></div></div>`;
}
const AN_RENDER = { trend: anTrend, table: anTable, days: anDays, story: anStory };
function analyticsPanel(tasks) {
  const key = 'o:analytics', fold = isFolded(key);
  const a = L.analytics(tasks, state.today, t => A.directionOfMark(sectionsOf(t)[0] || '')?.label || '');
  if (!a.acc && !a.shifts && !a.minutes) return '';
  const view = AN_RENDER[anView] ? anView : 'trend';
  const seg = `<span class="seg">${AN_VIEWS.map(([v, label]) => `<button class="btn sm ${v === view ? 'on' : ''}" type="button" data-act="an-view" data-v="${v}" aria-pressed="${v === view}">${label}</button>`).join('')}</span>`;
  return `<section class="panel an${fold ? ' folded' : ''}" data-an-view="${view}"><div class="panel-h">${foldBtn(key, fold)}<h3>Аналитика</h3><span class="meta">по всем карточкам, что вам видны</span><span class="spacer"></span>${fold ? '' : seg}</div>
    ${fold ? '' : AN_RENDER[view](a, tasks)}</section>`;
}
// 4.58 (18): the shifts of the finish by month and reason (6 months), a click — the list of them.
const SHIFT_TONE = { customer: 'c', input: 'i', contractor: 'x', other: 'o', '': 'o' };
function shiftEntries(tasks) { return tasks.flatMap(t => (t.history || []).filter(h => h && h.type === 'finish' && isDate(h.date)).map(h => ({ t, h }))); }
function shiftMonths(tasks) {
  const all = shiftEntries(tasks), months = [];
  const d = new Date(state.today + 'T00:00:00'); d.setDate(1);
  for (let i = 5; i >= 0; i--) { const x = new Date(d); x.setMonth(d.getMonth() - i); months.push(todayStr(x).slice(0, 7)); }
  const rows = months.map(m => { const list = all.filter(x => x.h.date.slice(0, 7) === m); const by = {}; for (const x of list) { const r = SHIFT_REASONS[x.h.reason] ? x.h.reason : 'other'; by[r] = (by[r] || 0) + 1; } return { m, n: list.length, by }; });
  const max = Math.max(1, ...rows.map(r => r.n));
  if (!rows.some(r => r.n)) return '';
  return `<h4 class="an-sub">По месяцам</h4><div class="an-months">${rows.map(r => `<div class="an-mo" title="${esc(`${MONTHS_FULL[Number(r.m.slice(5)) - 1]}: переносов ${r.n}${Object.entries(r.by).map(([k, n]) => `\n${SHIFT_REASONS[k] || 'другое'} — ${n}`).join('')}`)}"><span class="an-stack" style="height:${Math.round((r.n / max) * 100)}%">${Object.entries(r.by).map(([k, n]) => `<i class="sr-${SHIFT_TONE[k] || 'o'}" style="flex:${n}"></i>`).join('')}</span><b class="num">${r.n || ''}</b><span class="hint">${MONTHS[Number(r.m.slice(5)) - 1]}</span></div>`).join('')}</div>
    <div class="tl-legend hint">${Object.entries(SHIFT_REASONS).map(([k, l]) => `<span class="sr-key sr-${SHIFT_TONE[k]}"></span>${esc(l.toLowerCase())}`).join(' ')}</div>`;
}
function shiftListDialog(reason) {
  const list = shiftEntries(tasksArr()).filter(x => (SHIFT_REASONS[x.h.reason] ? x.h.reason : 'other') === (SHIFT_REASONS[reason] ? reason : 'other')).sort((a, b) => b.h.date.localeCompare(a.h.date));
  openModal(`<div class="modal wide-modal" role="dialog" aria-modal="true" aria-labelledby="sl-t"><h2 id="sl-t">Переносы: ${esc(SHIFT_REASONS[reason] || 'другая причина')} · ${list.length}</h2>
    <div class="tablewrap tall"><table><thead><tr><th>Когда</th><th>Раздел</th><th>Проект</th><th>Финиш</th><th>Комментарий</th></tr></thead><tbody>${list.map(({ t, h }) => `<tr class="row" data-act="open-task" data-id="${esc(t.id)}"><td class="num">${fmtDate(h.date)}</td><td>${marksHtml(t)}</td><td>${esc(projectOf(t)?.name || '—')}</td><td class="num">${fmtDate(h.from)} → ${fmtDate(h.to)}</td><td class="hint">${esc(h.note || '')}</td></tr>`).join('') || '<tr class="empty-row"><td colspan="5">Переносов нет.</td></tr>'}</tbody></table></div>
    <div class="modal-f"><button class="btn primary" type="button" data-m="close">Закрыть</button></div></div>`);
}
onAct({
  'shift-list': ({ el }) => { shiftListDialog(el.dataset.v); },
  'an-view': ({ el }) => { anView = el.dataset.v; saveLocal('anView', anView); renderNow(); },
  'an-copy': async () => {
    const lines = anStoryLines(L.analytics(tasksArr(), state.today, t => A.directionOfMark(sectionsOf(t)[0] || '')?.label || ''));
    const text = [`Аналитика Пульта на ${fmtDate(state.today)}`, ...lines.map((l, i) => `${i + 1}. ${new DOMParser().parseFromString(l, 'text/html').body.textContent}`)].join('\n');
    try { await navigator.clipboard.writeText(text); toast('Текст скопирован'); } catch { toast('Не удалось скопировать.', true); }
  },
});
function viewOverview() {
  if (isEmpty()) return emptyState();
  const list = tasksArr();
  const a = attention();
  const projects = liveProjects();
  const projRows = projects.map(p => {
    const pt = list.filter(t => t.projectId === p.id), x = totals(pt);
    return `<tr class="row" data-act="goto-project" data-id="${esc(p.id)}">
      <td><b>${esc(p.name)}</b>${p.code ? ` <span class="hint mono">${esc(p.code)}</span>` : ''}</td>
      <td>${projectStageChip(p)}</td>
      <td>${goalHtml(pt, true)}</td>
      <td class="num ${x.overdue ? 'neg' : ''}">${x.overdue ? `<button class="linkbtn num" type="button" data-act="kpi-go" data-f="overdue" data-p="${esc(p.id)}" title="Открыть сорванные карточки проекта">${x.overdue}</button>` : '—'}</td>
      <td class="num">${x.review ? `<button class="linkbtn num" type="button" data-act="kpi-go" data-f="review" data-p="${esc(p.id)}" title="Открыть карточки на проверке">${x.review}</button>` : '—'}</td>
      ${canMoney() ? `<td class="r num">${money(x.budget)}</td><td class="r num">${money(x.paid)}</td>` : ''}
      ${canMoney() ? `<td class="r num ${x.rest < 0 ? 'neg' : ''}">${money(x.rest)}</td>` : ''}</tr>`;
  }).join('');
  const fresh = list.filter(unread), absent = list.filter(t => absHits(t).length), quiet = quietList(list);
  // Panels: [key, title, items, empty text (shown even when empty) | '' (hidden when empty), side renderer, extra header].
  const defs = [
    ['overdue', 'Срок сорван', a.overdue, 'Просроченных карточек нет.'],
    ['soon', 'Сдача в ближайшие 14 дней', a.soon, 'В ближайшие две недели сдач нет.'],
    ['new', 'Новое для вас', fresh, '', sideNew],
    ['review', 'Ждут вашей проверки', a.review, '', sideReview],
    ['absence', 'Срок попадает на отпуск или больничный', absent, '', sideAbsence],
    ['quiet', 'Тишина по карточкам', quiet, '', sideQuiet, quietSelect()],
    ['profile', 'Поручено не по профилю', offProfile(list), '', sideProfile],
    ['blocked', 'Под угрозой из-за смежников', a.blocked, '', sideBlocked],
    ['milestones', 'Сорваны контрольные точки', a.milestones, '', sideMilestone],
    ...(canMoney() ? [['pay', 'Пора платить', a.pay, '', sidePay], ['noact', 'Принято, но акт не подписан', a.noAct, '', sideNoAct]] : []),
  ];
  // 4.30: every block of the overview — the panels, «Выполнение», «Аналитика», the customers', «Проекты» — in one order,
  // dragged by «⠿» and hidden by «✕» right on the page (or with the right click on its title).
  const byKey = new Map(defs.map(d => [d[0], d]));
  const projectsBlock = () => `<section class="panel${isFolded('o:projects') ? ' folded' : ''}"><div class="panel-h">${foldBtn('o:projects', isFolded('o:projects'))}<h3>Проекты</h3><span class="meta">${projects.length}</span></div>
    ${isFolded('o:projects') ? '' : `<div class="tablewrap"><table><thead><tr><th>Проект</th><th>Стадия</th><th>${game ? 'Цель: разделы приняты' : 'Разделы приняты'}</th><th>Сорвано</th><th>На проверке</th>${canMoney() ? '<th class="r">Бюджет</th><th class="r">Оплачено</th><th class="r">Остаток</th>' : ''}</tr></thead>
    <tbody>${projRows || '<tr class="empty-row"><td colspan="8">Проектов пока нет.</td></tr>'}</tbody></table></div>`}</section>`;
  const WIDE = { progress: () => (A.isGip(state.me) ? progressDashboard(list) : kpiStrip(list)), analytics: () => (isSpec() ? '' : analyticsPanel(list)), cabinet: () => cabinetInbox(), customer: () => customerAlerts(), projects: projectsBlock };
  const blockHtml = k => {
    if (WIDE[k]) return WIDE[k]();
    const d = byKey.get(k);
    return d && (d[2].length || d[3]) ? panelK(...d) : '';
  };
  // Hidden by default (or by the user) but not empty: say so, so nothing urgent slips by unnoticed.
  const hiddenWithCards = defs.filter(d => ovPrefs.hidden.includes(d[0]) && d[2].length);
  const hiddenLine = hiddenWithCards.length || ovPrefs.hidden.some(k => WIDE[k]) ? `<div class="ov-hidden hint">${hiddenWithCards.length ? `Скрытые панели, в которых есть карточки: ${hiddenWithCards.map(([k, t, items]) => `<button class="linkbtn" type="button" data-act="ov-show" data-id="${k}" title="Показать панель в сводке">${esc(t)} (${items.length})</button>`).join(', ')} · ` : `Скрыто блоков: ${ovPrefs.hidden.filter(k => ovAllKeys().includes(k)).length} · `}<button class="linkbtn" type="button" data-act="ov-show-all">показать все</button></div>` : '';
  // Panels and «Проекты» fold themselves (their own ▾); the other blocks are folded by the frame.
  return `<div class="ov-bar">${ovMenu()}</div>${blocksHtml('ov', ovAllKeys(), blockHtml, { wide: k => !!WIDE[k], selfFold: k => !WIDE[k] || k === 'projects', hiddenLine })}`;
}
// Customer side of projects: documents running out (within «напомнить за N дн.») and overdue requests to the customer.
function customerAlerts() {
  if (isSpec()) return '';
  const items = [];
  for (const p of liveProjects()) {
    for (const d of p.docs || []) {
      if (!isDate(d.until)) continue;
      const left = dayNum(d.until) - dayNum(state.today);
      if (left <= (d.remind ?? 60)) items.push({ p, sort: left, text: `${d.title}`, side: left < 0 ? `<span class="neg">истёк ${fmtDate(d.until)}</span>` : `<span class="warnv">до ${fmtDate(d.until)} · ${left} дн.</span>` });
    }
    for (const r of p.requests || []) if (!r.done && isDate(r.due) && r.due <= addDays(state.today, 3)) items.push({ p, sort: dayNum(r.due) - dayNum(state.today), text: `Ждём от заказчика: ${r.title}`, side: r.due < state.today ? `<span class="neg">срок прошёл ${fmtDate(r.due)}</span>` : `<span class="warnv">до ${fmtDate(r.due)}</span>` });
  }
  if (!items.length) return '';
  items.sort((a, b) => a.sort - b.sort);
  return `<section class="panel"><div class="panel-h"><h3>Заказчик: сроки документов и запросы</h3><span class="meta">${items.length}</span></div>
    ${items.map(x => `<button class="att cust-alert" type="button" data-act="open-project-cust" data-id="${esc(x.p.id)}"><span><b>${esc(x.text)}</b><br><span class="hint">${esc(x.p.name)}</span></span><span class="r">${x.side}</span></button>`).join('')}</section>`;
}
// Overview layout: panel order and hidden panels, per computer. Folding uses the shared «folded» set (o:key).
const OV_TITLES = { overdue: 'Срок сорван', soon: 'Сдача в ближайшие 14 дней', new: 'Новое для вас', review: 'Ждут вашей проверки', absence: 'Отпуск/больничный на сроке',
  quiet: 'Тишина по карточкам', progress: 'Выполнение (дашборд)', profile: 'Не по профилю', blocked: 'Под угрозой из-за смежников', milestones: 'Сорваны контрольные точки', pay: 'Пора платить', noact: 'Акт не подписан', analytics: 'Аналитика', cabinet: 'От заказчиков', customer: 'Заказчик: сроки документов и запросы', projects: 'Проекты (таблица)' };
let ovPrefs = { order: [], hidden: [], ...loadLocal('overview', {}) };
// 2.5: a shorter overview by default — the rest is switched on in «Настройки → Панели сводки».
const OV_DEFAULT_HIDDEN = ['absence', 'quiet', 'profile', 'blocked', 'milestones', 'pay', 'noact'];
if (!ovPrefs.v) { ovPrefs = { ...ovPrefs, hidden: [...new Set([...ovPrefs.hidden, ...OV_DEFAULT_HIDDEN])], v: 2 }; saveLocal('overview', ovPrefs); }
function ovOrder(keys) {
  const order = ovPrefs.order.filter(k => keys.includes(k));
  for (const k of keys) if (!order.includes(k)) order.push(k);
  return order;
}
function setOvPrefs(patch) { ovPrefs = { ...ovPrefs, ...patch }; saveLocal('overview', ovPrefs); renderNow(); }
function ovMenu() {
  // 4.60: the norms of the workshop and the «what if» draft of the schedule
  const plan = canEditFields() ? `<button class="btn ghostbtn sm" type="button" data-act="whatif" title="Черновик поверх графика всех проектов: новый объект, перенос, ещё человек — и что будет с загрузкой и сдачами">Что если…</button><button class="btn ghostbtn sm" type="button" data-act="norms" title="Сколько обычно занимает раздел — по закрытым проектам">Нормы…</button>` : '';
  return `${plan}<button class="btn ghostbtn sm" type="button" data-act="settings" data-sec="ov" title="Какие панели показывать и в каком порядке">${icon('gear')} Панели</button>`;
}
const ovKeys = () => Object.keys(OV_TITLES).filter(k => !['projects', 'progress'].includes(k) && (canMoney() || !['pay', 'noact'].includes(k)));
// 4.30: all the blocks in one order (the old order of the page: «Выполнение» first, the customers' and «Проекты» last).
const ovAllKeys = () => ['progress', ...ovKeys().filter(k => !['analytics', 'cabinet', 'customer'].includes(k)), 'analytics', 'cabinet', 'customer', 'projects'].filter((k, i, a) => a.indexOf(k) === i);
function ovRowsHtml() {
  const keys = ovOrder(ovAllKeys());
  const row = (k, i, n) => `<div class="cols-row"><label class="chk"><input type="checkbox" data-act="ov-toggle" data-id="${k}"${ovPrefs.hidden.includes(k) ? '' : ' checked'}> ${OV_TITLES[k] || k}</label><span class="spacer"></span>${
    i >= 0 ? `<button class="btn ghostbtn sm" type="button" data-act="ov-move" data-id="${k}" data-dir="-1"${i ? '' : ' disabled'}>↑</button><button class="btn ghostbtn sm" type="button" data-act="ov-move" data-id="${k}" data-dir="1"${i < n - 1 ? '' : ' disabled'}>↓</button>` : ''}</div>`;
  return `<p class="hint">Пустые панели прячутся сами. Свернуть панель — стрелка ▾ у её названия.</p>${keys.map((k, i) => row(k, i, keys.length)).join('')}
    <button class="btn ghostbtn sm" type="button" data-act="ov-reset">Как было</button>`;
}
function moveOv(id, dir) {
  const keys = ovOrder(ovAllKeys()), i = keys.indexOf(id), j = i + dir;
  if (i < 0 || j < 0 || j >= keys.length) return;
  [keys[i], keys[j]] = [keys[j], keys[i]];
  setOvPrefs({ order: keys });
}

// The list shows projects as compact cards; a click opens the project page.
function projectPanel(p, list) {
  const pt = list.filter(t => t.projectId === p.id), x = totals(pt);
  const now = L.projectNow(p, state.today);
  return `<section class="panel pcard ${p.archived ? 'archived' : ''}" id="p-${esc(p.id)}">
    <div class="panel-h">
      <button class="pcard-open" type="button" data-act="project-page" data-id="${esc(p.id)}">${projIcon(p)}<h3>${esc(p.name)}</h3></button>
      ${p.archived ? '<span class="chip tone-idle">в архиве</span>' : projectStageChip(p)}
      ${p.code ? `<span class="pcode mono">${esc(p.code)}</span>` : ''}
      ${p.client ? `<span class="meta">${esc(p.client)}</span>` : ''}
      <span class="spacer"></span>
      ${p.folder ? `<button class="btn ghostbtn sm" data-act="open-folder" data-id="${esc(p.id)}" type="button" title="${esc(p.folder)}">Папка проекта</button>` : ''}
      ${p.archived ? `<button class="btn sm" data-act="unarchive" data-id="${esc(p.id)}" type="button">Вернуть из архива</button>` : ''}
      <button class="btn ghostbtn sm" data-act="open-project" data-id="${esc(p.id)}" type="button">Изменить</button>
    </div>
    <button class="pcard-body" type="button" data-act="project-page" data-id="${esc(p.id)}">
      ${ptProgress(pt) || '<span class="hint">задач пока нет</span>'}
      <span class="meta">${[taskCounts(pt).work ? `в работе ${taskCounts(pt).work}` : '', x.review ? `на проверке ${x.review}` : '',
        now.current ? `этап: ${esc(L.phaseLabel(now.current.key))}${now.behind ? ` <span class="neg">(отставание ${now.behind} дн.)</span>` : ''}` : '',
        memberIds(p).length ? `участников ${memberIds(p).length}` : '', (() => { const c = chatById(projectChatId(p.id)); const n = c ? msgUnread(c).length : 0; return n ? `<b class="chat-new">чат: новых ${n}</b>` : ''; })()].filter(Boolean).join(' · ')}</span>
    </button>
  </section>`;
}

// Completion forecast (3.6): at the pace of the last 60 days (works accepted per day), when will the remaining
// works of the project be accepted, against the latest planned finish. Assignments are not counted.
function projectForecast(tasks) {
  const work = tasks.filter(t => t.kind !== 'assign');
  const left = work.filter(t => t.status !== 'done');
  if (!work.length) return null;
  if (!left.length) return { done: true };
  const from = addDays(state.today, -60);
  const accepted = work.filter(t => t.status === 'done' && (([...(t.history || [])].reverse().find(h => h.type === 'status' && h.to === 'done')?.date) || '') >= from).length;
  const plan = left.map(t => t.finish).filter(isDate).sort().at(-1) || '';
  if (accepted < 2) return { few: true, accepted, left: left.length, plan };
  const date = addDays(state.today, Math.ceil(left.length / (accepted / 60)));
  return { date, plan, accepted, left: left.length, late: plan ? dayNum(date) - dayNum(plan) : null };
}
function forecastTile(tasks, tile) {
  const f = projectForecast(tasks);
  if (!f || f.done) return '';
  if (f.few) return `<div class="pt-kpi" title="Прогноз считается по темпу приёмки за 60 дней; принято за это время: ${f.accepted}"><b>—</b><span>прогноз сдачи: мало данных (принято за 60 дн.: ${f.accepted})</span></div>`;
  const tone = f.late > 14 ? 'bad' : f.late > 0 ? 'warn' : '';
  return tile(fmtDate(f.date), `прогноз сдачи всех работ · темп ${f.accepted} за 60 дн.${f.plan ? ` · план ${fmtDate(f.plan)}${f.late ? ` (${f.late > 0 ? '+' : ''}${f.late} дн.)` : ''}` : ''}`, tone);
}

/* ---------- buttons and links of this part: data-act → handler (dispatched in 38-events.js) ---------- */
onAct({
  'prog-weight': ({ el }) => { progWeight = el.dataset.v; saveLocal('progWeight', progWeight); renderNow(); },
  'pg-view': ({ el }) => { pgView = el.dataset.v; saveLocal('pgView', pgView); renderNow(); },
  'pg-by': ({ el }) => { pgBy = el.dataset.v; saveLocal('pgBy', pgBy); renderNow(); },
  'show-more': ({ el }) => { shownLimits.set(el.dataset.key, Number(el.dataset.shown) + Number(el.dataset.step)); renderNow(); },
  'ov-move': ({ el }) => { moveOv(el.dataset.id, Number(el.dataset.dir)); },
  'ov-show': ({ el }) => { const b = BLK[blkScope(el)]; b.set({ hidden: b.prefs().hidden.filter(k => k !== el.dataset.id) }); },
  'ov-show-all': ({ el }) => { BLK[blkScope(el)].set({ hidden: [] }); },
  'ov-hide': ({ el, id }) => { const b = BLK[blkScope(el)]; b.set({ hidden: [...new Set([...b.prefs().hidden, id])] }); toast(`«${b.titles[id] || id}» скрыт — вернуть: «показать все» внизу ${b.where} или правый щелчок по блоку`); },
  'ov-reset': () => { setOvPrefs({ order: [], hidden: [...OV_DEFAULT_HIDDEN], wide: {}, layout: {} }); },
});

/* ---------- 4.35: blocks of «Мой день» and «Сводка» — one set of tools for both ----------
   On a block (shown on hover): ⠿ drag to another place, ▾ fold to its title, ⇔ whole row / half, ✕ hide. The right
   click on a block's title — the same and «Как было». Per computer: «Сводка» keeps its old settings key ('overview'),
   «Мой день» — 'dayBlocks'. Folding uses the shared «folded» set: o:<key> for the overview, d:<key> for the day. */
let dayPrefs = { order: [], hidden: [], wide: {}, ...loadLocal('dayBlocks', {}) };
function setDayPrefs(patch) { dayPrefs = { ...dayPrefs, ...patch }; saveLocal('dayBlocks', dayPrefs); renderNow(); }
let projBlkPrefs = { order: [], hidden: [], wide: {}, ...loadLocal('projBlocks', {}) };
function setProjBlkPrefs(patch) { projBlkPrefs = { ...projBlkPrefs, ...patch }; saveLocal('projBlocks', projBlkPrefs); renderNow(); }
const PROJ_BLK_TITLES = { problems: 'Что мешает проекту', sum: 'Сводка проекта', people: 'Участники', cost: 'Себестоимость' };
const DAY_TITLES = { kpis: 'Счётчики', ai: 'Обзор ИИ на сегодня', radar: 'Радар рисков', first: 'Сначала это', mine: 'Мои карточки' };
const BLK = {
  ov: { prefs: () => ovPrefs, set: setOvPrefs, titles: OV_TITLES, fold: 'o:', reset: () => setOvPrefs({ order: [], hidden: [...OV_DEFAULT_HIDDEN], wide: {}, layout: {} }), where: 'сводки', defW: 4 },
  day: { prefs: () => dayPrefs, set: setDayPrefs, titles: DAY_TITLES, fold: 'd:', reset: () => setDayPrefs({ order: [], hidden: [], wide: {}, layout: {} }), where: '«Моего дня»', defW: 6 },
  // 4.39: the head of a project page (summary and participants) — one layout for every project.
  pt: { prefs: () => projBlkPrefs, set: setProjBlkPrefs, titles: PROJ_BLK_TITLES, fold: 'pb:', reset: () => setProjBlkPrefs({ order: [], hidden: [], wide: {}, layout: {} }), where: 'страницы проекта', defW: 6 },
};
function blkOrder(scope, keys) {
  const order = (BLK[scope].prefs().order || []).filter(k => keys.includes(k));
  for (const k of keys) if (!order.includes(k)) order.push(k);
  return order;
}
const blkWide = (scope, k, byDefault) => { const w = BLK[scope].prefs().wide || {}; return k in w ? !!w[k] : byDefault; };
// The grid of blocks. html(k) — a block's HTML ('' — nothing to show); wide(k) — whole row by default;
// selfFold(k) — the block draws its own folded state (its title with ▸).
function blocksHtml(scope, keys, html, { wide = () => false, selfFold = () => false, hiddenLine = null } = {}) {
  const b = BLK[scope], prefs = b.prefs(), all = blkOrder(scope, keys);
  const tools = (k, folded, w) => `<span class="ov-tools"><button class="ov-grip" type="button" data-ov-grip="${k}" title="Перетащите, чтобы переставить блок" aria-label="Переставить блок">⠿</button><button type="button" data-act="blk-fold" data-scope="${scope}" data-id="${k}" title="${folded ? 'Развернуть' : 'Свернуть до заголовка'}" aria-label="${folded ? 'Развернуть' : 'Свернуть'}">${folded ? '▸' : '▾'}</button><button type="button" data-act="blk-wide" data-scope="${scope}" data-id="${k}" title="${w ? 'В половину ширины' : 'Во всю ширину'}" aria-label="${w ? 'В половину ширины' : 'Во всю ширину'}">${w ? '⇥' : '⇔'}</button><button type="button" data-act="ov-hide" data-scope="${scope}" data-id="${k}" title="Скрыть блок (вернуть — строка «показать все» внизу или правый щелчок)" aria-label="Скрыть блок">✕</button></span>`;
  // 4.36: a free layout — each block's place and size on a grid of 12 columns (prefs.layout: { key: { x, y, w, h } },
  // h null — as high as its content). Without a saved place a block takes the first free one, in the order above.
  const lay = prefs.layout || {}, at = k => (lay[k] && Number.isFinite(lay[k].y) ? lay[k].y * 100 + lay[k].x : Infinity);
  const shown = all.filter(k => !prefs.hidden.includes(k)).map((k, i) => ({ k, i })).sort((a, b) => at(a.k) - at(b.k) || a.i - b.i).map(x => x.k);
  const blocks = shown.map(k => {
    const fold = isFolded(b.fold + k), folded = fold && !selfFold(k), body = folded ? 'x' : html(k);
    if (!body) return '';
    const L0 = lay[k] || {}, dw = blkWide(scope, k, wide(k)) ? BLK_COLS : b.defW, w = Number.isFinite(L0.w) ? L0.w : dw;
    const inner = folded ? `<section class="panel folded"><div class="panel-h">${foldBtn(b.fold + k, true)}<h3>${esc(b.titles[k] || k)}</h3></div></section>` : body;
    const fixed = Number.isFinite(L0.h) && !fold;
    return `<div class="ov-blk${w >= BLK_COLS ? ' wide' : ''}${fixed ? ' fixed-h' : ''}" data-ov-key="${k}" data-w="${w}" data-dw="${dw}"${Number.isFinite(L0.x) ? ` data-x="${L0.x}" data-y="${L0.y}"` : ''}${fixed ? ` data-h="${L0.h}"` : ''}>${tools(k, fold, w >= BLK_COLS)}${inner}<i class="blk-rs" data-blk-rs="${k}" title="Потяните, чтобы изменить ширину и высоту (двойной щелчок — высота по содержимому)" aria-hidden="true"></i></div>`;
  }).join('');
  const hidden = prefs.hidden.filter(k => keys.includes(k));
  const line = hiddenLine ?? (hidden.length ? `<div class="ov-hidden hint">Скрыто блоков: ${hidden.length} (${hidden.map(k => `<button class="linkbtn" type="button" data-act="ov-show" data-scope="${scope}" data-id="${k}">${esc(b.titles[k] || k)}</button>`).join(', ')}) · <button class="linkbtn" type="button" data-act="ov-show-all" data-scope="${scope}">показать все</button></div>` : '');
  return `<div class="ov-grid bgrid ${scope}-grid" data-scope="${scope}" data-keys="${esc(all.join(' '))}">${blocks}</div>${line}`;
}
const blkScope = el => (BLK[el?.dataset.scope] ? el.dataset.scope : 'ov');
onAct({
  'blk-fold': ({ el }) => { const k = BLK[blkScope(el)].fold + el.dataset.id; setFold([k], !isFolded(k)); },
  'blk-wide': ({ el }) => {
    const sc = blkScope(el), b = BLK[sc], k = el.dataset.id, blk = document.querySelector(`.${sc}-grid .ov-blk[data-ov-key="${k}"]`);
    if (!blk) return;
    const wideNow = blk.classList.contains('wide'), w = wideNow ? (Number(blk.dataset.dw) < BLK_COLS ? Number(blk.dataset.dw) : b.defW) : BLK_COLS;
    blkSave(blk.closest('.bgrid'), { [k]: { w } });
  },
  'blk-reset': ({ el }) => {
    const sc = blkScope(el), b = BLK[sc], grid = document.querySelector(`.${sc}-grid`);
    // Unfolded too (without a render of its own: the reset renders).
    for (const k of (grid?.dataset.keys || '').split(' ').filter(Boolean)) folded.delete(b.fold + k);
    saveLocal('folded', [...folded]);
    b.reset();
  },
});

/* ---------- 4.36: the grid of blocks — free places, sizes, the others make room ----------
   12 columns, rows of 8 px. A block is put where it is dropped (also on free space); the blocks it lands on move
   down — only down and only as far as needed, so nothing jumps around. The corner ◢ changes width and height. A
   block without a height of its own is as high as its content. Narrow windows (under 700 px) — one column as before. */
const BLK_COLS = 12, BLK_ROW = 8, BLK_GAP = 16;
const blkCollide = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
// Places `fixed` items as they are and pushes the others down out of their way (top to bottom, deterministic).
function blkResolve(items, moving = null) {
  const placed = moving ? [moving] : [];
  const rest = items.filter(it => it !== moving).sort((a, b) => a.y - b.y || a.x - b.x);
  for (const it of rest) {
    let guard = 0;
    for (;;) {
      const hit = placed.find(p => blkCollide(p, it));
      if (!hit || guard++ > 500) break;
      it.y = hit.y + hit.h;
    }
    placed.push(it);
  }
  return placed;
}
// Gravity: every block (but `keep`) goes up as far as it can — no holes, nothing jumps sideways.
function blkCompact(items, keep = null) {
  const placed = keep ? [keep] : [];
  for (const it of items.filter(x => x !== keep).sort((a, b) => a.y - b.y || a.x - b.x)) {
    while (it.y > 0 && !placed.some(p => blkCollide(p, { ...it, y: it.y - 1 }))) it.y--;
    placed.push(it);
  }
  return items;
}
// The first free place for a block without one (left to right, top to bottom).
function blkFirstFit(placed, it) {
  for (let y = 0; y < 2000; y++) for (let x = 0; x + it.w <= BLK_COLS; x++) {
    const c = { ...it, x, y };
    if (!placed.some(p => blkCollide(p, c))) return c;
  }
  return { ...it, x: 0, y: placed.reduce((m, p) => Math.max(m, p.y + p.h), 0) };
}
function blkModel(grid) {
  const W = grid.clientWidth, colW = W / BLK_COLS;
  const blks = [...grid.querySelectorAll(':scope > .ov-blk')];
  // Measure the content heights at the right widths (auto-height blocks).
  for (const el of blks) { const w = Math.min(BLK_COLS, Number(el.dataset.w) || 4); el.style.width = `${w * colW - BLK_GAP}px`; if (!el.dataset.h) el.style.height = ''; }
  const items = blks.map(el => {
    const w = Math.max(2, Math.min(BLK_COLS, Number(el.dataset.w) || 4));
    const h = el.dataset.h ? Math.max(4, Number(el.dataset.h)) : Math.ceil((el.offsetHeight + BLK_GAP) / BLK_ROW);
    const has = el.dataset.x !== undefined;
    return { k: el.dataset.ovKey, el, w, h, x: has ? Math.max(0, Math.min(BLK_COLS - w, Number(el.dataset.x))) : 0, y: has ? Math.max(0, Number(el.dataset.y)) : 0, has, auto: !el.dataset.h };
  });
  const placed = blkResolve(items.filter(it => it.has));
  for (const it of items.filter(it => !it.has)) { const c = blkFirstFit(placed, it); it.x = c.x; it.y = c.y; placed.push(it); }
  blkCompact(items);
  return { items, colW };
}
function blkApply(grid, items, colW, except = null) {
  let bottom = 0;
  for (const it of items) {
    bottom = Math.max(bottom, it.y + it.h);
    if (it === except) continue;
    Object.assign(it.el.style, { left: `${it.x * colW}px`, top: `${it.y * BLK_ROW}px`, width: `${it.w * colW - BLK_GAP}px`, height: it.auto ? '' : `${it.h * BLK_ROW - BLK_GAP}px` });
  }
  grid.style.height = `${bottom * BLK_ROW}px`;
}
function layoutBlocks() {
  for (const grid of document.querySelectorAll('.bgrid')) {
    if (grid.clientWidth < 700) { grid.classList.remove('laid'); grid.style.height = ''; grid.querySelectorAll(':scope > .ov-blk').forEach(el => el.removeAttribute('style')); continue; }
    grid.classList.add('laid');
    const { items, colW } = blkModel(grid);
    blkApply(grid, items, colW);
  }
}
window.addEventListener('resize', () => { if (!blkDrag) layoutBlocks(); });

// 4.38: folding and unfolding glide. setFold() takes the blocks' places and heights before the render (blkSnap)
// and moves every block from there to its new place (blkGlide). A block that gets lower keeps its old content
// while it shrinks (clipped), so its contents don't vanish before it closes; the new content comes back after.
const BLK_GLIDE_MS = 240;
function blkSnap() {
  if (!anim) return null;
  const snap = new Map(), grids = new Map();
  for (const grid of document.querySelectorAll('.bgrid')) {
    const sc = grid.dataset.scope;
    grids.set(sc, grid.offsetHeight);
    for (const el of grid.querySelectorAll(':scope > .ov-blk')) {
      snap.set(`${sc}:${el.dataset.ovKey}`, { top: el.offsetTop, left: el.offsetLeft, h: el.offsetHeight, html: el.innerHTML });
    }
  }
  return snap.size ? { snap, grids } : null;
}
function blkGlide(before) {
  if (!before || !anim) return;
  const opts = { duration: BLK_GLIDE_MS, easing: 'cubic-bezier(.2,.7,.2,1)' };
  for (const grid of document.querySelectorAll('.bgrid')) {
    const sc = grid.dataset.scope, laid = grid.classList.contains('laid');
    const gh0 = before.grids.get(sc), gh1 = grid.offsetHeight;
    if (laid && gh0 != null && gh0 !== gh1) grid.animate?.([{ height: `${gh0}px` }, { height: `${gh1}px` }], opts);
    for (const el of grid.querySelectorAll(':scope > .ov-blk')) {
      const old = before.snap.get(`${sc}:${el.dataset.ovKey}`);
      if (!old) continue;
      const now = { top: el.offsetTop, left: el.offsetLeft, h: el.offsetHeight };
      if (now.h === old.h && now.top === old.top && now.left === old.left) continue;
      const from = { height: `${old.h}px` }, to = { height: `${now.h}px` };
      if (laid) { Object.assign(from, { top: `${old.top}px`, left: `${old.left}px` }); Object.assign(to, { top: `${now.top}px`, left: `${now.left}px` }); }
      const shrinks = now.h < old.h, fresh = shrinks ? el.innerHTML : null;
      if (shrinks) el.innerHTML = old.html;
      el.classList.add('blk-gliding');
      const a = el.animate?.([from, to], opts);
      const done = () => {
        el.classList.remove('blk-gliding');
        if (fresh != null && el.isConnected) el.innerHTML = fresh;
      };
      if (a) { a.onfinish = done; a.oncancel = done; } else done();
    }
  }
}
// Saves the places of every block of a grid (and a change for some of them).
function blkSave(grid, patch = {}, items = null) {
  const sc = blkScope(grid), b = BLK[sc], lay = { ...(b.prefs().layout || {}) };
  const model = items || (grid.classList.contains('laid') ? blkModel(grid).items : []);
  for (const it of model) lay[it.k] = { x: it.x, y: it.y, w: it.w, h: it.auto ? null : it.h };
  for (const [k, v] of Object.entries(patch)) lay[k] = { ...(lay[k] || {}), ...v };
  b.set({ layout: lay });
}
let blkDrag = null;
document.addEventListener('pointerdown', e => {
  const grip = e.target.closest?.('[data-ov-grip]'), rs = e.target.closest?.('[data-blk-rs]');
  if ((!grip && !rs) || e.button !== 0) return;
  const blk = (grip || rs).closest('.ov-blk'), grid = blk.closest('.bgrid');
  if (!grid) return;
  e.preventDefault();
  if (!grid.classList.contains('laid')) layoutBlocks();
  const { items, colW } = blkModel(grid);
  const me = items.find(it => it.el === blk);
  blkDrag = { kind: rs ? 'size' : 'move', grid, items, colW, me, start: items.map(it => ({ x: it.x, y: it.y, w: it.w, h: it.h, auto: it.auto })), x: e.clientX, y: e.clientY, moved: false };
  (grip || rs).setPointerCapture?.(e.pointerId);
});
document.addEventListener('pointermove', e => {
  const d = blkDrag;
  if (!d) return;
  const dx = e.clientX - d.x, dy = e.clientY - d.y;
  if (!d.moved && Math.hypot(dx, dy) < 5) return;
  if (!d.moved) {
    d.moved = true; d.me.el.classList.add('ov-dragging'); d.grid.classList.add('dragging');
    d.ph = document.createElement('div'); d.ph.className = 'blk-ph'; d.grid.append(d.ph);
  }
  // Every move starts again from the places at the start: the blocks go back when the dragged one leaves.
  d.items.forEach((it, i) => Object.assign(it, d.start[i]));
  const s0 = d.start[d.items.indexOf(d.me)], me = d.me;
  if (d.kind === 'move') {
    me.x = Math.max(0, Math.min(BLK_COLS - me.w, Math.round(s0.x + dx / d.colW)));
    me.y = Math.max(0, Math.round(s0.y + dy / BLK_ROW));
    Object.assign(me.el.style, { left: `${s0.x * d.colW + dx}px`, top: `${s0.y * BLK_ROW + dy}px` });
  } else {
    me.w = Math.max(2, Math.min(BLK_COLS - me.x, Math.round(s0.w + dx / d.colW)));
    // 4.39: dragged mostly sideways, a block that followed its content keeps doing so (its tiles wrap, nothing is cut).
    const keepAuto = s0.auto && Math.abs(dy) < 2 * BLK_ROW;
    if (!keepAuto) { me.h = Math.max(6, Math.round(s0.h + dy / BLK_ROW)); me.auto = false; }
    Object.assign(me.el.style, { width: `${Math.max(2 * d.colW, s0.w * d.colW + dx) - BLK_GAP}px`, height: keepAuto ? '' : `${Math.max(6 * BLK_ROW, s0.h * BLK_ROW + dy) - BLK_GAP}px` });
  }
  blkResolve(d.items, me);
  // Everything goes up as it will when dropped (the dragged block too): its place is shown, the others make room.
  blkCompact(d.items);
  const shown = me;
  blkApply(d.grid, d.items, d.colW, me);
  Object.assign(d.ph.style, { left: `${shown.x * d.colW}px`, top: `${shown.y * BLK_ROW}px`, width: `${me.w * d.colW - BLK_GAP}px`, height: `${me.h * BLK_ROW - BLK_GAP}px` });
});
function blkDrop() {
  const d = blkDrag;
  if (!d) return;
  blkDrag = null;
  d.me.el.classList.remove('ov-dragging'); d.grid.classList.remove('dragging'); d.ph?.remove();
  if (!d.moved) return layoutBlocks();
  if (d.kind === 'size' && !d.me.auto) d.me.el.classList.add('fixed-h');
  blkCompact(d.items);
  blkSave(d.grid, {}, d.items);
}
document.addEventListener('pointerup', blkDrop);
document.addEventListener('pointercancel', blkDrop);
// Twice on the corner: the height follows the content again.
document.addEventListener('dblclick', e => {
  const rs = e.target.closest?.('[data-blk-rs]');
  if (!rs) return;
  blkSave(rs.closest('.bgrid'), { [rs.dataset.blkRs]: { h: null } });
});
// The right click on a block's title: fold, width, hide, the hidden ones back, everything as it was.
document.addEventListener('contextmenu', e => {
  const blk = e.target.closest?.('.ov-blk');
  if (!blk || !e.target.closest('.panel-h, .pg-h, h3, .day-kpis') || e.target.closest('input, textarea, select')) return;
  e.preventDefault();
  document.getElementById('ov-menu')?.remove();
  const grid = blk.closest('.ov-grid'), sc = blkScope(grid), b = BLK[sc], k = blk.dataset.ovKey;
  const m = document.createElement('div');
  m.className = 'menu card-menu'; m.id = 'ov-menu'; m.setAttribute('role', 'menu');
  const hidden = b.prefs().hidden.filter(x => grid.dataset.keys.split(' ').includes(x)), wide = blk.classList.contains('wide'), folded = isFolded(b.fold + k);
  m.innerHTML = `<div class="cm-h"><b>${esc(b.titles[k] || k)}</b></div>
    <button role="menuitem" type="button" data-act="blk-fold" data-scope="${sc}" data-id="${k}">${folded ? 'Развернуть' : 'Свернуть до заголовка'}</button>
    <button role="menuitem" type="button" data-act="blk-wide" data-scope="${sc}" data-id="${k}">${wide ? 'В половину ширины' : 'Во всю ширину'}</button>
    <button role="menuitem" type="button" data-act="ov-hide" data-scope="${sc}" data-id="${k}">Скрыть блок</button>
    ${hidden.length ? `<button role="menuitem" type="button" data-act="ov-show-all" data-scope="${sc}">Показать скрытые (${hidden.length})</button>` : ''}
    ${sc === 'ov' ? '<button role="menuitem" type="button" data-act="settings" data-sec="ov">Настроить сводку…</button>' : ''}
    <button role="menuitem" type="button" data-act="blk-reset" data-scope="${sc}">Как было</button>`;
  document.body.append(m);
  const r = m.getBoundingClientRect();
  m.style.left = `${Math.min(e.clientX, innerWidth - r.width - 6)}px`; m.style.top = `${Math.min(e.clientY, innerHeight - r.height - 6)}px`;
});
document.addEventListener('pointerdown', e => { if (!e.target.closest?.('#ov-menu')) document.getElementById('ov-menu')?.remove(); }, true);
document.addEventListener('click', e => { if (e.target.closest?.('#ov-menu button')) setTimeout(() => document.getElementById('ov-menu')?.remove(), 0); });
