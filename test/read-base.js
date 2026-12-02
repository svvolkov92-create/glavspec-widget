'use strict';
// 4.34: what the smokes used to read from data.json / journal.jsonl — now from data.sqlite (a second connection,
// as a report would read it). readBase(dir) → the data set; readBase.journal(dir) → the journal, oldest first.
const { openBase } = require('../server/sqlite-base.js');
const SC = require('../src/core/store-core.js');

function readBase(dir) {
  const b = openBase(dir, { collections: SC.COLLECTIONS });
  try { return b.load() || { version: 1, ...SC.emptyData() }; } finally { b.close(); }
}
readBase.journal = dir => {
  const b = openBase(dir, { collections: SC.COLLECTIONS });
  try { return b.journalRead({ limit: 1e9 }).reverse(); } finally { b.close(); }
};
module.exports = readBase;
