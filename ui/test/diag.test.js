// LOQ Monitor | Tests of the diagnosis module
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Diag = require("../src/diag.js");

test("powerSummary describes empty, older-service, and mixed power events", () => {
  assert.equal(Diag.powerSummary(undefined, 30), "");
  assert.equal(Diag.powerSummary([], 7), "Windows recorded no restarts or shutdowns in the last 7 days.");
  assert.equal(
    Diag.powerSummary([
      { action: "Restart", cause: "Windows Update" },
      { action: "Restart", cause: "Windows Update (OS upgrade)" },
      { action: "Restart", cause: "User" },
      { action: "Shut down", cause: "User" },
      { action: "Unexpected shutdown", cause: "Power loss" },
    ], 30),
    "Last 30 days: 3 restarts (2 Windows Update), 1 shutdown, 1 unexpected shutdown or crash.",
  );
});

test("groupEvents keeps crashes separate and combines repeats of other events", () => {
  const out = Diag.groupEvents([
    { time: 100, kind: "crash", title: "Blue screen", detail: "0x1", id: 41 },
    { time: 200, kind: "crash", title: "Blue screen", detail: "0x1", id: 41 },
    { time: 150, kind: "graphics", title: "Driver reset", detail: "nvlddmkm", id: 4101 },
    { time: 250, kind: "graphics", title: "Driver reset", detail: "nvlddmkm", id: 4101 },
  ]);
  assert.equal(out.length, 3);
  const gfx = out.find((x) => x.kind === "graphics");
  assert.equal(gfx.count, 2);
  assert.equal(gfx.last, 250);
});

test("sortBy sorts heat, power, event and program rows ascending and descending", () => {
  const power = [
    { time: 200, action: "Restart", cause: "Windows Update", program: "MoUsoCoreWorker.exe" },
    { time: 100, action: "Shut down", cause: "User", program: "explorer.exe" },
    { time: 300, action: "Blue screen", cause: "Stop code 0x1", program: null, source: "Kernel-Power" },
  ];
  assert.deepEqual(Diag.sortBy(power, Diag.POWER_COLS, { key: "time", dir: "desc" }).map((x) => x.time), [300, 200, 100]);
  assert.deepEqual(Diag.sortBy(power, Diag.POWER_COLS, { key: "action", dir: "asc" }).map((x) => x.action), ["Blue screen", "Restart", "Shut down"]);
  assert.deepEqual(Diag.sortBy(power, Diag.POWER_COLS, { key: "program", dir: "asc" }).map((x) => x.program ?? x.source), ["explorer.exe", "Kernel-Power", "MoUsoCoreWorker.exe"]);

  const heat = [
    { t: 10, e: 40, s: "cpu", p: 92, l: 90, m: 2 },
    { t: 20, e: 30, s: "gpu", p: 96, l: 90, m: 3 },
  ];
  assert.deepEqual(Diag.sortBy(heat, Diag.HEAT_COLS, { key: "lasted", dir: "desc" }).map((x) => x.s), ["cpu", "gpu"]);
  assert.deepEqual(Diag.sortBy(heat, Diag.HEAT_COLS, { key: "p", dir: "asc" }).map((x) => x.s), ["cpu", "gpu"]);
});

test("Event Log access warns only for a changed, non-empty set of failed logs", () => {
  assert.deepEqual(Diag.failedChange([], ""), { warn: false, key: "" });
  assert.deepEqual(Diag.failedChange(undefined, ""), { warn: false, key: "" });
  assert.deepEqual(Diag.failedChange([], "System"), { warn: false, key: "" }, "a healthy load never warns");

  const first = Diag.failedChange(["System"], "");
  assert.deepEqual(first, { warn: true, key: "System" });
  assert.deepEqual(Diag.failedChange(["System"], first.key), { warn: false, key: "System" }, "a new array with the same log warns once");
  assert.deepEqual(Diag.failedChange(["System", "Application"], "Application|System"), { warn: false, key: "Application|System" }, "the order of names does not matter");
  assert.deepEqual(Diag.failedChange(["Security", "System"], first.key), { warn: true, key: "Security|System" }, "a different set warns again");
});

test("copy formatters build search-ready strings for events, programs, and power rows", () => {
  assert.equal(
    Diag.formatEventCopy({ title: "Driver reset", detail: "nvlddmkm", id: 4101, source: "Display" }),
    "Driver reset nvlddmkm (Event 4101, Display)",
  );
  assert.equal(
    Diag.formatEventCopy({ title: "Blue screen", detail: "", id: null, source: "" }),
    "Blue screen",
  );
  assert.equal(
    Diag.formatProgramCopy({ name: "dwm.exe", module: "ucrtbase.dll", code: "0xc0000409" }),
    "dwm.exe ucrtbase.dll Exception code 0xc0000409",
  );
  assert.equal(
    Diag.formatPowerCopy({ action: "Unexpected shutdown", cause: "Power loss", detail: "Dirty boot", program: null, id: 41, source: "Kernel-Power" }),
    "Unexpected shutdown Power loss Dirty boot (Event 41, Kernel-Power)",
  );
});
