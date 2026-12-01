// @ts-check
'use strict';
// 4.27: the customer cabinet's «Политика обработки персональных данных» and «Согласие на обработку персональных
// данных» (Federal Law 152-FZ), built from the operator's requisites the GIP fills in the Пульт (Настройки →
// Кабинет заказчика → «Согласие и политика»). A template, not legal advice: the company's lawyer checks the text.
// The consent is a document of its own (152-FZ art. 9 p. 1, since 01.09.2025 — separately from other documents).

// What the GIP fills in; `rev` grows with every change and makes customers confirm again.
const LEGAL_FIELDS = {
  operator: { label: 'Оператор (полное название)', max: 200, example: 'ООО «Проектная мастерская «Тандем»' },
  inn: { label: 'ИНН', max: 12 },
  ogrn: { label: 'ОГРН', max: 15 },
  address: { label: 'Адрес (юридический)', max: 300 },
  email: { label: 'E-mail для запросов и отзыва согласия', max: 120 },
  phone: { label: 'Телефон', max: 40 },
  responsible: { label: 'Ответственный за обработку персональных данных', max: 200, example: 'Иванов Иван Иванович, главный инженер' },
  storage: { label: 'Где хранятся данные', max: 300, example: 'на сервере, расположенном на территории Российской Федерации' },
  retention: { label: 'Срок хранения', max: 300, example: 'в течение срока действия договора и 3 лет после его окончания' },
};
// The wording of the texts below: a new one makes everyone confirm again, like a change of requisites.
const TEXT_VERSION = 2; // 2 — 4.29: the assistant (a neural network on the operator's own equipment)
const legalVersion = legal => `${TEXT_VERSION}.${Number(legal?.rev) || 0}`;
// The consent is asked only when the operator is named: an empty «Оператор» would make the documents meaningless.
const legalReady = legal => !!(legal && String(legal.operator || '').trim() && String(legal.inn || '').trim() && String(legal.email || '').trim());
function cleanLegal(input, prev = {}) {
  const out = {};
  for (const [k, f] of Object.entries(LEGAL_FIELDS)) out[k] = String(input?.[k] ?? prev[k] ?? '').trim().slice(0, f.max);
  const changed = Object.keys(LEGAL_FIELDS).some(k => out[k] !== String(prev[k] ?? ''));
  return { ...out, rev: (Number(prev.rev) || 0) + (changed ? 1 : 0), updatedAt: changed ? new Date().toISOString() : (prev.updatedAt || new Date().toISOString()) };
}

const escH = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const date = iso => (iso ? String(iso).slice(0, 10).split('-').reverse().join('.') : '');
function who(L) {
  const req = [L.inn && `ИНН ${escH(L.inn)}`, L.ogrn && `ОГРН ${escH(L.ogrn)}`, L.address && `адрес: ${escH(L.address)}`].filter(Boolean).join(', ');
  return `<b>${escH(L.operator)}</b>${req ? ` (${req})` : ''}`;
}
const contact = L => [L.email && `по электронной почте <b>${escH(L.email)}</b>`, L.address && `письмом по адресу ${escH(L.address)}`].filter(Boolean).join(' или ');
const DATA = 'фамилия, имя, отчество; должность и название организации; номер телефона и адрес электронной почты; логин для входа; '
  + 'содержание сообщений, ответов, решений о согласовании и файлов, отправленных через кабинет; IP-адрес, дата и время входов';
const ACTIONS = 'сбор, запись, систематизация, накопление, хранение, уточнение (обновление, изменение), извлечение, использование, '
  + 'передача (предоставление, доступ) работникам оператора, участвующим в работе над проектом, блокирование, удаление, уничтожение';
const PURPOSE = 'исполнение договора на проектные работы; предоставление доступа к кабинету заказчика; связь по вопросам проекта; '
  + 'учёт запросов, ответов и согласований по проекту';

