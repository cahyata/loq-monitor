// LOQ Monitor | Tests of saving a file
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const SavedFile = require("../src/savedfile.js");
const { createCommands } = require("../src/commands.js");

const noon = new Date(2026, 11, 14, 12, 47, 41).getTime();

test("the file name is the prefix, a compact stamp and the extension", () => {
  assert.equal(SavedFile.name("loq-monitor", "csv", noon), "loq-monitor-20261214-124741.csv");
  assert.equal(SavedFile.name("loq-monitor-report", "txt", noon), "loq-monitor-report-20261214-124741.txt");
});

test("save through Tauri returns the path and calls save_file with the name and content", async () => {
  const calls = [];
  const invoke = async (command, args) => { calls.push({ command, args }); return "C:\\Downloads\\loq-monitor.csv"; };
  const saved = await SavedFile.create({ commands: createCommands({ invoke }) }).save("loq-monitor.csv", "a,b\r\n1,2\r\n", "text/csv");
  assert.deepEqual(saved, { path: "C:\\Downloads\\loq-monitor.csv" });
  assert.deepEqual(calls, [{ command: "save_file", args: { name: "loq-monitor.csv", content: "a,b\r\n1,2\r\n" } }]);
});

test("save in a browser downloads the file and revokes its URL after ten seconds", async () => {
  const made = [], clicked = [], blobs = [], revoked = [], timers = [];
  const document = { createElement(tag) { const a = { tag }; a.click = () => clicked.push(a); made.push(a); return a; } };
  const URL = {
    createObjectURL(blob) { blobs.push(blob); return "blob:loq-monitor"; },
    revokeObjectURL(url) { revoked.push(url); },
  };
  const Blob = class { constructor(parts, options) { this.parts = parts; this.type = options?.type; } };
  const setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
  const saved = await SavedFile.create({ document, URL, Blob, setTimeout }).save("loq-monitor.csv", "a,b", "text/csv");
  assert.deepEqual(saved, { downloaded: "loq-monitor.csv" });
  assert.equal(made.length, 1);
  assert.equal(made[0].tag, "a");
  assert.equal(made[0].download, "loq-monitor.csv");
  assert.equal(made[0].href, "blob:loq-monitor");
  assert.deepEqual(clicked, [made[0]]);
  assert.equal(blobs.length, 1);
  assert.deepEqual(blobs[0].parts, ["a,b"]);
  assert.equal(blobs[0].type, "text/csv");
  assert.deepEqual(timers.map((t) => t.ms), [10_000]);
  assert.deepEqual(revoked, []);
  timers[0].fn();
  assert.deepEqual(revoked, ["blob:loq-monitor"]);
});

test("reveal calls reveal_file and passes a failure back to the caller", async () => {
  const calls = [];
  const invoke = async (command, args) => { calls.push({ command, args }); if (args.path === "missing") throw new Error("gone"); };
  const saver = SavedFile.create({ commands: createCommands({ invoke }) });
  const path = "C:\\Downloads\\loq-monitor.csv";
  await saver.reveal(path);
  assert.deepEqual(calls, [{ command: "reveal_file", args: { path } }]);
  await assert.rejects(() => saver.reveal("missing"), /gone/);
});
