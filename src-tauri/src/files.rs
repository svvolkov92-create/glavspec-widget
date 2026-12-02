// The Rust core of «Пульт»: the files. 4.34: the base is data.sqlite (SQLite, WAL) instead of data.json +
// journal.jsonl — a change writes only the records that changed. The same layout as the server's
// server/sqlite-base.js: docs(col, id, doc JSON), journal(n, ts, entry JSON), meta(key, value). The first start next
// to an old data.json moves it in and keeps it as data.before-sqlite.json. A JSON copy of the base is still made
// before the first change of the day (backups/data-<day>.json — what «Восстановить из копии» reads), and another
// program writing the base is still noticed (PRAGMA data_version → «conflict»). settings.json stays a file.
// What is written is decided by the shared JavaScript rules (src/core); this layer only keeps the files safe.
use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, ser::PrettyFormatter, Map, Serializer, Value};
use std::{
    fs,
    io::{ErrorKind, Write},
    path::{Path, PathBuf},
    sync::Mutex,
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

const BACKUPS_TO_KEEP: usize = 30;
const CONFLICT: &str = "conflict";
const SCHEMA: &str = "
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  CREATE TABLE IF NOT EXISTS docs (col TEXT NOT NULL, id TEXT NOT NULL, doc TEXT NOT NULL, PRIMARY KEY (col, id));
  CREATE TABLE IF NOT EXISTS journal (n INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL, entry TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS journal_ts ON journal (ts);
  CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
";

pub struct Files {
    pub dir: PathBuf,
    db: Mutex<Connection>,
    // PRAGMA data_version after our last read or write: if it differs, another program wrote the base.
    seen: Mutex<i64>,
    warning: Mutex<Option<String>>,
}

// What the window sends after a change: the changed records as JSON text, and the deleted ones.
#[derive(Deserialize, Default)]
pub struct Changes {
    #[serde(default)]
    puts: Vec<(String, String, String)>,
    #[serde(default)]
    dels: Vec<(String, String)>,
}

fn err(path: &Path, e: impl std::fmt::Display) -> String {
    format!("{}: {e}", path.display())
}

fn db_err(e: rusqlite::Error) -> String {
    format!("База данных: {e}")
}

// A collection name: lower-case letters only (the window decides which ones exist).
fn valid_col(col: &str) -> bool {
    !col.is_empty() && col.len() <= 32 && col.chars().all(|c| c.is_ascii_lowercase())
}

// Same layout as JSON.stringify(value, null, 1) in the Electron version.
fn to_json_text(value: &Value) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    let mut ser = Serializer::with_formatter(&mut out, PrettyFormatter::with_indent(b" "));
    serde::Serialize::serialize(value, &mut ser).map_err(|e| e.to_string())?;
    Ok(out)
}

// Antivirus or the indexer can briefly lock the target file on Windows; retry a few times.
fn rename_with_retry(from: &Path, to: &Path) -> std::io::Result<()> {
    let mut attempt: u64 = 0;
    loop {
        match fs::rename(from, to) {
            Ok(()) => return Ok(()),
            // 32: the file is in use by another process (sharing violation)
            Err(e) if attempt < 4 && (e.kind() == ErrorKind::PermissionDenied || e.raw_os_error() == Some(32)) => {
                attempt += 1;
                thread::sleep(Duration::from_millis(50 * attempt));
            }
            Err(e) => return Err(e),
        }
    }
}

fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let tmp = path.with_extension("tmp");
    {
        let mut f = fs::File::create(&tmp).map_err(|e| err(&tmp, e))?;
        f.write_all(bytes).map_err(|e| err(&tmp, e))?;
        f.sync_all().map_err(|e| err(&tmp, e))?;
    }
    rename_with_retry(&tmp, path).map_err(|e| err(path, e))
}

fn read_text(path: &Path) -> Result<Option<String>, String> {
    match fs::read_to_string(path) {
        Ok(t) => Ok(Some(t)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(err(path, e)),
    }
}

fn now_ms() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)
}

fn data_version(db: &Connection) -> Result<i64, String> {
    db.query_row("PRAGMA data_version", [], |r| r.get(0)).map_err(db_err)
}

fn put_all(tx: &Connection, data: &Value) -> Result<(), String> {
    let Some(obj) = data.as_object() else { return Ok(()) };
    let mut put = tx.prepare_cached("INSERT INTO docs (col, id, doc) VALUES (?1, ?2, ?3) ON CONFLICT (col, id) DO UPDATE SET doc = excluded.doc").map_err(db_err)?;
    for (col, docs) in obj {
        let Some(docs) = docs.as_object() else { continue };
        if !valid_col(col) {
            continue;
        }
        for (id, doc) in docs {
            if doc.is_object() {
                put.execute(params![col, id, serde_json::to_string(doc).map_err(|e| e.to_string())?]).map_err(db_err)?;
            }
        }
    }
    Ok(())
}

