'use strict';
// 4.44: an attached file is opened with the «from the internet» mark; programs and scripts are never started.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const createFiles = require('../src/core/files.js');

function files() {
  const calls = { written: [], opened: [] };
  const io = {
    writeFile: async (p, d) => { calls.written.push([p, String(d)]); },
    openPath: async p => { calls.opened.push(p); return ''; },
    dirname: p => path.dirname(p), join: (...p) => path.join(...p),
  };
  const f = createFiles({ store: { data: {} }, journal: {}, settings: { get: () => null, set() {} }, A: {}, L: {}, Composition: {}, R: {}, io, Buffer, currentUser: () => null, userView: () => ({}) });
  return { f, calls };
}

test('a document opens in its program, with the mark of the internet on the copy', async () => {
  const { f, calls } = files();
  const r = await f.openAttached('/a/open/f1-КЖ-3.pdf', 'КЖ-3.pdf');
  assert.deepStrictEqual(r, { ok: true });
  assert.deepStrictEqual(calls.written, [['/a/open/f1-КЖ-3.pdf:Zone.Identifier', '[ZoneTransfer]\r\nZoneId=3\r\n']]);
  assert.deepStrictEqual(calls.opened, ['/a/open/f1-КЖ-3.pdf']);
});

test('a program or a script is not started: the folder opens instead', async () => {
  for (const name of ['Смета.pdf.exe', 'акт.JS', 'Счёт.lnk', 'install.bat', 'x.hta', 'обновление.msi', 'диск.iso', 'setup.exe .', 'run.ps1']) {
    const { f, calls } = files();
    const r = await f.openAttached('/a/open/f2-' + name, name);
    assert.equal(r.ok, false, name);
    assert.equal(r.risky, true, name);
    assert.match(r.message, /не запускает/, name);
    assert.deepStrictEqual(calls.opened, ['/a/open'], name);
  }
  for (const name of ['План.dwg', 'Смета.xlsx', 'Смета.xlsm', 'ТЗ.docx', 'фото.jpg', 'архив.zip', 'exe-файл.txt']) assert.equal(files().f.isRisky(name), false, name);
});

test('no NTFS streams (another disk): the file still opens, the miss is told in the log', async () => {
  const { f, calls } = files();
  const warn = console.warn; const told = [];
  console.warn = (...a) => told.push(a.join(' '));
  try {
    const io2 = { writeFile: async () => { throw new Error('no streams'); } };
    const g = createFiles({ store: { data: {} }, journal: {}, settings: { get: () => null, set() {} }, A: {}, L: {}, Composition: {}, R: {}, io: { ...io2, openPath: async p => { calls.opened.push(p); return ''; }, dirname: path.dirname, join: path.join }, Buffer, currentUser: () => null, userView: () => ({}) });
    assert.deepStrictEqual(await g.openAttached('/a/open/f3-a.pdf', 'a.pdf'), { ok: true });
  } finally { console.warn = warn; }
  assert.deepStrictEqual(calls.opened, ['/a/open/f3-a.pdf']);
  assert.match(told.join('\n'), /метка/);
});
