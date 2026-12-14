// LOQ Monitor | Mini mode
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* Mini mode: a small always-on-top window. The Tauri object and the window size are passed in, so the tests can use
   stand-ins; outside the desktop app only the layout changes. Tests: ui/test/mini.test.js. */

/** `changed()` paints again after a switch; `onError(err)` reports a window that would not resize. */
function createMiniMode({ root, tauri, size, changed, onError }) {
  let on = false, fullSize = null;
  async function set(next) {
    const w = tauri?.window?.getCurrentWindow?.();
    on = next; root.classList.toggle("mini", next);
    if (!w) { changed(); return; }
    const LS = tauri.dpi?.LogicalSize ?? tauri.window?.LogicalSize;
    try {
      if (next) {
        const { width, height } = size();
        fullSize = { w: width, h: height };
        await w.unmaximize();
        await w.setMinSize(new LS(220, 150));
        await w.setSize(new LS(280, 190));
        await w.setAlwaysOnTop(true);
      } else {
        await w.setAlwaysOnTop(false);
        await w.setMinSize(new LS(760, 560));
        await w.setSize(new LS(fullSize?.w ?? 1040, fullSize?.h ?? 780));
      }
    } catch (e) {
      onError(e);
    }
    changed();
  }
  return { on: () => on, set };
}

if (typeof module !== "undefined") module.exports = { createMiniMode };   // for the tests, which run in Node
