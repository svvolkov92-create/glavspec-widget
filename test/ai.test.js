'use strict';
// 4.29: the assistant's «memory» (RAG): the pieces of a customer's page, the search by words, the request, the answer.
const test = require('node:test');
const assert = require('node:assert/strict');
const RAG = require('../src/core/ai-rag.js');

const model = {
  project: { name: 'ЖК «Северный»', code: '25-047', client: 'ООО Застройщик', status: 'p',
    phases: [{ key: 'p', start: '2026-10-01', finish: '2027-03-01', done: '' }, { key: 'expertise', start: '2027-03-15', finish: '2027-05-15', done: '' }],
    requests: [{ id: 'r1', title: 'Технические условия на водоснабжение', due: '2026-12-10', why: 'для раздела ВК' }],
    docs: [{ id: 'd1', title: 'ГПЗУ', until: '2028-01-20' }], meetings: [{ id: 'm1', date: '2026-12-05', title: 'Совещание по фасадам', place: 'офис' }] },
  sections: [{ group: 'pd', k: 'ar', code: 'АР', title: 'Архитектурные решения', ready: 60, finish: '2027-01-20' }],
  contact: { name: 'Волков С.В.', phone: '+7 900 000-00-00' },
  chat: [{ ts: '2026-11-20T10:00:00Z', text: 'Фасад согласуем на совещании 5 декабря', user: 'Волков С.В.' }],
};

test('4.29: the pieces of the page and the search by Russian word stems', () => {
  const chunks = RAG.chunksFromModel(model, '2026-12-01');
  const titles = chunks.map(c => c.title);
  assert.ok(titles.includes('Объект') && titles.includes('Этапы и сроки') && titles.includes('Сроки действия документов'), titles.join(' | '));
  assert.deepEqual(RAG.terms('Сроки экспертизы'), RAG.terms('срок экспертиза'), 'endings are cut');
  const ex = RAG.search(chunks, 'Когда сроки экспертизы?');
  assert.equal(ex[0].title, 'Объект', 'the object is always first');
  assert.equal(ex[1].title, 'Этапы и сроки');
  assert.match(ex[1].text, /Экспертиза: 15\.03\.2027/);
  assert.ok(RAG.search(chunks, 'водоснабжение ТУ').some(c => /водоснабжение/.test(c.text)));
  assert.ok(RAG.search(chunks, 'до какого числа действует ГПЗУ').some(c => /20\.01\.2028/.test(c.text)));
  assert.ok(RAG.search(chunks, 'что с фасадами').some(c => /Тандем \(Волков/.test(c.text)), 'the team\'s earlier answers in the chat are found');
});

test('4.29: the request to the model and its answer', () => {
  const pieces = RAG.search(RAG.chunksFromModel(model, '2026-12-01'), 'экспертиза');
  const msgs = RAG.customerPrompt({ company: 'ПМ «Тандем»', pieces, question: 'Когда экспертиза?', today: '2026-12-01' });
  assert.equal(msgs[0].role, 'system');
  assert.match(msgs[0].content, /ПМ «Тандем»/);
  assert.match(msgs[0].content, /НЕТ ОТВЕТА/);
  assert.match(msgs[1].content, /Когда экспертиза\? \/no_think$/);
  assert.equal(RAG.cleanAnswer('<think>думаю…</think>\nВ марте 2027.'), 'В марте 2027.');
  assert.equal(RAG.cleanAnswer('НЕТ ОТВЕТА'), '');
  assert.equal(RAG.cleanAnswer('Извините, НЕТ ОТВЕТА.'), '');
  assert.equal(RAG.cleanAnswer('<think>не закончил мысль'), '', 'a cut-off reasoning is no answer');
});
