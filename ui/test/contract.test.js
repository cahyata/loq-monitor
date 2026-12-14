// LOQ Monitor | Tests of the service's JSON against the UI
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Rules = require("../src/rules.js");
const Diag = require("../src/diag.js");
const Findings = require("../src/findings.js");

// Written by SensorService.Tests/ContractTests.cs, so these are the field names and event kinds the service sends.
const read = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, "../../SensorService.Tests/Contract", name), "utf8"));
const words = { temp: (v) => String(Math.round(v)), pct: (v) => String(Math.round(v)) };

test("the rules find their readings in a snapshot of the recorded laptop", () => {
  const s = read("snapshot.json");
  assert.deepEqual(Rules.heatReadings(s, Rules.LIMITS).map((r) => typeof r.value), ["number", "number", "number"]);
  assert.ok(Rules.drives(s).every((d) => d.name && d.fill != null));
  assert.equal(typeof Rules.batteryHealth(s.battery), "number");
  assert.ok(Rules.logLines(s, Rules.LIMITS, words).length);
});

test("a machine without sensors is judged without made-up values", () => {
  const s = read("snapshot-bare.json");
  assert.deepEqual(Rules.findings(s, Rules.LIMITS), []);
  assert.deepEqual(Rules.partProblems(s), []);
  assert.equal(Rules.summary(s, Rules.LIMITS, words).level, "ok");
  assert.equal(Rules.batteryHealth(s.battery), null);
  assert.ok(Rules.heatReadings(s, Rules.LIMITS).every((r) => r.value === null));
});

test("every kind of event the service sends becomes a finding", () => {
  const events = read("events.json");
  const { items } = Findings.build({ events, now: events.collectedAt });
  const keys = items.map((i) => i.key.split(":")[0]);
  for (const key of ["crash", "memory", "cpulimit", "update"]) assert.ok(keys.includes(key), key);
  assert.ok(items.length >= 7, keys.join());
  assert.match(Diag.powerSummary(events.powerEvents, 7), /1 unexpected shutdown/);
});
