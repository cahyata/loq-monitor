// LOQ Monitor | Tauri app (tray, notifications, service start, run at startup, single instance)
// Author: cahyata
// Copyright (c) 2026 cahyata
mod checks;
mod overlay;
mod speedtest;

use std::path::Path;
use std::sync::Mutex;
use tauri::{
  menu::{Menu, MenuItem},
  tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
  AppHandle, Emitter, Manager, WindowEvent,
};
use tauri_plugin_global_shortcut::ShortcutState;
use tauri_plugin_notification::NotificationExt;

const TRAY_ID: &str = "main";
/// Argument of the sign-in entry that "Run at startup" writes.
const AUTOSTART_ARG: &str = "--autostart";

fn report_app_error(app: &AppHandle, msg: impl std::fmt::Display) {
  let text = msg.to_string();
  log::warn!("{text}");
  let _ = app.emit("app-error", text);
}

/// Updates the tray tooltip. The frontend calls this when the readings change.
#[tauri::command]
fn set_tooltip(app: AppHandle, text: String) -> Result<(), String> {
  let tray = app.tray_by_id(TRAY_ID).ok_or("tray icon is not available")?;
  tray.set_tooltip(Some(text)).map_err(|e| e.to_string())
}

/// Shows a desktop notification.
#[tauri::command]
fn notify(app: AppHandle, title: String, body: String) -> Result<(), String> {
  app.notification().builder().title(title).body(body).show().map_err(|e| e.to_string())
}

/// Starts the SensorService scheduled task (the user owns it, so no elevation is needed).
#[tauri::command]
fn start_service() -> Result<(), String> {
  use std::os::windows::process::CommandExt;
  const CREATE_NO_WINDOW: u32 = 0x0800_0000;
  let out = std::process::Command::new("schtasks")
    .args(["/run", "/tn", "LOQ Monitor Service"])
    .creation_flags(CREATE_NO_WINDOW)
    .output()
    .map_err(|e| e.to_string())?;
  if out.status.success() { Ok(()) } else { Err(String::from_utf8_lossy(&out.stderr).trim().to_string()) }
}

/// The stem and extension of an export name (CSV readings or a text report), or `None` when the name is not allowed.
fn export_parts(name: &str) -> Option<(&str, &str)> {
  let (stem, ext) = name.rsplit_once('.')?;
  let allowed = !stem.is_empty() && stem.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
  (allowed && matches!(ext, "csv" | "txt")).then_some((stem, ext))
}

/// The file name of an export attempt. The first one has no number, the others are numbered.
fn numbered_name(stem: &str, ext: &str, n: usize) -> String {
  if n == 1 { format!("{stem}.{ext}") } else { format!("{stem}-{n}.{ext}") }
}

/// Saves a CSV export or a text report in the Downloads folder and returns its path. An existing file is never overwritten.
/// Async, so writing a large file does not stall the window.
#[tauri::command]
async fn save_csv(app: AppHandle, name: String, content: String) -> Result<String, String> {
  use std::io::Write;
  let (stem, ext) = export_parts(&name).ok_or("that file name is not allowed")?;
  let dir = app.path().download_dir().map_err(|e| e.to_string())?;
  for n in 1..100 {
    let path = dir.join(numbered_name(stem, ext, n));
    match std::fs::OpenOptions::new().write(true).create_new(true).open(&path) {
      Ok(mut f) => {
        f.write_all(content.as_bytes()).map_err(|e| e.to_string())?;
        return Ok(path.to_string_lossy().into_owned());
      }
      Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
      Err(e) => return Err(e.to_string()),
    }
  }
  Err("there are too many files with that name".into())
}

/// Whether a path is an export (CSV or text) directly in the given folder. The command checks that it exists.
fn revealable(file: &Path, dir: &Path) -> bool {
  file.parent() == Some(dir) && file.extension().is_some_and(|e| e == "csv" || e == "txt")
}

/// Opens the Downloads folder with an exported file selected. Only an export file in that folder is accepted.
#[tauri::command]
fn reveal_file(app: AppHandle, path: String) -> Result<(), String> {
  use std::os::windows::process::CommandExt;
  let dir = app.path().download_dir().map_err(|e| e.to_string())?;
  let file = Path::new(&path);
  if !revealable(file, dir.as_path()) || !file.is_file() {
    return Err("the file is not there any more".into());
  }
  std::process::Command::new("explorer.exe")
    .raw_arg(format!("/select,\"{}\"", file.display()))
    .spawn()
    .map(|_| ())
    .map_err(|e| e.to_string())
}

/// Hosts of the pages the Care tab links to. A new source needs its host here.
const SOURCE_HOSTS: [&str; 8] = [
  "support.lenovo.com",
  "pcsupport.lenovo.com",
  "www.lenovo.com",
  "download.lenovo.com",
  "support.microsoft.com",
  "www.batteryuniversity.com",
  "www.kingston.com",
  "www.crucial.com",
];

/// Whether an address is a source page: HTTPS, a listed host and only plain ASCII characters.
fn listed_source(url: &str) -> bool {
  let host = url.strip_prefix("https://").and_then(|rest| rest.split('/').next()).unwrap_or("");
  SOURCE_HOSTS.contains(&host) && url.chars().all(|c| c.is_ascii_graphic() && c != '"')
}

/// Opens a source page of the Care tab in the default browser. Only an HTTPS address on a listed host is accepted.
#[tauri::command]
fn open_source(url: String) -> Result<(), String> {
  if !listed_source(&url) {
    return Err("that address is not on the list of sources".into());
  }
  std::process::Command::new("rundll32.exe")
    .args(["url.dll,FileProtocolHandler", &url])
    .spawn()
    .map(|_| ())
    .map_err(|e| e.to_string())
}

