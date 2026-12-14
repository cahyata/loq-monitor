// LOQ Monitor | UI main script (connection, status line, alerts, shortcuts)
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";


const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const fmt = (v, d = 0) => (v == null ? "--" : Number(v).toFixed(d));
const tempClass = (t) => Rules.temp(t, CFG);
const css = (name) => getComputedStyle(root).getPropertyValue(name).trim();

/* ---------- notifications, global crash guards ---------- */
const Notifier = Ui.createNotifier({ host: $("errToasts"), toastEl: $("toast") });
function toast(msg) { Notifier.info(msg); }
function notifyError(title, err, opts) { return Notifier.error(title, err, opts); }

addEventListener("error", (e) => {
  notifyError("Unexpected error", e.error ?? e.message ?? "Script error", { sticky: true });
});
addEventListener("unhandledrejection", (e) => {
  notifyError("Unexpected error", e.reason, { sticky: true });
});
OvMetrics.setErrorHandler(notifyError);

/* ---------- preferences (theme, FX) and limits ---------- */
/* prefs.js owns storage, the temperature unit and the Limits. These aliases keep the other page files working. */
const prefs = createPrefs({
  storage: {
    getItem: (k) => localStorage.getItem(k),
    setItem: (k, v) => localStorage.setItem(k, v),
  },
  onError: (op, _key, err) => notifyError(
    op === "save" ? "Could not save your settings" : "Could not read saved settings",
    err,
    { key: "prefs:" + op, level: op === "read" ? "warn" : "error" },
  ),
});
const DEFAULTS = prefs.DEFAULTS;
const CFG = prefs.cfg;                   // shared object: prefs mutates it in place, the pages read it
const store = prefs.store;
const conv = prefs.conv, unconv = prefs.unconv, deg = prefs.deg;
const tf = prefs.temp, tdeg = prefs.tempWithUnit;
let unit = prefs.unit();                 // kept in sync from prefs.onChange below
function setUnit(u) { prefs.setUnit(u); }
function applyUnit() { document.querySelectorAll(".u-deg").forEach((e) => { e.textContent = deg(); }); }

/* theme: "system" follows the operating system, otherwise dark or light */
const THEME_LABEL = { system: "AUTO", dark: "DARK", light: "LIGHT" };
const themePref = () => { const t = store.get("theme", "system"); return t in THEME_LABEL ? t : "system"; };
const systemLight = matchMedia("(prefers-color-scheme: light)");
const wantsLight = () => { const t = themePref(); return t === "light" || (t === "system" && systemLight.matches); };
/* A new theme grows as a circle from the clicked button, or from the middle of the window when there is none (the T key, a change in
   Windows). It switches at once with visual effects off, when the system asks for less motion, or when the colours stay the same. */
function showTheme(button) {
  const apply = () => { applyPrefs(); redraw(); };
  if (!document.startViewTransition || calm.matches || root.classList.contains("nofx") || wantsLight() === root.classList.contains("light")) {
    apply(); return;
  }
  const box = button?.getBoundingClientRect();
  const x = box ? box.left + box.width / 2 : innerWidth / 2, y = box ? box.top + box.height / 2 : innerHeight / 2;
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));   // reaches the farthest corner
  document.startViewTransition(apply).ready.then(() => {
    root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 500, easing: "ease-in-out", pseudoElement: "::view-transition-new(root)" });
  }, () => {});   // the browser skipped the animation, for example in a hidden window; the theme still changes
}
function cycleTheme() {
  const order = ["system", "dark", "light"];
  store.set("theme", order[(order.indexOf(themePref()) + 1) % 3]);
  showTheme();
  toast("Theme: " + THEME_LABEL[themePref()]);
}

/** A button that throws something away acts on the second click. The first one asks, for four seconds. */
function confirmTwice(button, question, action) {
  const label = button.textContent;
  let armed = null;
  const disarm = () => { clearTimeout(armed); armed = null; button.textContent = label; };
  button.onclick = () => {
    if (!armed) { button.textContent = question; armed = setTimeout(disarm, 4000); return; }
    disarm();
    action();
  };
}

