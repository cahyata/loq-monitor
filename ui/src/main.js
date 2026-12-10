// LOQ Monitor | UI main script (connection, status line, alerts, settings, shortcuts)
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";


const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const fmt = (v, d = 0) => (v == null ? "--" : Number(v).toFixed(d));
const tempClass = (t) => Rules.temp(t, CFG);
const css = (name) => getComputedStyle(root).getPropertyValue(name).trim();

/* ---------- preferences (theme, FX) and limits ---------- */
const DEFAULTS = { ...Rules.LIMITS, hold: 10 }; // °C, °C, °C, seconds
const CFG = { ...DEFAULTS };
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};
/* temperature unit: every value is kept in °C and converted only for display */
let unit = store.get("unit", "C") === "F" ? "F" : "C";
const conv = (c, u = unit) => (u === "F" ? (c * 9) / 5 + 32 : c);
const unconv = (v, u = unit) => (u === "F" ? ((v - 32) * 5) / 9 : v);
const deg = () => "\u00B0" + unit;
const tf = (c, d = 0) => (c == null ? "--" : conv(c).toFixed(d));        // number in the chosen unit
const tdeg = (c, d = 0) => (c == null ? "--" : tf(c, d) + deg());         // number plus unit
function applyUnit() { document.querySelectorAll(".u-deg").forEach((e) => { e.textContent = deg(); }); }
function setUnit(u) {
  unit = u === "F" ? "F" : "C"; store.set("unit", unit); applyUnit();
  redraw();
}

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
let toastTimer = null;
function toast(msg) {
  const t = $("toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 1800);
}

function applyPrefs() {
  root.classList.toggle("light", wantsLight());
  root.classList.toggle("nofx", store.get("fx", "on") === "off");
  $("alertsOff").hidden = store.get("alerts", "on") === "on";     // the bar says so when notifications are off
}
systemLight.addEventListener("change", () => { if (themePref() === "system") showTheme(); });
applyPrefs(); applyUnit();
for (const k of Object.keys(DEFAULTS)) { const v = parseFloat(store.get("cfg." + k, "")); if (Number.isFinite(v)) CFG[k] = v; }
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
const ALERT_COOLDOWN_MS = 600_000;   // minimum gap between two notifications for one sensor
const ALERT_REARM_DELTA = 5;         // °C below the limit before the sensor can alert again
const alertState = {}, alertHeat = Heat.createTracker();
let lastTip = "";

function checkAlert(r, now) {
  const st = (alertState[r.key] ??= { sent: 0, armed: true });
  const since = alertHeat.since(r.key);
  if (since == null) {
    if (r.value == null || r.value < r.limit - ALERT_REARM_DELTA) st.armed = true;
    return;
  }
  if (st.armed && now - since >= CFG.hold * 1000 && now - st.sent >= ALERT_COOLDOWN_MS) {
    st.armed = false; st.sent = now;
    invoke("notify", { title: "LOQ Monitor: " + r.label + " is hot", body: `${r.label} reached ${tdeg(r.value)}` }).catch(() => {});
  }
}
function trayUpdate(s) {
  if (!invoke) return;
  const tip = `LOQ Monitor\nCPU ${tdeg(s.cpu.tempC)}   GPU ${tdeg(s.gpu.tempC)}`;
  if (tip !== lastTip) { lastTip = tip; invoke("set_tooltip", { text: tip }).catch(() => {}); }
  if (store.get("alerts", "on") !== "on") return;
  const now = Date.now(), readings = Rules.heatReadings(s, CFG);
  alertHeat.update(readings, now);
  readings.forEach((r) => checkAlert(r, now));
}

/* ---------- pinned sensors (favorites) ---------- */
const Pins = (() => {
  let list = [];
  try { const v = JSON.parse(store.get("pins", "[]")); if (Array.isArray(v)) list = v.filter((k) => typeof k === "string"); } catch { /* keep empty */ }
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
const heat = { snoozeUntil: 0, dismissed: {} }, heatSince = Heat.createTracker();
const duration = (ms) => { const m = Math.floor(ms / 60000); return m < 1 ? Math.floor(ms / 1000) + " s" : m < 60 ? m + " min" : Math.floor(m / 60) + " h " + (m % 60) + " min"; };
function heatUpdate(s) {
  const now = Date.now(), readings = Rules.heatReadings(s, CFG);
  heatSince.update(readings, now);
  const live = [];
  for (const r of readings) {
    const since = heatSince.since(r.key);
    if (since == null) { heat.dismissed[r.key] = false; continue; }
    if (!heat.dismissed[r.key] && now - since >= HEAT_AFTER_MS) live.push([r.key, `${r.label} ${tdeg(r.value)} for ${duration(now - since)}`]);
  }
  const show = live.length > 0 && now >= heat.snoozeUntil;
  $("heat").hidden = !show;
  if (show) $("heatMsg").textContent = "Running hot: " + live.map((x) => x[1]).join(", ") + ". Check airflow, power mode and dust.";
  heat.live = live.map((x) => x[0]);
  // The banner text changes every second, so it is not a live region. A screen reader hears it only
  // when the banner appears or the set of hot sensors changes.
  const sig = show ? heat.live.join() : "";
  if (sig !== heat.sig) {
    heat.sig = sig;
    $("announce").textContent = show ? "Running hot: " + live.map((x) => x[1].replace(/ for .*/, "")).join(", ") + "." : "";
  }
}
$("heatDismiss").onclick = () => { (heat.live ?? []).forEach((k) => { heat.dismissed[k] = true; }); $("heat").hidden = true; };
$("heatSnooze").onclick = () => { heat.snoozeUntil = Date.now() + SNOOZE_MS; $("heat").hidden = true; };

/* ---------- helper render ---------- */
function updateMini(s) {
  const t = (id, v) => { const e = $(id); e.textContent = tf(v) + "\u00B0"; e.className = "mv " + tempClass(v); };
  t("mCpu", s.cpu.tempC); t("mGpu", s.gpu.tempC);
  $("mCpuL").textContent = fmt(s.cpu.load) + "%";
  $("mGpuL").textContent = fmt(s.gpu.load) + "%";
  $("mRam").textContent = fmt(s.ram.loadPct) + "%";
  $("mMode").textContent = modeLabel(s.powerMode);
}

/* One line that says whether anything needs attention, so the answer does not hide in the log. */
function summaryOf(s) {
  const NAME = { cpu: "CPU", gpu: "GPU", hotspot: "GPU hotspot", ram: "RAM", vram: "VRAM", battery: "Battery" };
  const DRIVE = { temp: (f) => `${tf(f.value)}\u00B0`, fill: (f) => `${fmt(f.value)}% full`, life: (f) => `${fmt(f.value)}% life left`, spare: () => "spare blocks low" };
  const say = (f) => {
    if (f.part === "drive") return "SSD " + DRIVE[f.kind](f);
    if (f.part === "gpuLimit") return "GPU slowed (" + f.limit.label.toLowerCase() + ")";
    const temperature = f.part === "cpu" || f.part === "gpu" || f.part === "hotspot";
    return NAME[f.part] + " " + (temperature ? tf(f.value) + "\u00B0" : fmt(f.value) + "%");
  };
  const found = Rules.findings(s, CFG);
  const hot = found.filter((f) => f.level === "hot").map(say), watch = found.filter((f) => f.level === "warn").map(say);
  const parts = [];
  if (hot.length) parts.push("Hot or critical: " + hot.join(", "));
  if (watch.length) parts.push("Watch: " + watch.join(", "));
  const level = hot.length ? "hot" : watch.length ? "warn" : "ok";
  return { level, text: parts.join("  \u00B7  ") || "Everything is within normal range" };
}
function renderSummary(s) {
  const { level, text } = summaryOf(s);
  $("sumTag").textContent = level === "hot" ? "ATTENTION" : level === "warn" ? "WATCH" : "ALL NORMAL";
  $("sumTag").className = "tag " + level;
  $("sumText").textContent = text;
  $("sumText").title = text;     // the full message, in case it is clipped to two lines
}

const modeLabel = (code) => Rules.powerMode(code)?.toUpperCase() ?? "--";

/* ---------- every snapshot ---------- */
const Link = createLink({ WebSocket, fetch: (url) => fetch(url), setTimeout: (run, ms) => setTimeout(run, ms), clearTimeout: (id) => clearTimeout(id) });
let miniOn = false, lastSnapshot = null;
const Pages = createPages({ element: $, store, visible: () => !document.hidden && !miniOn });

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
let offlineTimer = null;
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
  if (on) { clearTimeout(offlineTimer); offlineTimer = null; showOffline(false); }
  else if (!offlineTimer) offlineTimer = setTimeout(() => showOffline(true), 3000); // brief drops stay quiet; reconnect attempts must not restart this timer
}
Link.start({ onSnapshot: receive, onState: setLink });
$("btnRetry").onclick = () => { $("offlineMsg").textContent = "Trying now…"; Link.retry(); };
$("btnStart").onclick = () => {
  if (!invoke) { $("offlineMsg").textContent = "Starting the service needs the desktop app."; return; }
  $("offlineMsg").textContent = "Starting the service…";
  invoke("start_service").then(() => { $("offlineMsg").textContent = "Service started. Reconnecting…"; setTimeout(() => $("btnRetry").click(), 2500); })
    .catch((e) => { $("offlineMsg").textContent = "Could not start it: " + e; });
};

/* ---------- settings dialog ---------- */
// Every control saves and applies as soon as it changes. A number that is not valid yet (for example half typed)
// is not saved, so the last good value stays in use, and the reason is shown once the field is left.
const dlg = $("settings");
const cfgIds = { warn: "cfgWarn", hot: "cfgHot", spot: "cfgSpot", hold: "cfgHold" };
const TEMP_KEYS = ["warn", "hot", "spot"];
// A message belongs to the tab that shows the control it is about, so switching tabs hides and shows it again.
const cfgMsgs = { general: "", alerts: "", power: "" };
const cfgTabs = ["general", "alerts", "power", "keys"];
const cfgFieldIds = [...Object.values(cfgIds), "cfgTariff"];
let cfgTabNow = "general";
const paintCfgErr = () => { $("cfgErr").textContent = cfgMsgs[cfgTabNow] ?? ""; };
function setCfgMsg(tab, msg) { cfgMsgs[tab] = msg; paintCfgErr(); }
/** Marks one field as the cause of an error, or clears its mark. */
function markCfgField(id, on) {
  const e = $(id);
  if (on) { e.setAttribute("aria-invalid", "true"); e.setAttribute("aria-describedby", "cfgErr"); }
  else { e.removeAttribute("aria-invalid"); e.removeAttribute("aria-describedby"); }
}
/** Marks the fields that cause the current error, and clears the mark on every other field. */
function markCfgFields(ids = []) {
  for (const id of cfgFieldIds) markCfgField(id, ids.includes(id));
}
/* the note beside RESET LIMITS, shown for a moment after the second click */
let resetMsgTimer = null;
function clearResetMsg() { clearTimeout(resetMsgTimer); resetMsgTimer = null; $("cfgResetMsg").textContent = ""; }
function showResetMsg() {
  clearResetMsg();
  $("cfgResetMsg").textContent = "Limits restored to defaults.";
  resetMsgTimer = setTimeout(clearResetMsg, 4000);
}
/** Clears every message and field mark, for a refill of the dialog. */
function clearCfgFeedback() {
  for (const k of Object.keys(cfgMsgs)) cfgMsgs[k] = "";
  markCfgFields(); clearResetMsg(); paintCfgErr();
}
const shownLimit = (k) => (TEMP_KEYS.includes(k) ? Math.round(conv(CFG[k], unit)) : CFG[k]);
function fillLimits() {
  document.querySelectorAll(".dlg-deg").forEach((e) => { e.textContent = "\u00B0" + unit; });
  for (const [k, id] of Object.entries(cfgIds)) $(id).value = shownLimit(k);
  paintThermal();
}
/** The scale the temperature limits are drawn on, in °C. */
const THERMAL_MIN = 30, THERMAL_MAX = 120;
/** Draws the normal, warm and hot zones and the three threshold marks. Values outside the scale are pinned to its ends. */
function paintThermal() {
  const pct = (c) => Math.max(0, Math.min(100, ((c - THERMAL_MIN) / (THERMAL_MAX - THERMAL_MIN)) * 100));
  const bar = $("thermalBar"), w = pct(CFG.warn), h = pct(CFG.hot), s = pct(CFG.spot);
  bar.style.setProperty("--w", w + "%");
  bar.style.setProperty("--h", h + "%");
  bar.style.setProperty("--s", s + "%");
  $("tScaleMin").textContent = tdeg(THERMAL_MIN);
  $("tScaleMax").textContent = tdeg(THERMAL_MAX);
  $("tWarmVal").textContent = tdeg(CFG.warn);
  $("tHotVal").textContent = tdeg(CFG.hot);
  $("tSpotVal").textContent = tdeg(CFG.spot);
  bar.setAttribute("aria-label", `Normal below ${tdeg(CFG.warn)}, warm up to ${tdeg(CFG.hot)}, hot above. GPU hotspot limit ${tdeg(CFG.spot)}.`);
}
function syncThemePills() {
  const on = themePref();
  document.querySelectorAll("[data-theme-opt]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.themeOpt === on)));
}
function syncUnitPills() {
  document.querySelectorAll("[data-unit-opt]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.unitOpt === unit)));
}
function fillCfg() {
  $("cfgKeys").checked = keysOn;
  $("cfgFx").checked = store.get("fx", "on") === "on"; $("cfgAlerts").checked = store.get("alerts", "on") === "on";
  syncThemePills(); syncUnitPills();
  fillLimits();
  $("cfgTariff").value = store.get("tariff", ""); fillCurrency();
  clearCfgFeedback();
  fillStartup();
}

// Windows holds this choice, not localStorage, because Task Manager can change it too.
const autostart = window.__TAURI__?.autostart;
/** Shows whether Windows starts the app at sign in. The box stays disabled until that is known. */
async function fillStartup() {
  const box = $("cfgStartup");
  // Without the desktop app there is nothing to switch, so the row says why.
  $("cfgStartupNote").textContent = autostart ? "Opens in the tray when you sign in to Windows" : "Only available in the desktop app";
  box.disabled = true;
  if (!autostart) return;
  try { box.checked = await autostart.isEnabled(); box.disabled = false; }
  catch (e) { setCfgMsg("general", "Could not read the startup setting: " + e); }
}
$("cfgStartup").onchange = async () => {
  const box = $("cfgStartup"), on = box.checked;
  box.disabled = true;
  let failed = "";
  try { await (on ? autostart.enable() : autostart.disable()); }
  catch (e) { failed = "Could not change the startup setting: " + e; }
  await fillStartup();
  setCfgMsg("general", failed);
};

/** Saves the four limits when they make sense together. Returns the reason and the fields to blame when they do not. */
function saveLimits() {
  const v = {}, bad = [];
  for (const [k, id] of Object.entries(cfgIds)) {
    const n = parseFloat($(id).value);
    if (!Number.isFinite(n)) { bad.push(id); continue; }
    // An untouched field keeps its exact value, so rounding in \u00B0F does not move it.
    v[k] = n === shownLimit(k) ? CFG[k] : TEMP_KEYS.includes(k) ? Math.round(unconv(n, unit) * 10) / 10 : n;   // stored in \u00B0C
  }
  if (bad.length) return { msg: "Fill in every field with a number.", ids: bad };
  for (const [k, id] of Object.entries(cfgIds)) {
    if (TEMP_KEYS.includes(k) ? v[k] < 30 || v[k] > 120 : v[k] < 0 || v[k] > 300) bad.push(id);
  }
  if (bad.length) return { msg: "Limits must be 30 to 120 \u00B0C (86 to 248 \u00B0F) and the delay 0 to 300 s.", ids: bad };
  if (v.warn >= v.hot) return { msg: "Warm must be lower than Hot.", ids: ["cfgWarn", "cfgHot"] };
  if (Object.keys(v).some((k) => v[k] !== CFG[k])) {
    Object.assign(CFG, v);
    for (const k of Object.keys(v)) store.set("cfg." + k, String(v[k]));
    Object.keys(alertState).forEach((k) => delete alertState[k]);
    paintThermal();
    redraw();
  }
  return { msg: "", ids: [] };
}
for (const id of Object.values(cfgIds)) {
  // While typing, an error is only cleared once every field is valid, never raised.
  $(id).oninput = () => {
    clearResetMsg();
    const r = saveLimits();
    if (!r.msg) { Object.values(cfgIds).forEach((i) => markCfgField(i, false)); setCfgMsg("alerts", ""); }
  };
  $(id).onchange = () => {
    const r = saveLimits();
    markCfgFields(r.ids);
    setCfgMsg("alerts", r.msg);
  };
}

document.querySelectorAll("[data-theme-opt]").forEach((b) => {
  b.onclick = () => { store.set("theme", b.dataset.themeOpt); syncThemePills(); showTheme(b); };
});
document.querySelectorAll("[data-unit-opt]").forEach((b) => {
  b.onclick = () => { setUnit(b.dataset.unitOpt); syncUnitPills(); fillLimits(); markCfgFields(); setCfgMsg("alerts", ""); };
});
$("cfgFx").onchange = () => { store.set("fx", $("cfgFx").checked ? "on" : "off"); applyPrefs(); redraw(); };
$("cfgAlerts").onchange = () => { store.set("alerts", $("cfgAlerts").checked ? "on" : "off"); applyPrefs(); redraw(); };
$("cfgKeys").onchange = () => { keysOn = $("cfgKeys").checked; store.set("keys", keysOn ? "on" : "off"); };
$("cfgTariff").oninput = () => {
  const e = $("cfgTariff"), tariff = e.value.trim();
  if (e.validity.badInput || (tariff !== "" && !(parseFloat(tariff) >= 0))) {
    markCfgField("cfgTariff", true);
    setCfgMsg("power", "The electricity price must be a number, or empty."); return;
  }
  markCfgField("cfgTariff", false);
  setCfgMsg("power", ""); store.set("tariff", tariff); redraw();
};
/** The stored currency is a code from the list, or any other text, which shows in the symbol field. */
function fillCurrency() {
  const cur = store.get("currency", ""), code = cur.toUpperCase();
  const listed = [...$("cfgCurrency").options].some((o) => o.value === code);
  $("cfgCurrency").value = listed ? code : "custom";
  $("cfgSymbol").hidden = listed;
  $("cfgSymbol").value = listed ? "" : cur;
}
$("cfgCurrency").onchange = () => {
  const choice = $("cfgCurrency").value, own = choice === "custom";
  $("cfgSymbol").hidden = !own;
  if (own) $("cfgSymbol").focus();
  store.set("currency", own ? $("cfgSymbol").value.trim() : choice); redraw();
};
$("cfgSymbol").oninput = () => { store.set("currency", $("cfgSymbol").value.trim()); redraw(); };
confirmTwice($("cfgReset"), "CLICK AGAIN TO RESET", () => {
  Object.assign(CFG, DEFAULTS);
  for (const k of Object.keys(DEFAULTS)) store.set("cfg." + k, String(DEFAULTS[k]));
  Object.keys(alertState).forEach((k) => delete alertState[k]);
  fillLimits(); markCfgFields(); setCfgMsg("alerts", ""); showResetMsg(); redraw();
});

/* ---------- the dialogs' tabs ---------- */
const cfgPart = (name, kind) => $(kind + name[0].toUpperCase() + name.slice(1));
function showCfgTab(name) {
  if (!cfgTabs.includes(name)) name = "general";
  cfgTabNow = name;
  for (const t of cfgTabs) {
    const on = t === name, b = cfgPart(t, "cfgTab");
    b.setAttribute("aria-selected", String(on));
    b.tabIndex = on ? 0 : -1;
    cfgPart(t, "cfgPanel").hidden = !on;
  }
  paintCfgErr();
}
/** Opens Settings on a tab, and on a control when one is named (the price from Stats does that). */
function openSettings(tab = "general", focusId) {
  fillCfg();
  showCfgTab(tab);
  if (!dlg.open) dlg.showModal();
  const target = focusId && $(focusId);
  if (target) { target.focus(); try { target.select(); } catch { /* a number field cannot be selected */ } }
}
$("cfgTabs").onclick = (e) => {
  const b = e.target.closest("button[data-tab]");
  if (b) showCfgTab(b.dataset.tab);
};
$("cfgTabs").onkeydown = (e) => {
  const i = cfgTabs.indexOf(document.activeElement?.dataset?.tab);
  if (i < 0) return;
  const step = { ArrowRight: 1, ArrowLeft: -1, Home: -i, End: cfgTabs.length - 1 - i }[e.key];
  if (step == null) return;
  e.preventDefault();
  const next = cfgTabs[(i + step + cfgTabs.length) % cfgTabs.length];
  showCfgTab(next);
  cfgPart(next, "cfgTab").focus();
};
$("btnSettings").onclick = () => openSettings("general");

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
  } catch (e) { console.error(e); }
  redraw();
}
$("btnMini").onclick = () => setMini(true);
$("btnFull").onclick = () => setMini(false);

/* ---------- custom title bar (window has no native frame) ---------- */
(() => {
  const w = window.__TAURI__?.window?.getCurrentWindow?.();
  if (!w) { $("titlebar").hidden = true; return; }
  $("wMin").onclick = () => w.minimize();
  $("wMax").onclick = () => w.toggleMaximize();
  $("wClose").onclick = () => w.close(); // hides to tray (see lib.rs)
})();

/* ---------- keyboard shortcuts ---------- */
let keysOn = store.get("keys", "on") === "on";   // single-key shortcuts can be turned off (WCAG 2.1.4)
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