fn show_main(app: &AppHandle) {
  let Some(w) = app.get_webview_window("main") else {
    report_app_error(app, "Main window is not available.");
    return;
  };
  if let Err(e) = w.show().and_then(|()| w.unminimize()).and_then(|()| w.set_focus()) {
    report_app_error(app, format!("Could not show the main window: {e}"));
  }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    // First in the list, so a second start ends before anything else is set up. The running app
    // shows its window instead, except when that start is the sign-in entry.
    .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
      if !args.iter().any(|a| a == AUTOSTART_ARG) {
        show_main(app);
      }
    }))
    .plugin(tauri_plugin_notification::init())
    .plugin(tauri_plugin_autostart::Builder::new().arg(AUTOSTART_ARG).build())
    .plugin(tauri_plugin_updater::Builder::new().build())
    .plugin(
      tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, _shortcut, event| {
          if event.state() == ShortcutState::Pressed {
            overlay::overlay_toggle_now(app);
          }
        })
        .build(),
    )
    .manage(Mutex::new(overlay::new_state()))
    .manage(speedtest::new_state())
    .invoke_handler(tauri::generate_handler![
      set_tooltip,
      notify,
      start_service,
      save_csv,
      reveal_file,
      open_source,
      checks::run_check,
      overlay::overlay_configure,
      overlay::overlay_monitors,
      overlay::overlay_resize,
      overlay::overlay_show,
      overlay::overlay_is_visible,
      overlay::overlay_raise,
      overlay::overlay_hotkey,
      speedtest::run_speedtest,
      speedtest::cancel_speedtest
    ])
    .on_window_event(|window, event| {
      // The close button of the main window hides it to the tray. "Quit" in the tray menu exits.
      if window.label() == "main" {
        if let WindowEvent::CloseRequested { api, .. } = event {
          api.prevent_close();
          let _ = window.hide();
        }
      }
    })
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }

      let show = MenuItem::with_id(app, "show", "Show LOQ Monitor", true, None::<&str>)?;
      let overlay = MenuItem::with_id(app, "overlay", "Show or hide game overlay", true, None::<&str>)?;
      let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
      let menu = Menu::with_items(app, &[&show, &overlay, &quit])?;

      let mut tray = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("LOQ Monitor")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
          "show" => show_main(app),
          "overlay" => overlay::overlay_toggle_now(app),
          "quit" => app.exit(0),
          _ => {}
        })
        .on_tray_icon_event(|tray, event| {
          if let TrayIconEvent::Click {
            button: MouseButton::Left,
            button_state: MouseButtonState::Up,
            ..
          } = event
          {
            show_main(tray.app_handle());
          }
        });
      if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
      }
      tray.build(app)?;

      // The main window starts hidden. A start at sign in stays in the tray, and also starts the
      // sensor service, which does nothing when it already runs. Any other start shows the window.
      if std::env::args().any(|a| a == AUTOSTART_ARG) {
        std::thread::spawn(|| {
          if let Err(e) = start_service() {
            log::warn!("the sensor service did not start: {e}");
          }
        });
      } else {
        show_main(app.handle());
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn only_listed_https_sources_open() {
    assert!(listed_source("https://support.lenovo.com/laptops?x=1"));
    assert!(listed_source("https://www.crucial.com/"));
    assert!(!listed_source("http://support.lenovo.com/laptops"));
    assert!(!listed_source("https://example.com/"));
    assert!(!listed_source("https://support.lenovo.com.evil.com/"));
    assert!(!listed_source("https://evil.com/support.lenovo.com"));
    // The user-info trick was already refused: the whole text before '/' is compared with the host list.
    assert!(!listed_source("https://support.lenovo.com@evil.com/"));
    assert!(!listed_source("https://support.lenovo.com/a b"));
    assert!(!listed_source("https://support.lenovo.com/a\"b"));
  }

  #[test]
  fn csv_names_and_numbering() {
    assert_eq!(export_parts("export.csv"), Some(("export", "csv")));
    assert_eq!(export_parts("my-file_1.csv"), Some(("my-file_1", "csv")));
    assert_eq!(export_parts("..\\x.csv"), None);
    assert_eq!(export_parts("a/b.csv"), None);
    assert_eq!(export_parts(".csv"), None);
    assert_eq!(export_parts("x.txt"), Some(("x", "txt")));
    assert_eq!(export_parts("x.exe"), None);
    assert_eq!(export_parts("x"), None);
    assert_eq!(export_parts("x.CSV"), None);
    assert_eq!(export_parts("é.csv"), None);
    assert_eq!(export_parts("日本.csv"), None);
    assert_eq!(numbered_name("export", "csv", 1), "export.csv");
    assert_eq!(numbered_name("export", "csv", 2), "export-2.csv");
    assert_eq!(numbered_name("export", "csv", 99), "export-99.csv");
  }

  #[test]
  fn only_csv_files_directly_in_the_folder_can_be_revealed() {
    let dir = Path::new("downloads");
    assert!(revealable(&dir.join("export.csv"), dir));
    assert!(!revealable(&dir.join("sub").join("export.csv"), dir));
    assert!(!revealable(&Path::new("elsewhere").join("export.csv"), dir));
    assert!(!revealable(&dir.join("..").join("export.csv"), dir));
    assert!(revealable(&dir.join("report.txt"), dir));
    assert!(!revealable(&dir.join("export.exe"), dir));
  }
}
