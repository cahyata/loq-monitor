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