fn add_journal_lines(tx: &Connection, text: &str) -> Result<(), String> {
    let mut add = tx.prepare_cached("INSERT INTO journal (ts, entry) VALUES (?1, ?2)").map_err(db_err)?;
    for line in text.lines() {
        if line.trim().is_empty() {
            continue;
        }
        let Ok(entry) = serde_json::from_str::<Value>(line) else { continue }; // a torn last line after a crash
        let ts = entry.get("ts").and_then(Value::as_str).unwrap_or("");
        add.execute(params![ts, line]).map_err(db_err)?;
    }
    Ok(())
}

impl Files {
    // 4.0 works in the same folder as 3.x (Electron): %APPDATA%\GlavspecWidget — data, settings, journal,
    // backups, attachments and the built-in cabinet server's data stay where they were.
    pub fn open() -> Result<Files, String> {
        let base = std::env::var_os("APPDATA")
            .or_else(|| std::env::var_os("XDG_CONFIG_HOME"))
            .map(PathBuf::from)
            .ok_or_else(|| "Не найдена папка APPDATA.".to_string())?;
        Files::open_in(base.join("GlavspecWidget"))
    }

    fn open_in(dir: PathBuf) -> Result<Files, String> {
        fs::create_dir_all(dir.join("backups")).map_err(|e| err(&dir, e))?;
        let file = dir.join("data.sqlite");
        let db = Connection::open(&file).map_err(|e| err(&file, e))?;
        db.busy_timeout(Duration::from_secs(5)).map_err(db_err)?;
        db.execute_batch(SCHEMA).map_err(db_err)?;
        let files = Files { dir, db: Mutex::new(db), seen: Mutex::new(0), warning: Mutex::new(None) };
        files.migrate()?;
        Ok(files)
    }

    // Once: an old data.json and journal.jsonl move into the base; the old files are kept renamed.
    fn migrate(&self) -> Result<(), String> {
        let mut db = self.db.lock().unwrap();
        let done: Option<String> = db.query_row("SELECT value FROM meta WHERE key = 'migrated'", [], |r| r.get(0)).optional().map_err(db_err)?;
        if done.is_some() {
            return Ok(());
        }
        let data_file = self.dir.join("data.json");
        let journal_file = self.dir.join("journal.jsonl");
        let mut data = Value::Null;
        if let Some(t) = read_text(&data_file)? {
            match serde_json::from_str::<Value>(&t) {
                Ok(v) if v.is_object() => data = v,
                _ => {
                    let aside = self.dir.join(format!("data.corrupt-{}.json", now_ms()));
                    fs::rename(&data_file, &aside).map_err(|e| err(&data_file, e))?;
                    *self.warning.lock().unwrap() = Some(format!(
                        "Файл данных был повреждён и отложен как {}. Последние копии лежат в папке backups.",
                        aside.file_name().unwrap_or_default().to_string_lossy()
                    ));
                }
            }
        }
        let journal = read_text(&journal_file)?;
        let mut from = Vec::new();
        let tx = db.transaction().map_err(db_err)?;
        if data.is_object() {
            put_all(&tx, &data)?;
            from.push("data.json");
        }
        if let Some(text) = &journal {
            add_journal_lines(&tx, text)?;
            from.push("journal.jsonl");
        }
        tx.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema', '1')", []).map_err(db_err)?;
        let at = json!({ "at": now_ms().to_string(), "from": from }).to_string();
        tx.execute("INSERT OR REPLACE INTO meta (key, value) VALUES ('migrated', ?1)", params![at]).map_err(db_err)?;
        tx.commit().map_err(db_err)?;
        // Only after the commit: the old files stay as they were if anything above failed.
        if data.is_object() {
            rename_with_retry(&data_file, &self.dir.join("data.before-sqlite.json")).map_err(|e| err(&data_file, e))?;
        }
        if journal.is_some() {
            rename_with_retry(&journal_file, &self.dir.join("journal.before-sqlite.jsonl")).map_err(|e| err(&journal_file, e))?;
        }
        Ok(())
    }

