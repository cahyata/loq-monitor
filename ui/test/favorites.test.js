// LOQ Monitor | Tests of the favorite sensors module
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { key, createFavorites } = require("../src/favorites.js");

function fakeStore(seed = {}) {
  const map = new Map(Object.entries(seed));
  return { map, get: (k, fallback) => (map.has(k) ? map.get(k) : fallback), set: (k, v) => map.set(k, v) };
}
const snapshot = () => ({ hardware: [
  { name: "CPU", type: "Processor", sensors: [
    { type: "Temperature", name: "Package", value: 56 },
    { type: "Load", name: "Total", value: 20 },
  ] },
  { name: "GPU", type: "Graphics", sensors: [{ type: "Temperature", name: "Core|Hot", value: 70 }] },
] });

test("key identifies a sensor by hardware, type and name, even with a pipe in the name", () => {
  assert.equal(key({ name: "CPU" }, { type: "Temperature", name: "Package" }), "CPU|Temperature|Package");
  assert.equal(key({ name: "GPU" }, { type: "Temperature", name: "Core|Hot" }), "GPU|Temperature|Core|Hot");
});

test("toggle adds and removes a pin and saves the list", () => {
  const store = fakeStore();
  const pins = createFavorites({ store, notifyError: () => {} });
  const k = key({ name: "CPU" }, { type: "Temperature", name: "Package" });
  assert.equal(pins.key({ name: "CPU" }, { type: "Temperature", name: "Package" }), k);
  assert.equal(pins.has(k), false);
  pins.toggle(k);
  assert.equal(pins.has(k), true);
  assert.equal(store.map.get("pins"), JSON.stringify([k]));
  pins.toggle(k);
  assert.equal(pins.has(k), false);
  assert.equal(store.map.get("pins"), "[]");
});

test("resolve returns the pinned sensors still in the snapshot, in the saved order", () => {
  const store = fakeStore({ pins: JSON.stringify(["GPU|Temperature|Core|Hot", "CPU|Load|Total", "CPU|Temperature|Missing"]) });
  const pins = createFavorites({ store, notifyError: () => {} });
  const s = snapshot();
  const found = pins.resolve(s);
  assert.deepEqual(found.map((r) => r.key), ["GPU|Temperature|Core|Hot", "CPU|Load|Total"]);
  assert.equal(found[0].hw, "GPU");
  assert.equal(found[0].source, s.hardware[1]);
  assert.equal(found[0].x.value, 70);
  assert.equal(found[1].hw, "CPU");
  assert.equal(found[1].x.name, "Total");
});

test("broken stored JSON gives an empty list and one warning, without further warnings", () => {
  const calls = [];
  const pins = createFavorites({
    store: fakeStore({ pins: "{not json" }),
    notifyError: (...args) => calls.push(args),
  });
  assert.deepEqual(pins.resolve(snapshot()), []);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "Could not load favorite sensors");
  assert.deepEqual(calls[0][2], { key: "pins-parse", level: "warn" });
  pins.toggle(key({ name: "CPU" }, { type: "Temperature", name: "Package" }));
  assert.equal(calls.length, 1);
});

test("two drives with the same name get different keys, and the first keeps the old key", () => {
  const drive = (v) => ({ name: "NVMe SSD", type: "Storage", sensors: [{ type: "Temperature", name: "Composite", value: v }] });
  const s = { hardware: [drive(40), drive(55)] };
  const pins = createFavorites({ store: fakeStore({ pins: JSON.stringify(["NVMe SSD|Temperature|Composite"]) }), notifyError: () => {} });
  pins.assign(s.hardware);
  const k1 = pins.key(s.hardware[0], s.hardware[0].sensors[0]), k2 = pins.key(s.hardware[1], s.hardware[1].sensors[0]);
  assert.equal(k1, "NVMe SSD|Temperature|Composite");
  assert.notEqual(k1, k2);
  assert.deepEqual(pins.resolve(s).map((r) => r.x.value), [40]);   // the old pin is the first drive only
  pins.toggle(k2);
  assert.deepEqual(pins.resolve(s).map((r) => r.x.value), [40, 55]);
  assert.equal(pins.has(k2), true);
});

test("a hardware name with a pipe still resolves", () => {
  const s = { hardware: [{ name: "A|B", type: "X", sensors: [{ type: "Load", name: "C|D", value: 1 }] }] };
  const pins = createFavorites({ store: fakeStore({ pins: JSON.stringify(["A|B|Load|C|D"]) }), notifyError: () => {} });
  const r = pins.resolve(s);
  assert.equal(r.length, 1);
  assert.equal(r[0].hw, "A|B");
  assert.equal(r[0].x.name, "C|D");
});

test("two sensors with the same type and name in one hardware item have different keys", () => {
  const h = { name: "CPU", type: "Processor", sensors: [{ type: "Temperature", name: "Core", value: 1 }, { type: "Temperature", name: "Core", value: 2 }] };
  const pins = createFavorites({ store: fakeStore(), notifyError: () => {} });
  pins.assign([h]);
  assert.notEqual(pins.key(h, h.sensors[0]), pins.key(h, h.sensors[1]));
});
