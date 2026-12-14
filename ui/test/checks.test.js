// LOQ Monitor | Tests of the Windows checks
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Checks = require("../src/checks.js");

test("every button has a command in the app, and every command a button", () => {
  const rust = fs.readFileSync(path.join(__dirname, "../src-tauri/src/checks.rs"), "utf8");
  const table = rust.slice(rust.indexOf("const CHECKS"), rust.indexOf("const PRELUDE"));
  const commands = [...table.matchAll(/^\s+id: "(\w+)",$/gm)].map((m) => m[1]);
  assert.deepEqual(Checks.LIST.map((c) => c.id), commands);
});

test("no command repairs anything", () => {
  const rust = fs.readFileSync(path.join(__dirname, "../src-tauri/src/checks.rs"), "utf8");
  assert.doesNotMatch(rust, /scannow|RestoreHealth|StartComponentCleanup|flushdns|chkdsk [^|]*\/[frx]\b/i);
});

test("a finished check says how it went", () => {
  const sfc = { id: "sfc", name: "Windows files" };
  assert.deepEqual(Checks.notice(sfc, { level: "ok", text: "No damaged Windows files." }, "long\nanswer"),
    { title: "LOQ Monitor: Windows files passed", body: "No damaged Windows files." });
  assert.equal(Checks.notice(sfc, { level: "warn", text: "x" }, "x").title, "LOQ Monitor: Windows files found a problem");
  assert.deepEqual(Checks.notice(sfc, null, "one line"), { title: "LOQ Monitor: Windows files finished", body: "one line" });
  assert.equal(Checks.notice(sfc, null, "two\nlines").body, "The result is on the Diagnosis page.");
  assert.equal(Checks.notice({ id: "memory", name: "Memory test" }, null, "Opened."), null);
});
