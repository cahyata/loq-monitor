// LOQ Monitor | Tests of the Diagnosis view
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Rules = require("../src/rules.js");
const Symptoms = require("../src/symptoms.js");
const DiagnosisView = require("../src/diagnosisview.js");

const DAY = 86_400_000;
const NOW = 1_700_000_000_000;
const FORMAT = { temp: (c) => Math.round(c) + "°C", time: (ms) => "T" + ms };

function ev(time, kind, level, title, extra = {}) {
  return { time, kind, level, title, detail: null, source: "Service Control Manager", id: 1, ...extra };
}
function windows(over = {}) {
  return { days: 30, events: [], programs: [], powerEvents: [], failed: [], ...over };
}
function view(over = {}) {
  return DiagnosisView.view({
    events: windows(), heat: [], snapshot: null, limits: Rules.LIMITS, records: [], results: null,
    symptom: "all", loading: false, now: NOW, format: FORMAT, ...over,
  });
}

test("the summary says it is reading the log until the events arrive", () => {
  const v = view({ events: null, loading: true });
  assert.equal(v.summary, "Reading the Windows Event Log...");
  assert.deepEqual(v.items, []);
  assert.deepEqual(v.notes, []);
});

test("a read, complete log with no findings says no problems were found", () => {
  const v = view();
  assert.equal(v.complete, true);
  assert.equal(v.summary, "No problems found in the last 30 days.");
  assert.deepEqual(v.notes, []);
});

test("a symptom with no matching findings says nothing points to it", () => {
  const v = view({ symptom: "hot" });
  assert.equal(v.summary, "Nothing recorded in the last 30 days points to this.");
  assert.deepEqual(v.checks, []);
});

test("a finding leaves the summary empty, with or without a symptom", () => {
  const heat = [{ t: NOW - DAY, e: NOW - DAY + 1_000, s: "cpu", p: 96, l: 90, m: 3 }];
  assert.equal(view({ heat }).summary, "");
  assert.equal(view({ heat, symptom: "hot" }).summary, "");
});

test("a null records value adds the crash-readings note only once the log was read", () => {
  assert.deepEqual(view({ records: null }).notes, ["The crash readings could not be read."]);
  assert.deepEqual(view({ records: null, loading: true }).notes, []);
  assert.deepEqual(view({ records: null, events: null }).notes, ["Windows problems were not checked: the Event Log has not been read."]);
  assert.deepEqual(view({ records: false }).notes,
    ["This sensor service keeps no crash readings. Update LOQ Monitor, or restart the service."]);
});

test("a symptom keeps the findings that fit it and returns its checks", () => {
  const events = windows({ events: [ev(NOW, "crash", "hot", "Blue screen")] });
  assert.deepEqual(view({ events }).checks, []);
  const shutdown = view({ events, symptom: "shutdown" });
  assert.deepEqual(shutdown.items.map((i) => i.key), ["crash:Blue screen"]);
  assert.deepEqual(shutdown.checks, ["memory", "drivers"]);
  assert.deepEqual(shutdown.checks, Symptoms.filter(shutdown.items, "shutdown").checks);
  const battery = view({ events, symptom: "battery" });
  assert.deepEqual(battery.items, []);
  assert.deepEqual(battery.checks, ["battery", "energy", "sleep"]);
  assert.equal(battery.summary, "Nothing recorded in the last 30 days points to this.");
});

test("tiles keep the kind order and use hot, warn or ok like the findings", () => {
  const events = windows({ events: [
    ev(NOW, "hardware", "warn", "Corrected memory error"),
    ev(NOW - 1_000, "hardware", "hot", "Uncorrectable memory error"),
    ev(NOW - 2_000, "graphics", "warn", "NVIDIA driver reported an error"),
  ] });
  const tiles = view({ events }).tiles;
  assert.deepEqual(tiles.map((t) => t.kind),
    ["hardware", "crash", "graphics", "drive", "memory", "service", "cpulimit", "update"]);
  assert.deepEqual(tiles[0], { kind: "hardware", label: "Hardware errors", count: 2, level: "hot" });
  assert.deepEqual(tiles[2], { kind: "graphics", label: "Graphics driver errors", count: 1, level: "warn" });
  assert.deepEqual(tiles[1], { kind: "crash", label: "Blue screens and sudden shutdowns", count: 0, level: "ok" });
});

test("the timeline is built with the caller's now and formatter", () => {
  const events = windows({ days: 90, events: [ev(NOW - DAY, "crash", "hot", "Blue screen")] });
  const heat = [
    { t: NOW - 2 * DAY, e: NOW - 2 * DAY + 1_000, s: "cpu", p: 96, l: 90, m: 3 },
    { t: NOW - 91 * DAY, e: NOW - 91 * DAY + 1_000, s: "gpu", p: 99, l: 90, m: 3 },
  ];
  const rows = view({ events, heat }).timeline;
  assert.deepEqual(rows.map((r) => r.type), ["problem", "heat"]);
  assert.equal(rows[1].detail, "Peak 96°C");
  assert.equal(rows[0].time, NOW - DAY);
});

test("the report cuts the timeline at 30 days and uses one now for every part", () => {
  const events = windows({ days: 90, events: [
    ev(NOW - 29 * DAY, "crash", "hot", "Blue screen"),
    ev(NOW - 31 * DAY, "crash", "hot", "Old blue screen"),
  ] });
  const heat = [
    { t: NOW - 29 * DAY, e: NOW - 29 * DAY + 1_000, s: "cpu", p: 96, l: 90, m: 3 },
    { t: NOW - 31 * DAY, e: NOW - 31 * DAY + 1_000, s: "gpu", p: 99, l: 90, m: 3 },
  ];
  const results = {
    drives: { at: NOW - 1_000, level: "warn", text: "Windows reports a drive as unhealthy.", name: "Drives" },
    battery: { at: NOW - 31 * DAY, level: "hot", text: "Battery is worn.", name: "Battery" },
  };
  const text = DiagnosisView.reportText({
    events, heat, results, records: [], limits: Rules.LIMITS, now: NOW, format: FORMAT,
    symptom: "battery", loading: true, date: "REPORT DATE", laptop: [["Model", "LOQ 83JC"]],
  });
  const findingText = text.split("FINDINGS\r\n")[1].split("CHECKS\r\n")[0];
  const checkText = text.split("CHECKS\r\n")[1].split("TIMELINE\r\n")[0];
  const timelineText = text.split("TIMELINE\r\n")[1];

  assert.ok(text.startsWith("LOQ Monitor diagnosis report\r\nREPORT DATE\r\n"));
  assert.ok(text.includes("Model: LOQ 83JC"));
  assert.ok(findingText.includes("Drives found a problem"));   // recent against the passed now
  assert.ok(!findingText.includes("Battery found a problem")); // 31 days old against the same now
  assert.ok(findingText.includes("Blue screen"));               // the report ignores the symptom
  assert.ok(checkText.includes("Drives: Problem found (T" + (NOW - 1_000) + ")"));
  assert.ok(checkText.includes("Battery: Problem found (T" + (NOW - 31 * DAY) + ")"));
  assert.ok(timelineText.includes("T" + (NOW - 29 * DAY)));
  assert.ok(timelineText.includes("Peak 96°C"));
  assert.ok(!timelineText.includes("T" + (NOW - 31 * DAY)));
  assert.ok(!timelineText.includes("Old blue screen"));
  assert.ok(!timelineText.includes("Peak 99°C"));
});
