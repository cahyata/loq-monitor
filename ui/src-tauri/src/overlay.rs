// LOQ Monitor | Game overlay: the always-on-top window that shows readings over a game
// Author: cahyata
// Copyright (c) 2026 cahyata
//
// The overlay is a second window that is transparent, always on top and ignores the mouse, so clicks
// go through to the game. It is created the first time it is shown and only hidden afterwards.
// It cannot draw over a game in exclusive fullscreen; windowed and borderless modes work.
use std::sync::Mutex;
use tauri::{
  AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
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

fn with_state<R>(app: &AppHandle, f: impl FnOnce(&mut OverlayState) -> Result<R, String>) -> Result<R, String> {
  let state = app.state::<Mutex<OverlayState>>();
  let mut guard = state.lock().map_err(|_| "overlay state lock failed".to_string())?;
  f(&mut guard)
}

/// Serialises the create-if-absent path below. Two quick toggle presses are dispatched to the async runtime and
/// could otherwise both see no window and build one each.
static OVERLAY_WINDOW_LOCK: Mutex<()> = Mutex::new(());

fn overlay_window(app: &AppHandle) -> Result<WebviewWindow, String> {
  let _guard = OVERLAY_WINDOW_LOCK.lock().unwrap_or_else(|e| e.into_inner());
  if let Some(w) = app.get_webview_window("overlay") {
    return Ok(w);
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
    .map_err(|e| format!("the overlay window could not be created: {e}"))?;
  w.set_ignore_cursor_events(true).map_err(|e| e.to_string())?;
  Ok(w)
}

/// The overlay size in physical pixels on a monitor with this scale. The window is sized with these
/// pixels, not with a logical size: a logical size would use the scale of the monitor the window is on now,
/// which is not the target monitor when the displays have different scales.
fn physical_size(size: (f64, f64), scale: f64) -> (u32, u32) {
  ((size.0 * scale).round().max(1.0) as u32, (size.1 * scale).round().max(1.0) as u32)
}

/// Where the overlay sits within a monitor, in physical pixels from its top-left corner.
/// `size` and `margin` are logical values and are scaled and rounded like the window placement.
fn place(corner: &str, margin: (f64, f64), size: (f64, f64), scale: f64, screen: (i32, i32)) -> (i32, i32) {
  let (w, h) = physical_size(size, scale);
  let (w, h) = (w as i32, h as i32);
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

fn overlay_place(app: &AppHandle) -> Result<(), String> {
  let Some(win) = app.get_webview_window("overlay") else { return Ok(()) };
  let (corner, margin_x, margin_y, monitor, w, h) = with_state(app, |st| {
    Ok((st.corner.clone(), st.margin_x, st.margin_y, st.monitor, st.w, st.h))
  })?;
  let all = ordered_monitors(&win)?;
  let mon = all.get(monitor).or_else(|| all.first()).ok_or("no display found")?;
  let scale = mon.scale_factor();
  let size = mon.size();
  let pos = mon.position();
  let (x, y) = place(
    &corner,
    (margin_x, margin_y),
    (w, h),
    scale,
    (size.width as i32, size.height as i32),
  );
  let (pw, ph) = physical_size((w, h), scale);
  win.set_size(PhysicalSize::new(pw, ph)).map_err(|e| e.to_string())?;
  win.set_position(PhysicalPosition::new(pos.x + x, pos.y + y)).map_err(|e| e.to_string())?;
  Ok(())
}

/// The connected displays with the primary one first, so index 0 always means "primary".
fn ordered_monitors(win: &WebviewWindow) -> Result<Vec<tauri::Monitor>, String> {
  let mut all: Vec<tauri::Monitor> = win.available_monitors().map_err(|e| e.to_string())?;
  if let Some(p) = win.primary_monitor().map_err(|e| e.to_string())? {
    if let Some(i) = all.iter().position(|m| m.position() == p.position()) {
      let m = all.remove(i);
      all.insert(0, m);
    }
  }
  Ok(all)
}

fn overlay_set_visible(app: &AppHandle, visible: bool) -> Result<(), String> {
  if visible {
    let win = overlay_window(app)?;
    win.set_ignore_cursor_events(true).map_err(|e| e.to_string())?;
    win.set_always_on_top(true).map_err(|e| e.to_string())?;
    overlay_place(app)?;
    win.show().map_err(|e| e.to_string())?;
    win.set_always_on_top(true).map_err(|e| e.to_string())?;
  } else if let Some(win) = app.get_webview_window("overlay") {
    win.hide().map_err(|e| e.to_string())?;
  }
  with_state(app, |st| {
    st.visible = visible;
    Ok(())
  })?;
  app.emit("overlay-state", visible).map_err(|e| e.to_string())?;
  Ok(())
}

/// Serializes toggles, so two quick presses show and then hide instead of both reading "hidden".
static OVERLAY_TOGGLE_LOCK: Mutex<()> = Mutex::new(());

/// Runs off the main thread (the callers spawn it): it may build the window, which can deadlock there.
pub(crate) fn overlay_toggle_now(app: &AppHandle) {
  let _guard = OVERLAY_TOGGLE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
  let res =with_state(app, |st| Ok(st.visible)).and_then(|visible| overlay_set_visible(app, !visible));
  if let Err(e) = res {
    log::warn!("could not toggle the overlay: {e}");
    let _ = app.emit("app-error", format!("Could not toggle the game overlay: {e}"));
  }
}

/// Sets where the overlay sits: a screen corner and a margin from the edges.
#[tauri::command]
pub fn overlay_configure(app: AppHandle, corner: String, margin_x: f64, margin_y: f64, monitor: usize) -> Result<(), String> {
  with_state(&app, |st| {
    st.corner = corner;
    st.margin_x = margin_x.clamp(-2000.0, 2000.0);
    st.margin_y = margin_y.clamp(-2000.0, 2000.0);
    st.monitor = monitor;
    Ok(())
  })?;
  overlay_place(&app)
}

/// The overlay page reports the size of its content so the window fits it exactly.
#[tauri::command]
pub fn overlay_resize(app: AppHandle, w: f64, h: f64) -> Result<(), String> {
  with_state(&app, |st| {
    st.w = w.clamp(20.0, 2400.0);
    st.h = h.clamp(20.0, 1400.0);
    Ok(())
  })?;
  overlay_place(&app)
}

/// Names of the connected displays for the Display setting, primary first.
#[tauri::command]
pub fn overlay_monitors(app: AppHandle) -> Result<Vec<String>, String> {
  let win = app.get_webview_window("main").ok_or("main window is not available")?;
  Ok(
    ordered_monitors(&win)?
      .iter()
      .enumerate()
      .map(|(i, m)| format!("Display {}{} ({} x {})", i + 1, if i == 0 { ", primary" } else { "" }, m.size().width, m.size().height))
      .collect(),
  )
}

/// Async on purpose: a synchronous command runs on the main thread, and building a window there
/// can deadlock on Windows, so the button would do nothing.
#[tauri::command]
pub async fn overlay_show(app: AppHandle, visible: bool) -> Result<(), String> {
  overlay_set_visible(&app, visible)
}

#[tauri::command]
pub fn overlay_is_visible(app: AppHandle) -> Result<bool, String> {
  with_state(&app, |st| Ok(st.visible))
}

/// Some games push other windows down; asking again keeps the overlay on top.
#[tauri::command]
pub fn overlay_raise(app: AppHandle) -> Result<(), String> {
  let visible = with_state(&app, |st| Ok(st.visible))?;
  if visible {
    if let Some(win) = app.get_webview_window("overlay") {
      win.set_always_on_top(true).map_err(|e| e.to_string())?;
    }
  }
  Ok(())
}

/// Registers the global key that shows or hides the overlay while a game has focus.
#[tauri::command]
pub fn overlay_hotkey(app: AppHandle, accelerator: String) -> Result<(), String> {
  let gs = app.global_shortcut();
  let old = with_state(&app, |st| Ok(st.hotkey.clone()))?;
  if !old.is_empty() {
    let _ = gs.unregister(old.as_str());
  }
  match gs.register(accelerator.as_str()) {
    Ok(()) => with_state(&app, |st| {
      st.hotkey = accelerator;
      Ok(())
    }),
    Err(e) => {
      let mut msg = e.to_string();
      if !old.is_empty() && gs.register(old.as_str()).is_err() {
        let _ = with_state(&app, |st| {
          st.hotkey.clear();
          Ok(())
        });
        msg = format!("{msg} (previous hotkey {old} could not be restored)");
      }
      Err(msg)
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
  fn size_uses_the_target_scale() {
    assert_eq!(physical_size((260.0, 120.0), 1.0), (260, 120));
    assert_eq!(physical_size((260.0, 120.0), 1.5), (390, 180));
    assert_eq!(physical_size((260.5, 0.0), 2.0), (521, 1));
    // The right edge of a right-aligned overlay lands on the margin, on a 150 % monitor.
    let (x, _) = place("tr", (16.0, 16.0), (260.0, 120.0), 1.5, (1920, 1080));
    assert_eq!(x + physical_size((260.0, 120.0), 1.5).0 as i32 + 24, 1920);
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
