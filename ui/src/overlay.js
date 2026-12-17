// LOQ Monitor | Game overlay window script
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* Runs inside the transparent overlay window. It makes its own link to the sensor service,
   draws the readings chosen in the app, and tells the Rust side how big its content is so the
   window fits it and sits in the chosen corner. */

const Link = createLink({ WebSocket, fetch: (url) => fetch(url), setTimeout: (run, ms) => setTimeout(run, ms), clearTimeout: (id) => clearTimeout(id) });
const commands = createCommands({
  invoke: window.__TAURI__?.core?.invoke,
  listen: (name, fn) => window.__TAURI__?.event?.listen(name, fn),
  emit: (name, payload) => window.__TAURI__?.event?.emit(name, payload),
});
const wrap = document.getElementById("ovWrap");
const box = document.getElementById("ov");
const errEl = document.getElementById("ovErr");
let sentW = 0, sentH = 0;
let errTimer = null, errSource = null;   // errSource: where the shown error came from, so only its own cure clears it
const lastErrAt = new Map();

function showErr(text, ttl = 10_000, source = null) {
  errSource = source;
  errEl.textContent = "ERROR: " + text;
  errEl.hidden = false;
  fit();
  clearTimeout(errTimer);
  if (ttl > 0) errTimer = setTimeout(() => { errEl.hidden = true; fit(); }, ttl);
}
/** Hides the error, but with a `source` only when that source raised the shown one. */
function clearErr(source) {
  if (errEl.hidden || (source && errSource !== source)) return;
  clearTimeout(errTimer);
  errEl.hidden = true;
  fit();
}
function reportOverlayError(title, err, { key, dedupeMs = 15_000, ttl = 10_000, source = null } = {}) {
  const detail = err !== undefined ? Ui.errorText(err, "") : "";
  const text = detail && !String(title).toLowerCase().includes(detail.toLowerCase()) ? `${title}: ${detail}` : String(title);
  const k = key ?? text;
  const now = Date.now();
  if (dedupeMs > 0 && now - (lastErrAt.get(k) ?? 0) < dedupeMs) return;
  lastErrAt.set(k, now);
  console.error(text, err);
  showErr(text, ttl, source);
  commands.emit.overlayError(text)?.catch(() => {});
}

addEventListener("error", (e) => reportOverlayError("Overlay script error", e.error ?? e.message ?? "Unknown error", { ttl: 0 }));
addEventListener("unhandledrejection", (e) => reportOverlayError("Overlay error", e.reason, { ttl: 0 }));
OvMetrics.setErrorHandler((title, err, opts) => reportOverlayError(title, err, opts));

let cfg = OvMetrics.load();
let last = null;

function fit() {
  const r = wrap.getBoundingClientRect();
  const w = Math.ceil(r.width) + 2, h = Math.ceil(r.height) + 2;
  if (w !== sentW || h !== sentH) {
    sentW = w; sentH = h;
    commands.overlayResize(w, h)?.catch((e) => reportOverlayError("Could not resize overlay", e, { key: "ov-resize" }));
  }
}
function paint() { cfg = OvMetrics.load(); OvMetrics.draw(box, last, cfg); fit(); syncFps(); }   // settings are re-read each time, so edits in the app show up at once

// The app edits the settings; both windows share localStorage, and the app also sends an event. Either one only says
// "paint again": paint() reads the settings from storage.
addEventListener("storage", (e) => { if (e.key === "overlay" || e.key?.startsWith("cfg.") || e.key === "unit") paint(); });
commands.on.overlayConfig(() => paint())
  ?.catch((e) => reportOverlayError("Could not listen for overlay settings", e, { key: "ov-cfg-listen" }));

/* Frame rate needs the service to run PresentMon, which only happens on request. It is needed while the
   overlay is visible and shows an FPS reading. */
let visible = false, wasOnline = false;
function syncFps() { Link.need("fps", visible && OvMetrics.needsFps(cfg), "overlay"); }
commands.on.overlayState((e) => { visible = !!e.payload; syncFps(); })
  ?.catch((e) => reportOverlayError("Could not listen for overlay visibility", e, { key: "ov-state-listen" }));
commands.overlayIsVisible()?.then((v) => { visible = !!v; syncFps(); })
  ?.catch((e) => reportOverlayError("Could not check overlay visibility", e, { key: "ov-is-visible" }));

Link.start({
  onSnapshot: (s) => { last = s; clearErr("link"); paint(); },
  onState: (on) => {
    if (on) { wasOnline = true; clearErr("link"); }
    else if (wasOnline) showErr("Sensor service offline, reconnecting...", 0, "link");
  },
  onError: ({ kind, error }) => {
    if (kind === "snapshot") reportOverlayError("Could not read sensor data", error, { key: "ov-ws-snapshot", source: "link" });
    else if (kind === "ws-connect") reportOverlayError("Could not connect to sensor service", error, { key: "ov-ws-connect", source: "link" });
    else if (kind === "ws-send") reportOverlayError("Could not send command to sensor service", error, { key: "ov-ws-send", source: "link" });
    else if (kind === "ws" && wasOnline) reportOverlayError("Sensor service connection error", error, { key: "ov-ws-err", source: "link" });
  },
});
paint();
setInterval(() => commands.overlayRaise()?.catch((e) => reportOverlayError("Could not keep overlay on top", e, { key: "ov-raise", dedupeMs: 60_000 })), 5000);   // keep the window above games that reorder windows
