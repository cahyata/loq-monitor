// LOQ Monitor | Shared UI helpers
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* Small DOM and formatting helpers shared across the pages. */

var Ui = (() => {   // var, so a page that loads this file shares it with the scripts after it
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const pressed = (button, on) => { button.classList.toggle("on", on); button.setAttribute("aria-pressed", String(on)); };
  const rate = (b) => (b >= 1e6 ? (b / 1e6).toFixed(b >= 1e7 ? 0 : 1) + " MB/s" : Math.round(b / 1e3) + " KB/s");
  const speed = (v) => (v < 0.005 ? "0" : v < 10 ? v.toFixed(2) : v.toFixed(0)) + " MB/s";
  const noAccess = (what) => `Windows did not allow measuring ${what}. The sensor service needs administrator rights.`;
  const OLD_SERVICE = "No data. The sensor service that is running is older than this app. Update LOQ Monitor, or restart the service from the new install.";

  return { el, pressed, rate, speed, noAccess, OLD_SERVICE };
})();

if (typeof module !== "undefined") module.exports = Ui;   // for the tests, which run in Node
