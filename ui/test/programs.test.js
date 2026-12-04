// LOQ Monitor | Tests of the programs module
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { FORMATS, mergePrograms, sortRows, filterRows } = require("../src/programs.js");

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

test("sortRows breaks ties by name", () => {
  assert.deepEqual(sortRows(rows, "gpu", "desc").map((r) => r.name), ["beta", "gamma", "Alpha"]);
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
