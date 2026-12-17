// LOQ Monitor | Mini mode
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* Mini mode: a small always-on-top window. The Tauri object and the window size are passed in, so the tests can use
   stand-ins; outside the desktop app only the layout changes. Tests: ui/test/mini.test.js. */

/** `changed()` paints again after a switch; `onError(err)` reports a window that would not resize. */
function createMiniMode({ root, tauri, size, changed, onError }) {
  let on = false, fullSize = null, queue = Promise.resolve();
  /* A switch takes several awaited window calls, so two quick presses must not interleave them: each switch
     waits for the one before it. */
  const set = (next) => {
    const run = queue.then(() => apply(next));
    queue = run.catch(() => {});
    return run;
  };
  async function apply(next) {
    const w = tauri?.window?.getCurrentWindow?.();
    // The full size is only worth keeping on the way in; a second "on" would store the mini size instead.
    const keepSize = next && !on;
    on = next; root.classList.toggle("mini", next);
    if (!w) { changed(); return; }
    const LS = tauri.dpi?.LogicalSize ?? tauri.window?.LogicalSize;
    try {
      if (next) {
        if (keepSize) { const { width, height } = size(); fullSize = { w: width, h: height }; }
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
