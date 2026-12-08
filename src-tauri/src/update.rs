// 4.42: automatic updates of the Пульт. The window downloads the new installer from the Сервер Пульта (which took
// it from a signed GitHub release, server/update-hub.js) and hands it here:
//   update_stage   — checks the Ed25519 signature of the release key and keeps the installer in updates\
//   update_pending — a kept installer newer than this program (the window installs it at the start)
//   update_apply   — starts the installer quietly (/P — only a progress bar, /R — start the Пульт again,
//                    /UPDATE — the update mode of the Tauri installer) and quits so it can replace the files
// A manual installer the GIP put on the server has no signature: it is kept only with `manual` (the window asks
// the person first, as before 4.42).
use base64::{engine::general_purpose::STANDARD, Engine};
use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::{AppHandle, State};

use crate::files::Files;

// The public half of the release key — the same 32 bytes as PUBLIC_KEY in server/update-key.js.
const UPDATE_PUBLIC_KEY: &str = "rVp0nYuRZC0RaRmXafr09f3H5LABXn0JMejRe4Wg2kg=";
// After two starts of the same installer that did not replace the program, it is not started by itself again.
const MAX_TRIES: u32 = 2;

#[derive(Serialize, Deserialize, Clone)]
pub struct Staged {
    version: String,
    file: String,
    #[serde(default)]
    sig: String,
    #[serde(default)]
    tries: u32,
}

fn verify_with(key_b64: &str, bytes: &[u8], sig_b64: &str) -> Result<(), String> {
    let key: [u8; 32] = STANDARD
        .decode(key_b64)
        .ok()
        .and_then(|k| k.try_into().ok())
        .ok_or("Неверный ключ подписи.")?;
    let sig: [u8; 64] = STANDARD
        .decode(sig_b64.trim())
        .ok()
        .and_then(|s| s.try_into().ok())
        .ok_or("Неверная подпись обновления.")?;
    let key = VerifyingKey::from_bytes(&key).map_err(|_| "Неверный ключ подписи.".to_string())?;
    key.verify(bytes, &Signature::from_bytes(&sig))
        .map_err(|_| "Подпись обновления не сходится — файл не наш, ставить нельзя.".to_string())
}

fn version_ok(v: &str) -> bool {
    let parts: Vec<&str> = v.split('.').collect();
    parts.len() == 3 && parts.iter().all(|p| !p.is_empty() && p.len() <= 4 && p.chars().all(|c| c.is_ascii_digit()))
}

fn newer(a: &str, b: &str) -> bool {
    let n = |v: &str| v.split('.').map(|p| p.parse::<u32>().unwrap_or(0)).collect::<Vec<u32>>();
    n(a) > n(b)
}

fn dir(files: &Files) -> PathBuf {
    files.dir.join("updates")
}
fn staged_path(files: &Files) -> PathBuf {
    dir(files).join("staged.json")
}
fn read_staged(files: &Files) -> Option<Staged> {
    let text = std::fs::read_to_string(staged_path(files)).ok()?;
    serde_json::from_str(&text).ok()
}
fn write_staged(files: &Files, s: &Staged) -> Result<(), String> {
    let text = serde_json::to_string(s).map_err(|e| e.to_string())?;
    std::fs::write(staged_path(files), text).map_err(|e| format!("Не удалось сохранить обновление: {e}"))
}
fn forget(files: &Files) {
    if let Some(s) = read_staged(files) {
        let _ = std::fs::remove_file(dir(files).join(&s.file));
    }
    let _ = std::fs::remove_file(staged_path(files));
}

#[derive(Serialize)]
pub struct Pending {
    version: String,
    tries: u32,
    failed: bool,
    signed: bool,
}

