// LOQ Monitor | Theme and visual effects
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* Shows the theme and the visual effects the user chose. prefs.js holds the choice. The window and the document are
   passed in, so the tests can use stand-ins. Tests: ui/test/theme.test.js. */

/** `systemLight` and `calm` are media query lists; `redraw` paints the pages again; `toast` shows a short message. */
function createTheme({ prefs, document, systemLight, calm, size, redraw, toast }) {
  const root = document.documentElement;
  const LABEL = { system: "AUTO", dark: "DARK", light: "LIGHT" };
  const wantsLight = () => { const t = prefs.theme(); return t === "light" || (t === "system" && systemLight.matches); };
  /** Sets the classes of the page from the preferences. The title bar says so when notifications are off. */
  function apply() {
    root.classList.toggle("light", wantsLight());
    root.classList.toggle("nofx", !prefs.isOn("fx"));
    document.getElementById("alertsOff").hidden = prefs.isOn("alerts");
  }
  /* A new theme grows as a circle from the clicked button, or from the middle of the window when there is none (the T
     key, a change in Windows). It switches at once with visual effects off, when the system asks for less motion, or
     when the colours stay the same. */
  function show(button) {
    const paint = () => { apply(); redraw(); };
    if (!document.startViewTransition || calm.matches || root.classList.contains("nofx") || wantsLight() === root.classList.contains("light")) {
      paint(); return;
    }
    const box = button?.getBoundingClientRect(), { width, height } = size();
    const x = box ? box.left + box.width / 2 : width / 2, y = box ? box.top + box.height / 2 : height / 2;
    const radius = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));   // reaches the farthest corner
    document.startViewTransition(paint).ready.then(() => {
      root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 500, easing: "ease-in-out", pseudoElement: "::view-transition-new(root)" });
    }, () => {});   // the browser skipped the animation, for example in a hidden window; the theme still changes
  }
  function cycle() {
    prefs.nextTheme();
    show();
    toast("Theme: " + LABEL[prefs.theme()]);
  }
  systemLight.addEventListener("change", () => { if (prefs.theme() === "system") show(); });
  return { apply, show, cycle };
}

if (typeof module !== "undefined") module.exports = { createTheme };   // for the tests, which run in Node
