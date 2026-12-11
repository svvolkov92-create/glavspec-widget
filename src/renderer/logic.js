// Pure domain logic shared by the UI and the tests (no DOM, no Electron).
(function (root, factory) {
  const cal = typeof module === 'object' && module.exports ? require('./calendar.js') : root.WorkCalendar;
  const api = factory(cal);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Logic = api;
})(typeof self !== 'undefined' ? self : this, function (Cal) {
  'use strict';

  const STATUSES = {
    not_started: { label: 'Не начат', tone: 'idle' },
    in_progress: { label: 'В работе', tone: 'work' },
    review: { label: 'На проверке', tone: 'review' },
    revision: { label: 'На доработке', tone: 'warn' },
    paused: { label: 'Приостановлен', tone: 'idle' },
    done: { label: 'Принят', tone: 'ok' },
  };
  // Statuses in which the contractor still owes the work: only these can miss the deadline.
  const ACTIVE = new Set(['not_started', 'in_progress', 'revision', 'paused']);

  // Project stages (set by hand on the project, independent of its cards).
  const PROJECT_STATUSES = {
    not_started: { label: 'Не начат', tone: 'idle' },
    p_work: { label: 'В работе, стадия П', tone: 'work' },
    handed: { label: 'Передан заказчику', tone: 'review' },
    revision: { label: 'На доработке', tone: 'warn' },
    expertise: { label: 'Экспертиза', tone: 'review' },
    r_work: { label: 'В работе, стадия Р', tone: 'work' },
    done: { label: 'Завершён', tone: 'ok' },
  };
  // Project plan for the customer page: fixed list of phases. «Договор» is seen only by GIPs inside the program.
  const PHASES = [['contract', 'Договор'], ['survey', 'Изыскания'], ['ird', 'Сбор ИРД'], ['p', 'Стадия П'], ['expertise', 'Экспертиза'], ['r', 'Стадия Р'], ['an', 'Авторский надзор']];
  const phaseLabel = k => (PHASES.find(x => x[0] === k) || [k, k])[1];
  const defaultPhases = () => PHASES.map(([key]) => ({ key, start: '', finish: '', done: '' }));
  // Phase state on a date: done, late (finish passed, not done), now, next.
  function phaseState(ph, today) {
    if (isDate(ph.done)) return 'done';
    if (isDate(ph.finish) && ph.finish < today) return 'late';
    if (isDate(ph.start) && ph.start <= today) return 'now';
    return 'next';
  }
  // Where the project is: current phase, how far behind, the next dated milestone.
  function projectNow(p, today) {
    const phases = (p?.phases || []).filter(ph => isDate(ph.start) || isDate(ph.finish));
    const states = phases.map(ph => ({ ...ph, state: phaseState(ph, today), label: phaseLabel(ph.key) }));
    const current = states.find(x => x.state === 'now' || x.state === 'late') || states.find(x => x.state === 'next') || null;
    const behind = states.filter(x => x.state === 'late').reduce((m, x) => Math.max(m, dayNum(today) - dayNum(x.finish)), 0);
    const ms = (p?.milestones || []).filter(m => isDate(m.date) && !m.done && m.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0]
      || (current && isDate(current.finish) && current.finish >= today ? { title: `окончание: ${current.label.toLowerCase()}`, date: current.finish } : null);
    return { phases: states, current, behind, next: ms, daysToNext: ms ? dayNum(ms.date) - dayNum(today) : null, planned: states.length > 0 };
  }

  // 4.1: duration ↔ end date, and «сразу после предыдущего». Calendar days, both ends included.
  // `days` is kept on a phase only while it has no start (a start computes the finish from it).
  const phaseDays = ph => (isDate(ph?.start) && isDate(ph?.finish) ? dayNum(ph.finish) - dayNum(ph.start) + 1 : Number(ph?.days) > 0 ? Math.round(Number(ph.days)) : '');
  // After an edit of phases[i].field ('start' | 'finish' | 'days' | 'chain'): what was typed stays, the rest follows.
  // Chained phases start the day after the previous one ends and keep their own length.
  function planPhases(list, i = -1, field = '') {
    const out = (list || []).map(ph => ({ ...ph }));
    const ph = out[i];
    if (ph) {
      if (field === 'days') {
        const d = Math.round(Number(ph.days));
        if (!(d > 0)) delete ph.days;
        else if (isDate(ph.start)) { ph.finish = addDays(ph.start, d - 1); delete ph.days; }
        else ph.days = d;
      } else if (field === 'start' && isDate(ph.start)) {
        // A length typed before the start now gives the finish; otherwise the finish stays and the length follows.
        if (Number(ph.days) > 0) ph.finish = addDays(ph.start, Math.round(Number(ph.days)) - 1);
        delete ph.days;
      } else if (field === 'finish') delete ph.days;
    }
    for (let k = 1; k < out.length; k++) {
      const x = out[k], prev = out[k - 1];
      if (!x.chain || !isDate(prev.finish)) continue;
      const d = Number(x.days) > 0 ? Math.round(Number(x.days)) : phaseDays(x) || 0;
      x.start = addDays(prev.finish, 1);
      if (d > 0) { x.finish = addDays(x.start, d - 1); delete x.days; } else if (isDate(x.finish) && x.finish < x.start) x.finish = '';
    }
    return out;
  }

  // 4.1: kinds of project documents and how long they stay valid from the date of issue. Only the rules that are
  // one fixed term are automatic; ТУ, СТУ, geology and ecology (СП 47.13330 tables by site conditions) are typed by hand.
  const DOC_KINDS = [
    ['gpzu', 'ГПЗУ', { years: 3, basis: '3 года с даты выдачи — ч. 10 ст. 57.3 ГрК РФ' }],
    ['geodesy', 'Инженерно-геодезические изыскания (топосъёмка)', { years: 2, basis: 'топографический план — не старше 2 лет (СП 47.13330, СП 317.1325800)' }],
    ['geology', 'Инженерно-геологические изыскания', null],
    ['ecology', 'Инженерно-экологические изыскания', null],
    ['tu', 'Технические условия (ТУ)', null],
    ['stu', 'Специальные технические условия (СТУ)', null],
    ['other', 'Другое', null],
  ];
  const docRule = kind => (DOC_KINDS.find(k => k[0] === kind) || [])[2] || null;
  // The automatic «действует до» (the last valid day), or '' when the kind has no fixed term.
  function docUntil(kind, issued) {
    const r = docRule(kind);
    if (!r || !isDate(issued)) return '';
    const [y, m, d] = issued.split('-').map(Number);
    return addDays(todayStr(new Date(y + (r.years || 0), m - 1, d)), -1);
  }
  // A document's kind guessed from its title (documents typed before 4.1).
  function docKindOf(title) {
    const t = String(title || '').toLowerCase();
    if (/гпзу|градостроительн\S* план/.test(t)) return 'gpzu';
    if (/геодез|топо/.test(t)) return 'geodesy';
    if (/геолог/.test(t)) return 'geology';
    if (/эколог/.test(t)) return 'ecology';
    if (/(^|[^а-яё])сту([^а-яё]|$)|специальн\S* техническ/.test(t)) return 'stu';
    if (/(^|[^а-яё])ту([^а-яё]|$)|техническ\S* услови/.test(t)) return 'tu';
    return 'other';
  }

  // Allowed status changes: statuses change only by these actions (buttons, the status cell, the kanban).
  const TRANSITIONS = {
    not_started: [['in_progress', 'Начать работу'], ['paused', 'Приостановить']],
    in_progress: [['review', 'Сдал на проверку'], ['paused', 'Приостановить']],
    revision: [['review', 'Сдал на проверку'], ['paused', 'Приостановить']],
    review: [['done', 'Принять работу'], ['revision', 'Выдать замечания']],
    paused: [['in_progress', 'Возобновить']],
    done: [['in_progress', 'Вернуть в работу']],
  };

  // Standard drawing sets (марки) offered as checkboxes; anything else goes into the free-text field.
  // `dir` — the direction (access.js DIRECTIONS) the group belongs to.
  const MARK_GROUPS = [
    { dir: 'ar', title: 'Архитекторы', marks: [
      ['АР', 'Архитектурные решения'], ['ГП', 'Генеральный план'], ['ПЗУ', 'Схема планировочной организации участка'],
      ['ПБ', 'Мероприятия по пожарной безопасности'], ['ОДИ', 'Доступ инвалидов'],
    ] },
    { dir: 'kr', title: 'Конструкторы', marks: [
      ['КР', 'Конструктивные решения'], ['КЖ', 'Конструкции железобетонные'], ['КМ', 'Конструкции металлические'],
    ] },
    { dir: 'el', title: 'Электрики', marks: [
      ['ЭОМ', 'Электрооборудование и электроосвещение'], ['ЭС', 'Электроснабжение'], ['ЭМ', 'Силовое электрооборудование'],
      ['ЭО', 'Электроосвещение'], ['ЭН', 'Наружное освещение'], ['КЭ', 'Кабельные линии'],
    ] },
    { dir: 'ss', title: 'Слаботочники', marks: [
      ['СС', 'Сети связи'], ['СКС', 'Структурированная кабельная система'], ['АПС', 'Пожарная сигнализация'],
      ['СОУЭ', 'Оповещение и управление эвакуацией'], ['СОТ', 'Охранное телевидение'], ['СКУД', 'Контроль доступа'],
      ['ОС', 'Охранная сигнализация'], ['ДС', 'Диспетчеризация'], ['АСКУЭ', 'Учёт электроэнергии'],
    ] },
    { dir: 'vk', title: 'Водоснабжение и канализация', marks: [
      ['ВК', 'Водоснабжение и канализация'], ['НВК', 'Наружные сети ВК'], ['АУПТ', 'Автоматическое пожаротушение'],
    ] },
    { dir: 'ov', title: 'Отопление и вентиляция', marks: [
      ['ОВ', 'Отопление и вентиляция'], ['ТС', 'Тепловые сети'], ['ИТП', 'Индивидуальный тепловой пункт'], ['ТМ', 'Тепломеханические решения'],
    ] },
    { dir: 'pos', title: 'ПОС', marks: [['ПОС', 'Проект организации строительства'], ['ПОД', 'Проект организации работ по сносу (демонтажу)']] },
    { dir: '', title: 'Прочие', marks: [['ООС', 'Охрана окружающей среды']] },
  ];
  const MARK_ORDER = new Map(MARK_GROUPS.flatMap(g => g.marks.map(m => m[0])).map((m, i) => [m, i]));

  // Deduplicates, uppercases and orders marks: catalogue order first, custom marks after in the given order.
  function normalizeMarks(list) {
    const seen = new Set(), out = [];
    for (const raw of list) {
      const m = String(raw ?? '').trim().replace(/\s+/g, ' ').toUpperCase().slice(0, 20);
      if (m && !seen.has(m)) { seen.add(m); out.push(m); }
    }
    const rank = m => (MARK_ORDER.has(m) ? MARK_ORDER.get(m) : 1000);
    return out.map((m, i) => [m, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(x => x[0]);
  }
  // "ЭОМ1, АИИС КУЭ; ОВ" → ['ЭОМ1', 'АИИС КУЭ', 'ОВ']
  const splitMarks = s => String(s ?? '').split(/[,;\n]+/);

  // Cards created before multi-mark support store a single `section` string.
  function sectionsOf(t) {
    if (Array.isArray(t.sections) && t.sections.length) return t.sections;
    return t.section ? normalizeMarks(splitMarks(t.section)) : [];
  }

  const pad = n => String(n).padStart(2, '0');
  function todayStr(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
  function isDate(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s); }
  function dayNum(s) { const [y, m, d] = s.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 864e5); }
  function addDays(s, n) { const [y, m, d] = s.split('-').map(Number); return todayStr(new Date(y, m - 1, d + n)); }
  function fmtDate(s) { if (!isDate(s)) return '—'; const [y, m, d] = s.split('-'); return `${d}.${m}.${y.slice(2)}`; }

  function parseMoney(v) {
    const s = String(v ?? '').replace(/[\s ₽]/g, '').replace(',', '.');
    if (s === '') return 0;
    const n = Number(s);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : NaN;
  }
  // Money is summed in kopecks to avoid float drift (0.1 + 0.2).
  const cents = n => Math.round((Number(n) || 0) * 100);
  const budgetOf = t => Number(t.budget) || 0;
  const paidOf = t => (t.payments || []).reduce((a, p) => a + cents(p.amount), 0) / 100;
  const restOf = t => (cents(budgetOf(t)) - cents(paidOf(t))) / 100;

  function timingRaw(t, today = todayStr()) {
    if (t.status === 'done') return { cls: '', text: 'принят', overdue: false };
    if (t.status === 'review') return { cls: '', text: 'сдан на проверку', overdue: false };
    if (!isDate(t.finish)) return { cls: '', text: 'финиш не задан', overdue: false };
    const diff = dayNum(t.finish) - dayNum(today);
    // Lateness is counted in calendar days; time left in working days (production calendar).
    if (diff < 0) return { cls: 'bad', text: `сорван на ${-diff} дн.`, overdue: true, late: -diff, diff };
    if (diff === 0) return { cls: 'warn', text: 'сдача сегодня', overdue: false, soon: true, diff, workdays: 0 };
    const wd = Cal.workdaysBetween(today, t.finish);
    const left = `${wd} раб. дн.`;
    if (t.status === 'not_started' && isDate(t.start) && t.start < today) {
      return { cls: 'warn', text: `старт пропущен · ещё ${left}`, overdue: false, soon: diff <= 14, diff, workdays: wd };
    }
    return { cls: diff <= 7 ? 'warn' : '', text: `осталось ${left}`, overdue: false, soon: diff <= 14, diff, workdays: wd };
  }

  function totals(list, today = todayStr()) {
    let budget = 0, paid = 0, overdue = 0, review = 0, active = 0, done = 0;
    for (const t of list) {
      budget += cents(budgetOf(t)); paid += cents(paidOf(t));
      if (timing(t, today).overdue) overdue++;
      if (t.status === 'review') review++;
      if (ACTIVE.has(t.status)) active++;
      if (t.status === 'done') done++;
    }
    return { budget: budget / 100, paid: paid / 100, rest: (budget - paid) / 100, overdue, review, active, done, count: list.length };
  }

  const sortByDeadline = (a, b) => {
    const ra = a.status === 'done' ? 1 : 0, rb = b.status === 'done' ? 1 : 0;
    if (ra !== rb) return ra - rb;
    return (a.finish || '9999').localeCompare(b.finish || '9999');
  };

  /* ---------- visibility: trash and archive ---------- */
  // Soft-deleted records carry `deletedAt`; archived projects hide their cards from working views.
  function visible(snapshot, { includeArchived = false } = {}) {
    const allProjects = snapshot.projects || [];
    const known = new Set(allProjects.map(p => p.id));
    const projects = allProjects.filter(p => !p.deletedAt && (includeArchived || !p.archived));
    const shown = new Set(projects.map(p => p.id));
    return {
      projects,
      contractors: (snapshot.contractors || []).filter(c => !c.deletedAt),
      // A card whose project record is gone entirely stays visible as "без проекта".
      tasks: (snapshot.tasks || []).filter(t => !t.deletedAt && (shown.has(t.projectId) || !known.has(t.projectId))),
    };
  }

  /* ---------- history: deadline shifts and status changes ---------- */
  // history entries: { ts: ISO time, date: 'YYYY-MM-DD', type: 'status'|'finish', from, to, reason?, note? }
  const SHIFT_REASONS = {
    customer: 'Изменения или замечания заказчика',
    input: 'Задержка исходных данных',
    contractor: 'По вине исполнителя',
    other: 'Другая причина',
  };
  const historyOf = t => (Array.isArray(t.history) ? t.history : [])
    .filter(h => h && isDate(h.date))
    .slice().sort((a, b) => String(a.ts || a.date).localeCompare(String(b.ts || b.date)));

  function shiftsOfRaw(t) {
    const list = historyOf(t).filter(h => h.type === 'finish' && isDate(h.from) && isDate(h.to));
    const byReason = {};
    let days = 0;
    for (const h of list) {
      days += dayNum(h.to) - dayNum(h.from);
      const r = SHIFT_REASONS[h.reason] ? h.reason : 'other';
      byReason[r] = (byReason[r] || 0) + 1;
    }
    const original = list.length ? list[0].from : (isDate(t.finish) ? t.finish : null);
    // The deadline the contractor answers for moves only with shifts that were not their fault.
    let contractorDeadline = original;
    if (contractorDeadline) for (const h of list) if (h.reason !== 'contractor') contractorDeadline = addDays(contractorDeadline, dayNum(h.to) - dayNum(h.from));
    return { count: list.length, days, byReason, list, original, contractorDeadline };
  }

  function reviewStatsRaw(t, today = todayStr()) {
    const list = historyOf(t).filter(h => h.type === 'status');
    let rounds = 0, chiefDays = 0, contractorDays = 0, submitted = null, accepted = null, cur = null, since = null;
    const close = until => {
      if (!cur || !since) return;
      const d = Math.max(0, dayNum(until) - dayNum(since));
      if (cur === 'review') chiefDays += d;
      else if (cur === 'revision') contractorDays += d;
    };
    for (const h of list) {
      close(h.date);
      if (h.to === 'revision') rounds++;
      if ((h.to === 'review' || h.to === 'done') && !submitted) submitted = h.date;
      if (h.to === 'done') accepted = h.date; else if (h.from === 'done') accepted = null;
      cur = h.to; since = h.date;
    }
    if (cur === t.status) close(today); // the current stage is still running
    return { rounds, chiefDays, contractorDays, submitted, accepted, stageSince: cur === t.status ? since : null };
  }

  /* ---------- contractor reliability ---------- */
  function latenessRaw(t, today = todayStr()) {
    const deadline = shiftsOf(t).contractorDeadline;
    if (!isDate(deadline)) return null;
    const { submitted } = reviewStats(t, today);
    if (submitted) return { late: Math.max(0, dayNum(submitted) - dayNum(deadline)), final: true };
    if (ACTIVE.has(t.status) && today > deadline) return { late: dayNum(today) - dayNum(deadline), final: false };
    return null; // not finished and not late yet, or finished before history was kept
  }

  function reliability(tasks, today = todayStr()) {
    let rated = 0, onTime = 0, lateSum = 0, lateN = 0, roundsSum = 0, roundsN = 0, contractorShifts = 0;
    for (const t of tasks) {
      const l = lateness(t, today);
      if (l) { rated++; if (l.late === 0) onTime++; else { lateSum += l.late; lateN++; } }
      const rs = reviewStats(t, today);
      if (rs.submitted) { roundsSum += rs.rounds; roundsN++; }
      contractorShifts += shiftsOf(t).byReason.contractor || 0;
    }
    const pct = rated ? Math.round((onTime / rated) * 100) : null;
    const grade = rated < 2 ? 'none' : pct >= 80 ? 'ok' : pct >= 50 ? 'warn' : 'bad';
    return {
      rated, onTime, pct, grade, contractorShifts,
      avgLate: lateN ? Math.round((lateSum / lateN) * 10) / 10 : 0,
      avgRounds: roundsN ? Math.round((roundsSum / roundsN) * 10) / 10 : null,
    };
  }

  /* ---------- payment schedule ---------- */
  const PAY_TRIGGERS = { start: 'при старте работ', review: 'при сдаче на проверку', accepted: 'после приёмки', date: 'к дате' };

  // plan rows: { id, title, pct?: number, amount?: number, trigger: keyof PAY_TRIGGERS, date? }
  // Payments made are matched to plan rows in order; unplanned budget is treated as due after acceptance.
  function paymentPlanRaw(t, today = todayStr()) {
    const budgetC = cents(budgetOf(t));
    const rs = reviewStats(t, today);
    const rows = (Array.isArray(t.plan) ? t.plan : []).map(p => {
      const hasPct = p.pct !== null && p.pct !== undefined && p.pct !== '' && Number.isFinite(Number(p.pct));
      const amountC = hasPct ? Math.round((budgetC * Number(p.pct)) / 100) : cents(p.amount);
      let dueDate = null, triggered = false;
      switch (p.trigger) {
        case 'start':
          dueDate = isDate(t.start) ? t.start : null;
          triggered = (dueDate !== null && dueDate <= today) || t.status !== 'not_started';
          break;
        case 'review':
          dueDate = rs.submitted;
          triggered = !!rs.submitted || t.status === 'review' || t.status === 'done';
          break;
        case 'date':
          dueDate = isDate(p.date) ? p.date : null;
          triggered = dueDate !== null && dueDate <= today;
          break;
        default: // accepted
          dueDate = rs.accepted;
          triggered = t.status === 'done';
      }
      return { ...p, hasPct, amountC, dueDate, triggered };
    });
    const planC = rows.reduce((a, r) => a + r.amountC, 0);
    const remainderC = Math.max(0, budgetC - planC);
    if (remainderC > 0) rows.push({ id: '_rest', title: rows.length ? 'Остаток бюджета вне графика' : 'Оплата после приёмки', virtual: true, amountC: remainderC, dueDate: rs.accepted, triggered: t.status === 'done', trigger: 'accepted' });

    let paidLeft = cents(paidOf(t)), dueNowC = 0, laterC = 0;
    for (const r of rows) {
      const cover = Math.min(paidLeft, r.amountC);
      paidLeft -= cover;
      const openC = r.amountC - cover;
      r.amount = r.amountC / 100;
      r.paid = cover / 100;
      r.open = openC / 100;
      r.state = openC <= 0 ? 'paid' : r.triggered ? 'due' : 'upcoming';
      if (openC > 0) { if (r.triggered) dueNowC += openC; else laterC += openC; }
    }
    return {
      rows, hasPlan: Array.isArray(t.plan) && t.plan.length > 0,
      dueNow: dueNowC / 100, later: laterC / 100, planTotal: planC / 100, mismatch: (planC - budgetC) / 100,
    };
  }

  /* ---------- milestones ---------- */
  // milestones: { id, title, date, done: boolean, doneAt? }
  function milestonesOfRaw(t, today = todayStr()) {
    const list = (Array.isArray(t.milestones) ? t.milestones : []).slice()
      .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
    const open = list.filter(m => !m.done);
    const working = t.status !== 'done';
    return {
      list,
      done: list.length - open.length,
      overdue: working ? open.filter(m => isDate(m.date) && m.date < today) : [],
      next: working ? open.find(m => !isDate(m.date) || m.date >= today) || null : null,
    };
  }

  /* ---------- who fits the selected marks ---------- */
  const specialtyMarks = s => new Set(String(s ?? '').toUpperCase().split(/[\s,;/+]+/).filter(Boolean));
  function matchCount(contractor, marks) {
    const spec = specialtyMarks(contractor.specialty);
    return marks.filter(m => spec.has(m)).length;
  }


  /* ---------- dependencies between cards ---------- */
  // t.dependsOn: ids of cards that must be finished before this one (e.g. СС waits for the ЭОМ assignment).
  const depsOf = t => (Array.isArray(t.dependsOn) ? t.dependsOn : []);

  /* ---------- 4.59: typed links — «конец → начало» and the three others, with a shift in days ----------
     t.dependsOn stays the list of predecessors (what older versions read); t.depOpts[predId] holds the link's
     kind: { type: 'FS'|'SS'|'FF'|'SF', lag: days (minus = overlap), unit: 'w' working | 'c' calendar, soft: only warn }.
     A link without depOpts is the old one: «конец → начало», no shift, calendar days. */
  const LINK_TYPES = {
    FS: { short: 'ОН', label: 'Конец → начало' },
    SS: { short: 'НН', label: 'Начало → начало' },
    FF: { short: 'ОО', label: 'Конец → конец' },
    SF: { short: 'НО', label: 'Начало → конец' },
  };
  function linkOpts(t, predId) {
    const o = t && t.depOpts && typeof t.depOpts === 'object' ? t.depOpts[predId] : null;
    const lag = Number(o?.lag);
    return { type: LINK_TYPES[o?.type] ? o.type : 'FS', lag: Number.isFinite(lag) ? Math.max(-365, Math.min(365, Math.round(lag))) : 0, unit: o?.unit === 'w' ? 'w' : 'c', soft: !!o?.soft };
  }
  const lagText = o => (o.lag ? `${o.lag > 0 ? '+' : '−'}${Math.abs(o.lag)} ${o.unit === 'w' ? 'р.д.' : 'дн.'}` : '');
  const linkLabel = o => [LINK_TYPES[o.type].short, lagText(o)].filter(Boolean).join(' ');
  // The n-th working day after `d` (n > 0) or before it (n < 0); `d` itself for 0.
  function shiftWork(d, n) {
    let x = d, left = Math.abs(n);
    const step = n > 0 ? 1 : -1;
    for (let guard = 0; left > 0 && guard < 5000; guard++) { x = addDays(x, step); if (Cal.isWorkday(x)) left--; }
    return x;
  }
  const shiftBy = (d, n, unit) => (unit === 'w' ? shiftWork(d, n) : addDays(d, n));
  // What the link asks of the successor, given the predecessor's dates: { start } or { finish } — «not earlier than».
  function linkNeed(pred, o) {
    if (o.type === 'SS') return isDate(pred.start) ? { start: shiftBy(pred.start, o.lag, o.unit) } : null;
    if (o.type === 'FF') return isDate(pred.finish) ? { finish: shiftBy(pred.finish, o.lag, o.unit) } : null;
    if (o.type === 'SF') return isDate(pred.start) ? { finish: shiftBy(pred.start, o.lag - 1, o.unit) } : null;
    return isDate(pred.finish) ? { start: shiftBy(pred.finish, 1 + o.lag, o.unit) } : null;
  }
  // By how many days (in the link's unit) the successor breaks the link; 0 when it is fine.
  function linkViolation(pred, succ, o) {
    const need = linkNeed(pred, o);
    if (!need) return 0;
    const have = need.start ? succ.start : succ.finish, want = need.start || need.finish;
    if (!isDate(have) || have >= want) return 0;
    return o.unit === 'w' ? Math.max(1, Cal.workdaysBetween(have, want)) : dayNum(want) - dayNum(have);
  }

  function dependencyIssues(t, byId, today = todayStr()) {
    if (t.status === 'done') return [];
    const out = [];
    for (const id of depsOf(t)) {
      const p = byId.get(id);
      if (!p || p.deletedAt || p.status === 'done') continue;
      const tm = timing(p, today), o = linkOpts(t, id), secs = sectionsOf(p).join(', ');
      if (tm.overdue) { out.push({ pred: p, kind: 'overdue', text: `смежник сорвал срок (${secs})` }); continue; }
      const days = linkViolation(p, t, o);
      if (!days) continue;
      const lag = o.lag ? ` с учётом сдвига ${lagText(o)}` : '';
      const text = o.type === 'FS' ? `смежник (${secs}) заканчивает позже вашего старта${lag}`
        : o.type === 'SS' ? `старт раньше, чем позволяет связь «начало → начало» с ${secs}${lag}`
        : `сдача раньше, чем позволяет связь «${LINK_TYPES[o.type].label.toLowerCase()}» с ${secs}${lag}`;
      out.push({ pred: p, kind: 'overlap', text, days, soft: o.soft, opts: o });
    }
    return out;
  }

  // True if making `candidateId` a predecessor of `taskId` would create a loop.
  /* ---------- 4.63: «Связи проекта» like MS Project — predecessors as a line of text, assignments out of the network ----------
     A row's predecessors read «3; 5НН+2; 7ОО-1к»: the row number, the type (ОН is left out when there is no shift, as in
     MS Project), the shift in working days, «к» — calendar days. Latin FS/SS/FF/SF are understood too. */
  const PRED_TYPES = { 'ОН': 'FS', 'НН': 'SS', 'ОО': 'FF', 'НО': 'SF', FS: 'FS', SS: 'SS', FF: 'FF', SF: 'SF' };
  function predText(t, numOf) {
    return depsOf(t).map(p => {
      const n = numOf(p);
      if (!n) return '';
      const o = linkOpts(t, p), lag = o.lag ? `${o.lag > 0 ? '+' : '-'}${Math.abs(o.lag)}${o.unit === 'c' ? 'к' : ''}` : '';
      return o.type === 'FS' && !lag ? String(n) : `${n}${LINK_TYPES[o.type].short}${lag}`;
    }).filter(Boolean).join('; ');
  }
  // → { deps, depOpts } or { error }. idOf(number) → card id or ''; prev — the card as it is (keeps «мягкая» and the unit).
  function parsePred(text, idOf, prev = {}) {
    const deps = [], depOpts = {};
    const parts = String(text || '').split(/[;,]/).map(x => x.trim()).filter(Boolean);
    for (const part of parts) {
      const m = /^(\d+)\s*([a-zа-яё]{2})?\s*(?:([+\-−–])\s*(\d+)\s*(к|кд|кал|k|c|р|рд|р\.д|д|дн|d|w)?\.?)?$/i.exec(part);
      if (!m) return { error: `Не понял «${part}». Пишите как в MS Project: 3, 5НН+2, 7ОО-1к.` };
      const id = idOf(Number(m[1]));
      if (!id) return { error: `Строки ${m[1]} нет.` };
      const raw = (m[2] || 'ОН').toUpperCase(), type = PRED_TYPES[raw] || PRED_TYPES[raw.replace(/O/g, 'О').replace(/H/g, 'Н')];
      if (!type) return { error: `«${m[2]}» — нет такого типа связи. Есть: ОН, НН, ОО, НО.` };
      if (deps.includes(id)) return { error: `Строка ${m[1]} указана дважды.` };
      const was = depsOf(prev).includes(id) ? linkOpts(prev, id) : null;
      const lag = m[4] ? Math.min(365, Number(m[4])) * (m[3] === '+' ? 1 : -1) : 0;
      const unit = m[4] ? (/^(к|кд|кал|k|c)$/i.test(m[5] || '') ? 'c' : 'w') : (was ? was.unit : 'w');
      deps.push(id);
      depOpts[id] = { type, lag, unit, soft: !!(was && was.soft) };
    }
    return { deps, depOpts };
  }
  // Links that ran «раздел → задание → раздел» become «раздел → раздел»: the receiver starts with the issuing section
  // (НН), as many working days after its start as the assignment was due, plus one — the day after it comes.
  // → { changes: Map id → { dependsOn, depOpts }, count: links through assignments that were replaced or dropped }.
  function assignChains(tasks) {
    const byId = new Map((tasks || []).filter(t => t && !t.deletedAt).map(t => [t.id, t]));
    const changes = new Map();
    let count = 0;
    for (const t of byId.values()) {
      if (t.kind === 'assign') continue;
      const via = depsOf(t).filter(p => byId.get(p)?.kind === 'assign');
      if (!via.length) continue;
      const deps = depsOf(t).filter(p => !via.includes(p)), depOpts = { ...(t.depOpts || {}) };
      for (const p of via) {
        delete depOpts[p];
        count++;
        const a = byId.get(p), src = byId.get(a.parentId);
        if (!src || src.kind === 'assign' || src.id === t.id || deps.includes(src.id)) continue;
        byId.set(t.id, { ...t, dependsOn: deps });
        if (wouldCycle(t.id, src.id, byId)) continue;
        deps.push(src.id);
        depOpts[src.id] = isDate(src.start) && isDate(a.finish) && a.finish >= src.start
          ? { type: 'SS', lag: Math.min(365, Cal.workdaysBetween(src.start, a.finish) + 1), unit: 'w', soft: false }
          : { type: 'FS', lag: 0, unit: 'w', soft: false };
      }
      const next = { dependsOn: deps, depOpts };
      byId.set(t.id, { ...t, ...next });
      changes.set(t.id, next);
    }
    return { changes, count };
  }
  function wouldCycle(taskId, candidateId, byId) {
    const seen = new Set();
    const stack = [candidateId];
    while (stack.length) {
      const id = stack.pop();
      if (id === taskId) return true;
      if (seen.has(id)) continue;
      seen.add(id);
      const t = byId.get(id);
      if (t) stack.push(...depsOf(t));
    }
    return false;
  }

  /* ---------- 4.1.1: critical path (item 58) and what a move drags along (item 57); 4.59: by link type ---------- */
  // Of the given active cards with dates: the end (latest finish), each card's float (days it can slip without
  // moving the end) and the critical ones (float ≤ 0).
  function criticalPath(tasks) {
    const list = tasks.filter(t => t.status !== 'done' && isDate(t.start) && isDate(t.finish));
    const byId = new Map(list.map(t => [t.id, t]));
    const succ = new Map(list.map(t => [t.id, []]));
    for (const t of list) for (const id of depsOf(t)) if (byId.has(id)) succ.get(id).push({ id: t.id, o: linkOpts(t, id) });
    if (!list.length) return { end: '', float: new Map(), critical: new Set() };
    const end = list.reduce((m, t) => (t.finish > m ? t.finish : m), list[0].finish);
    const len = t => dayNum(t.finish) - dayNum(t.start);
    const lf = new Map(); // latest finish (a date), memoised
    const latest = (id, seen = new Set()) => {
      if (lf.has(id)) return lf.get(id);
      if (seen.has(id)) return end; // a loop (should not exist) — treat as free
      seen.add(id);
      const a = byId.get(id);
      let v = end;
      for (const { id: sId, o } of succ.get(id)) {
        const b = byId.get(sId), bf = latest(sId, seen), bs = addDays(bf, -len(b));
        // the latest finish of A that keeps B at its latest dates
        const f = o.type === 'SS' ? addDays(shiftBy(bs, -o.lag, o.unit), len(a))
          : o.type === 'FF' ? shiftBy(bf, -o.lag, o.unit)
          : o.type === 'SF' ? addDays(shiftBy(bf, 1 - o.lag, o.unit), len(a))
          : shiftBy(bs, -(1 + o.lag), o.unit);
        if (f < v) v = f;
      }
      lf.set(id, v);
      return v;
    };
    const float = new Map(), critical = new Set();
    for (const t of list) { const f = dayNum(latest(t.id)) - dayNum(t.finish); float.set(t.id, f); if (f <= 0) critical.add(t.id); }
    return { end, float, critical };
  }

  // Working days of a card, both ends included (0 when it lies on days off only).
  const workLen = (s, f) => (isDate(s) && isDate(f) && f >= s ? Cal.workdaysBetween(s, f) + (Cal.isWorkday(s) ? 1 : 0) : 0);
  // New dates of a card that has to start on `start`, keeping its length in working days (calendar days if it has none).
  function placeAt(t, start) {
    if (!isDate(t.finish)) return { start, finish: t.finish || '' };
    const wd = workLen(t.start, t.finish);
    if (!wd) return { start, finish: addDays(start, dayNum(t.finish) - dayNum(t.start)) };
    return { start, finish: shiftWork(start, Cal.isWorkday(start) ? wd - 1 : wd) };
  }
  // The start that makes the card finish on `finish` (or the first working day after it), same length rule.
  function startForFinish(t, finish) {
    if (!isDate(t.finish)) return finish;
    const wd = workLen(t.start, t.finish);
    if (!wd) return addDays(finish, -(dayNum(t.finish) - dayNum(t.start)));
    const f = Cal.isWorkday(finish) ? finish : shiftWork(finish, 1);
    return shiftWork(f, -(wd - 1));
  }
  // Cards that follow `id` through «move together» links (the moved card itself not included).
  function followersOf(tasks, id) {
    const succ = new Map();
    for (const t of tasks) for (const p of depsOf(t)) if (!linkOpts(t, p).soft) { if (!succ.has(p)) succ.set(p, []); succ.get(p).push(t.id); }
    const out = new Set(), stack = [id];
    while (stack.length) for (const s of succ.get(stack.pop()) || []) if (!out.has(s) && s !== id) { out.add(s); stack.push(s); }
    return out;
  }
  /* 4.59: lays the cards out by their links.
     mode: 'push' — a card that breaks a link moves later (never earlier); 'pull' — every linked card stands on
     the earliest date its links allow (not before `today`); 'off' — nothing moves, only the broken links are found.
     keepStarted — only «не начат» cards move. fixed — Map id → {start, finish} the user has set (taken as is).
     only — the cards allowed to move (all when absent). Accepted cards never move; «only warn» (soft) links never
     move anything. Returns { dates: Map id → {start, finish} of what changed (fixed included), broken: [...] }. */
  function schedule(tasks, { mode = 'push', keepStarted = true, fixed = new Map(), only = null, today = todayStr() } = {}) {
    const list = tasks.filter(t => t && !t.deletedAt);
    const byId = new Map(list.map(t => [t.id, t]));
    const out = new Map();
    const cur = t => ({ ...t, ...(out.get(t.id) || {}) });
    // topological order; cards caught in a loop go last and stay put
    const indeg = new Map(list.map(t => [t.id, 0])), succ = new Map(list.map(t => [t.id, []]));
    for (const t of list) for (const p of depsOf(t)) if (byId.has(p) && p !== t.id) { indeg.set(t.id, indeg.get(t.id) + 1); succ.get(p).push(t.id); }
    const order = [], queue = list.filter(t => !indeg.get(t.id)).map(t => t.id), stuck = new Set();
    while (queue.length) { const id = queue.shift(); order.push(id); for (const s of succ.get(id)) { indeg.set(s, indeg.get(s) - 1); if (!indeg.get(s)) queue.push(s); } }
    const placed = new Set(order);
    for (const t of list) if (!placed.has(t.id)) { order.push(t.id); stuck.add(t.id); }
    for (const id of order) {
      const t = byId.get(id);
      if (fixed.has(id)) { out.set(id, { ...fixed.get(id) }); continue; }
      if (mode === 'off' || stuck.has(id) || t.status === 'done' || !isDate(t.start)) continue;
      if (keepStarted && t.status && t.status !== 'not_started') continue;
      if (only && !only.has(id)) continue;
      let need = '';
      for (const p of depsOf(t)) {
        const pred = byId.get(p), o = linkOpts(t, p);
        if (!pred || o.soft) continue;
        const n = linkNeed(cur(pred), o);
        if (!n) continue;
        const s = n.start || startForFinish(t, n.finish);
        if (s > need) need = s;
      }
      if (!need) continue;
      let start = t.start;
      if (need > t.start) start = need;
      else if (mode === 'pull' && need < t.start) start = need > today ? need : (today < t.start ? today : t.start);
      if (start !== t.start) out.set(id, placeAt(t, start));
    }
    const broken = [];
    for (const t of list) {
      if (t.status === 'done') continue;
      for (const p of depsOf(t)) {
        const pred = byId.get(p);
        if (!pred || pred.status === 'done') continue; // an accepted card's dates are facts: nothing to fix
        const o = linkOpts(t, p), days = linkViolation(cur(pred), cur(t), o);
        if (days) broken.push({ from: p, to: t.id, days, ...o });
      }
    }
    return { dates: out, broken };
  }
  // Moving card `id` to `next` {start, finish}: what moves with it along the links. Returns Map id → {start, finish}
  // (the moved card included). opts: { mode, keepStarted } of the project (by default the old behaviour: push, all).
  function shiftFollowers(tasks, id, next, opts = {}) {
    const live = tasks.filter(t => t.status !== 'done' || t.id === id);
    const r = schedule(live, { mode: opts.mode || 'push', keepStarted: !!opts.keepStarted, fixed: new Map([[id, { start: next.start, finish: next.finish }]]), only: followersOf(live, id), today: opts.today });
    return r.dates;
  }

  /* ---------- 4.60: norms from history, the autoplan, load by direction, project risk ---------- */
  const OBJ_TYPES = [['house', 'Жилой дом'], ['public', 'Общественное здание'], ['school', 'Школа, детский сад'], ['warehouse', 'Склад, логистика'],
    ['industry', 'Производство'], ['energy', 'Котельная, энергетика'], ['linear', 'Линейный объект'], ['recon', 'Реконструкция'], ['other', 'Другое']];
  const objTypeLabel = k => (OBJ_TYPES.find(x => x[0] === k) || [])[1] || '';
  // «18 450 м²», «0,86 га», «1940» → square metres (0 when there is no number).
  function parseArea(s) {
    const m = String(s || '').replace(/\s|\u00a0/g, '').replace(',', '.').match(/(\d+(?:\.\d+)?)(га)?/i);
    if (!m) return 0;
    const v = Number(m[1]);
    return Number.isFinite(v) ? Math.round(m[2] ? v * 10000 : v) : 0;
  }
  const projectArea = p => parseArea(p && p.passport && (p.passport.total || p.passport.built));
  function quantile(sorted, q) {
    if (!sorted.length) return 0;
    const i = (sorted.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
  }
  // The day a card was accepted: the last move to «принят» in its history (its finish if none is recorded).
  function acceptedOn(t) {
    const h = (Array.isArray(t && t.history) ? t.history : []).filter(x => x && x.type === 'status' && x.to === 'done' && isDate(x.date));
    return h.length ? h[h.length - 1].date : (isDate(t && t.finish) ? t.finish : '');
  }
  /* ---------- 4.62: «Аналитика» ---------- */
  // On time — the last switch to «done» falls on or before the finish. Rounds — returns for revision. Shifts — moves of
  // the finish to a later date (days, reason, when). Minutes — the «Фокус» timer, by the day it ran. groupOf(t) → the
  // row of «Табель» (a direction). months — the last 12 calendar months; recent / prev — the last 90 days and the 90
  // before them, for «лучше или хуже, чем было».
  function analytics(tasks, today = todayStr(), groupOf = () => '') {
    const blank = () => ({ acc: 0, ok: 0, first: 0, rounds: 0, shifts: 0, days: 0, minutes: 0, doneMinutes: 0, doneTimed: 0 });
    const [ty, tm] = today.split('-').map(Number);
    const months = Array.from({ length: 12 }, (_, i) => ({ key: todayStr(new Date(ty, tm - 12 + i, 1)).slice(0, 7), ...blank() }));
    const byMonth = new Map(months.map(m => [m.key, m]));
    const total = blank(), recent = blank(), prev = blank(), groups = new Map(), reasons = {}, list = [];
    const recentFrom = addDays(today, -89), prevFrom = addDays(today, -179);
    const at = (date, fn) => {
      if (!isDate(date) || date > today) return;
      const m = byMonth.get(date.slice(0, 7));
      if (m) fn(m);
      if (date >= recentFrom) fn(recent); else if (date >= prevFrom) fn(prev);
    };
    for (const t of tasks || []) {
      if (!t) continue;
      const label = groupOf(t) || '';
      if (!groups.has(label)) groups.set(label, { label, ...blank() });
      const g = groups.get(label), hist = historyOf(t);
      let mins = 0;
      for (const x of Array.isArray(t.timeLog) ? t.timeLog : []) {
        const from = Date.parse(x && x.from), d = Math.max(0, Math.round((Date.parse(x && x.to) - from) / 60000));
        if (!d) continue;
        mins += d;
        at(todayStr(new Date(from)), b => { b.minutes += d; });
      }
      total.minutes += mins; g.minutes += mins;
      if (t.status === 'done') {
        const doneAt = [...hist].reverse().find(h => h.type === 'status' && h.to === 'done')?.date || '';
        const ok = isDate(t.finish) && !!doneAt && doneAt <= t.finish ? 1 : 0;
        const r = hist.filter(h => h.type === 'status' && h.to === 'revision').length;
        for (const b of [total, g]) { b.acc++; b.ok += ok; b.rounds += r; b.first += r ? 0 : 1; b.doneMinutes += mins; b.doneTimed += mins ? 1 : 0; }
        at(doneAt, b => { b.acc++; b.ok += ok; b.rounds += r; b.first += r ? 0 : 1; });
      }
      for (const h of hist) {
        if (h.type !== 'finish' || !isDate(h.from) || !isDate(h.to) || h.to <= h.from) continue;
        const days = dayNum(h.to) - dayNum(h.from), reason = h.reason || '';
        for (const b of [total, g]) { b.shifts++; b.days += days; }
        at(h.date, b => { b.shifts++; b.days += days; });
        const x = reasons[reason] || (reasons[reason] = { n: 0, days: 0 });
        x.n++; x.days += days;
        list.push({ t, h, days });
      }
    }
    const longest = list.sort((a, b) => b.days - a.days || String(b.h.date).localeCompare(String(a.h.date))).slice(0, 5);
    return { ...total, months, recent, prev, reasons, longest, groups: [...groups.values()] };
  }

  const NORM_MIN = 3; // fewer accepted cards than this — no norm (a guess, not a history)
  /* Per object type and section key: how long a section took (working days from start to acceptance) and how many
     hours it took per 1 000 m² of the object, over accepted cards of projects whose type is set. keyOf(t) → the section
     key of a card ('' — skip). Returns Map type → Map key → { days, lo, hi, n, hours, nh } (days: median, lo–hi: the
     middle half; hours: median per 1 000 m², nh — cards with logged hours). */
  function norms(tasks, projects, keyOf) {
    const byP = new Map((projects || []).map(p => [p.id, p]));
    const acc = new Map();
    for (const t of tasks || []) {
      if (!t || t.deletedAt || t.status !== 'done' || t.kind === 'assign' || !isDate(t.start)) continue;
      const p = byP.get(t.projectId), type = p && p.objType;
      const key = type && keyOf(t);
      if (!key) continue;
      const end = acceptedOn(t);
      if (!isDate(end) || end < t.start) continue;
      const days = workLen(t.start, end);
      if (!days) continue;
      if (!acc.has(type)) acc.set(type, new Map());
      const m = acc.get(type);
      if (!m.has(key)) m.set(key, { days: [], hours: [] });
      const r = m.get(key);
      r.days.push(days);
      const area = projectArea(p), mins = (Array.isArray(t.timeLog) ? t.timeLog : []).reduce((a, x) => a + logMinutes(x), 0);
      if (area >= 50 && mins > 0) r.hours.push((mins / 60) * 1000 / area);
    }
    const out = new Map();
    for (const [type, m] of acc) {
      const o = new Map();
      for (const [key, r] of m) {
        if (r.days.length < NORM_MIN) continue;
        const d = [...r.days].sort((a, b) => a - b), h = [...r.hours].sort((a, b) => a - b);
        o.set(key, { days: Math.round(quantile(d, 0.5)), lo: Math.round(quantile(d, 0.25)), hi: Math.round(quantile(d, 0.75)), n: d.length,
          hours: h.length >= NORM_MIN ? Math.round(quantile(h, 0.5)) : null, nh: h.length });
      }
      if (o.size) out.set(type, o);
    }
    return out;
  }
  const normOf = (nm, type, key) => (nm && nm.get(type) && nm.get(type).get(key)) || null;

  /* The autoplan: preliminary dates and links for the sections of a project.
     cards: [{ id, key, status, start, finish, dependsOn, depOpts }] — the project's section cards (key — tech card key,
     ИОС1…); tc — the tech card module (waveOf, pairs). Lengths: the norm of the object type, else the card's own length,
     else `fallbackDays`. Links: for each tech-card assignment forward to a later wave, «начало → начало» with a shift of
     half the source's length (the assignment comes mid-way); sections of the last wave (ПЗ…) finish after the sections
     of the wave before («конец → конец» +2). Existing links stay; a link that would close a loop is not added.
     Not-started cards start on `start` and are pushed by their links; started and accepted cards keep their dates.
     Returns { cards: [...cards with dates and links], dates: Map id → {start, finish}, added: [{from, to, opts}], lens: Map id → days }. */
  function autoplan(cards, { start, objType = '', norms: nm = null, tc, fallbackDays = 15, today = todayStr() } = {}) {
    const list = cards.map(c => ({ ...c, dependsOn: [...depsOf(c)], depOpts: { ...(c.depOpts || {}) } }));
    const byId = new Map(list.map(c => [c.id, c])), byKey = new Map();
    const tk = c => c.tkey || c.key; // the tech-card key (АР, КР, ИОС4…); `key` is the key of the norms
    for (const c of list) if (tk(c)) { if (!byKey.has(tk(c))) byKey.set(tk(c), []); byKey.get(tk(c)).push(c); }
    const lens = new Map();
    for (const c of list) {
      const n = normOf(nm, objType, c.key);
      lens.set(c.id, n ? n.days : (workLen(c.start, c.finish) || fallbackDays));
    }
    const added = [];
    const link = (from, to, opts) => {
      if (from.id === to.id || to.dependsOn.includes(from.id) || from.dependsOn.includes(to.id)) return;
      if (to.status && to.status !== 'not_started') return; // a section under way: a new link would only show as broken
      if (wouldCycle(to.id, from.id, byId)) return;
      to.dependsOn.push(from.id);
      to.depOpts[from.id] = opts;
      added.push({ from: from.id, to: to.id, opts });
    };
    const keys = [...byKey.keys()];
    for (const pr of tc && tc.pairs ? tc.pairs(keys) : []) {
      if (!pr.forward) continue;
      const src = byKey.get(pr.from)[0];
      for (const dst of byKey.get(pr.to)) link(src, dst, { type: 'SS', lag: Math.max(1, Math.round(lens.get(src.id) / 2)), unit: 'w', soft: false });
    }
    if (tc && tc.waveOf) {
      const wave = c => tc.waveOf(tk(c)) || 0, top = Math.max(0, ...list.map(wave));
      const last = list.filter(c => wave(c) === top && top > 1);
      const prevWave = Math.max(0, ...list.map(wave).filter(w => w < top));
      for (const dst of last) for (const src of list.filter(c => wave(c) === prevWave)) link(src, dst, { type: 'FF', lag: 2, unit: 'w', soft: false });
    }
    // not-started cards: from the stage start, their own length; then pushed by the links
    const placed = list.map(c => {
      if (c.status && c.status !== 'not_started') return c;
      const s = isDate(start) ? (Cal.isWorkday(start) ? start : shiftWork(start, 1)) : c.start;
      return isDate(s) ? { ...c, start: s, finish: shiftWork(s, lens.get(c.id) - 1) } : c;
    });
    const r = schedule(placed, { mode: 'push', keepStarted: true, today });
    const done = placed.map(c => ({ ...c, ...(r.dates.get(c.id) || {}) }));
    const dates = new Map();
    for (const c of done) { const o = byId.get(c.id); if (c.start !== o.start || c.finish !== o.finish) dates.set(c.id, { start: c.start, finish: c.finish }); }
    return { cards: done, dates, added, lens };
  }

  /* Load by direction and month: working days of active cards in the month (each card — its executor full-time) over
     the working days of the direction's people. cards: [{ dir, start, finish }]; people: Map dir → count (or a function
     (dir, monthIndex) → count); months: ['2027-01', …]. Returns Map dir → [percent per month] (null — nobody there). */
  function monthBounds(ym) {
    const [y, m] = ym.split('-').map(Number);
    const a = `${ym}-01`, b = todayStr(new Date(y, m, 0));
    return { a, b, work: workLen(a, b) };
  }
  function loadByDirection(cards, people, months) {
    const mb = months.map(monthBounds);
    const busy = new Map();
    for (const c of cards || []) {
      if (!c || !c.dir || !isDate(c.start) || !isDate(c.finish) || c.finish < c.start) continue;
      if (!busy.has(c.dir)) busy.set(c.dir, months.map(() => 0));
      const row = busy.get(c.dir);
      mb.forEach((m, i) => { const a = c.start > m.a ? c.start : m.a, b = c.finish < m.b ? c.finish : m.b; if (a <= b) row[i] += workLen(a, b); });
    }
    const dirs = new Set([...busy.keys(), ...(people instanceof Map ? people.keys() : [])]);
    const out = new Map();
    for (const d of dirs) {
      out.set(d, mb.map((m, i) => {
        const n = typeof people === 'function' ? people(d, i) : (people.get(d) || 0);
        const b = (busy.get(d) || [])[i] || 0;
        return n > 0 && m.work ? Math.round((b / (n * m.work)) * 100) : (b ? null : 0);
      }));
    }
    return out;
  }

  /* 4.60: how much a project is at risk, from signals counted by the caller:
     { custWait: days the customer has not answered an open request, shifts: finish moves in 30 days, broken: broken
       links, overdue: late cards, overload: overloaded executors this week, ird: source documents expiring in 14 days,
       deadline: { days: to the stage finish, lag: plan readiness minus actual, percentage points } }.
     Returns { score 0–100, reasons: [{ key, w, text }] by weight }. */
  const pl = (n, a, b, c) => { const m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c; };
  function riskScore(sg = {}) {
    const r = [];
    const add = (key, w, text) => { if (w > 0) r.push({ key, w: Math.round(w), text }); };
    if (sg.custWait >= 7) add('customer', 15 + Math.min(10, sg.custWait - 7), `заказчик не отвечает ${sg.custWait} ${pl(sg.custWait, 'день', 'дня', 'дней')}`);
    if (sg.overdue > 0) add('overdue', Math.min(20, 6 * sg.overdue), `сорвано карточек: ${sg.overdue}`);
    if (sg.overload > 0) add('load', Math.min(20, 10 * sg.overload), sg.overload === 1 ? 'исполнитель перегружен' : `перегружены исполнители: ${sg.overload}`);
    if (sg.shifts >= 2) add('shifts', Math.min(15, 5 * sg.shifts), `${sg.shifts} ${pl(sg.shifts, 'перенос', 'переноса', 'переносов')} за месяц`);
    if (sg.broken > 0) add('links', Math.min(10, 5 * sg.broken), `нарушено связей: ${sg.broken}`);
    if (sg.ird > 0) add('ird', Math.min(10, 5 * sg.ird), sg.ird === 1 ? 'истекает исходный документ' : `истекают исходные документы: ${sg.ird}`);
    const d = sg.deadline;
    if (d && d.days >= 0 && d.days <= 21 && d.lag >= 15) add('deadline', 20, `сдача через ${d.days} ${pl(d.days, 'день', 'дня', 'дней')}, отставание ${d.lag} п.п.`);
    r.sort((a, b) => b.w - a.w);
    return { score: Math.min(100, r.reduce((a, x) => a + x.w, 0)), reasons: r };
  }

  /* ---------- 4.46: the project's baseline — a saved snapshot of its schedule ---------- */
  const BASELINE_MAX = 20;
  // The dates of the project's cards, keyed by card id: what «Зафиксировать как базовый» saves.
  function baselineItems(tasks) {
    const items = {};
    for (const t of tasks) if (!t.deletedAt && isDate(t.start) && isDate(t.finish)) items[t.id] = { s: t.start, f: t.finish };
    return items;
  }
  // When a finish was moved: the history entry's time, or the end of its day for old entries without one.
  const movedAt = h => (typeof h.ts === 'string' && h.ts) || (isDate(h.date) ? h.date + 'T23:59:59' : '');
  // The finish moves of a card after the baseline was saved (the reasons asked when a deadline moves).
  const movesSince = (t, at) => (t.history || []).filter(h => h.type === 'finish' && isDate(h.from) && isDate(h.to) && movedAt(h) > String(at || ''));
  // The project's cards against a baseline: per card its base dates and how many days its finish moved; how many
  // finish later, earlier, on time; the end of the project then and now; the reasons of the later finishes, in days.
  function baselineCompare(b, tasks) {
    const items = (b && b.items) || {};
    const live = tasks.filter(t => !t.deletedAt);
    const rows = new Map();
    let later = 0, earlier = 0, onTime = 0, end0 = '', end1 = '';
    for (const x of Object.values(items)) if (isDate(x.f) && x.f > end0) end0 = x.f;
    for (const t of live) {
      if (isDate(t.finish) && t.finish > end1) end1 = t.finish;
      const x = items[t.id];
      if (!x || !isDate(x.f) || !isDate(t.finish)) continue;
      const shift = dayNum(t.finish) - dayNum(x.f);
      rows.set(t.id, { s: x.s, f: x.f, shift });
      if (shift > 0) later++; else if (shift < 0) earlier++; else onTime++;
    }
    const reasons = {};
    for (const t of live) for (const h of movesSince(t, b && b.at)) {
      const d = dayNum(h.to) - dayNum(h.from);
      if (d > 0) reasons[h.reason || ''] = (reasons[h.reason || ''] || 0) + d;
    }
    const top = Object.entries(reasons).sort((x, y) => y[1] - x[1])[0] || null;
    const added = live.filter(t => !items[t.id] && isDate(t.finish)).length;
    return { rows, later, earlier, onTime, added, end0, end1, endShift: end0 && end1 ? dayNum(end1) - dayNum(end0) : null, reasons, top: top ? { reason: top[0], days: top[1] } : null };
  }

  /* ---------- 4.47: hours, rates and the cost of a section ---------- */
  const MARGIN_MIN = 25; // %: a section with a forecast margin below it is flagged
  const FORECAST_FROM = 0.25; // under this readiness the forecast follows the plan of hours, not the pace
  const logMinutes = x => { const m = Math.round((Date.parse(x && x.to) - Date.parse(x && x.from)) / 60000); return Number.isFinite(m) && m > 0 ? m : 0; };
  // 4.54: a person's rate on a day. `rates` is the history [{ from: 'ГГГГ-ММ-ДД' | '' (since always), rate }]: the rate
  // whose date is the latest not after the day. Without a history — the single `rate` of 4.47. Before the first dated
  // rate (and with no «since always» one) there is no rate: 0.
  function rateAt(u, day) {
    const list = Array.isArray(u && u.rates) ? u.rates.filter(x => x && Number.isFinite(Number(x.rate))) : [];
    if (!list.length) return Math.max(0, Number(u && u.rate) || 0);
    let hit = null;
    for (const x of [...list].sort((a, b) => String(a.from || '').localeCompare(String(b.from || '')))) if (!x.from || (day && x.from <= day)) hit = x;
    return hit ? Math.max(0, Number(hit.rate) || 0) : 0;
  }
  // The time logged on a card («Фокус» and hours added by hand) by person, each entry priced by the person's rate on the
  // day of the work (₽ per hour): a new rate does not reprice the past. `rateOf(userId, day)`.
  function laborOf(t, rateOf = () => 0) {
    const by = new Map();
    for (const x of Array.isArray(t && t.timeLog) ? t.timeLog : []) {
      const m = logMinutes(x);
      if (!m) continue;
      const day = todayStr(new Date(x.from)), rate = Math.max(0, Number(rateOf(x.userId || '', day)) || 0);
      const r = by.get(x.userId || '') || { min: 0, cost: 0, rates: new Set() };
      r.min += m; r.cost += (m / 60) * rate; r.rates.add(rate);
      by.set(x.userId || '', r);
    }
    const rows = [...by].map(([userId, r]) => { const rates = [...r.rates].sort((a, b) => a - b); return { userId, min: r.min, hours: r.min / 60, rate: rates.length === 1 ? rates[0] : Math.round(r.cost / (r.min / 60)), rates, cost: Math.round(r.cost) }; });
    return { rows, min: rows.reduce((a, r) => a + r.min, 0), cost: rows.reduce((a, r) => a + r.cost, 0) };
  }
  // A section's economics: the plan of hours, what should be spent by its readiness, the fact, the forecast; the cost
  // now (hours × rates + what is paid to an outside executor) and at the end; the share of the customer's contract and
  // the margin. `planRate` prices the planned hours while nothing is logged (the executor's rate).
  function economics(t, rateOf = () => 0, planRate = 0) {
    const planH = Number(t.planHours) > 0 ? Number(t.planHours) : 0;
    const lab = laborOf(t, rateOf), factH = lab.min / 60;
    const ready = readiness(t) / 100;
    const byPlan = planH > 0 && ready < FORECAST_FROM;
    const rate = lab.min ? lab.cost / factH : Math.max(0, Number(planRate) || 0);
    const fcH = byPlan || ready <= 0 ? Math.max(planH, factH) : factH / ready;
    const fcLabour = byPlan || ready <= 0 ? Math.max(lab.cost, planH * rate) : lab.cost / ready;
    const ext = t.contractorId ? budgetOf(t) : 0;
    const share = Number(t.contractShare) > 0 ? Number(t.contractShare) : 0;
    const now = lab.cost + ext, fc = Math.round(fcLabour) + ext;
    const margin = share ? share - fc : null, pct = share ? Math.round(((share - fc) / share) * 100) : null;
    return { planH, factH, dueH: planH * ready, overH: planH ? factH - planH * ready : 0, fcH, ready, byPlan, lab, ext, now, fc, share, margin, pct,
      low: pct !== null && pct < MARGIN_MIN, loss: margin !== null && margin < 0 };
  }
  // Hours for people: «2 ч 30 мин» → shown as «2,5 ч».
  const fmtHours = h => `${(Math.round(h * 10) / 10).toLocaleString('ru-RU')} ч`;

  /* ---------- what needs attention (UI lists, compact mode, notifications) ---------- */
  function attention(tasks, today = todayStr()) {
    const out = { overdue: [], week: [], soon: [], dueIn3: [], review: [], milestones: [], pay: [], noAct: [], blocked: [] };
    const byId = new Map(tasks.map(t => [t.id, t]));
    for (const t of tasks) {
      if (dependencyIssues(t, byId, today).length) out.blocked.push(t);
      const tm = timing(t, today);
      if (tm.overdue) out.overdue.push(t);
      else if (ACTIVE.has(t.status) && tm.diff != null) {
        if (tm.diff <= 3) out.dueIn3.push(t);
        if (tm.diff <= 7) out.week.push(t);
        if (tm.soon) out.soon.push(t);
      }
      if (t.status === 'review') out.review.push(t);
      if (milestonesOf(t, today).overdue.length) out.milestones.push(t);
      if (paymentPlan(t, today).dueNow > 0) out.pay.push(t);
      if (t.status === 'done' && !t.actSigned) out.noAct.push(t);
    }
    out.overdue.sort((a, b) => timing(b, today).late - timing(a, today).late);
    for (const k of ['week', 'soon', 'dueIn3', 'review', 'milestones', 'blocked']) out[k].sort(sortByDeadline);
    out.pay.sort((a, b) => paymentPlan(b, today).dueNow - paymentPlan(a, today).dueNow);
    return out;
  }

  // Short text for the morning notification; null when nothing needs attention.
  function digestText(tasks, today = todayStr(), { money = true } = {}) {
    const a = attention(tasks, today);
    const dueToday = a.dueIn3.filter(t => t.finish === today).length;
    const parts = [];
    if (a.overdue.length) parts.push(`сорван срок: ${a.overdue.length}`);
    if (dueToday) parts.push(`сдача сегодня: ${dueToday}`);
    if (a.dueIn3.length - dueToday) parts.push(`сдача в ближайшие 3 дня: ${a.dueIn3.length - dueToday}`);
    if (a.milestones.length) parts.push(`сорваны контрольные точки: ${a.milestones.length}`);
    if (a.review.length) parts.push(`ждут проверки: ${a.review.length}`);
    if (money && a.pay.length) parts.push(`пора платить: ${a.pay.length}`);
    return parts.length ? parts.join(' · ') : null;
  }

  // Readiness of a card, %: not started 0; in work — set by hand by the chief, 1…90 (1 until set);
  // on review 90; returned for revision 80; accepted 100. Paused keeps the hand-set value.
  const READY_FIXED = { not_started: 0, review: 90, revision: 80, done: 100 };
  const READY_MIN = 1, READY_MAX = 90;
  const readinessManual = status => status === 'in_progress' || status === 'paused';
  function readiness(t) {
    if (!t) return 0;
    if (READY_FIXED[t.status] !== undefined) return READY_FIXED[t.status];
    const v = Math.round(Number(t.readiness));
    return Number.isFinite(v) && v >= READY_MIN ? Math.min(READY_MAX, v) : READY_MIN;
  }

  // Completion of a set of cards. Weight: 1 per card or its budget. «fact» — accepted share,
  // «plan» — share that should be accepted by today (finish already passed), both in %.
  function progress(tasks, today = todayStr(), weight = 'count') {
    const w = t => (weight === 'budget' ? Math.max(0, budgetOf(t)) : 1);
    const out = { total: 0, done: 0, review: 0, work: 0, idle: 0, due: 0, ready: 0, count: tasks.length, late: 0 };
    for (const t of tasks) {
      const k = w(t);
      out.total += k;
      out.ready += (k * readiness(t)) / 100;
      if (t.status === 'done') out.done += k;
      else if (t.status === 'review') out.review += k;
      else if (t.status === 'in_progress' || t.status === 'revision') out.work += k;
      else out.idle += k;
      if (isDate(t.finish) && t.finish <= today) out.due += k;
      if (timing(t, today).overdue) out.late++;
    }
    const pct = v => (out.total ? Math.round((v / out.total) * 1000) / 10 : 0);
    out.fact = pct(out.done);          // accepted
    out.readyPct = pct(out.ready);     // weighted readiness
    out.plan = pct(out.due);
    out.lag = Math.round((out.plan - out.readyPct) * 10) / 10;
    out.parts = { done: pct(out.done), review: pct(out.review), work: pct(out.work), idle: pct(out.idle) };
    return out;
  }

  // Per-card caches: these results depend only on the card and the date, and cards are replaced, never
  // edited in place, when data changes — so a WeakMap keyed by the card object stays correct and frees itself.
  function memo(fn) {
    const cache = new WeakMap();
    return (t, today = todayStr()) => {
      if (!t || typeof t !== 'object') return fn(t, today);
      let m = cache.get(t);
      if (!m) cache.set(t, (m = new Map()));
      if (!m.has(today)) m.set(today, fn(t, today));
      return m.get(today);
    };
  }
  const timing = memo(timingRaw), reviewStats = memo(reviewStatsRaw), lateness = memo(latenessRaw);

  /* ---------- light gamification: quality and a shared goal, never counts of cards ---------- */
  // Accepted cards: how many went through without a single round of remarks.
  function firstTime(tasks, today = todayStr()) {
    const done = tasks.filter(t => t.status === 'done');
    const clean = done.filter(t => reviewStats(t, today).rounds === 0).length;
    return { done: done.length, clean, pct: done.length ? Math.round((clean / done.length) * 100) : null };
  }
  // A project's goal: every mark of its cards accepted. Marks of one card count separately («6 из 9 марок»).
  function projectGoal(tasks) {
    const marks = new Map();
    for (const t of tasks) for (const m of sectionsOf(t)) marks.set(m, (marks.get(m) ?? true) && t.status === 'done');
    const total = marks.size, done = [...marks.values()].filter(Boolean).length;
    return { total, done, pct: total ? Math.round((done / total) * 100) : 0, complete: total > 0 && done === total };
  }
  // Thanks received by a person in card discussions.
  function thanksFor(tasks, uid) {
    let n = 0;
    for (const t of tasks) for (const c of t.comments || []) if (c.userId === uid) n += (c.thanks || []).filter(x => x !== uid).length;
    return n;
  }
  // Counterparties (4.9): the INN check digits (10 digits — a company, 12 — a person or ИП); '' when fine or empty.
  function innError(v) {
    const s = String(v ?? '').replace(/\s+/g, '');
    if (!s) return '';
    if (!/^\d{10}$|^\d{12}$/.test(s)) return 'ИНН — 10 цифр у организации или 12 у ИП.';
    const d = [...s].map(Number);
    const sum = (w, n) => (w.reduce((a, x, i) => a + x * d[i], 0) % 11) % 10 === d[n];
    const ok = s.length === 10 ? sum([2, 4, 10, 3, 5, 9, 4, 6, 8], 9)
      : sum([7, 2, 4, 10, 3, 5, 9, 4, 6, 8], 10) && sum([3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8], 11);
    return ok ? '' : 'ИНН не сходится по контрольной цифре — проверьте, нет ли опечатки.';
  }
  // A company name without the legal form and quotes: «ООО "Альфа-Строй"» and «Альфа-строй ООО» are the same key.
  const LEGAL_FORMS = new Set(['ооо', 'оао', 'зао', 'пао', 'ао', 'нао', 'ип', 'муп', 'гуп', 'фгуп', 'кгбу', 'кгку', 'кгау', 'мбу', 'мку', 'мау', 'ано', 'тсж']);
  function orgKey(name) {
    const s = String(name ?? '').toLowerCase().replace(/ё/g, 'е')
      .replace(/общество с ограниченной ответственностью|(публичное |закрытое |открытое )?акционерное общество|индивидуальный предприниматель/g, ' ');
    return s.split(/[^a-zа-я0-9]+/).filter(t => t && !LEGAL_FORMS.has(t)).join(' ');
  }

  const paymentPlan = memo(paymentPlanRaw), milestonesOf = memo(milestonesOfRaw);
  const shiftsOf = memo(t => shiftsOfRaw(t));

  // 4.13: source data a section needs (project.ird[].for — marks). «ИОС n» of ПП 87 counts as its usual marks and back.
  const IOS_MARKS = { 1: ['ЭС', 'ЭОМ', 'ЭН', 'ЭМ', 'ЭО'], 2: ['ВК', 'НВ', 'В', 'НВК'], 3: ['ВК', 'НК', 'К', 'НВК'], 4: ['ОВ', 'ТС', 'ИТП', 'ТМ'], 5: ['СС', 'СКС'], 6: ['ГСН', 'ГСВ', 'ГС'] };
  function markKey(m) {
    const s = String(m || '').trim().toUpperCase().replace(/\s+/g, '');
    const ios = s.match(/^ИОС(\d)/);
    return ios ? 'ИОС' + ios[1] : s.replace(/[.\-]*\d+$/, '');
  }
  function markSet(list) {
    const out = new Set();
    for (const m of list || []) {
      const k = markKey(m);
      if (!k) continue;
      out.add(k);
      const ios = k.match(/^ИОС(\d)$/);
      if (ios) (IOS_MARKS[ios[1]] || []).forEach(x => out.add(x));
      else for (const [n, ms] of Object.entries(IOS_MARKS)) if (ms.includes(k)) out.add('ИОС' + n);
    }
    return out;
  }
  const IRD_FOR = [[/тепл/i, ['ОВ', 'ТС', 'ИТП']], [/электр/i, ['ЭС', 'ЭОМ']], [/водо|канализ/i, ['ВК', 'НВК']], [/газ/i, ['ГСН', 'ГСВ']],
    [/связ|диспетч|радиоф/i, ['СС']], [/гпзу|градостроит/i, ['ПЗУ', 'АР']], [/геодез|топо/i, ['ПЗУ', 'НВК']], [/геолог/i, ['КР', 'КЖ']],
    [/дорог|примыкан/i, ['ПЗУ']], [/технолог/i, ['ТХ', 'АР']], [/эколог|гидромет/i, ['ООС']], [/обмер|обследован/i, ['АР', 'КР']]];
  // Which sections usually need a document, by its name (a suggestion; the GIP ticks it).
  function irdSuggestFor(title) {
    for (const [re, ms] of IRD_FOR) if (re.test(String(title || ''))) return ms.slice();
    return [];
  }
  const IRD_RECEIVED = ['accepted', 'done'];
  const irdForList = v => [...new Set((Array.isArray(v) ? v : String(v || '').split(/[,;\s]+/)).map(x => String(x).trim().toUpperCase()).filter(x => x && x.length <= 12))].slice(0, 20);
  // Rows of the project's source data that a card with these marks still waits for.
  function irdWaiting(project, marks, status = '') {
    if (!project || status === 'done') return [];
    const mine = markSet(marks);
    if (!mine.size) return [];
    return (project.ird || []).filter(r => r && r.title && !IRD_RECEIVED.includes(r.status) && irdForList(r.for).some(m => [...markSet([m])].some(k => mine.has(k))));
  }

  return {
    STATUSES, ACTIVE, PROJECT_STATUSES, PHASES, phaseLabel, defaultPhases, phaseState, projectNow, phaseDays, planPhases, criticalPath, shiftFollowers, BASELINE_MAX, baselineItems, baselineCompare, movesSince, MARGIN_MIN, rateAt, laborOf, economics, fmtHours, DOC_KINDS, docRule, docUntil, docKindOf, TRANSITIONS, firstTime, projectGoal, thanksFor, MARK_GROUPS, SHIFT_REASONS, PAY_TRIGGERS, progress, readiness, readinessManual, READY_MIN, READY_MAX,
    normalizeMarks, splitMarks, sectionsOf, todayStr, isDate, dayNum, addDays, fmtDate, parseMoney, cents,
    budgetOf, paidOf, restOf, timing, totals, sortByDeadline,
    visible, historyOf, shiftsOf, depsOf, dependencyIssues, wouldCycle, LINK_TYPES, linkOpts, linkLabel, lagText, predText, parsePred, assignChains, OBJ_TYPES, objTypeLabel, parseArea, projectArea, acceptedOn, analytics, norms, normOf, NORM_MIN, autoplan, loadByDirection, monthBounds, riskScore, linkNeed, linkViolation, shiftWork, schedule, followersOf, Cal, reviewStats, lateness, reliability, paymentPlan, milestonesOf, matchCount, attention, digestText, innError, orgKey,
    markSet, irdSuggestFor, irdForList, irdWaiting, IRD_RECEIVED,
  };
});
