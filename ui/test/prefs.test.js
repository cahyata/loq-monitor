// LOQ Monitor | Tests of the preferences module
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createPrefs, DEFAULTS } = require("../src/prefs.js");

/** A localStorage stand-in: missing keys read as null, writes are strings. */
function fakeStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return { map, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)) };
}
/** What the four Settings fields hold, with defaults unless a field is given. */
const input = (change = {}) => ({ warn: "75", hot: "90", spot: "95", hold: "10", ...change });
const MSG_NUMBER = "Fill in every field with a number.";
const MSG_RANGE = "Limits must be 30 to 120 \u00B0C (86 to 248 \u00B0F) and the delay 0 to 300 s.";
const MSG_WARM = "Warm must be lower than Hot.";

test("every field needs a number, and the reason names only the invalid fields", () => {
  const p = createPrefs({ storage: fakeStorage() });
  const r = p.setLimits(input({ warn: "", hold: "half" }));
  assert.equal(r.ok, false);
  assert.equal(r.msg, MSG_NUMBER);
  assert.deepEqual(r.fields, ["warn", "hold"]);
  assert.deepEqual(p.limits(), DEFAULTS);   // nothing was saved
});

test("temperatures must be 30 to 120 °C and the delay 0 to 300 s", () => {
  const p = createPrefs({ storage: fakeStorage() });
  let r = p.setLimits(input({ warn: "29" }));
  assert.equal(r.ok, false);
  assert.equal(r.msg, MSG_RANGE);
  assert.deepEqual(r.fields, ["warn"]);
  r = p.setLimits(input({ spot: "121", hold: "301" }));
  assert.equal(r.msg, MSG_RANGE);
  assert.deepEqual(r.fields, ["spot", "hold"]);
  assert.equal(p.setLimits(input({ warn: "30", hot: "120", spot: "120", hold: "300" })).ok, true);
});

test("Warm must be lower than Hot", () => {
  const p = createPrefs({ storage: fakeStorage() });
  const r = p.setLimits(input({ warn: "90", hot: "90" }));
  assert.equal(r.ok, false);
  assert.equal(r.msg, MSG_WARM);
  assert.deepEqual(r.fields, ["warn", "hot"]);
  assert.equal(p.setLimits(input({ warn: "89.9", hot: "90" })).ok, true);
});

test("°F entry is converted to °C and rounded to 0.1", () => {
  const storage = fakeStorage();
  const p = createPrefs({ storage });
  p.setUnit("F");
  const r = p.setLimits(input({ warn: "176", hot: "195", spot: "204" }), "F");
  assert.equal(r.ok, true, r.msg);
  assert.deepEqual(p.limits(), { warn: 80, hot: 90.6, spot: 95.6, hold: 10 });
  assert.equal(storage.map.get("cfg.warn"), "80");
  assert.equal(storage.map.get("cfg.hot"), "90.6");
  assert.equal(storage.map.get("cfg.spot"), "95.6");
  assert.equal(storage.map.get("cfg.hold"), "10");
  assert.equal(p.shown("hot", "F"), 195);   // rounding for display does not feed back into storage
});

test("a field left as shown keeps its exact stored value in °F", () => {
  const storage = fakeStorage();
  const p = createPrefs({ storage });
  assert.equal(p.setLimits(input({ warn: "78.4" })).ok, true);
  assert.deepEqual(p.limits(), { warn: 78.4, hot: 90, spot: 95, hold: 10 });
  p.setUnit("F");
  assert.equal(p.shown("warn"), 173);
  const r = p.setLimits(input({ warn: "173", hot: "194", spot: "203", hold: "12" }), "F");
  assert.equal(r.ok, true, r.msg);
  assert.equal(p.limits().warn, 78.4);
  assert.equal(p.limits().hold, 12);
  assert.equal(storage.map.get("cfg.warn"), "78.4");
});

test("resetLimits restores defaults in memory and storage, and limits() is a copy", () => {
  const storage = fakeStorage({ "cfg.warn": "80", "cfg.hot": "95" });
  const p = createPrefs({ storage });
  assert.deepEqual(p.limits(), { warn: 80, hot: 95, spot: 95, hold: 10 });
  const kinds = [];
  p.onChange((k) => kinds.push(k));
  p.resetLimits();
  assert.deepEqual(p.limits(), DEFAULTS);
  for (const k of Object.keys(DEFAULTS)) assert.equal(storage.map.get("cfg." + k), String(DEFAULTS[k]));
  assert.deepEqual(kinds, ["limits"]);
  const copy = p.limits();
  copy.warn = 1;
  assert.equal(p.limits().warn, DEFAULTS.warn);
});