/* a short message for actions that no longer have a visible button (keyboard shortcuts) */
/* toast() and notifyError() are defined above via Ui.createNotifier. */

function applyPrefs() {
  root.classList.toggle("light", wantsLight());
  root.classList.toggle("nofx", store.get("fx", "on") === "off");
  $("alertsOff").hidden = store.get("alerts", "on") === "on";     // the bar says so when notifications are off
}
systemLight.addEventListener("change", () => { if (themePref() === "system") showTheme(); });
applyPrefs(); applyUnit();
addEventListener("load", () => scrollTo(0, 0));

/* save resources: the grid stops while the window is unfocused */
const syncIdle = () => root.classList.toggle("idle", !document.hasFocus());
addEventListener("focus", syncIdle); addEventListener("blur", syncIdle); syncIdle();

/* The blink is a class flipped twice a second, not a CSS animation (see style.css). It stops while the window is hidden. */
setInterval(() => { if (!document.hidden) root.classList.toggle("blink-off"); }, 600);
/* The moving grid is stepped from a timer. About ten frames a second cost an eighth of a 60 Hz CSS animation. It stands still while the
   window has no focus or is hidden, on battery power, with visual effects off, or when the system asks for less motion. */
const gridEl = $("grid"), calm = matchMedia("(prefers-reduced-motion: reduce)");
let gridStep = 0, onBattery = false;
setInterval(() => {
  if (document.hidden || onBattery || calm.matches || root.classList.contains("nofx") || root.classList.contains("idle")) return;
  gridStep = (gridStep + 1) % 16;   // 16 steps of 3 px make one 48 px cell, so the loop has no jump
  gridEl.style.transform = `rotateX(58deg) translate3d(0, ${gridStep * 3}px, 0)`;
}, 100);
setInterval(() => { $("clock").textContent = new Date().toLocaleTimeString("en-GB", { hour12: false }); }, 1000);

/* ---------- tray tooltip and critical-temperature alerts ---------- */
// Outside Tauri (plain browser) there is no invoke, and both features do nothing.
const invoke = window.__TAURI__?.core?.invoke;
const commands = createCommands({
  invoke,
  listen: (name, fn) => window.__TAURI__?.event?.listen(name, fn),
  emit: (name, payload) => window.__TAURI__?.event?.emit(name, payload),
});
const ALERT_COOLDOWN_MS = 600_000;   // minimum gap between two notifications for one sensor
const ALERT_REARM_DELTA = 5;         // °C below the limit before the sensor can alert again
const alerts = Heat.alerts({ holdMs: () => CFG.hold * 1000, cooldownMs: ALERT_COOLDOWN_MS, rearmDelta: ALERT_REARM_DELTA });
let lastTip = "";
/* A change of unit or Limits redraws the latest snapshot; new Limits also let the alerts arm again. */
prefs.onChange((kind) => {
  if (kind === "limits") {
    alerts.reset();
    Settings.paintThermal();
  }
  unit = prefs.unit();
  applyUnit();
  redraw();
});

function trayUpdate(s) {
  if (!invoke) return;
  const tip = `LOQ Monitor\nCPU ${tdeg(s.cpu.tempC)}   GPU ${tdeg(s.gpu.tempC)}`;
  if (tip !== lastTip) {
    lastTip = tip;
    commands.setTooltip(tip).catch((e) => notifyError("Could not update tray tooltip", e, { key: "tray-tooltip", level: "warn", dedupeMs: 60_000 }));
  }
  if (store.get("alerts", "on") !== "on") return;
  const now = Date.now(), readings = Rules.heatReadings(s, CFG);
  for (const r of alerts.update(readings, now)) {
    commands.notify("LOQ Monitor: " + r.label + " is hot", `${r.label} reached ${tdeg(r.value)}`)
      .catch((e) => notifyError("Could not show desktop notification", e, { key: "desktop-notify", dedupeMs: 60_000 }));
  }
}

