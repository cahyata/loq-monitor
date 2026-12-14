// LOQ Monitor | Tests of sustained heat
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Heat = require("../src/heat.js");
const Rules = require("../src/rules.js");

const snap = (cpu, gpu, spot) => ({ cpu: { tempC: cpu }, gpu: { tempC: gpu, hotspotC: spot } });
const limits = Rules.LIMITS;

test("heatReadings holds the CPU and GPU to the hot limit and the hotspot to its own", () => {
  assert.deepEqual(Rules.heatReadings(snap(80, 70, 91), limits), [
    { key: "cpu", label: "CPU", value: 80, limit: 90 }, { key: "gpu", label: "GPU", value: 70, limit: 90 }, { key: "spot", label: "GPU hotspot", value: 91, limit: 95 }]);
  assert.equal(Rules.heatReadings({ cpu: {}, gpu: {} }, limits)[2].value, null);
  assert.equal(Rules.heatReadings({}, limits)[0].value, null);
});

test("a sensor is hot from its limit and since the first time it was", () => {
  const t = Heat.createTracker();
  t.update(Rules.heatReadings(snap(89.9, 40, 40), limits), 1000);
  assert.equal(t.since("cpu"), null);
  t.update(Rules.heatReadings(snap(90, 40, 40), limits), 2000);
  t.update(Rules.heatReadings(snap(95, 40, 40), limits), 5000);
  assert.equal(t.since("cpu"), 2000);
  assert.equal(t.since("gpu"), null);
});

test("a dip below the limit, or a missing reading, ends the stretch", () => {
  const t = Heat.createTracker();
  t.update(Rules.heatReadings(snap(95, 95, 99), limits), 1000);
  assert.equal(t.since("spot"), 1000);
  t.update(Rules.heatReadings(snap(80, null, 99), limits), 2000);
  assert.equal(t.since("cpu"), null);
  assert.equal(t.since("gpu"), null);
  assert.equal(t.since("spot"), 1000);
  t.update(Rules.heatReadings(snap(95, 95, 99), limits), 3000);
  assert.equal(t.since("cpu"), 3000);
});

test("reset starts a stretch over, for one sensor or all", () => {
  const t = Heat.createTracker();
  t.update(Rules.heatReadings(snap(95, 95, 99), limits), 1000);
  t.reset("cpu");
  t.update(Rules.heatReadings(snap(95, 95, 99), limits), 4000);
  assert.deepEqual([t.since("cpu"), t.since("gpu")], [4000, 1000]);
  t.reset();
  assert.equal(t.since("gpu"), null);
});

test("trackers do not share state", () => {
  const a = Heat.createTracker(), b = Heat.createTracker();
  a.update(Rules.heatReadings(snap(95, 40, 40), limits), 1000);
  assert.equal(b.since("cpu"), null);
});

const reading = (key, value, limit = 90) => ({ key, label: key.toUpperCase(), value, limit });
const hot = [reading("cpu", 95)];

test("alerts wait the hold, then respect the cooldown", () => {
  const a = Heat.alerts({ holdMs: 1000, cooldownMs: 5000, rearmDelta: 5 });
  assert.deepEqual(a.update(hot, 1000), []);
  assert.deepEqual(a.update(hot, 2000), []);
  assert.deepEqual(a.update(hot, 4999), []);
  assert.deepEqual(a.update(hot, 5000), hot);
  assert.deepEqual(a.update([reading("cpu", 84)], 5500), []);   // cooling re-arms
  assert.deepEqual(a.update(hot, 6000), []);
  assert.deepEqual(a.update(hot, 7000), []);                    // held, but still in cooldown
  assert.deepEqual(a.update(hot, 10_000), hot);
});

test("alerts re-arm only once the reading falls below the limit by the delta", () => {
  const a = Heat.alerts({ holdMs: 1000, cooldownMs: 0, rearmDelta: 5 });
  assert.equal(a.update(hot, 1000).length, 0);
  assert.equal(a.update(hot, 2000).length, 1);
  assert.equal(a.update([reading("cpu", 86)], 3000).length, 0);   // limit - 4: not far enough
  assert.equal(a.update(hot, 4000).length, 0);
  assert.equal(a.update(hot, 5000).length, 0);
  assert.equal(a.update([reading("cpu", 84)], 6000).length, 0);   // limit - 6: re-armed
  assert.equal(a.update(hot, 7000).length, 0);
  assert.equal(a.update(hot, 8000).length, 1);
});

