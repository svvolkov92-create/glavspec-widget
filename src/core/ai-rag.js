// @ts-check — the types are in types/pult.d.ts (4.29).
'use strict';
// 4.29: the «memory» of the assistant (RAG): what the model is given before each answer. The model is not trained —
// the server finds the pieces of the base that fit the question and puts them into the request.
// For a customer: only his page model (what the cabinet already shows him, after forCustomer()) and the project chat —
// so nothing closed to him can get into an answer. The search is by words (BM25 over Russian word stems): no extra
// model, works on any server.
const path = require('node:path');
const L = require(path.join(__dirname, '..', 'renderer', 'logic.js'));

const fmt = d => (/^\d{4}-\d{2}-\d{2}/.test(String(d || '')) ? String(d).slice(0, 10).split('-').reverse().join('.') : '');
const money = n => (Number(n) ? `${Math.round(Number(n)).toLocaleString('ru-RU')} ₽` : '');
const REQUEST_ST = { wait: 'ждём от заказчика', clarify: 'нужно уточнить', remark: 'есть замечания', got: 'получено', ok: 'принято' };

/**
 * The pieces of a customer's page model, each a short text with a title (what the answer may refer to).
 * @param {any} m the model of the cabinet (pageModel, after forCustomer)
 * @param {string} today YYYY-MM-DD
 * @returns {{ title: string, text: string }[]}
 */
function chunksFromModel(m, today) {
  const p = m?.project || {};
  /** @type {{ title: string, text: string }[]} */
  const out = [];
  const add = (title, lines) => { const text = lines.filter(Boolean).join('\n'); if (text.trim()) out.push({ title, text }); };
  const stage = L.PROJECT_STATUSES?.[p.status]?.label || '';
  add('Объект', [`Объект: ${p.name || ''}${p.code ? ` (шифр ${p.code})` : ''}`, p.client && `Заказчик: ${p.client}`, stage && `Текущая стадия: ${stage}`, p.closed && 'Проект завершён.',
    m.contact?.name && `ГИП (главный инженер проекта): ${m.contact.name}${m.contact.phone ? `, тел. ${m.contact.phone}` : ''}${m.contact.email ? `, ${m.contact.email}` : ''}`]);
  const phases = (p.phases || []).filter(ph => ph.start || ph.finish);
  if (phases.length) {
    const now = L.projectNow(p, today);
    add('Этапы и сроки', [now.current ? `Сейчас идёт этап «${now.current.label}».` : '',
      ...phases.map(ph => `${L.phaseLabel(ph.key)}: ${fmt(ph.start) || '…'} — ${fmt(ph.finish) || '…'}${ph.done ? ` (завершён ${fmt(ph.done)})` : ''}`)]);
  }
  const ms = (p.milestones || []).filter(x => x.title);
  if (ms.length) add('Контрольные точки', ms.map(x => `${x.title}: ${fmt(x.date)}${x.done ? ' — выполнено' : ''}`));
  for (const r of (p.requests || []).filter(x => x.title)) add(`Запрос: ${r.title}`, [`Нужно от заказчика: ${r.title}`, r.due && `Срок: ${fmt(r.due)}`, r.why && `Зачем: ${r.why}`, r.files?.length ? `Приложены файлы на согласование: ${r.files.map(f => f.name).join(', ')}` : '']);
  const ird = (p.ird || []).filter(x => x.title);
  if (ird.length) add('Исходные данные', ird.map(x => `${x.title}${x.who ? ` (кто даёт: ${x.who})` : ''}: ${REQUEST_ST[x.status] || x.status || ''}${x.due ? `, срок ${fmt(x.due)}` : ''}${x.note ? `. ${x.note}` : ''}`));
  const docs = (p.docs || []).filter(x => x.title);
  if (docs.length) add('Сроки действия документов', docs.map(d => `${d.title}: действует до ${fmt(d.until)}`));
  const secs = m.sections || [];
  if (secs.length) {
    const group = g => secs.filter(s => (g === 'rd') === (s.group === 'rd'));
    for (const [g, label] of [['pd', 'Проектная документация (стадия П)'], ['rd', 'Рабочая документация (стадия Р)']]) {
      const list = group(g);
      if (list.length) add(label, list.map(s => `${s.code || s.k || ''} ${s.title || ''}: готовность ${Math.round(Number(s.ready) || 0)}%${s.finish ? `, срок ${fmt(s.finish)}` : ''}${s.rev?.no ? `, изменение №${s.rev.no} от ${fmt(s.rev.date)}` : ''}`));
    }
  }
  const meets = (p.meetings || []).filter(x => x.date);
  if (meets.length) add('Встречи', meets.map(x => `${fmt(x.date)}${x.from ? ' ' + x.from : ''}: ${x.title || 'встреча'}${x.place ? `, ${x.place}` : ''}${x.protocolNo ? `, протокол №${x.protocolNo}` : ''}`));
  if (p.protocol?.items?.length) add(`Протокол${p.protocol.no ? ' №' + p.protocol.no : ''}${p.protocol.date ? ' от ' + fmt(p.protocol.date) : ''}`, p.protocol.items.filter(i => i.text).map(i => `${i.text}${i.who ? ` — ${i.who}` : ''}${i.due ? `, до ${fmt(i.due)}` : ''}${i.status ? ` (${i.status === 'done' ? 'выполнено' : 'в работе'})` : ''}`));
  if (p.passport) add('Паспорт объекта', [...Object.entries(p.passport).filter(([k, v]) => k !== 'tep' && typeof v === 'string').map(([k, v]) => `${k}: ${v}`), ...(p.passport.tep || []).map(x => `${x.k}: ${x.v}`)]);
  if (p.expertiseSum) add('Экспертиза', [`Экспертиза${p.expertiseSum.org ? ` (${p.expertiseSum.org})` : ''}: цикл ${p.expertiseSum.cycle || '1'}, замечаний ${p.expertiseSum.total}, снято ${p.expertiseSum.closed}`]);
  if (m.finance?.contract) {
    const f = m.finance;
    add('Договор и оплаты', [`Договор №${f.contract.no}${f.contract.date ? ` от ${fmt(f.contract.date)}` : ''}${f.contract.sum ? ` на ${money(f.contract.sum)}` : ''}${f.contract.subject ? `: ${f.contract.subject}` : ''}`,
      ...(f.payments || []).map(x => `Оплата «${x.title}»: ${money(x.sum)}${x.cond ? `, условие: ${x.cond}` : ''}${x.status === 'paid' ? `, оплачено${x.date ? ' ' + fmt(x.date) : ''}` : ', не оплачено'}`),
      ...(f.bills || []).map(x => `Счёт/акт «${x.title}» от ${fmt(x.date)}: ${x.status || ''}${x.due ? `, оплатить до ${fmt(x.due)}` : ''}`)]);
  }
  if (p.advice?.title) add('Совет ГИПа', [`${p.advice.title}. ${p.advice.text || ''}`]);
  // The project chat: the team's earlier answers are the best examples of how to answer.
  for (const c of (m.chat || []).filter(x => x.text).slice(-60)) add(`Переписка ${fmt(c.ts)}`, [`${c.who === 'customer' ? 'Заказчик' : `Тандем${c.user ? ` (${c.user})` : ''}`}: ${String(c.text).slice(0, 800)}`]);
  return out;
}

