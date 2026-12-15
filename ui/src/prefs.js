// LOQ Monitor | Preferences: storage, temperature unit, Limits
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* The one place that reads and writes the small preferences in localStorage, keeps the temperature unit and its
   display helpers, and validates and saves the Limits: warm, hot, spot in °C and the alert delay in seconds.
   Rules.js judges readings; this module only holds what the user chose. Storage is passed in so the tests can
   use a Map instead of the browser's localStorage. The pages reach it through main.js's thin aliases.
   Tests: ui/test/prefs.test.js. */

/* Rules.js loads before this file in the window; the literal keeps the module usable on its own in Node. */
const PREF_LIMIT_DEFAULTS = typeof Rules !== "undefined" && Rules.LIMITS ? Rules.LIMITS : { warn: 75, hot: 90, spot: 95 };
const PREF_DEFAULTS = { ...PREF_LIMIT_DEFAULTS, hold: 10 };   // °C, °C, °C, seconds
const PREF_TEMP_KEYS = ["warn", "hot", "spot"];
const PREF_LIMIT_KEYS = Object.keys(PREF_DEFAULTS);
/* The settings that are on or off, with what each is until the user changes it: desktop notifications, visual
   effects, single-key shortcuts and close to tray. */
const PREF_SWITCHES = { alerts: "on", fx: "on", keys: "on", tray: "on" };
const PREF_THEMES = ["system", "dark", "light"];

function createPrefs({ storage, onError } = {}) {
  const cfg = { ...PREF_DEFAULTS };
  const store = {
    get(k, d) {
      try { const v = storage.getItem(k); return v === null ? d : v; }
      catch (e) { onError?.("read", k, e); return d; }
    },
    set(k, v) {
      try { storage.setItem(k, v); }
      catch (e) { onError?.("save", k, e); }
    },
  };
  const isOn = (name) => store.get(name, PREF_SWITCHES[name]) === "on";
  const setOn = (name, on) => store.set(name, on ? "on" : "off");
  /** The theme the user chose: "system" follows Windows. */
  const theme = () => { const t = store.get("theme", "system"); return PREF_THEMES.includes(t) ? t : "system"; };
  const setTheme = (t) => store.set("theme", t);
  const nextTheme = () => setTheme(PREF_THEMES[(PREF_THEMES.indexOf(theme()) + 1) % PREF_THEMES.length]);
  for (const k of PREF_LIMIT_KEYS) {
    const v = parseFloat(store.get("cfg." + k, ""));
    if (Number.isFinite(v)) cfg[k] = v;
  }
  let currentUnit = store.get("unit", "C") === "F" ? "F" : "C";

  const listeners = new Set();
  const notify = (kind) => { for (const fn of listeners) fn(kind); };

  /* Every temperature is kept in °C and converted only for display. */
  const conv = (c, u = currentUnit) => (u === "F" ? (c * 9) / 5 + 32 : c);
  const unconv = (v, u = currentUnit) => (u === "F" ? ((v - 32) * 5) / 9 : v);
  const deg = (u = currentUnit) => "\u00B0" + u;
  const temp = (c, digits = 0, u = currentUnit) => (c == null ? "--" : conv(c, u).toFixed(digits));
  const tempWithUnit = (c, digits = 0, u = currentUnit) => (c == null ? "--" : temp(c, digits, u) + deg(u));
  /** The value shown in the dialog: temperatures are rounded in the chosen unit, the delay is exact. */
  const shown = (k, u = currentUnit) => (PREF_TEMP_KEYS.includes(k) ? Math.round(conv(cfg[k], u)) : cfg[k]);

  /** Saves the Limits when they make sense together. Returns the reason and the fields to blame when they do not. */
  function setLimits(input, u = currentUnit) {
    const v = {}, fields = [];
    for (const k of PREF_LIMIT_KEYS) {
      const n = parseFloat(input[k]);
      if (!Number.isFinite(n)) { fields.push(k); continue; }
      // An untouched field keeps its exact value, so rounding in °F does not move it.
      v[k] = n === shown(k, u) ? cfg[k] : PREF_TEMP_KEYS.includes(k) ? Math.round(unconv(n, u) * 10) / 10 : n;   // stored in °C
    }
    if (fields.length) return { ok: false, msg: "Fill in every field with a number.", fields };
    for (const k of PREF_LIMIT_KEYS) {
      if (PREF_TEMP_KEYS.includes(k) ? v[k] < 30 || v[k] > 120 : v[k] < 0 || v[k] > 300) fields.push(k);
    }
    if (fields.length) return { ok: false, msg: "Limits must be 30 to 120 \u00B0C (86 to 248 \u00B0F) and the delay 0 to 300 s.", fields };
    if (v.warn >= v.hot) return { ok: false, msg: "Warm must be lower than Hot.", fields: ["warn", "hot"] };
    if (PREF_LIMIT_KEYS.some((k) => v[k] !== cfg[k])) {
      Object.assign(cfg, v);
      for (const k of PREF_LIMIT_KEYS) store.set("cfg." + k, String(cfg[k]));
      notify("limits");
    }
    return { ok: true, msg: "", fields: [] };
  }
  /** Puts the default Limits back, in the shared object and in storage. */
  function resetLimits() {
    Object.assign(cfg, PREF_DEFAULTS);
    for (const k of PREF_LIMIT_KEYS) store.set("cfg." + k, String(cfg[k]));
    notify("limits");
  }
  function setUnit(u) {
    currentUnit = u === "F" ? "F" : "C";
    store.set("unit", currentUnit);
    notify("unit");
  }

  return {
    DEFAULTS: PREF_DEFAULTS,
    cfg,                                    // the live Limits, shared with main.js and mutated in place
    store,
    isOn, setOn, theme, setTheme, nextTheme,
    limits: () => ({ ...cfg }),             // a copy, so a caller cannot change the Limits by accident
    setLimits, resetLimits,
    unit: () => currentUnit, setUnit,
    conv, unconv, deg, temp, tempWithUnit, shown,
    /** Calls fn("limits") or fn("unit") after a real change; returns a way to stop listening. */
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}

if (typeof module !== "undefined") module.exports = { createPrefs, DEFAULTS: PREF_DEFAULTS };   // for the tests, which run in Node