test("alerts read a changed hold on each update, and reset forgets sent times but not stretches", () => {
  let holdMs = 5000;
  const a = Heat.alerts({ holdMs: () => holdMs, cooldownMs: 600_000, rearmDelta: 5 });
  a.update(hot, 700_000);
  holdMs = 1000;
  assert.equal(a.update(hot, 701_000).length, 1);
  a.reset();
  assert.equal(a.update(hot, 702_000).length, 1);   // still hot since 700_000, cooldown forgotten
});

test("banner shows after the delay, and the announcement signature changes only with the set of sensors", () => {
  const b = Heat.banner({ afterMs: 1000, snoozeMs: 0 });
  let d = b.update(hot, 1000);
  assert.equal(d.show, false);
  d = b.update(hot, 2000);
  assert.equal(d.show, true);
  assert.deepEqual(d.hot.map((h) => [h.key, h.since, h.value, h.label]), [["cpu", 1000, 95, "CPU"]]);
  assert.equal(d.sig, "cpu");
  assert.equal(d.announce, true);
  d = b.update(hot, 2100);
  assert.equal(d.show, true);
  assert.equal(d.announce, false);
  d = b.update([hot[0], reading("gpu", 95)], 3100);   // the GPU starts its stretch here
  assert.equal(d.sig, "cpu");
  d = b.update([hot[0], reading("gpu", 95)], 4100);
  assert.equal(d.sig, "cpu,gpu");
  assert.equal(d.announce, true);
  d = b.update([], 5000);
  assert.equal(d.show, false);
  assert.equal(d.sig, "");
  assert.equal(d.announce, true);
});

test("banner snooze hides the banner until it expires", () => {
  const b = Heat.banner({ afterMs: 1000, snoozeMs: 5000 });
  b.update(hot, 1000);
  assert.equal(b.update(hot, 2000).show, true);
  b.snooze(2000);
  let d = b.update(hot, 3000);
  assert.equal(d.show, false);
  assert.equal(d.announce, true);   // the screen reader is told the banner went away
  assert.equal(b.update(hot, 6999).show, false);
  d = b.update(hot, 7000);
  assert.equal(d.show, true);
  assert.equal(d.announce, true);
});

test("banner dismiss lasts until the sensor cools, then the stretch starts over", () => {
  const b = Heat.banner({ afterMs: 1000, snoozeMs: 0 });
  b.update(hot, 1000);
  assert.equal(b.update(hot, 2000).show, true);
  b.dismiss();
  assert.equal(b.update(hot, 2500).show, false);
  assert.equal(b.update([reading("cpu", 80)], 3000).show, false);
  assert.equal(b.update(hot, 4000).show, false);
  assert.equal(b.update(hot, 5000).show, true);
});

const log = (overrides = {}) => Heat.log({ entries: [], holdMs: 1000, gapMs: 15_000, mergeMs: 10_000, max: 500, ...overrides });

test("heat log keeps an entry once heat has lasted the hold, and reads a changed hold on each update", () => {
  const l = log();
  let d = l.update([reading("cpu", 95)], 1000, 1);
  assert.equal(d.kept, false);
  assert.equal(d.save, false);
  assert.deepEqual(l.entries(), []);
  d = l.update([reading("cpu", 96)], 1999, 1);
  assert.equal(d.kept, false);
  d = l.update([reading("cpu", 97)], 2000, 1);
  assert.equal(d.kept, true);
  assert.equal(d.save, true);
  assert.deepEqual(l.entries(), [{ s: "cpu", t: 1000, e: 2000, p: 97, l: 90, m: 1 }]);

  let holdMs = 5000;
  const changed = log({ holdMs: () => holdMs });
  changed.update(hot, 1000, 1);
  holdMs = 1000;
  assert.equal(changed.update(hot, 2000, 1).kept, true);
});

test("heat log tracks the peak and the power mode of the peak", () => {
  const l = log({ holdMs: 0 });
  assert.equal(l.update([reading("cpu", 95)], 1000, 1).kept, true);
  assert.equal(l.update([reading("cpu", 99)], 2000, 2).changed, true);
  l.update([reading("cpu", 97)], 3000, 3);
  l.update([reading("cpu", 98)], 4000, 4);
  assert.deepEqual(l.entries()[0], { s: "cpu", t: 1000, e: 4000, p: 99, l: 90, m: 2 });
});

