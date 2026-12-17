// LOQ Monitor | Tauri app (tray, notifications, service start, run at startup, single instance)
// Author: cahyata
// Copyright (c) 2026 cahyata
mod checks;
mod exports;
mod location;
mod overlay;
mod speedtest;

use std::sync::{
  atomic::{AtomicBool, Ordering},
  Mutex,
};
use tauri::{
  menu::{Menu, MenuItem},
  tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
  AppHandle, Emitter, Manager, WindowEvent,
};
use tauri_plugin_global_shortcut::ShortcutState;
use tauri_plugin_notification::NotificationExt;
use webview2_com::Microsoft::Web::WebView2::Win32::{
  COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL, ICoreWebView2_19,
};
use windows_core::Interface;

const TRAY_ID: &str = "main";
/// Argument of the sign-in entry that "Run at startup" writes.
const AUTOSTART_ARG: &str = "--autostart";

fn report_app_error(app: &AppHandle, msg: impl std::fmt::Display) {
  let text = msg.to_string();
  log::warn!("{text}");
  let _ = app.emit("app-error", text);
}

/// Whether the close button of the main window hides it to the tray. The page keeps the setting and sends it
/// at each start, so this is on until it says otherwise.
struct CloseToTray(AtomicBool);

#[tauri::command]
fn set_close_to_tray(state: tauri::State<CloseToTray>, enabled: bool) {
  state.0.store(enabled, Ordering::Relaxed);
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

/// The project on GitHub. SETTINGS > About links to it, and only pages below it open on that host.
const PROJECT_URL: &str = "https://github.com/cahyata/loq-monitor";

/// Whether an address may open: a project page, or a source page with HTTPS, a listed host and only plain ASCII
/// characters.
fn listed_source(url: &str) -> bool {
  let host = url.strip_prefix("https://").and_then(|rest| rest.split('/').next()).unwrap_or("");
  let project = url.strip_prefix(PROJECT_URL).is_some_and(|rest| rest.is_empty() || rest.starts_with('/'));
  (project || SOURCE_HOSTS.contains(&host)) && url.chars().all(|c| c.is_ascii_graphic() && c != '"')
}

/// Opens a source page of the Care tab, or a project page, in the default browser. Other addresses are refused.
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

/// Asks WebView2 to keep less memory for the main window while it sits in the tray. Its scripts keep running,
/// so the readings and alerts go on. A failure only costs memory, so it is logged and nothing else.
fn set_low_memory(app: &AppHandle, low: bool) {
  let Some(w) = app.get_webview_window("main") else { return };
  let level = if low { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW } else { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL };
  let asked = w.with_webview(move |webview| {
    // SAFETY: with_webview runs this on the thread that owns the WebView2 controller.
    let set = unsafe {
      webview
        .controller()
        .CoreWebView2()
        .and_then(|core| core.cast::<ICoreWebView2_19>())
        .and_then(|core| core.SetMemoryUsageTargetLevel(level))
    };
    if let Err(e) = set {
      log::warn!("could not set the memory target of the window: {e}");
    }
  });
  if let Err(e) = asked {
    log::warn!("could not reach the webview of the window: {e}");
  }
}

fn show_main(app: &AppHandle) {
  let Some(w) = app.get_webview_window("main") else {
    report_app_error(app, "Main window is not available.");
    return;
  };
  set_low_memory(app, false);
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
            // This handler runs on the event-loop thread. The first toggle builds the overlay window, and
            // building a window there can deadlock on Windows, so dispatch it like the overlay_show command.
            let app = app.clone();
            tauri::async_runtime::spawn(async move { overlay::overlay_toggle_now(&app); });
          }
        })
        .build(),
    )
    .manage(Mutex::new(overlay::new_state()))
    .manage(speedtest::new_state())
    .manage(CloseToTray(AtomicBool::new(true)))
    .invoke_handler(tauri::generate_handler![
      set_tooltip,
      notify,
      start_service,
      exports::save_file,
      exports::reveal_file,
      location::open_file_location,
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
      speedtest::cancel_speedtest,
      set_close_to_tray
    ])
    .on_window_event(|window, event| {
      // The close button of the main window hides it to the tray, or quits when that setting is off. "Quit" in the
      // tray menu always exits.
      if window.label() == "main" {
        if let WindowEvent::CloseRequested { api, .. } = event {
          api.prevent_close();
          if !window.state::<CloseToTray>().0.load(Ordering::Relaxed) {
            // Exit, because the overlay window and the tray icon would otherwise keep the app running.
            checks::clear_old_reports();
            window.app_handle().exit(0);
          } else if window.hide().is_ok() {
            set_low_memory(window.app_handle(), true);
          }
        }
      }
    })
    .setup(|app| {
      // Reports from an earlier session can name the computer, so do not leave them in TEMP.
      checks::clear_old_reports();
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
          "overlay" => {
            // Tray menu events also run on the event-loop thread; build the window on the async runtime.
            let app = app.clone();
            tauri::async_runtime::spawn(async move { overlay::overlay_toggle_now(&app); });
          }
          "quit" => { checks::clear_old_reports(); app.exit(0); },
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
        set_low_memory(app.handle(), true);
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
  fn only_this_project_opens_on_github() {
    assert!(listed_source("https://github.com/cahyata/loq-monitor"));
    assert!(listed_source("https://github.com/cahyata/loq-monitor/issues/new/choose"));
    assert!(!listed_source("https://github.com/"));
    assert!(!listed_source("https://github.com/cahyata/loq-monitor-evil"));
    assert!(!listed_source("https://github.com/someone/else"));
  }
}