/* ---------- pinned sensors (favorites) ---------- */
const Pins = (() => {
  let list = [];
  try { const v = JSON.parse(store.get("pins", "[]")); if (Array.isArray(v)) list = v.filter((k) => typeof k === "string"); }
  catch (e) { notifyError("Could not load favorite sensors", e, { key: "pins-parse", level: "warn" }); }
  return {
    key: (h, x) => h.name + "|" + x.type + "|" + x.name,
    has: (k) => list.includes(k),
    toggle(k) { list = list.includes(k) ? list.filter((x) => x !== k) : [...list, k]; store.set("pins", JSON.stringify(list)); },
    resolve(s) {
      const out = [];
      for (const k of list) {
        const [hn, type, ...rest] = k.split("|"), name = rest.join("|");
        const h = (s.hardware ?? []).find((z) => z.name === hn);
        const x = h?.sensors.find((z) => z.type === type && z.name === name);
        if (x) out.push({ key: k, hw: h.name, source: h, x });
      }
      return out;
    },
  };
})();
/* ---------- sustained-heat banner ---------- */
const HEAT_AFTER_MS = 30_000, SNOOZE_MS = 1_800_000;
const banner = Heat.banner({ afterMs: HEAT_AFTER_MS, snoozeMs: SNOOZE_MS });
const duration = (ms) => { const m = Math.floor(ms / 60000); return m < 1 ? Math.floor(ms / 1000) + " s" : m < 60 ? m + " min" : Math.floor(m / 60) + " h " + (m % 60) + " min"; };
function heatUpdate(s) {
  const now = Date.now(), readings = Rules.heatReadings(s, CFG);
  const d = banner.update(readings, now);
  $("heat").hidden = !d.show;
  if (d.show) $("heatMsg").textContent = "Running hot: " + d.hot.map((h) => `${h.label} ${tdeg(h.value)} for ${duration(now - h.since)}`).join(", ") + ". Check airflow, power mode and dust.";
  // The banner text changes every second, so it is not a live region. A screen reader hears it only
  // when the banner appears or the set of hot sensors changes.
  if (d.announce) $("announce").textContent = d.show ? "Running hot: " + d.hot.map((h) => `${h.label} ${tdeg(h.value)}`).join(", ") + "." : "";
}
$("heatDismiss").onclick = () => { banner.dismiss(); $("heat").hidden = true; };
$("heatSnooze").onclick = () => { banner.snooze(Date.now()); $("heat").hidden = true; };

/* ---------- helper render ---------- */
function updateMini(s) {
  const t = (id, v) => { const e = $(id); e.textContent = tf(v) + "\u00B0"; e.className = "mv " + tempClass(v); };
  t("mCpu", s.cpu.tempC); t("mGpu", s.gpu.tempC);
  $("mCpuL").textContent = fmt(s.cpu.load) + "%";
  $("mGpuL").textContent = fmt(s.gpu.load) + "%";
  $("mRam").textContent = fmt(s.ram.loadPct) + "%";
  $("mMode").textContent = modeLabel(s.powerMode);
}

function renderSummary(s) {
  const { level, text } = Rules.summary(s, CFG, { temp: tf, pct: fmt });
  $("sumTag").textContent = level === "hot" ? "ATTENTION" : level === "warn" ? "WATCH" : "ALL NORMAL";
  $("sumTag").className = "tag " + level;
  $("sumText").textContent = text;
  $("sumText").title = text;     // the full message, in case it is clipped to two lines
}

const modeLabel = (code) => Rules.powerMode(code)?.toUpperCase() ?? "--";

/* ---------- every snapshot ---------- */
const Link = createLink({ WebSocket, fetch: (url) => fetch(url), setTimeout: (run, ms) => setTimeout(run, ms), clearTimeout: (id) => clearTimeout(id) });
let miniOn = false, lastSnapshot = null;
const Pages = createPages({
  element: $,
  store,
  visible: () => !document.hidden && !miniOn,
  onError: (id, hook, err) => notifyError(`The ${id} page hit an error`, err, { key: `page:${id}:${hook}` }),
});