test("a gap in readings ends the entry before the next update", () => {
  const l = log({ holdMs: 0 });
  l.update([reading("cpu", 95)], 1000, 1);
  l.update([reading("cpu", 96)], 2000, 1);
  const d = l.update([reading("cpu", 97)], 18_000, 2);   // 16 s since the last reading
  assert.equal(d.kept, true);
  assert.equal(d.save, true);
  assert.deepEqual(l.entries(), [
    { s: "cpu", t: 1000, e: 2000, p: 96, l: 90, m: 1 },
    { s: "cpu", t: 18_000, e: 18_000, p: 97, l: 90, m: 2 },
  ]);
  const edge = log({ holdMs: 0 });
  edge.update(hot, 1000, 1);
  assert.equal(edge.update(hot, 16_000, 1).kept, false);   // exactly the gap is not a gap
  assert.equal(edge.entries()[0].t, 1000);
});

test("a short dip merges, a long one starts a new entry", () => {
  const l = log({ holdMs: 0 });
  l.update([reading("cpu", 95)], 1000, 1);
  l.update([reading("cpu", 96)], 2000, 1);
  assert.equal(l.update([reading("cpu", 80)], 3000, 1).save, false);
  l.update([reading("cpu", 97)], 4000, 2);
  assert.equal(l.entries()[0].e, 4000);
  l.update([reading("cpu", 80)], 5000, 2);
  const d = l.update([reading("cpu", 80)], 15_000, 2);   // 11 s below the limit, no gap yet
  assert.equal(d.save, true);
  assert.equal(l.entries()[0].e, 4000);
  assert.equal(l.update([reading("cpu", 98)], 16_000, 3).kept, true);
  assert.equal(l.entries().length, 2);
  assert.equal(l.entries()[1].t, 16_000);
});

test("heat log keeps at most max entries, and clear forgets entries and running episodes", () => {
  const l = log({ holdMs: 0, max: 2 });
  l.update(hot, 1000, 1);
  l.update(hot, 20_000, 1);
  l.update(hot, 40_000, 1);
  assert.deepEqual(l.entries().map((r) => r.t), [20_000, 40_000]);
  assert.equal(l.running().length, 1);
  l.clear();
  assert.deepEqual(l.entries(), []);
  assert.deepEqual(l.running(), []);
  l.update(hot, 50_000, 1);
  assert.equal(l.entries()[0].t, 50_000);

  const initial = [{ s: "cpu", t: 1, e: 2, p: 95, l: 90, m: 1 }];
  assert.deepEqual(log({ entries: initial }).entries(), initial);
});

test("a gap in the readings ends the stretch of heat", () => {
  const t = Heat.createTracker();
  t.update(hot, 0);
  t.update(hot, Heat.GAP_MS);
  assert.equal(t.since("cpu"), 0);
  t.update(hot, 2 * Heat.GAP_MS + 1);
  assert.equal(t.since("cpu"), 2 * Heat.GAP_MS + 1);
});

test("alerts that are off do not use up the one notification of a stretch", () => {
  const a = Heat.alerts({ holdMs: 1000, cooldownMs: 5000, rearmDelta: 5 });
  a.update(hot, 0, false);
  assert.deepEqual(a.update(hot, 6000, false), []);
  assert.deepEqual(a.update(hot, 7000, true), hot);
});

test("the watch counts neither a gap nor the time before it, and paints what it last took", () => {
  const w = Heat.watch({ holdMs: 1000, cooldownMs: 5000, rearmDelta: 5, afterMs: 2000, snoozeMs: 60_000 });
  w.take(hot, 0, true);
  const back = w.take(hot, 3_600_000, true);
  assert.deepEqual(back.alerts, []);
  assert.equal(w.shown().show, false);
  w.take(hot, 3_601_000, true);
  w.take(hot, 3_602_000, true);
  assert.equal(w.shown().show, true);
  assert.equal(w.shown().at - w.shown().hot[0].since, 2000);
  w.dismiss();
  assert.equal(w.shown().show, false);
  w.take(hot, 3_603_000, true);
  assert.equal(w.shown().show, false);
});
