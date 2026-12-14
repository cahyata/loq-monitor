// LOQ Monitor | Tests of the overlay readings and settings
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Rules = require("../src/rules.js");
const M = require("../src/metrics.js");

const read = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, "../../SensorService.Tests/Contract", name), "utf8"));
const prefs = { unit: "C", ...Rules.LIMITS };

test("no reading is made up, with or without sensors", () => {
  for (const name of ["snapshot.json", "snapshot-bare.json"]) {
    const s = read(name);
    for (const m of M.LIST) assert.doesNotMatch(m.value(s, prefs).text, /NaN|undefined|null/, `${m.id} in ${name}`);
  }
});

test("temperatures follow the unit", () => {
  const s = { cpu: { tempC: 50 } };
  assert.equal(M.BY_ID.cpuTemp.value(s, prefs).text, "50\u00B0");
  assert.equal(M.BY_ID.cpuTemp.value(s, { ...prefs, unit: "F" }).text, "122\u00B0");
});

test("saved settings keep their values and the old single margin still counts", () => {
  assert.deepEqual(M.parse("{}"), M.DEFAULTS);
  const old = M.parse('{"margin":40,"marginY":8,"scale":150}');
  assert.deepEqual([old.marginX, old.marginY, old.scale], [40, 8, 150]);
  assert.throws(() => M.parse("not json"));
});

test("frames are measured only for a frame rate reading, and every preset names real readings", () => {
  assert.equal(M.needsFps({ metrics: ["cpuTemp"] }), false);
  assert.equal(M.needsFps({ metrics: ["cpuTemp", "fpsLow"] }), true);
  for (const list of [M.DEFAULTS.metrics, ...Object.values(M.PRESETS)]) assert.ok(list.every((id) => M.BY_ID[id]));
});
