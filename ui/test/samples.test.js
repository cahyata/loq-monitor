// LOQ Monitor | Tests of the time-stamped samples
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Samples = require("../src/samples.js");

test("a window holds only the samples of its own time", () => {
  const h = Samples.create({ max: 100 });
  for (let t = 0; t < 30_000; t += 1000) h.push(t, 1);
  h.push(3_600_000, 2);
  assert.deepEqual(h.within(60_000), { values: [2], full: false });
});

test("a window is full when the history reaches back that far, and the oldest samples make room", () => {
  const h = Samples.create({ max: 60 });
  h.push(0, null);
  assert.deepEqual(h.within(60_000), { values: [], full: false });
  for (let t = 0; t < 120_000; t += 1000) h.push(t, t);
  const w = h.within(60_000);
  assert.deepEqual([w.values.length, w.values[0], w.full], [60, 60_000, true]);
});
