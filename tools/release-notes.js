#!/usr/bin/env node
'use strict';
// 4.42: the «ЧТО НОВОГО В <version>» section of README-win.txt — the text of a GitHub release and of the GIP's
// «Доступна новая версия» in the Пульт.  node tools/release-notes.js 4.42.0
const fs = require('node:fs');
const path = require('node:path');

function notesFor(text, version) {
  const short = String(version).replace(/\.0$/, '');
  const lines = String(text).split(/\r?\n/);
  const start = lines.findIndex(l => new RegExp(`^ЧТО НОВОГО В (${version.replace(/\./g, '\\.')}|${short.replace(/\./g, '\\.')})\\b`).test(l));
  if (start < 0) return `Пульт ${version}.`;
  let end = lines.findIndex((l, i) => i > start && /^ЧТО НОВОГО В /.test(l));
  if (end < 0) end = lines.length;
  return lines.slice(start, end).join('\n').trim();
}

if (require.main === module) {
  const v = process.argv[2] || require('../package.json').version;
  process.stdout.write(notesFor(fs.readFileSync(path.join(__dirname, '..', 'README-win.txt'), 'utf8'), v) + '\n');
}
module.exports = { notesFor };
