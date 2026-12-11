// LOQ Monitor | Game overlay: the always-on-top window that shows readings over a game
// Author: cahyata
// Copyright (c) 2026 cahyata
//
// The overlay is a second window that is transparent, always on top and ignores the mouse, so clicks
// go through to the game. It is created the first time it is shown and only hidden afterwards.
// It cannot draw over a game in exclusive fullscreen; windowed and borderless modes work.
use std::sync::Mutex;
use tauri::{
  AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};
use tauri_plugin_global_shortcut::GlobalShortcutExt;

pub(crate) struct OverlayState {
  corner: String, // "tl", "tc", "tr", "ml", "mr", "bl", "bc" or "br"
  margin_x: f64,  // logical pixels from the screen edge, or the shift from the centre
  margin_y: f64,
  monitor: usize, // index in ordered_monitors, 0 is the primary display
  w: f64,         // content size reported by the overlay page, logical pixels
  h: f64,
  visible: bool,
  hotkey: String,
}

/// The state before the view sends its settings.
pub(crate) fn new_state() -> OverlayState {
  OverlayState {
    corner: "tl".into(),
    margin_x: 16.0,
    margin_y: 16.0,
    monitor: 0,
    w: 260.0,
    h: 120.0,
    visible: false,
    hotkey: String::new(),
  }
}

fn overlay_window(app: &AppHandle) -> Option<WebviewWindow> {
  if let Some(w) = app.get_webview_window("overlay") {
    return Some(w);
  }
  let w = WebviewWindowBuilder::new(app, "overlay", WebviewUrl::App("overlay.html".into()))
    .title("LOQ Overlay")
    .inner_size(260.0, 120.0)
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(false)
    .shadow(false)
    .focused(false)
    .visible(false)
    .build()
    .ok()?;
  let _ = w.set_ignore_cursor_events(true);
  Some(w)
}

/// Where the overlay sits within a monitor, in physical pixels from its top-left corner.
/// `size` and `margin` are logical values and are scaled and rounded like the window placement.
fn place(corner: &str, margin: (f64, f64), size: (f64, f64), scale: f64, screen: (i32, i32)) -> (i32, i32) {
  let w = (size.0 * scale).round() as i32;
  let h = (size.1 * scale).round() as i32;
  let mx = (margin.0 * scale).round() as i32;
  let my = (margin.1 * scale).round() as i32;
  let (sw, sh) = screen;
  // The name has two letters: t, m, b for top, middle, bottom, then l, c, r for left, centre, right.
  let x = match corner.chars().nth(1) {
    Some('r') => sw - w - mx,
    Some('c') => (sw - w) / 2 + mx,
    _ => mx,
  };
  let y = match corner.chars().next() {
    Some('b') => sh - h - my,
    Some('m') => (sh - h) / 2 + my,
    _ => my,
  };
  (x, y)
}

fn overlay_place(app: &AppHandle) {
  let Some(win) = app.get_webview_window("overlay") else { return };
  let state = app.state::<Mutex<OverlayState>>();
  let st = state.lock().unwrap();
  let all = ordered_monitors(&win);
  let Some(mon) = all.get(st.monitor).or_else(|| all.first()) else { return };
  let scale = mon.scale_factor();
  let size = mon.size();
  let pos = mon.position();
  let (x, y) = place(
    &st.corner,
    (st.margin_x, st.margin_y),
    (st.w, st.h),
    scale,
    (size.width as i32, size.height as i32),
  );
  let _ = win.set_size(LogicalSize::new(st.w, st.h));
  let _ = win.set_position(PhysicalPosition::new(pos.x + x, pos.y + y));
}

/// The connected displays with the primary one first, so index 0 always means "primary".
fn ordered_monitors(win: &WebviewWindow) -> Vec<tauri::Monitor> {
  let mut all: Vec<tauri::Monitor> = win.available_monitors().unwrap_or_default();
  if let Some(p) = win.primary_monitor().ok().flatten() {
    if let Some(i) = all.iter().position(|m| m.position() == p.position()) {
      let m = all.remove(i);
      all.insert(0, m);
    }
  }
  all
}

fn overlay_set_visible(app: &AppHandle, visible: bool) {
  if visible {
    let Some(win) = overlay_window(app) else { return };
    let _ = win.set_ignore_cursor_events(true);
    let _ = win.set_always_on_top(true);
    overlay_place(app);
    let _ = win.show();
    let _ = win.set_always_on_top(true);
  } else if let Some(win) = app.get_webview_window("overlay") {
    let _ = win.hide();
  }
  app.state::<Mutex<OverlayState>>().lock().unwrap().visible = visible;
  let _ = app.emit("overlay-state", visible);
}

pub(crate) fn overlay_toggle_now(app: &AppHandle) {
  let visible = app.state::<Mutex<OverlayState>>().lock().unwrap().visible;
  overlay_set_visible(app, !visible);
}