// Russian words cut to a stem: enough for «сроки» to find «срок», «экспертизы» — «экспертиза».
const ENDINGS = /(иями|ями|ами|ого|его|ому|ему|ыми|ими|ией|ия|ие|ий|ей|ой|ый|ая|яя|ое|ее|ую|юю|ах|ях|ам|ям|ом|ем|ов|ев|ы|и|а|я|о|е|у|ю|ь)$/;
const STOP = new Set(['и', 'в', 'во', 'на', 'по', 'с', 'со', 'к', 'ко', 'о', 'об', 'от', 'до', 'за', 'из', 'у', 'не', 'ни', 'ли', 'же', 'бы', 'а', 'но', 'что', 'как', 'это', 'то', 'для', 'при', 'мы', 'вы', 'нам', 'вам', 'нас', 'вас', 'мне', 'я', 'он', 'она', 'они', 'его', 'её', 'их', 'когда', 'где', 'какой', 'какие', 'ли']);
/** @param {string} s @returns {string[]} */
function terms(s) {
  return String(s || '').toLowerCase().replace(/ё/g, 'е').match(/[a-zа-я0-9]+/g)?.filter(w => !STOP.has(w)).map(w => (w.length > 4 ? w.replace(ENDINGS, '') : w)) || [];
}
/**
 * The pieces that fit the question best (BM25); always with the «Объект» piece first.
 * @param {{ title: string, text: string }[]} chunks
 * @param {string} question
 * @param {number} [k]
 */
function search(chunks, question, k = 6) {
  const q = [...new Set(terms(question))];
  const docs = chunks.map(c => terms(c.title + ' ' + c.text));
  const avg = docs.reduce((s, d) => s + d.length, 0) / (docs.length || 1) || 1;
  const df = Object.fromEntries(q.map(t => [t, docs.filter(d => d.includes(t)).length]));
  const scored = chunks.map((c, i) => {
    const d = docs[i];
    let score = 0;
    for (const t of q) {
      const tf = d.filter(x => x === t).length;
      if (!tf) continue;
      const idf = Math.log(1 + (docs.length - df[t] + 0.5) / (df[t] + 0.5));
      score += idf * (tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * d.length / avg));
    }
    return { c, score };
  });
  const first = chunks.find(c => c.title === 'Объект');
  const best = scored.filter(x => x.score > 0 && x.c !== first).sort((a, b) => b.score - a.score).slice(0, k).map(x => x.c);
  return first ? [first, ...best] : best;
}