function policyHtml(L, site = '') {
  const retention = escH(L.retention || LEGAL_FIELDS.retention.example), storage = escH(L.storage || LEGAL_FIELDS.storage.example);
  return `<h1>Политика обработки персональных данных</h1>
<p class="mu">Редакция от ${date(L.updatedAt)}</p>
<h2>1. Общие положения</h2>
<p>Настоящая политика определяет порядок обработки персональных данных в кабинете заказчика${site ? ` (${escH(site)})` : ''} в соответствии с Федеральным законом от 27.07.2006 № 152-ФЗ «О персональных данных». Оператор — ${who(L)}.</p>
<h2>2. Какие данные обрабатываются</h2>
<p>Данные представителей заказчика, которым открыт вход в кабинет: ${DATA}.</p>
<h2>3. Цели обработки</h2>
<p>${PURPOSE}. Данные не используются для рекламы и рассылок.</p>
<h2>4. Правовые основания</h2>
<p>Договор с заказчиком (п. 5 ч. 1 ст. 6 152-ФЗ) и согласие субъекта персональных данных (п. 1 ч. 1 ст. 6 152-ФЗ).</p>
<h2>5. Действия с данными</h2>
<p>${ACTIONS}. Обработка — с использованием средств автоматизации, в том числе программы-помощника (нейросети), которая работает на оборудовании оператора и отвечает на вопросы в кабинете; в сторонние сервисы сведения не передаются.</p>
<h2>6. Передача третьим лицам и хранение</h2>
<p>Данные не передаются третьим лицам, кроме случаев, предусмотренных законом. Данные хранятся ${storage}.</p>
<h2>7. Срок обработки</h2>
<p>${retention} либо до отзыва согласия, если иное основание для обработки не предусмотрено законом. По окончании срока данные уничтожаются.</p>
<h2>8. Права субъекта персональных данных</h2>
<p>Вы вправе получить сведения об обработке ваших данных, потребовать их уточнения, блокирования или уничтожения, отозвать согласие, обжаловать действия оператора в Роскомнадзоре или в суде. Запрос направляется ${contact(L)}. Оператор отвечает в течение 10 рабочих дней с даты получения запроса (срок может быть продлён не более чем на 5 рабочих дней с уведомлением о причинах). При отзыве согласия обработка прекращается, а данные уничтожаются в течение 30 дней, если иное не предусмотрено законом или договором.</p>
<h2>9. Защита данных</h2>
<p>Вход в кабинет — по личному логину и паролю; пароли хранятся только в виде необратимой свёртки (хеша); число попыток входа ограничено; соединение шифруется (https); доступ к данным есть только у работников, участвующих в работе над проектом.</p>
<h2>10. Файлы cookie</h2>
<p>Кабинет использует одну служебную cookie — для входа по логину и паролю. Cookie для аналитики и рекламы не используются.</p>
${L.responsible ? `<h2>11. Ответственный</h2><p>Ответственный за организацию обработки персональных данных: ${escH(L.responsible)}${L.phone ? `, тел. ${escH(L.phone)}` : ''}${L.email ? `, ${escH(L.email)}` : ''}.</p>` : ''}
<h2>${L.responsible ? 12 : 11}. Изменения политики</h2>
<p>Действующая редакция всегда доступна на этой странице. При изменении политики кабинет попросит подтвердить согласие ещё раз.</p>`;
}

function consentHtml(L, name = '') {
  const retention = escH(L.retention || LEGAL_FIELDS.retention.example);
  return `<h1>Согласие на обработку персональных данных</h1>
<p class="mu">Редакция от ${date(L.updatedAt)}</p>
<p>Я${name ? `, <b>${escH(name)}</b>,` : ''} действуя свободно, своей волей и в своём интересе, даю согласие ${who(L)} (далее — оператор) на обработку моих персональных данных на следующих условиях.</p>
<p><b>Персональные данные:</b> ${DATA}.</p>
<p><b>Цели:</b> ${PURPOSE}.</p>
<p><b>Действия:</b> ${ACTIONS}; с использованием средств автоматизации, в том числе программы-помощника (нейросети) на оборудовании оператора, без передачи сведений в сторонние сервисы.</p>
<p><b>Срок действия:</b> ${retention} либо до отзыва согласия.</p>
<p><b>Отзыв:</b> согласие можно отозвать в любой момент, направив заявление ${contact(L)}. Отзыв не влияет на обработку, проведённую до него, и на обработку по другим основаниям, предусмотренным законом (в том числе для исполнения договора).</p>
<p>Порядок обработки описан в <a href="/policy">Политике обработки персональных данных</a>.</p>`;
}

module.exports = { LEGAL_FIELDS, TEXT_VERSION, legalVersion, legalReady, cleanLegal, policyHtml, consentHtml };