/** What belongs to no single page: tray, alerts, the heat banner, the power mode, the status line and mini mode. */
function drawStatus(s) {
  trayUpdate(s); // runs while the window is hidden in the tray
  heatUpdate(s);
  if (document.hidden) return;
  $("mode").textContent = modeLabel(s.powerMode);
  if (miniOn) updateMini(s); else renderSummary(s);
}
function receive(s) {
  lastSnapshot = s;
  onBattery = s.battery?.acOnline === false;
  Pages.update(s);
  drawStatus(s);
}
/** Draws the latest snapshot again, after a change of settings, theme or window mode. */
function redraw() {
  if (!lastSnapshot) return;
  drawStatus(lastSnapshot);
  Pages.draw();
}

/* ---------- connection state, offline screen ---------- */
let offlineTimer = null, wasOnline = false, droppedOnce = false;
function showOffline(show) {
  const was = !$("offline").hidden;
  $("offline").hidden = !show;
  $("shell").inert = show;                         // the pages behind the overlay cannot take focus
  if (show && !was) $("btnStart").focus();
  if (!show && was) $("btnSettings").focus({ preventScroll: true });
}
function setLink(on) {
  const b = $("link");
  b.textContent = on ? "ONLINE" : "OFFLINE";
  b.className = on ? "on" : "";
  $("sub").textContent = on ? "HARDWARE MONITOR" : "WAITING FOR SERVICE…";
  if (on) {
    if (droppedOnce) { toast("Reconnected to the sensor service"); droppedOnce = false; }
    wasOnline = true;
    clearTimeout(offlineTimer); offlineTimer = null; showOffline(false);
  } else {
    if (wasOnline && !droppedOnce) {
      droppedOnce = true;
      notifyError("Lost connection to the sensor service", "Reconnecting automatically", { key: "ws-drop", level: "warn" });
    }
    if (!offlineTimer) offlineTimer = setTimeout(() => showOffline(true), 3000); // brief drops stay quiet; reconnect attempts must not restart this timer
  }
}
Link.start({
  onSnapshot: receive,
  onState: setLink,
  onError: ({ kind, error }) => {
    if (kind === "snapshot") notifyError("Could not read sensor data from the service", error, { key: "ws-snapshot" });
    else if (kind === "ws-connect") notifyError("Could not connect to the sensor service", error, { key: "ws-connect" });
    else if (kind === "ws-send") notifyError("Could not send command to the sensor service", error, { key: "ws-send" });
    else if (kind === "ws" && wasOnline) notifyError("Sensor service connection error", error, { key: "ws-error", level: "warn" });
  },
});
$("btnRetry").onclick = () => { $("offlineMsg").textContent = "Trying now…"; Link.retry(); };
$("btnStart").onclick = () => {
  if (!invoke) { $("offlineMsg").textContent = "Starting the service needs the desktop app."; return; }
  $("offlineMsg").textContent = "Starting the service…";
  commands.startService().then(() => { $("offlineMsg").textContent = "Service started. Reconnecting…"; setTimeout(() => $("btnRetry").click(), 2500); })
    .catch((e) => {
      $("offlineMsg").textContent = "Could not start it: " + Ui.errorText(e);
      notifyError("Could not start the sensor service", e, { dedupeMs: 0 });
    });
};

commands.on.appError((e) => {
  notifyError("Application error", e.payload, { dedupeMs: 5000 });
})?.catch((e) => notifyError("Could not listen for application errors", e, { key: "listen-app-error", level: "warn" }));
commands.on.overlayError((e) => {
  notifyError("Game overlay error", e.payload, { dedupeMs: 10_000 });
})?.catch((e) => notifyError("Could not listen for overlay errors", e, { key: "listen-overlay-error", level: "warn" }));

