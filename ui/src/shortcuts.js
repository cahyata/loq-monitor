// LOQ Monitor | Keyboard shortcuts
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* Which action a key press asks for. main.js carries it out. Tests: ui/test/shortcuts.test.js. */

const Shortcuts = (() => {
  const ACTIONS = { m: "mini", o: "overlay", "/": "search", f: "search", t: "theme", u: "unit", s: "settings", "?": "help", h: "help" };
  const typing = (t) => !!t && (t.isContentEditable || ["INPUT", "SELECT", "OPTION", "TEXTAREA"].includes(t.tagName));   // an open drop-down focuses its options
  /** `e` is a keydown event. `enabled` says single-key shortcuts are on (they can be turned off, WCAG 2.1.4), `blocked`
      that a dialog is open or a hotkey is being captured, `mini` that the window is in mini mode, where only M and Esc
      work, and `pageFor(key)` names the page a key opens. Returns { action, page } or null. */
  function actionFor(e, { enabled, blocked, mini, pageFor }) {
    if (!enabled || blocked || e.ctrlKey || e.altKey || e.metaKey || typing(e.target)) return null;
    const key = e.key.toLowerCase();
    if (key === "escape") return mini ? { action: "mini" } : null;
    if (key === "m") return { action: "mini" };
    if (mini) return null;
    const page = pageFor(key);
    if (page) return { action: "page", page };
    return Object.hasOwn(ACTIONS, key) ? { action: ACTIONS[key] } : null;
  }
  return { actionFor };
})();

if (typeof module !== "undefined") module.exports = Shortcuts;   // for the tests, which run in Node