    // { data: object | null, warning: string | null } — null data for an empty base (a first start).
    pub fn load(&self) -> Result<Value, String> {
        let db = self.db.lock().unwrap();
        let mut stmt = db.prepare_cached("SELECT col, id, doc FROM docs").map_err(db_err)?;
        let mut rows = stmt.query([]).map_err(db_err)?;
        let mut data = Map::new();
        let mut any = false;
        while let Some(r) = rows.next().map_err(db_err)? {
            let col: String = r.get(0).map_err(db_err)?;
            let id: String = r.get(1).map_err(db_err)?;
            let doc: String = r.get(2).map_err(db_err)?;
            let Ok(doc) = serde_json::from_str::<Value>(&doc) else { continue };
            any = true;
            if let Value::Object(m) = data.entry(col).or_insert_with(|| Value::Object(Map::new())) {
                m.insert(id, doc);
            }
        }
        drop(rows);
        drop(stmt);
        *self.seen.lock().unwrap() = data_version(&db)?;
        let warning = self.warning.lock().unwrap().take().map(Value::String).unwrap_or(Value::Null);
        if !any {
            return Ok(json!({ "data": null, "warning": warning }));
        }
        data.insert("version".into(), json!(1));
        Ok(json!({ "data": Value::Object(data), "warning": warning }))
    }

    // Another program wrote the base since our last read or write.
    fn check_conflict(&self, db: &Connection) -> Result<(), String> {
        if data_version(db)? != *self.seen.lock().unwrap() {
            return Err(CONFLICT.into());
        }
        Ok(())
    }

    // The changed records only, in one transaction. `day` is the local date (YYYY-MM-DD) from the window:
    // the JSON copy before the first change of that day.
    pub fn write(&self, changes: &Changes, day: &str) -> Result<(), String> {
        let mut db = self.db.lock().unwrap();
        self.check_conflict(&db)?;
        self.backup_once_per_day(&db, day)?;
        let tx = db.transaction().map_err(db_err)?;
        {
            let mut put = tx.prepare_cached("INSERT INTO docs (col, id, doc) VALUES (?1, ?2, ?3) ON CONFLICT (col, id) DO UPDATE SET doc = excluded.doc").map_err(db_err)?;
            for (col, id, doc) in &changes.puts {
                if !valid_col(col) {
                    return Err(format!("Неизвестная коллекция: {col}"));
                }
                if serde_json::from_str::<Value>(doc).map(|v| !v.is_object()).unwrap_or(true) {
                    return Err("Некорректные данные.".into());
                }
                put.execute(params![col, id, doc]).map_err(db_err)?;
            }
            let mut del = tx.prepare_cached("DELETE FROM docs WHERE col = ?1 AND id = ?2").map_err(db_err)?;
            for (col, id) in &changes.dels {
                del.execute(params![col, id]).map_err(db_err)?;
            }
        }
        tx.commit().map_err(db_err)?;
        *self.seen.lock().unwrap() = data_version(&db)?;
        Ok(())
    }

    // The whole data set at once (a restore from a copy).
    pub fn replace(&self, data: &Value, day: &str) -> Result<(), String> {
        if !data.is_object() {
            return Err("Некорректные данные.".into());
        }
        let mut db = self.db.lock().unwrap();
        self.check_conflict(&db)?;
        self.backup_once_per_day(&db, day)?;
        let tx = db.transaction().map_err(db_err)?;
        tx.execute("DELETE FROM docs", []).map_err(db_err)?;
        put_all(&tx, data)?;
        tx.commit().map_err(db_err)?;
        *self.seen.lock().unwrap() = data_version(&db)?;
        Ok(())
    }

    // The base as the text of the old data.json (records as they are stored, no re-formatting).
    fn export_json(db: &Connection) -> Result<String, String> {
        let mut stmt = db.prepare_cached("SELECT col, id, doc FROM docs ORDER BY col").map_err(db_err)?;
        let mut rows = stmt.query([]).map_err(db_err)?;
        let mut out = String::from("{\"version\":1");
        let mut cur: Option<String> = None;
        let mut first = true;
        while let Some(r) = rows.next().map_err(db_err)? {
            let col: String = r.get(0).map_err(db_err)?;
            let id: String = r.get(1).map_err(db_err)?;
            let doc: String = r.get(2).map_err(db_err)?;
            if cur.as_deref() != Some(col.as_str()) {
                if cur.is_some() {
                    out.push('}');
                }
                out.push(',');
                out.push_str(&serde_json::to_string(&col).map_err(|e| e.to_string())?);
                out.push_str(":{");
                cur = Some(col);
                first = true;
            }
            if !first {
                out.push(',');
            }
            first = false;
            out.push_str(&serde_json::to_string(&id).map_err(|e| e.to_string())?);
            out.push(':');
            out.push_str(&doc);
        }
        if cur.is_some() {
            out.push('}');
        }
        out.push('}');
        Ok(out)
    }

