// LOQ Monitor | Names of the Rust commands and events the pages use
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* The one place that names what the pages ask the desktop app to do. A page calls a named function here
   instead of spelling a Tauri command or event as a string; the contract test in ui/test/commands.test.js
   compares these names with `generate_handler!` in lib.rs. `available` is false in a plain browser, where
   there is no Tauri bridge, so callers keep their "needs the desktop app" behaviour. */

/** Every command registered in lib.rs. Kept in step by ui/test/commands.test.js. */
const COMMANDS = Object.freeze([
  "set_tooltip",
  "notify",
  "start_service",
  "save_file",
  "reveal_file",
  "open_file_location",
  "open_source",
  "run_check",
  "overlay_configure",
  "overlay_monitors",
  "overlay_resize",
  "overlay_show",
  "overlay_is_visible",
  "overlay_raise",
  "overlay_hotkey",
  "run_speedtest",
  "cancel_speedtest",
  "set_close_to_tray",
]);

/** Every Tauri event the two windows listen to or emit. */
const EVENTS = Object.freeze([
  "overlay-config",
  "overlay-state",
  "overlay-error",
  "app-error",
  "speedtest-progress",
]);

/** The named bridge. `invoke`, `listen` and `emit` come from `window.__TAURI__` in a classic script. */
function createCommands({ invoke, listen, emit } = {}) {
  // Keep the exact shape of each call: commands without arguments get no second argument at all.
  const call = (name, args) => !invoke ? undefined : (args === undefined ? invoke(name) : invoke(name, args));
  return Object.freeze({
    available: !!invoke,

    notify: (title, body) => call("notify", { title, body }),
    setTooltip: (text) => call("set_tooltip", { text }),
    startService: () => call("start_service"),
    saveFile: (name, content) => call("save_file", { name, content }),
    revealFile: (path) => call("reveal_file", { path }),
    openFileLocation: (name, pids) => call("open_file_location", { name, pids }),
    setCloseToTray: (enabled) => call("set_close_to_tray", { enabled }),
    openSource: (url) => call("open_source", { url }),
    runCheck: (id) => call("run_check", { id }),

    overlayConfigure: (config) => call("overlay_configure", config),
    overlayMonitors: () => call("overlay_monitors"),
    overlayResize: (w, h) => call("overlay_resize", { w, h }),
    overlayShow: (visible) => call("overlay_show", { visible }),
    overlayIsVisible: () => call("overlay_is_visible"),
    overlayRaise: () => call("overlay_raise"),
    overlayHotkey: (accelerator) => call("overlay_hotkey", { accelerator }),

    runSpeedtest: () => call("run_speedtest"),
    cancelSpeedtest: () => call("cancel_speedtest"),

    /** Listeners return the Tauri promise, or undefined when there is no bridge. */
    on: Object.freeze({
      appError: (fn) => listen?.("app-error", fn),
      overlayConfig: (fn) => listen?.("overlay-config", fn),
      overlayState: (fn) => listen?.("overlay-state", fn),
      overlayError: (fn) => listen?.("overlay-error", fn),
      speedtestProgress: (fn) => listen?.("speedtest-progress", fn),
    }),

    /** The two events the pages send to the other window. */
    emit: Object.freeze({
      overlayConfig: (config) => emit?.("overlay-config", config),
      overlayError: (text) => emit?.("overlay-error", text),
    }),
  });
}

/** Desktop notifications, sent only while the user wants them and the desktop app can show them. `enabled()` reads
    the setting each time. */
function createNotifications({ commands, enabled, onError }) {
  const active = () => commands.available && enabled();
  return {
    active,
    send(title, body) {
      if (!active()) return;
      commands.notify(title, body)?.catch((e) => onError("Could not show desktop notification", e, { key: "desktop-notify", dedupeMs: 60_000 }));
    },
  };
}

if (typeof module !== "undefined") module.exports = { COMMANDS, EVENTS, createCommands, createNotifications };
