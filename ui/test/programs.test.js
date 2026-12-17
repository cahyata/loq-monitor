// LOQ Monitor | Tests of the programs module
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { FORMATS, mergePrograms, sortRows, keepOrder, countLabel, isZero, filterRows, view, canOpenLocation, locationMessage, locationFailure, openLocation, latestOnly } = require("../src/programs.js");

const sample = {
  cpu: [{ name: "game", count: 2, value: 40 }, { name: "browser", count: 5, value: 12.5 }],
  memMB: [{ name: "browser", count: 5, value: 2048 }, { name: "editor", count: 1, value: 300 }],
  gpu: [{ name: "game", count: 2, value: 80 }],
  disk: [{ name: "editor", count: 1, readMBs: 1.5, writeMBs: 2.5 }],
  net: [{ name: "browser", count: 5, downPerSecond: 1000, upPerSecond: 500 }],
};

test("mergePrograms gives one row per program with a value for each list it is in", () => {
  assert.deepEqual(mergePrograms(sample), [
    { name: "game", count: 2, cpu: 40, memMB: null, gpu: 80, disk: null, net: null },
    { name: "browser", count: 5, cpu: 12.5, memMB: 2048, gpu: null, disk: null, net: 1500 },
    { name: "editor", count: 1, cpu: null, memMB: 300, gpu: null, disk: 4, net: null },
  ]);
});

test("mergePrograms gives no values for a list that was not sent, and no rows when nothing was sent", () => {
  const rows = mergePrograms({ cpu: [{ name: "a", count: 1, value: 3 }], memMB: null, gpu: [], disk: null, net: undefined });
  assert.deepEqual(rows, [{ name: "a", count: 1, cpu: 3, memMB: null, gpu: null, disk: null, net: null }]);
  assert.deepEqual(mergePrograms(undefined), []);
  assert.deepEqual(mergePrograms({ cpu: [], memMB: [], gpu: [], disk: null, net: null }), []);
});

test("mergePrograms keeps the highest process count a program was reported with", () => {
  const rows = mergePrograms({ cpu: [{ name: "a", count: 2, value: 1 }], memMB: [{ name: "a", count: 4, value: 1 }] });
  assert.equal(rows[0].count, 4);
});

const rows = [
  { name: "beta", count: 1, cpu: 5, memMB: null, gpu: 10, disk: 0, net: null },
  { name: "Alpha", count: 1, cpu: null, memMB: 900, gpu: null, disk: 3, net: 7 },
  { name: "gamma", count: 1, cpu: 9, memMB: 100, gpu: 10, disk: null, net: 1 },
];

test("sortRows sorts by a value column, descending or ascending", () => {
  assert.deepEqual(sortRows(rows, "cpu", "desc").map((r) => r.name), ["gamma", "beta", "Alpha"]);
  assert.deepEqual(sortRows(rows, "cpu", "asc").map((r) => r.name), ["beta", "gamma", "Alpha"]);
});

test("sortRows always puts the nulls last, in either direction", () => {
  assert.deepEqual(sortRows(rows, "memMB", "desc").map((r) => r.name), ["Alpha", "gamma", "beta"]);
  assert.deepEqual(sortRows(rows, "memMB", "asc").map((r) => r.name), ["gamma", "Alpha", "beta"]);
  assert.deepEqual(sortRows(rows, "disk", "asc").map((r) => r.name), ["beta", "Alpha", "gamma"]);
});

test("sortRows breaks ties by memory, biggest first, then by name", () => {
  // beta and gamma tie on GPU; gamma has memory and beta has none.
  assert.deepEqual(sortRows(rows, "gpu", "desc").map((r) => r.name), ["gamma", "beta", "Alpha"]);
  const same = [{ name: "b", memMB: 5, disk: 0 }, { name: "a", memMB: 5, disk: 0 }, { name: "c", memMB: 50, disk: 0 }];
  assert.deepEqual(sortRows(same, "disk", "desc").map((r) => r.name), ["c", "a", "b"]);
});

test("keepOrder keeps the order shown before and puts new programs after", () => {
  const fresh = [{ name: "c" }, { name: "new" }, { name: "a" }, { name: "b" }];
  assert.deepEqual(keepOrder(fresh, ["a", "gone", "b", "c"]).map((r) => r.name), ["a", "b", "c", "new"]);
  assert.deepEqual(keepOrder(fresh, []).map((r) => r.name), ["c", "new", "a", "b"]);
});

test("countLabel says how many programs are listed", () => {
  assert.equal(countLabel(345, 345), "345 programs");
  assert.equal(countLabel(1, 1), "1 program");
  assert.equal(countLabel(12, 345), "12 of 345 programs");
});

test("isZero is true for a value that shows as zero, and never for a missing one", () => {
  assert.equal(isZero("cpu", 0), true);
  assert.equal(isZero("cpu", 0.04), true);
  assert.equal(isZero("cpu", 0.2), false);
  assert.equal(isZero("net", 0), true);
  assert.equal(isZero("memMB", 3), false);
  assert.equal(isZero("gpu", null), false);
});