    fn backup_once_per_day(&self, db: &Connection, day: &str) -> Result<(), String> {
        let valid_day = day.len() == 10 && day.chars().enumerate().all(|(i, c)| if i == 4 || i == 7 { c == '-' } else { c.is_ascii_digit() });
        if !valid_day {
            return Ok(());
        }
        let dir = self.dir.join("backups");
        let target = dir.join(format!("data-{day}.json"));
        if target.exists() {
            return Ok(());
        }
        let count: i64 = db.query_row("SELECT count(*) FROM docs", [], |r| r.get(0)).map_err(db_err)?;
        if count == 0 {
            return Ok(());
        }
        write_atomic(&target, Files::export_json(db)?.as_bytes())?;
        let mut old: Vec<String> = fs::read_dir(&dir)
            .map_err(|e| err(&dir, e))?
            .filter_map(|e| e.ok().map(|e| e.file_name().to_string_lossy().into_owned()))
            .filter(|n| n.len() == 20 && n.starts_with("data-") && n.ends_with(".json"))
            .collect();
        old.sort();
        let extra = old.len().saturating_sub(BACKUPS_TO_KEEP);
        for name in &old[..extra] {
            let _ = fs::remove_file(dir.join(name));
        }
        // Keep the -wal file small: the base gets folded back into data.sqlite once a day.
        let _ = db.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
        Ok(())
    }

    pub fn settings_load(&self) -> Value {
        let file = self.dir.join("settings.json");
        read_text(&file).ok().flatten().and_then(|t| serde_json::from_str::<Value>(&t).ok()).filter(Value::is_object).unwrap_or_else(|| json!({}))
    }

    pub fn settings_save(&self, values: &Value) -> Result<(), String> {
        if !values.is_object() {
            return Err("Некорректные настройки.".into());
        }
        write_atomic(&self.dir.join("settings.json"), &to_json_text(values)?)
    }

    pub fn journal_append(&self, lines: &[Value]) -> Result<(), String> {
        if lines.is_empty() {
            return Ok(());
        }
        let mut db = self.db.lock().unwrap();
        let tx = db.transaction().map_err(db_err)?;
        {
            let mut add = tx.prepare_cached("INSERT INTO journal (ts, entry) VALUES (?1, ?2)").map_err(db_err)?;
            for l in lines {
                let ts = l.get("ts").and_then(Value::as_str).unwrap_or("");
                add.execute(params![ts, serde_json::to_string(l).map_err(|e| e.to_string())?]).map_err(db_err)?;
            }
        }
        tx.commit().map_err(db_err)?;
        *self.seen.lock().unwrap() = data_version(&db)?;
        Ok(())
    }