#[tauri::command]
pub fn update_stage(app: AppHandle, files: State<Files>, version: String, base64: String, sig: String, manual: bool) -> Result<(), String> {
    if !version_ok(&version) {
        return Err("Неверный номер версии.".into());
    }
    let current = app.package_info().version.to_string();
    if !newer(&version, &current) {
        return Err(format!("Версия {version} не новее установленной {current}."));
    }
    let bytes = STANDARD.decode(base64).map_err(|e| e.to_string())?;
    // A Windows program starts with «MZ»: anything else is not kept.
    if bytes.len() < 1024 || &bytes[..2] != b"MZ" {
        return Err("Это не установщик Windows.".into());
    }
    if sig.trim().is_empty() {
        if !manual {
            return Err("У обновления нет подписи.".into());
        }
    } else {
        verify_with(UPDATE_PUBLIC_KEY, &bytes, &sig)?;
    }
    let d = dir(&files);
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    forget(&files);
    let file = format!("Pult.TANDEM_{version}_x64-setup.exe");
    std::fs::write(d.join(&file), &bytes).map_err(|e| format!("Не удалось сохранить установщик: {e}"))?;
    write_staged(&files, &Staged { version, file, sig: sig.trim().to_string(), tries: 0 })
}

#[tauri::command]
pub fn update_pending(app: AppHandle, files: State<Files>) -> Option<Pending> {
    let s = read_staged(&files)?;
    let current = app.package_info().version.to_string();
    // Installed already (or older than what runs now): the kept installer is not needed any more.
    if !newer(&s.version, &current) || !dir(&files).join(&s.file).exists() {
        forget(&files);
        return None;
    }
    Some(Pending { failed: s.tries >= MAX_TRIES, signed: !s.sig.is_empty(), version: s.version, tries: s.tries })
}

// `force`: the person pressed «Обновить» after the installer had already failed twice.
#[tauri::command]
pub fn update_apply(app: AppHandle, files: State<Files>, force: bool) -> Result<(), String> {
    let mut s = read_staged(&files).ok_or("Обновление не подготовлено.")?;
    if s.tries >= MAX_TRIES && !force {
        return Err("Установщик уже дважды не заменил программу.".into());
    }
    let path = dir(&files).join(&s.file);
    let bytes = std::fs::read(&path).map_err(|e| format!("Установщик не найден: {e}"))?;
    // Checked again: the file waited in the user's folder since it was downloaded.
    if !s.sig.is_empty() {
        verify_with(UPDATE_PUBLIC_KEY, &bytes, &s.sig)?;
    }
    s.tries += 1;
    write_staged(&files, &s)?;
    std::process::Command::new(&path)
        .args(["/P", "/R", "/UPDATE"])
        .spawn()
        .map_err(|e| format!("Установщик не запустился: {e}"))?;
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    // Made with node:crypto (a test key, not the release key).
    const KEY: &str = "X8gUVp05+hjhRxwkcNubyUx1wcaUTGFsB52ghT9REJI=";
    const SIG: &str = "HhCOF0dssIAsJT+ZPhUPho0TjHPV+PsuhvGv9O3K43FSqFbA0q2XVqWogEpCe3xmOyPtk0gM1wIfiwazAnhyCg==";

    #[test]
    fn signature_of_node_is_accepted_and_a_changed_file_is_not() {
        assert!(verify_with(KEY, b"MZ pult update test", SIG).is_ok());
        assert!(verify_with(KEY, b"MZ pult update tesT", SIG).is_err());
        assert!(verify_with(UPDATE_PUBLIC_KEY, b"MZ pult update test", SIG).is_err());
        assert!(verify_with(KEY, b"MZ pult update test", "bm90IGEgc2lnbmF0dXJl").is_err());
    }

    #[test]
    fn versions() {
        assert!(version_ok("4.42.0") && !version_ok("4.42") && !version_ok("4.42.x") && !version_ok("../1.2"));
        assert!(newer("4.42.0", "4.41.9") && newer("4.100.0", "4.99.0") && !newer("4.41.0", "4.41.0"));
    }

    #[test]
    fn release_key_is_valid() {
        let k: [u8; 32] = STANDARD.decode(UPDATE_PUBLIC_KEY).unwrap().try_into().unwrap();
        assert!(VerifyingKey::from_bytes(&k).is_ok());
    }
}
