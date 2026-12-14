// LOQ Monitor | Tests of the timeline
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Timeline = require("../src/timeline.js");

const DAY = 86_400_000;
const NOW = 1_700_000_000_000;
const FORMAT = { temp: (c) => Math.round(c) + "°C" };

// Local noon: two entries a minute apart can never straddle a calendar day, in any time zone.
const base = new Date(NOW);
const NOON = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 12, 0, 0).getTime();

function windows(over = {}) {
  return { days: 30, events: [], changes: [], programs: [], ...over };
}
function build(over = {}) {
  return Timeline.build({ events: windows(), heat: [], now: NOW, format: FORMAT, ...over });
}
function problem(time, title, detail, level) {
  return { time, kind: "crash", level, title, detail, source: "Service Control Manager", id: 1 };
}

test("events make problem rows with the title, detail and level", () => {
  const rows = build({ events: windows({ events: [
    problem(NOON, "Blue screen", "Bug check 0x1a", "hot"),
    { time: NOON - 60_000, kind: "hardware", level: "warn", title: "Corrected memory error", detail: null },
  ] }) });
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { time: NOON, type: "problem", level: "hot", title: "Blue screen", detail: "Bug check 0x1a", count: 1 });
  assert.deepEqual(rows[1], { time: NOON - 60_000, type: "problem", level: "warn", title: "Corrected memory error", detail: null, count: 1 });
});

test("changes make rows with no level", () => {
  const rows = build({ events: windows({ changes: [
    { time: NOON, kind: "update", title: "KB123", detail: null },
    { time: NOON - 1_000, kind: "driver", title: "Graphics driver installed", detail: "NVIDIA, version 32" },
  ] }) });
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { time: NOON, type: "change", level: null, title: "KB123", detail: null, count: 1 });
  assert.deepEqual(rows[1], { time: NOON - 1_000, type: "change", level: null, title: "Graphics driver installed", detail: "NVIDIA, version 32", count: 1 });
});

test("a program becomes a problem row at its last time", () => {
  const rows = build({ events: windows({ programs: [{ name: "game.exe", crashes: 4, hangs: 1, last: NOON }] }) });
  assert.deepEqual(rows, [{
    time: NOON, type: "problem", level: "warn", title: "game.exe crashed or stopped responding",
    detail: "4 crashes, 1 hang in the period", count: 1,
  }]);
});

test("heat inside the period becomes a warn row with the sensor label and its peak", () => {
  const heat = [
    { t: NOW - 2 * DAY, e: NOW - 2 * DAY + 1_000, s: "cpu", p: 96 },
    { t: NOW - 2 * DAY - 100, e: NOW - 2 * DAY, s: "spot", p: 104 },
    { t: NOW - 40 * DAY, e: NOW - 40 * DAY + 1_000, s: "gpu", p: 120 },
  ];
  const rows = build({ heat });
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    time: NOW - 2 * DAY, type: "heat", level: "warn", title: "CPU passed its limit",
    detail: "Peak 96°C", count: 1,
  });
  assert.deepEqual(rows[1], {
    time: NOW - 2 * DAY - 100, type: "heat", level: "warn", title: "GPU hotspot passed its limit",
    detail: "Peak 104°C", count: 1,
  });
});

test("one day, type, title and detail merge into one row counted and timed by the newest", () => {
  const rows = build({ events: windows({ events: [
    problem(NOON, "Blue screen", "Bug check 0x1a", "hot"),
    problem(NOON - 60_000, "Blue screen", "Bug check 0x1a", "hot"),
    problem(NOON + DAY, "Blue screen", "Bug check 0x1a", "hot"),
    problem(NOON - 30_000, "Blue screen", "Bug check 0x3b", "hot"),
  ] }) });
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], { time: NOON + DAY, type: "problem", level: "hot", title: "Blue screen", detail: "Bug check 0x1a", count: 1 });
  assert.deepEqual(rows[1], { time: NOON, type: "problem", level: "hot", title: "Blue screen", detail: "Bug check 0x1a", count: 2 });
  assert.deepEqual(rows[2], { time: NOON - 30_000, type: "problem", level: "hot", title: "Blue screen", detail: "Bug check 0x3b", count: 1 });
});

test("filter keeps all rows, or only one type", () => {
  const rows = build({
    events: windows({ events: [problem(NOON, "Blue screen", null, "hot")], changes: [{ time: NOON - 1_000, kind: "update", title: "KB123", detail: null }] }),
    heat: [{ t: NOW - 1 * DAY, e: NOW - 1 * DAY + 1_000, s: "gpu", p: 100 }],
  });
  assert.equal(Timeline.filter(rows, "all"), rows);
  assert.deepEqual(Timeline.filter(rows, "change"), [rows.find((r) => r.type === "change")]);
  assert.equal(Timeline.filter(rows, "problem").length, 1);
  assert.equal(Timeline.filter(rows, "heat").length, 1);
  assert.deepEqual(Timeline.filter(rows, "unknown"), []);
});

test("an older answer with no changes, and null events or heat, do not throw", () => {
  assert.doesNotThrow(() => build({ events: { days: 30, events: [problem(NOON, "Blue screen", null, "hot")] } }));
  assert.deepEqual(build({ events: null, heat: null }), []);
  assert.deepEqual(build({ events: {}, heat: null }), []);
});