test("the unit persists and the display helpers convert and format", () => {
  const storage = fakeStorage();
  assert.equal(createPrefs({ storage }).unit(), "C");
  let p = createPrefs({ storage });
  p.setUnit("F");
  assert.equal(storage.map.get("unit"), "F");
  p = createPrefs({ storage });
  assert.equal(p.unit(), "F");
  assert.equal(p.temp(100, 1), "212.0");
  assert.equal(p.tempWithUnit(100), "212\u00B0F");
  assert.equal(p.temp(null), "--");
  assert.equal(p.tempWithUnit(null), "--");
  assert.equal(p.deg(), "\u00B0F");
  assert.equal(p.conv(0, "C"), 0);
  assert.equal(p.unconv(212, "F"), 100);
  p.setUnit("C");
  assert.equal(storage.map.get("unit"), "C");
  assert.equal(p.tempWithUnit(100), "100\u00B0C");
});

test("blocked storage still leaves the app on the defaults, saves in memory, and notifies onError", () => {
  const blocked = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); },
  };
  const errs = [];
  const p = createPrefs({ storage: blocked, onError: (op, key, e) => errs.push([op, key, e.message]) });
  assert.equal(p.unit(), "C");
  assert.deepEqual(p.limits(), DEFAULTS);
  assert.equal(p.store.get("unit", "C"), "C");
  assert.doesNotThrow(() => p.store.set("unit", "F"));
  assert.equal(p.setLimits(input({ warn: "80" })).ok, true);
  assert.equal(p.limits().warn, 80);
  p.setUnit("F");
  assert.equal(p.tempWithUnit(80), "176\u00B0F");
  assert.ok(errs.some(([op, key]) => op === "read" && key === "unit"));
  assert.ok(errs.some(([op, key]) => op === "save" && key === "unit"));
});

test("only real changes notify, with the kind of change", () => {
  const p = createPrefs({ storage: fakeStorage() });
  const kinds = [];
  const stop = p.onChange((k) => kinds.push(k));
  assert.equal(p.setLimits(input()).ok, true);   // same values, no change
  assert.deepEqual(kinds, []);
  assert.equal(p.setLimits(input({ hold: "12" })).ok, true);
  assert.deepEqual(kinds, ["limits"]);
  p.setUnit("F");
  assert.deepEqual(kinds, ["limits", "unit"]);
  stop();
  p.setUnit("C");
  assert.deepEqual(kinds, ["limits", "unit"]);
});

test("switches start on and are remembered, and the theme cycles", () => {
  const kept = new Map();
  const p = createPrefs({ storage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) } });
  assert.deepEqual(["alerts", "fx", "keys"].map(p.isOn), [true, true, true]);
  p.setOn("alerts", false);
  assert.equal(p.isOn("alerts"), false);
  assert.equal(p.theme(), "system");
  p.nextTheme();
  assert.equal(p.theme(), "dark");
  p.setTheme("purple");
  assert.equal(p.theme(), "system");
});

test("stored Limits that are not clean numbers in range fall back to the defaults on start", () => {
  const load = (seed) => createPrefs({ storage: fakeStorage(seed) }).limits();
  assert.deepEqual(load({ "cfg.warn": "12abc" }), DEFAULTS, "trailing text");
  assert.deepEqual(load({ "cfg.spot": "500" }), DEFAULTS, "out of range");
  assert.deepEqual(load({ "cfg.hold": "-1" }), DEFAULTS, "below the delay range");
  assert.deepEqual(load({ "cfg.hot": "" }), DEFAULTS, "empty");
  assert.deepEqual(load({ "cfg.warn": "95", "cfg.hot": "80" }), DEFAULTS, "warm not below hot");
  assert.deepEqual(load({ "cfg.warn": "70", "cfg.hot": "85", "cfg.spot": "99.5", "cfg.hold": "20" }),
    { warn: 70, hot: 85, spot: 99.5, hold: 20 }, "good values are kept");
  assert.equal(load({ "cfg.warn": "60", "cfg.hot": "bad" }).warn, 60, "one bad field does not reset the others");
});

test("checkLimits judges the fields but saves nothing and tells nobody", () => {
  const storage = fakeStorage();
  const p = createPrefs({ storage });
  const seen = [];
  p.onChange((kind) => seen.push(kind));
  const ok = p.checkLimits(input({ warn: "60" }));
  assert.equal(ok.ok, true);
  assert.equal(ok.values.warn, 60);
  assert.equal(p.checkLimits(input({ warn: "95" })).msg, MSG_WARM);
  assert.deepEqual(p.limits(), DEFAULTS);
  assert.equal(storage.map.size, 0);
  assert.deepEqual(seen, []);
  assert.equal(p.setLimits(input({ warn: "60" })).ok, true);
  assert.deepEqual(seen, ["limits"]);
});
