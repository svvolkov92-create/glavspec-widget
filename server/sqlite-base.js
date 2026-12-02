'use strict';
// 4.34: the base in SQLite (data.sqlite) instead of data.json + journal.jsonl. Used by the Сервер Пульта and by the
// test host of the window (test/smoke-host.js), so both work with the same file layout as the Rust core
// (src-tauri/src/base.rs) — the schema below must stay the same in both.
//
//   docs(col, id, doc)        one row per record; doc — the record as JSON text (the field order is kept)
//   journal(n, ts, entry)     the action journal, oldest first; entry — the journal line as JSON text
//   meta(key, value)          'schema', 'migrated' (when and from what the base was made)
//
// A change writes only the records that changed, in one transaction (WAL), instead of rewriting the whole file.
// The first start next to an old data.json / journal.jsonl moves them in and keeps the old files renamed
// (data.before-sqlite.json, journal.before-sqlite.jsonl).
const fs = require('node:fs');
const path = require('node:path');

let sqlite;
try { sqlite = require('node:sqlite'); } catch { sqlite = null; }

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  CREATE TABLE IF NOT EXISTS docs (col TEXT NOT NULL, id TEXT NOT NULL, doc TEXT NOT NULL, PRIMARY KEY (col, id));
  CREATE TABLE IF NOT EXISTS journal (n INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, entry TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS journal_ts ON journal (ts);
  CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;
const SCHEMA_VERSION = '1';

const isPlainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Opens (or makes) <dir>/data.sqlite. collections — the names of the collections (StoreCore.COLLECTIONS).
 * Returns the base; `warning` is set when an old data.json was broken and put aside.
 */
function openBase(dir, { collections }) {
  if (!sqlite) throw new Error('Для базы нужен Node.js 22.13 или новее (встроенный модуль node:sqlite).');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'data.sqlite');
  const db = new sqlite.DatabaseSync(file);
  db.exec(SCHEMA);
  const q = {
    meta: db.prepare('SELECT value FROM meta WHERE key = ?'),
    setMeta: db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value'),
    all: db.prepare('SELECT col, id, doc FROM docs'),
    put: db.prepare('INSERT INTO docs (col, id, doc) VALUES (?, ?, ?) ON CONFLICT (col, id) DO UPDATE SET doc = excluded.doc'),
    del: db.prepare('DELETE FROM docs WHERE col = ? AND id = ?'),
    count: db.prepare('SELECT count(*) AS n FROM docs'),
    jAdd: db.prepare('INSERT INTO journal (ts, entry) VALUES (?, ?)'),
    jAll: db.prepare('SELECT entry FROM journal ORDER BY n DESC LIMIT ?'),
    jSince: db.prepare('SELECT entry FROM journal WHERE ts >= ? ORDER BY n DESC LIMIT ?'),
    jAsc: db.prepare('SELECT entry FROM journal ORDER BY n'),
  };
  const meta = key => q.meta.get(key)?.value ?? null;

  function tx(fn) {
    db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { try { db.exec('ROLLBACK'); } catch { /* already rolled back */ } throw e; }
  }

  function putAll(data) {
    for (const col of collections) {
      const docs = isPlainObject(data?.[col]) ? data[col] : {};
      for (const [id, doc] of Object.entries(docs)) if (isPlainObject(doc)) q.put.run(col, id, JSON.stringify(doc));
    }
  }
  function journalLines(text) {
    let n = 0;
    for (const line of String(text || '').split('\n')) {
      if (!line.trim()) continue;
      let e; try { e = JSON.parse(line); } catch { continue; } // a torn last line after a crash
      q.jAdd.run(String(e?.ts || ''), line); n++;
    }
    return n;
  }

  // The move from the old files, once.
  let warning = null;
  if (!meta('migrated')) {
    const dataFile = path.join(dir, 'data.json'), journalFile = path.join(dir, 'journal.jsonl');
    let raw = null;
    if (fs.existsSync(dataFile)) {
      try { raw = JSON.parse(fs.readFileSync(dataFile, 'utf8')); if (!isPlainObject(raw)) throw new Error('root'); }
      catch {
        const aside = path.join(dir, `data.corrupt-${Date.now()}.json`);
        fs.renameSync(dataFile, aside); raw = null;
        warning = `Файл данных был повреждён и отложен как ${path.basename(aside)}. Последние копии лежат в папке backups.`;
      }
    }
    const from = [];
    tx(() => {
      if (raw) { putAll(raw); from.push('data.json'); }
      if (fs.existsSync(journalFile)) { journalLines(fs.readFileSync(journalFile, 'utf8')); from.push('journal.jsonl'); }
      q.setMeta.run('schema', SCHEMA_VERSION);
      q.setMeta.run('migrated', JSON.stringify({ at: new Date().toISOString(), from }));
    });
    // Only after the commit: the old files stay as they were if anything above failed.
    if (raw) fs.renameSync(dataFile, path.join(dir, 'data.before-sqlite.json'));
    if (fs.existsSync(journalFile)) fs.renameSync(journalFile, path.join(dir, 'journal.before-sqlite.jsonl'));
  }

  return {
    file, warning,
    // The whole data set as { col: { id: doc } } — null for an empty base (a first start).
    load() {
      if (!q.count.get().n) return null;
      const data = { version: 1 };
      for (const col of collections) data[col] = {};
      for (const r of q.all.all()) { if (data[r.col]) { try { data[r.col][r.id] = JSON.parse(r.doc); } catch { /* skip a broken row */ } } }
      return data;
    },
    // { puts: [[col, id, docJson]], dels: [[col, id]] } — one transaction.
    write({ puts = [], dels = [] } = {}) {
      if (!puts.length && !dels.length) return;
      tx(() => {
        for (const [col, id, doc] of puts) { if (!collections.includes(col)) throw new Error(`Неизвестная коллекция: ${col}`); q.put.run(col, String(id), typeof doc === 'string' ? doc : JSON.stringify(doc)); }
        for (const [col, id] of dels) q.del.run(col, String(id));
      });
    },
    // The whole data set at once (a restore from a copy, a move of a base to the server).
    replace(data) { tx(() => { db.exec('DELETE FROM docs'); putAll(data); }); },
    // The base as the text of the old data.json — for the copies and «Скачать копию».
    exportJson() {
      const by = {}; for (const col of collections) by[col] = [];
      for (const r of q.all.all()) by[r.col]?.push(`${JSON.stringify(r.id)}:${r.doc}`);
      return `{"version":1,${collections.map(col => `${JSON.stringify(col)}:{${by[col].join(',')}}`).join(',')}}`;
    },
    journalAppend(lines) {
      if (!lines?.length) return;
      tx(() => { for (const l of lines) q.jAdd.run(String(l?.ts || ''), typeof l === 'string' ? l : JSON.stringify(l)); });
    },
    // Newest first, down to `since` (ISO time).
    journalRead({ since = '', limit = 3000 } = {}) {
      const rows = since ? q.jSince.all(String(since), limit) : q.jAll.all(limit);
      const out = [];
      for (const r of rows) { try { out.push(JSON.parse(r.entry)); } catch { /* skip */ } }
      return out;
    },
    // The journal as the text of the old journal.jsonl (oldest first) and back (a base moved from a Пульт).
    journalText() { const rows = q.jAsc.all(); return rows.length ? rows.map(r => r.entry).join('\n') + '\n' : ''; },
    journalReplace(text) { tx(() => { db.exec('DELETE FROM journal'); journalLines(text); }); },
    // Changes by another connection to the same file (PRAGMA data_version): the window's «Данные изменились».
    dataVersion() { return db.prepare('PRAGMA data_version').get().data_version; },
    checkpoint() { try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* busy — next time */ } },
    close() { try { db.close(); } catch { /* closed */ } },
  };
}

module.exports = { openBase, available: !!sqlite };