test("sortRows sorts by name and does not change the rows it was given", () => {
  const before = rows.map((r) => r.name);
  assert.deepEqual(sortRows(rows, "name", "asc").map((r) => r.name), ["Alpha", "beta", "gamma"]);
  assert.deepEqual(sortRows(rows, "name", "desc").map((r) => r.name), ["gamma", "beta", "Alpha"]);
  assert.deepEqual(rows.map((r) => r.name), before);
});

test("filterRows matches part of a name, ignoring case and the spaces around the text", () => {
  assert.deepEqual(filterRows(rows, "ALP").map((r) => r.name), ["Alpha"]);
  assert.deepEqual(filterRows(rows, "  a  ").map((r) => r.name), ["beta", "Alpha", "gamma"]);
  assert.deepEqual(filterRows(rows, " MMA ").map((r) => r.name), ["gamma"]);
  assert.deepEqual(filterRows(rows, "zzz"), []);
});

test("filterRows keeps every row for empty text", () => {
  assert.equal(filterRows(rows, ""), rows);
  assert.equal(filterRows(rows, "   "), rows);
  assert.equal(filterRows(rows, undefined), rows);
});

test("the disk and network formats show a value in its own unit", () => {
  assert.equal(FORMATS.disk.fmt(4), "4.00 MB/s");
  assert.equal(FORMATS.net.fmt(1500), "2 KB/s");
});

test("mergePrograms takes every program from the full list, and a missing traffic measure stays null", () => {
  const rows = mergePrograms({
    cpu: [{ name: "ignored", count: 1, value: 9 }],
    all: [{ name: "a", count: 2, cpu: 1.5, memMB: 300, gpu: 0, diskMBs: 0.25, netPerSecond: 1000 }, { name: "b", count: 1, cpu: 0, memMB: 20, gpu: 0 }],
  });
  assert.deepEqual(rows, [
    { name: "a", count: 2, cpu: 1.5, memMB: 300, gpu: 0, disk: 0.25, net: 1000 },
    { name: "b", count: 1, cpu: 0, memMB: 20, gpu: 0, disk: null, net: null },
  ]);
});

test("view hides the table and asks to wait when there are no processes yet", () => {
  const v = view(undefined, { filterText: "", sortKey: "cpu", sortDir: "desc", overdue: false });
  assert.deepEqual(v, {
    note: "",
    showTable: false,
    messages: ["Measuring... the first numbers appear in a moment."],
    rows: [],
    complete: false,
    foot: "",
  });
});

test("view reports an older service when processes are missing and overdue", () => {
  const v = view(null, { filterText: "", sortKey: "cpu", sortDir: "desc", overdue: true });
  assert.deepEqual(v, {
    note: "",
    showTable: false,
    messages: ["No data. The sensor service that is running is older than this app and cannot rank programs. Update LOQ Monitor, or restart the service from the new install."],
    rows: [],
    complete: false,
    foot: "",
  });
});

test("view hides the table, clears the footer, and keeps access notes when the list is empty", () => {
  const v = view({ all: [], disk: null, net: [] }, { filterText: "", sortKey: "cpu", sortDir: "desc", overdue: false });
  assert.equal(v.note, "Updates every 3 s");
  assert.equal(v.showTable, false);
  assert.deepEqual(v.messages, [
    FORMATS.cpu.empty,
    "Windows did not allow measuring disk activity. The sensor service needs administrator rights.",
  ]);
  assert.deepEqual(v.rows, []);
  assert.equal(v.foot, "");
});

test("view shows the old-service note once when both disk and net are absent", () => {
  const v = view({ cpu: [{ name: "a", count: 1, value: 5 }], memMB: [], gpu: [] }, { filterText: "", sortKey: "cpu", sortDir: "desc", overdue: false });
  assert.equal(v.showTable, true);
  assert.deepEqual(v.messages, [
    "No data. The sensor service that is running is older than this app. Update LOQ Monitor, or restart the service from the new install.",
  ]);
});

test("view marks a full all-list as complete and uses the full footer", () => {
  const v = view({
    all: [{ name: "a", count: 1, cpu: 2, memMB: 100, gpu: 0, diskMBs: 0, netPerSecond: 0 }],
    disk: [],
    net: [],
  }, { filterText: "", sortKey: "cpu", sortDir: "desc", overdue: false });
  assert.equal(v.note, "Updates every 3 s");
  assert.equal(v.showTable, true);
  assert.equal(v.complete, true);
  assert.deepEqual(v.messages, []);
  assert.equal(v.foot, "Every running program. A program's processes are added together. Measured only while this page is open.");
});

test("view marks a top-10-only list as incomplete and uses the top-10 footer", () => {
  const v = view(sample, { filterText: "", sortKey: "cpu", sortDir: "desc", overdue: false });
  assert.equal(v.showTable, true);
  assert.equal(v.complete, false);
  assert.deepEqual(v.messages, []);
  assert.equal(v.foot, "Only the top 10 programs of each column are measured, so a '-' means the program is lower than that. A program's processes are added together. Measured only while this page is open.");
});