    // Newest first, down to `since` (ISO time).
    pub fn journal_read(&self, since: &str, limit: usize) -> Vec<Value> {
        let db = self.db.lock().unwrap();
        let limit = i64::try_from(limit).unwrap_or(i64::MAX);
        let sql = if since.is_empty() { "SELECT entry FROM journal WHERE ?1 = '' ORDER BY n DESC LIMIT ?2" } else { "SELECT entry FROM journal WHERE ts >= ?1 ORDER BY n DESC LIMIT ?2" };
        let Ok(mut stmt) = db.prepare_cached(sql) else { return Vec::new() };
        let Ok(rows) = stmt.query_map(params![since, limit], |r| r.get::<_, String>(0)) else { return Vec::new() };
        rows.filter_map(Result::ok).filter_map(|t| serde_json::from_str::<Value>(&t).ok()).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("glavspec-files-{}-{:?}", now_ms(), thread::current().id()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn changes(puts: &[(&str, &str, &str)], dels: &[(&str, &str)]) -> Changes {
        Changes {
            puts: puts.iter().map(|(a, b, c)| (a.to_string(), b.to_string(), c.to_string())).collect(),
            dels: dels.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect(),
        }
    }

    #[test]
    fn old_files_move_in_once() {
        let dir = temp_dir();
        fs::write(dir.join("data.json"), r#"{"version":1,"tasks":{"t1":{"b":1,"a":2}},"projects":{"p1":{"name":"Объект"}}}"#).unwrap();
        fs::write(dir.join("journal.jsonl"), "{\"ts\":\"2026-11-01T00:00:00Z\",\"n\":1}\n{\"ts\":\"2026-11-05T00:00:00Z\",\"n\":2}\n{\"torn").unwrap();
        let f = Files::open_in(dir.clone()).unwrap();
        let d = f.load().unwrap()["data"].clone();
        assert_eq!(d["tasks"]["t1"]["b"], 1);
        assert_eq!(d["projects"]["p1"]["name"], "Объект");
        let keys: Vec<&String> = d["tasks"]["t1"].as_object().unwrap().keys().collect();
        assert_eq!(keys, ["b", "a"], "field order kept");
        assert!(!dir.join("data.json").exists() && dir.join("data.before-sqlite.json").exists());
        assert!(dir.join("journal.before-sqlite.jsonl").exists());
        let all = f.journal_read("", 100);
        assert_eq!(all.len(), 2);
        assert_eq!(all[0]["n"], 2);
        assert_eq!(f.journal_read("2026-11-03", 100).len(), 1);
        drop(f);
        // A data.json put back later is not moved in again.
        fs::write(dir.join("data.json"), r#"{"version":1,"tasks":{}}"#).unwrap();
        let f = Files::open_in(dir).unwrap();
        assert_eq!(f.load().unwrap()["data"]["tasks"]["t1"]["a"], 2);
    }

    #[test]
    fn write_delete_replace_backup_and_conflict() {
        let dir = temp_dir();
        let f = Files::open_in(dir.clone()).unwrap();
        assert_eq!(f.load().unwrap()["data"], Value::Null);
        f.write(&changes(&[("tasks", "t1", r#"{"title":"A"}"#), ("users", "u1", r#"{"name":"Иван"}"#)], &[]), "2026-11-07").unwrap();
        f.write(&changes(&[("tasks", "t1", r#"{"title":"B"}"#)], &[("users", "u1")]), "2026-11-08").unwrap();
        let d = f.load().unwrap()["data"].clone();
        assert_eq!(d["tasks"]["t1"]["title"], "B");
        assert!(d.get("users").is_none());
        // The JSON copy of the day before its first change: the state after the 7th.
        let copy: Value = serde_json::from_str(&fs::read_to_string(dir.join("backups/data-2026-11-08.json")).unwrap()).unwrap();
        assert_eq!(copy["tasks"]["t1"]["title"], "A");
        assert_eq!(copy["users"]["u1"]["name"], "Иван");
        assert!(f.write(&changes(&[("Bad", "x", "{}")], &[]), "").is_err());
        assert!(f.write(&changes(&[("tasks", "x", "[1]")], &[]), "").is_err());
        f.replace(&json!({ "version": 1, "projects": { "p9": { "name": "Новый" } } }), "").unwrap();
        let d = f.load().unwrap()["data"].clone();
        assert_eq!(d["projects"]["p9"]["name"], "Новый");
        assert!(d.get("tasks").is_none());
        // Another program writes the base: our next write must refuse until we read again.
        let other = Connection::open(dir.join("data.sqlite")).unwrap();
        other.execute("INSERT INTO docs (col, id, doc) VALUES ('tasks', 'x', '{\"from\":\"other\"}')", []).unwrap();
        assert_eq!(f.write(&changes(&[("tasks", "t2", "{}")], &[]), "").unwrap_err(), CONFLICT);
        assert_eq!(f.load().unwrap()["data"]["tasks"]["x"]["from"], "other");
        f.write(&changes(&[("tasks", "t2", "{}")], &[]), "").unwrap();
    }

    #[test]
    fn broken_file_is_put_aside() {
        let dir = temp_dir();
        fs::write(dir.join("data.json"), "{ not json").unwrap();
        let f = Files::open_in(dir).unwrap();
        let r = f.load().unwrap();
        assert_eq!(r["data"], Value::Null);
        assert!(r["warning"].as_str().unwrap().contains("data.corrupt-"));
    }

    #[test]
    fn journal_append_and_read() {
        let f = Files::open_in(temp_dir()).unwrap();
        f.journal_append(&[json!({ "ts": "2026-11-01T00:00:00Z", "n": 1 }), json!({ "ts": "2026-11-05T00:00:00Z", "n": 2 })]).unwrap();
        let all = f.journal_read("", 100);
        assert_eq!(all.len(), 2);
        assert_eq!(all[0]["n"], 2);
        assert_eq!(f.journal_read("2026-11-03", 100).len(), 1);
        assert_eq!(f.journal_read("", 1).len(), 1);
    }

    #[test]
    fn settings_round_trip() {
        let f = Files::open_in(temp_dir()).unwrap();
        assert_eq!(f.settings_load(), json!({}));
        f.settings_save(&json!({ "theme": "tandem", "zoom": 1.1 })).unwrap();
        assert_eq!(f.settings_load()["theme"], "tandem");
    }
}
