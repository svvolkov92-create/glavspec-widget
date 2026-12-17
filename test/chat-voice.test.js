'use strict';
// 4.89: a voice message is a chat file with its length and wave; chats.js keeps them clean (and drops the rest).
const test = require('node:test');
const assert = require('node:assert/strict');
const createChats = require('../src/core/chats.js');

function setup() {
  const data = { users: { u1: { name: 'Волков С.В.', role: 'gip' }, u2: { name: 'Орлов Д.', role: 'chief' } }, projects: {}, chats: { c1: { kind: 'group', members: ['u1', 'u2'], messages: [], seen: {} } } };
  const store = { data, snapshot: () => data, apply(op) { if (op.type === 'set') data[op.col][op.id] = op.data; } };
  const A = { canSeeChat: (me, chat) => (chat.members || []).includes(me.id), canChat: () => true };
  return { data, chats: createChats({ store, A, currentUser: () => ({ id: 'u1', ...data.users.u1 }) }) };
}

test('the length and the wave of a voice message are kept, cleaned', () => {
  const { data, chats } = setup();
  const r = chats.send('c1', '', undefined, [{ id: 'fabc12345', name: 'Голосовое 17.12 10-59.webm', size: 24000, type: '', dur: 12.345, wave: [0, 7.6, 15, 99, -3, 'x', ...Array(60).fill(4)], evil: '<script>' }]);
  assert.equal(r.ok, true);
  const f = data.chats.c1.messages.at(-1).files[0];
  assert.equal(f.dur, 12.3);
  assert.equal(f.wave.length, 48, 'up to 48 bars');
  assert.deepEqual(f.wave.slice(0, 6), [0, 8, 15, 15, 0, 0], 'bars are 0…15');
  assert.equal(f.evil, undefined, 'nothing else is kept');
});

test('a file without a sane length is an ordinary file', () => {
  const { data, chats } = setup();
  for (const dur of [0, -1, 400, 'abc', null]) chats.send('c1', 'x', undefined, [{ id: 'fabc12345', name: 'a.webm', size: 10, dur, wave: [1, 2] }]);
  for (const m of data.chats.c1.messages) assert.ok(!('dur' in m.files[0]) && !('wave' in m.files[0]), JSON.stringify(m.files[0]));
});

test('a voice message needs no text', () => {
  const { data, chats } = setup();
  assert.equal(chats.send('c1', '   ', undefined, [{ id: 'fabc12345', name: 'v.webm', size: 10, dur: 2 }]).ok, true);
  assert.equal(data.chats.c1.messages.at(-1).text, '');
});