/* ---------- mini mode: small always-on-top window ---------- */
let fullSize = null;
async function setMini(on) {
  const T = window.__TAURI__, w = T?.window?.getCurrentWindow?.();
  miniOn = on; root.classList.toggle("mini", on);
  if (!w) return;
  const LS = T.dpi?.LogicalSize ?? T.window?.LogicalSize;
  try {
    if (on) {
      fullSize = { w: innerWidth, h: innerHeight };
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
    console.error(e);
    notifyError("Could not resize window for mini mode", e, { dedupeMs: 0 });
  }
  redraw();
}
$("btnMini").onclick = () => setMini(true);
$("btnFull").onclick = () => setMini(false);

/* ---------- custom title bar (window has no native frame) ---------- */
(() => {
  const w = window.__TAURI__?.window?.getCurrentWindow?.();
  if (!w) { $("titlebar").hidden = true; return; }
  $("wMin").onclick = () => w.minimize().catch((e) => notifyError("Could not minimize window", e, { dedupeMs: 0 }));
  $("wMax").onclick = () => w.toggleMaximize().catch((e) => notifyError("Could not resize window", e, { dedupeMs: 0 }));
  $("wClose").onclick = () => w.close().catch((e) => notifyError("Could not close window", e, { dedupeMs: 0 })); // hides to tray (see lib.rs)
})();

/* ---------- keyboard shortcuts ---------- */
let keysOn = store.get("keys", "on") === "on";   // single-key shortcuts can be turned off (WCAG 2.1.4)
const getKeysOn = () => keysOn;          // the dialog reads and writes this through these two functions
const setKeysOn = (on) => { keysOn = on; };
const typing = (t) => t && (t.isContentEditable || ["INPUT", "SELECT", "OPTION", "TEXTAREA"].includes(t.tagName));   // an open drop-down focuses its options
addEventListener("keydown", (e) => {
  if (!keysOn || window.__capturing || e.ctrlKey || e.altKey || e.metaKey || typing(e.target) || document.querySelector("dialog[open]")) return;
  const k = e.key.toLowerCase();
  if (k === "escape" && miniOn) { setMini(false); return; }
  if (k === "m") { setMini(!miniOn); return; }
  if (miniOn) return;
  const page = Pages.byKey(k);
  if (page) Pages.show(page);
  else if (k === "o") OverlayUI.toggle();
  else if (k === "/" || k === "f") { Pages.show("hardware"); Hardware.select("sensors"); $("dfilter").focus(); e.preventDefault(); }
  else if (k === "t") cycleTheme();
  else if (k === "u") { setUnit(unit === "C" ? "F" : "C"); toast("Unit: \u00B0" + unit); }
  else if (k === "s") $("btnSettings").click();
  else if (k === "?" || k === "h") $("help").showModal();
});
$("helpClose").onclick = () => $("help").close();

/* ---------- close a dialog by clicking outside it ---------- */
for (const d of [$("settings"), $("help")]) {
  d.addEventListener("click", (e) => {
    if (e.target !== d) return;   // a control inside, also when pressed with the keyboard (which reports position 0, 0)
    const r = d.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
  });
}

/* ---------- no browser context menu ---------- */
// The right-click menu (Back, Reload, Inspect) does not belong in an app. Text fields keep it so Paste works.
addEventListener("contextmenu", (e) => { if (!e.target.closest?.('input[type="text"], input[type="search"], input[type="number"], textarea')) e.preventDefault(); });

/* ---------- shared context for the page scripts ---------- */
/* main.js is a classic script, so its top-level names are still reachable as globals. The page scripts read
   them only through App, and each one lists the names it uses in its header, so its dependencies are explicit. `unit` and `openSettings` are getters:
   the first changes with the temperature preference, the second is declared later by settings.js. */
const App = Object.freeze({
  $, CFG, store, conv, unconv, deg, tf, tdeg,
  get unit() { return unit; },
  invoke, commands, notifyError, toast, Link, Pages, modeLabel, confirmTwice,
  get openSettings() { return openSettings; },
  fmt, tempClass, css, prefs, setUnit, applyUnit, showTheme, cycleTheme, themePref, applyPrefs,
  getKeysOn, setKeysOn, Pins, redraw,
});