// 4.31: where in the cabinet the found pieces are — «Подробнее: План работ · Документация» under the answer.
/** @type {[RegExp, string, string][]} */
const SOURCE_TABS = [[/^Этапы|^Контрольные/, 'plan', 'План работ'], [/^Запрос/, 'q', 'Вопросы'], [/^Исходные/, 'ird', 'Исходные данные'], [/^Сроки действия/, 'home', 'Главная'],
  [/документация/i, 'docs', 'Документация'], [/^Встречи|^Протокол/, 'meet', 'Встречи и протоколы'], [/^Паспорт|^Экспертиза/, 'pass', 'Паспорт объекта'],
  [/^Договор/, 'finance', 'Договор и финансы'], [/^Переписка/, 'chat', 'Чат проекта']];
/** @param {{ title: string }[]} pieces @returns {{ tab: string, label: string }[]} */
function sourceLinks(pieces) {
  /** @type {{ tab: string, label: string }[]} */
  const out = [];
  for (const c of pieces) {
    const hit = SOURCE_TABS.find(([re]) => re.test(c.title));
    if (hit && !out.some(x => x.tab === hit[1])) out.push({ tab: hit[1], label: hit[2] });
    if (out.length >= 2) break;
  }
  return out;
}

const NO_ANSWER = 'НЕТ ОТВЕТА';
/**
 * The request to the model: the rules, the found pieces, the question. Qwen3: «/no_think» — an answer without a long reasoning.
 * @param {{ company?: string, pieces: { title: string, text: string }[], question: string, today: string }} o
 */
function customerPrompt({ company = 'проектной мастерской', pieces, question, today }) {
  const sys = [`Ты — помощник ${company} в кабинете заказчика. Сегодня ${fmt(today)}.`,
    'Отвечай заказчику по-русски, вежливо и коротко (до 6 предложений), только на основе сведений о проекте ниже.',
    'Не придумывай сроков, сумм, фамилий и обещаний, которых нет в сведениях. Не давай юридических и денежных обещаний.',
    `Если в сведениях нет ответа на вопрос или вопрос не о проекте — ответь ровно: ${NO_ANSWER}`,
    'Не упоминай, что тебе даны «сведения» или «фрагменты» — отвечай как сотрудник, который знает проект.'].join('\n');
  const ctx = pieces.map((c, i) => `[${i + 1}] ${c.title}\n${c.text}`).join('\n\n');
  return [{ role: 'system', content: sys }, { role: 'user', content: `Сведения о проекте:\n${ctx}\n\nВопрос заказчика: ${String(question).slice(0, 1500)} /no_think` }];
}
/**
 * 4.31: a draft of the GIP's reply to a customer — the GIP reads and corrects it before sending.
 * @param {{ company?: string, pieces: { title: string, text: string }[], message: string, customer?: string, today: string }} o
 */
function draftPrompt({ company = 'проектной мастерской', pieces, message, customer = '', today }) {
  const sys = [`Ты помогаешь главному инженеру проекта (ГИП) ${company} ответить заказчику. Сегодня ${fmt(today)}.`,
    'Напиши черновик ответа от лица ГИПа: по-русски, вежливо, по делу, 2–5 предложений, без приветствий-шаблонов и подписи.',
    'Опирайся только на сведения о проекте ниже. Не придумывай сроков, сумм и обещаний.',
    'Если сведений не хватает, вставь в текст пометку в квадратных скобках для ГИПа, например: [уточнить срок у смежника].'].join('\n');
  const ctx = pieces.map((c, i) => `[${i + 1}] ${c.title}\n${c.text}`).join('\n\n');
  return [{ role: 'system', content: sys }, { role: 'user', content: `Сведения о проекте:\n${ctx}\n\nСообщение заказчика${customer ? ` (${customer})` : ''}: ${String(message).slice(0, 2000)} /no_think` }];
}
/**
 * 4.31: the morning brief of the GIP from the facts the Пульт counted (overdue, quiet cards, customers waiting…).
 * @param {{ facts: string[], today: string }} o
 */
function briefPrompt({ facts, today }) {
  const sys = [`Ты — помощник главного инженера проекта. Сегодня ${fmt(today)}.`,
    'Из фактов ниже выбери главное на сегодня и напиши 3–5 коротких пунктов (каждый с новой строки, начиная с «• »): что сделать и почему.',
    'Группируй похожее (один проект, один исполнитель, одно направление). Без вступлений и выводов. Не добавляй фактов, которых нет в списке.'].join('\n');
  return [{ role: 'system', content: sys }, { role: 'user', content: `Факты:\n${facts.slice(0, 60).map(f => '- ' + String(f).slice(0, 300)).join('\n')} /no_think` }];
}
/** The model's text without the reasoning block; '' when it said it does not know. @param {string} text */
function cleanAnswer(text) {
  const t = String(text || '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^\s*<think>[\s\S]*$/i, '').trim();
  if (!t || t.toUpperCase().includes(NO_ANSWER)) return '';
  return t.slice(0, 3000);
}

module.exports = { chunksFromModel, terms, search, customerPrompt, draftPrompt, briefPrompt, cleanAnswer, sourceLinks, NO_ANSWER };
