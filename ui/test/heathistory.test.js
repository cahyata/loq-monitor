// LOQ Monitor | Tests of the shared heat history
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createHeatHistory, KEY } = require("../src/heathistory.js");

/** A localStorage stand-in: missing keys read as the fallback, writes are strings. */
function fakeStore(seed = {}) {
  const map = new Map(Object.entries(seed));
  return { map, get: (k, d = "") => (map.has(k) ? map.get(k) : d), set: (k, v) => map.set(k, String(v)) };
}
const reading = (key, value, limit = 90) => ({ key, label: key, value, limit });
const DAY = 86_400_000;
const entry = (e) => ({ s: "cpu", t: e - 1000, e, p: 95, l: 90, m: 2 });
const make = (store, change = {}) => createHeatHistory({ store, notifyError: () => {}, holdMs: 0, now: () => 10 * DAY, ...change });

test("invalid entries are dropped when the history loads", () => {
  const good = entry(1000);
  const store = fakeStore({ [KEY]: JSON.stringify([null, { t: "x", p: 95 }, { t: 1, p: null }, { t: NaN, p: 95 }, good]) });
  assert.deepEqual(make(store).entries(), [good]);
  assert.deepEqual(make(fakeStore({ [KEY]: '{"t":1}' })).entries(), []);   // not an array
});

test("an entry with a missing or wrong-typed field is dropped when the history loads", () => {
  const good = entry(1000);
  const bad = [
    { ...good, s: undefined }, { ...good, s: 5 }, { ...good, e: undefined }, { ...good, e: "9" },
    { ...good, l: null }, { ...good, l: "90" }, { ...good, m: "x" },
  ];
  const store = fakeStore({ [KEY]: JSON.stringify([...bad, { ...good, m: null }, good]) });
  assert.deepEqual(make(store).entries(), [{ ...good, m: null }, good]);
});

test("broken JSON gives an empty history and one notifyError", () => {
  const errs = [];
  const history = createHeatHistory({ store: fakeStore({ [KEY]: "not json" }), notifyError: (...a) => errs.push(a), holdMs: 0, now: () => 0 });
  assert.deepEqual(history.entries(), []);
  assert.equal(errs.length, 1);
  assert.equal(errs[0][0], "Could not load heat history");
  assert.ok(errs[0][1] instanceof Error);
  assert.deepEqual(errs[0][2], { key: "diag-heatlog", level: "warn" });
});

test("recent(7) counts only entries that ended in the last 7 days", () => {
  const now = 10 * DAY;
  const entries = [entry(now - 8 * DAY), entry(now - 7 * DAY), entry(now - 6 * DAY), entry(now)];
  const history = createHeatHistory({ store: fakeStore({ [KEY]: JSON.stringify(entries) }), notifyError: () => {}, holdMs: 0, now: () => now });
  assert.deepEqual(history.recent(7).map((r) => r.e), [now - 7 * DAY, now - 6 * DAY, now]);   // the boundary is included
  assert.equal(history.recent(7).length, 3);   // the count Care shows
  assert.deepEqual(history.recent(1).map((r) => r.e), [now]);
});

test("clear empties the history, forgets running episodes and saves", () => {
  const store = fakeStore({ [KEY]: JSON.stringify([entry(1000)]) });
  const history = make(store, { now: () => 1000 });
  history.clear();
  assert.deepEqual(history.entries(), []);
  assert.deepEqual(history.running(), []);
  assert.equal(store.get(KEY), "[]");
  assert.equal(history.recent(7).length, 0);

  const live = make(fakeStore(), { now: () => 5000 });
  live.update([reading("cpu", 95)], 5000, 1);
  assert.equal(live.running().length, 1);
  live.clear();
  assert.deepEqual(live.running(), []);
});

test("entries are saved when kept and at least every 10 s while running", () => {
  let clock = 1_000_000;
  const store = fakeStore();
  const history = createHeatHistory({ store, notifyError: () => {}, holdMs: 0, now: () => clock });
  history.update([reading("cpu", 95)], clock, 2);
  assert.deepEqual(JSON.parse(store.get(KEY)), [{ s: "cpu", t: clock, e: clock, p: 95, l: 90, m: 2 }]);

  store.set(KEY, "STALE");   // the next periodic save must overwrite it
  clock += 9000;
  history.update([reading("cpu", 96)], clock, 2);
  assert.equal(store.get(KEY), "STALE");   // under 10 s: no write yet

  clock += 2000;
  history.update([reading("cpu", 97)], clock, 3);
  assert.deepEqual(JSON.parse(store.get(KEY)), [{ s: "cpu", t: 1_000_000, e: clock, p: 97, l: 90, m: 3 }]);
  assert.deepEqual(history.entries(), JSON.parse(store.get(KEY)));
});
