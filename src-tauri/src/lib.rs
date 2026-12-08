//! Tatbikati Reader — Tauri backend.
//! File IO goes through small custom commands (PLAN.md §6.9) instead of plugin-fs scopes:
//!   read_pdf(path)            -> raw bytes
//!   write_pdf(raw body)       -> atomic write (tmp + rename), optional one-time .bak
//!   get_launch_files()        -> PDFs passed on the command line (file association / "Open with")
//! A second launch (double-click another PDF) is forwarded to the running instance as an
//! "open-files" event via tauri-plugin-single-instance.

use std::{
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};
#[cfg(desktop)]
use tauri::{Emitter, Manager};
use tauri::ipc::{InvokeBody, Request, Response};

struct LaunchFiles(Mutex<Vec<String>>);

fn pdf_args<I: IntoIterator<Item = String>>(args: I) -> Vec<String> {
    args.into_iter()
        .skip(1)
        .filter(|a| a.to_lowercase().ends_with(".pdf") && Path::new(a).exists())
        .collect()
}

fn percent_decode(s: &str) -> Result<String, String> {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).map_err(|e| e.to_string())?;
            out.push(u8::from_str_radix(hex, 16).map_err(|e| e.to_string())?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|e| e.to_string())
}

#[tauri::command]
fn read_pdf(path: String) -> Result<Response, String> {
    fs::read(&path).map(Response::new).map_err(|e| e.to_string())
}

#[tauri::command]
fn write_pdf(request: Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(data) = request.body() else {
        return Err("expected raw PDF bytes".into());
    };
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.to_string())
    };
    let path = percent_decode(&header("x-path").ok_or("missing x-path header")?)?;
    let backup = header("x-backup").as_deref() == Some("1");
    let target = PathBuf::from(&path);
    let file_name = target
        .file_name()
        .ok_or("invalid file path")?
        .to_string_lossy()
        .to_string();

    if backup && target.exists() {
        let bak = target.with_file_name(format!("{file_name}.bak"));
        fs::copy(&target, &bak).map_err(|e| format!("could not create backup: {e}"))?;
    }

    let tmp = target.with_file_name(format!("{file_name}.tmp"));
    fs::write(&tmp, data).map_err(|e| e.to_string())?;
    if let Err(e) = fs::rename(&tmp, &target) {
        let _ = fs::remove_file(&tmp);
        return Err(format!("{e} (the file may be open in another program)"));
    }
    Ok(())
}

#[tauri::command]
fn get_launch_files(state: tauri::State<'_, LaunchFiles>) -> Vec<String> {
    std::mem::take(&mut *state.0.lock().unwrap())
}

/// ProgID registered by the installer (tauri.conf.json → bundle.fileAssociations[0].name).
const PROG_ID: &str = "TatbikatiReader.Document";

/// Reads a REG_SZ under HKEY_CURRENT_USER (Windows only).
#[cfg(windows)]
fn read_hkcu_string(subkey: &str, value: &str) -> Option<String> {
    use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_SZ};
    let wide = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let (key, name) = (wide(subkey), wide(value));
    let mut buf = [0u16; 512];
    let mut size = (buf.len() * 2) as u32;
    let rc = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            key.as_ptr(),
            name.as_ptr(),
            RRF_RT_REG_SZ,
            std::ptr::null_mut(),
            buf.as_mut_ptr().cast(),
            &mut size,
        )
    };
    if rc != 0 {
        return None;
    }
    let len = (size as usize / 2).saturating_sub(1).min(buf.len());
    Some(String::from_utf16_lossy(&buf[..len]))
}

/// Is Tatbikati Reader the user's default .pdf handler? Reads Explorer's choice (read-only:
/// Windows doesn't let apps *write* it — the user picks the default in Settings).
#[tauri::command]
fn is_default_pdf_app() -> bool {
    #[cfg(windows)]
    {
        let base = r"Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.pdf";
        // Newer Windows 11 builds keep the choice in UserChoiceLatest\ProgId (a subkey);
        // older ones use a ProgId value directly on UserChoiceLatest or UserChoice.
        let candidates = [
            (format!(r"{base}\UserChoiceLatest\ProgId"), "ProgId"),
            (format!(r"{base}\UserChoiceLatest"), "ProgId"),
            (format!(r"{base}\UserChoice"), "ProgId"),
        ];
        for (key, value) in candidates {
            if let Some(prog_id) = read_hkcu_string(&key, value) {
                let p = prog_id.to_ascii_lowercase();
                return p == PROG_ID.to_ascii_lowercase() || p.ends_with(r"applications\tatbikati-reader.exe");
            }
        }
        false
    }
    #[cfg(not(windows))]
    {
        false
    }
}

/// Opens Settings › Default apps on this app's page (Windows 11 22H2+), falling back to the
/// general Default apps page. Uses ShellExecuteW — the shell's own URI handling.
#[tauri::command]
fn open_default_apps_settings() -> Result<(), String> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::Shell::ShellExecuteW;
        use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
        let open = |uri: &str| -> bool {
            let verb: Vec<u16> = "open\0".encode_utf16().collect();
            let target: Vec<u16> = uri.encode_utf16().chain(std::iter::once(0)).collect();
            let h = unsafe {
                ShellExecuteW(
                    std::ptr::null_mut(),
                    verb.as_ptr(),
                    target.as_ptr(),
                    std::ptr::null(),
                    std::ptr::null(),
                    SW_SHOWNORMAL,
                )
            };
            // ShellExecute returns a value > 32 on success
            h as isize > 32
        };
        if open("ms-settings:defaultapps?registeredAppUser=Tatbikati%20Reader") || open("ms-settings:defaultapps") {
            Ok(())
        } else {
            Err("Windows couldn't open Settings › Default apps".into())
        }
    }
    #[cfg(not(windows))]
    {
        Err("Only supported on Windows".into())
    }
}


#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();

    // Desktop-only plugins. single-instance must be registered first.
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            let files = pdf_args(argv);
            if !files.is_empty() {
                let _ = app.emit("open-files", files);
            }
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init());

    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        // fs: on Android the file picker returns content:// URIs, read/written through this plugin
        .plugin(tauri_plugin_fs::init())
        .manage(LaunchFiles(Mutex::new(pdf_args(std::env::args()))))
        .invoke_handler(tauri::generate_handler![
            read_pdf,
            write_pdf,
            get_launch_files,
            is_default_pdf_app,
            open_default_apps_settings
        ])
        .run(tauri::generate_context!())
        .expect("error while running Tatbikati Reader");
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Machine-specific: run with `cargo test -- --ignored --nocapture` on a PC where
    /// Tatbikati Reader is installed and chosen as the default PDF app.
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn detects_default_on_this_machine() {
        let base = r"Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.pdf";
        println!("UserChoiceLatest\\ProgId = {:?}", read_hkcu_string(&format!(r"{base}\UserChoiceLatest\ProgId"), "ProgId"));
        println!("UserChoice           = {:?}", read_hkcu_string(&format!(r"{base}\UserChoice"), "ProgId"));
        assert!(is_default_pdf_app());
    }

    #[test]
    fn decodes_percent_paths() {
        assert_eq!(
            percent_decode("C%3A%5CUsers%5Cj%C3%BCrgen%5Ca%20b.pdf").unwrap(),
            "C:\\Users\\jürgen\\a b.pdf"
        );
    }
}