/// Sets where the overlay sits: a screen corner and a margin from the edges.
#[tauri::command]
pub fn overlay_configure(app: AppHandle, corner: String, margin_x: f64, margin_y: f64, monitor: usize) {
  {
    let state = app.state::<Mutex<OverlayState>>();
    let mut st = state.lock().unwrap();
    st.corner = corner;
    st.margin_x = margin_x.clamp(-2000.0, 2000.0);
    st.margin_y = margin_y.clamp(-2000.0, 2000.0);
    st.monitor = monitor;
  }
  overlay_place(&app);
}

/// The overlay page reports the size of its content so the window fits it exactly.
#[tauri::command]
pub fn overlay_resize(app: AppHandle, w: f64, h: f64) {
  {
    let state = app.state::<Mutex<OverlayState>>();
    let mut st = state.lock().unwrap();
    st.w = w.clamp(20.0, 2400.0);
    st.h = h.clamp(20.0, 1400.0);
  }
  overlay_place(&app);
}

/// Names of the connected displays for the Display setting, primary first.
#[tauri::command]
pub fn overlay_monitors(app: AppHandle) -> Vec<String> {
  let Some(win) = app.get_webview_window("main") else { return vec![] };
  ordered_monitors(&win)
    .iter()
    .enumerate()
    .map(|(i, m)| format!("Display {}{} ({} x {})", i + 1, if i == 0 { ", primary" } else { "" }, m.size().width, m.size().height))
    .collect()
}

/// Async on purpose: a synchronous command runs on the main thread, and building a window there
/// can deadlock on Windows, so the button would do nothing.
#[tauri::command]
pub async fn overlay_show(app: AppHandle, visible: bool) -> Result<(), String> {
  if visible && overlay_window(&app).is_none() {
    return Err("the overlay window could not be created".into());
  }
  overlay_set_visible(&app, visible);
  Ok(())
}

#[tauri::command]
pub fn overlay_is_visible(app: AppHandle) -> bool {
  app.state::<Mutex<OverlayState>>().lock().unwrap().visible
}

/// Some games push other windows down; asking again keeps the overlay on top.
#[tauri::command]
pub fn overlay_raise(app: AppHandle) {
  let visible = app.state::<Mutex<OverlayState>>().lock().unwrap().visible;
  if visible {
    if let Some(win) = app.get_webview_window("overlay") {
      let _ = win.set_always_on_top(true);
    }
  }
}

/// Registers the global key that shows or hides the overlay while a game has focus.
#[tauri::command]
pub fn overlay_hotkey(app: AppHandle, accelerator: String) -> Result<(), String> {
  let gs = app.global_shortcut();
  let old = app.state::<Mutex<OverlayState>>().lock().unwrap().hotkey.clone();
  if !old.is_empty() {
    let _ = gs.unregister(old.as_str());
  }
  match gs.register(accelerator.as_str()) {
    Ok(()) => {
      app.state::<Mutex<OverlayState>>().lock().unwrap().hotkey = accelerator;
      Ok(())
    }
    Err(e) => {
      if !old.is_empty() {
        let _ = gs.register(old.as_str());
      }
      Err(e.to_string())
    }
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn all_eight_corners() {
    let size = (260.0, 120.0);
    let margin = (16.0, 16.0);
    let screen = (1920, 1080);
    assert_eq!(place("tl", margin, size, 1.0, screen), (16, 16));
    assert_eq!(place("tc", margin, size, 1.0, screen), (846, 16));
    assert_eq!(place("tr", margin, size, 1.0, screen), (1644, 16));
    assert_eq!(place("ml", margin, size, 1.0, screen), (16, 496));
    assert_eq!(place("mr", margin, size, 1.0, screen), (1644, 496));
    assert_eq!(place("bl", margin, size, 1.0, screen), (16, 944));
    assert_eq!(place("bc", margin, size, 1.0, screen), (846, 944));
    assert_eq!(place("br", margin, size, 1.0, screen), (1644, 944));
  }

  #[test]
  fn scale_of_one_and_a_half() {
    let size = (260.0, 120.0);
    let margin = (16.0, 16.0);
    let screen = (1920, 1080);
    assert_eq!(place("tl", margin, size, 1.5, screen), (24, 24));
    assert_eq!(place("tc", margin, size, 1.5, screen), (789, 24));
    assert_eq!(place("tr", margin, size, 1.5, screen), (1506, 24));
    assert_eq!(place("ml", margin, size, 1.5, screen), (24, 474));
    assert_eq!(place("mr", margin, size, 1.5, screen), (1506, 474));
    assert_eq!(place("bl", margin, size, 1.5, screen), (24, 876));
    assert_eq!(place("bc", margin, size, 1.5, screen), (789, 876));
    assert_eq!(place("br", margin, size, 1.5, screen), (1506, 876));
  }

  #[test]
  fn margins_shift_the_window_and_can_be_negative() {
    let size = (200.0, 100.0);
    let screen = (1000, 600);
    assert_eq!(place("tl", (10.4, -3.2), size, 1.0, screen), (10, -3));
    assert_eq!(place("br", (0.0, 0.0), size, 1.0, screen), (800, 500));
    assert_eq!(place("br", (10.0, -5.0), size, 1.0, screen), (790, 505));
    // An unlisted second letter falls back to the left edge; 'c' centres in the other axis.
    assert_eq!(place("cc", (10.0, -5.0), size, 1.0, screen), (410, -5));
  }
}
