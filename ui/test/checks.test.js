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