test("view puts traffic notes before the no-match filter message with trimmed text", () => {
  const v = view({
    all: [{ name: "browser", count: 1, cpu: 5, memMB: 100, gpu: 0 }],
    disk: null,
    net: [],
  }, { filterText: "  zzz  ", sortKey: "cpu", sortDir: "desc", overdue: false });
  assert.equal(v.showTable, true);
  assert.deepEqual(v.rows, []);
  assert.deepEqual(v.messages, [
    "Windows did not allow measuring disk activity. The sensor service needs administrator rights.",
    'No program matches "zzz".',
  ]);
});

test("view applies the requested sort order", () => {
  const v = view(sample, { filterText: "", sortKey: "memMB", sortDir: "asc", overdue: false });
  assert.deepEqual(v.rows.map((r) => r.name), ["editor", "browser", "game"]);
});

test("view shows the last list at once while the service measures again", () => {
  const state = { filterText: "", sortKey: "cpu", sortDir: "desc", overdue: false, kept: sample };
  const v = view(null, state);
  assert.equal(v.showTable, true);
  assert.equal(v.note, "Last reading, updating...");
  assert.equal(v.rows[0].name, "game");
  assert.match(view(null, { ...state, overdue: true }).messages[0], /^No data/);
});

test("mergePrograms carries pids of a full list and leaves the key out for the top-10 fallback", () => {
  const rows = mergePrograms({
    all: [
      { name: "a", count: 2, cpu: 1, pids: [3, 1] },
      { name: "b", count: 1, cpu: 0 },
    ],
  });
  assert.deepEqual(rows[0].pids, [3, 1]);
  assert.equal("pids" in rows[1], false);
  assert.equal("pids" in mergePrograms(sample)[0], false);
});

test("canOpenLocation needs the desktop app and at least one process id", () => {
  assert.equal(canOpenLocation({ pids: [1] }, true), true);
  assert.equal(canOpenLocation({ pids: [1] }, false), false);
  assert.equal(canOpenLocation({ pids: [] }, true), false);
  assert.equal(canOpenLocation({ name: "a" }, true), false);
});

test("locationMessage names one folder or says how many", () => {
  assert.equal(locationMessage("chrome", 1), "Opened the folder of chrome.");
  assert.equal(locationMessage("helper", 3), "helper runs from 3 folders. Opened the one of its biggest process.");
});

test("locationFailure names the program it could not find", () => {
  assert.equal(locationFailure("chrome"), "Could not find where chrome runs from. It may have just closed, or Windows did not allow reading it.");
});

test("openLocation says the result, whether the folder opened, and never throws", async () => {
  let seen;
  const said = [];
  await openLocation({ name: "a", pids: [1, 2] }, {
    openFileLocation: (name, pids) => { seen = [name, pids]; return Promise.resolve(2); },
  }, (t, ok) => said.push([t, ok]));
  assert.deepEqual(seen, ["a", [1, 2]]);
  assert.deepEqual(said, [["a runs from 2 folders. Opened the one of its biggest process.", true]]);

  const rejected = [];
  await openLocation({ name: "a", pids: [1] }, {
    openFileLocation: () => Promise.reject("no access"),
  }, (t, ok) => rejected.push([t, ok]));
  assert.deepEqual(rejected, [["Could not find where a runs from. It may have just closed, or Windows did not allow reading it.", false]]);

  const thrown = [];
  await openLocation({ name: "a", pids: [1] }, {
    openFileLocation: () => { throw new Error("boom"); },
  }, (t, ok) => thrown.push([t, ok]));
  assert.deepEqual(thrown, [["Could not find where a runs from. It may have just closed, or Windows did not allow reading it.", false]]);

  // A message line that throws must not turn the returned promise into a rejection.
  await openLocation({ name: "a", pids: [1] }, {
    openFileLocation: () => Promise.resolve(1),
  }, () => { throw new Error("say"); });
});

test("openLocation shows the failure line when the folder count is not a number", async () => {
  for (const folders of [undefined, "2", 0, NaN]) {
    const said = [];
    await openLocation({ name: "a", pids: [1] }, {
      openFileLocation: () => Promise.resolve(folders),
    }, (t, ok) => said.push([t, ok]));
    assert.deepEqual(said, [["Could not find where a runs from. It may have just closed, or Windows did not allow reading it.", false]]);
  }
});

test("latestOnly lets only the newest request write, and cancel silences all", () => {
  const said = [];
  const guard = latestOnly();
  const first = guard.wrap((t) => said.push(t));
  const second = guard.wrap((t) => said.push(t));
  first("old");
  second("new");
  assert.deepEqual(said, ["new"]);
  const third = guard.wrap((t) => said.push(t));
  guard.cancel();
  third("after hide");
  assert.deepEqual(said, ["new"]);
});
