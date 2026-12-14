// LOQ Monitor | Tests of the keyboard shortcuts
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Shortcuts = require("../src/shortcuts.js");

const state = { enabled: true, blocked: false, mini: false, pageFor: (k) => (k === "1" ? "overview" : null) };
const press = (key, more = {}, event = {}) => Shortcuts.actionFor({ key, ...event }, { ...state, ...more });

test("a key asks for its action", () => {
  assert.deepEqual(press("1"), { action: "page", page: "overview" });
  assert.deepEqual(press("T"), { action: "theme" });
  assert.deepEqual(press("/"), { action: "search" });
  assert.equal(press("x"), null);
  assert.equal(press("Escape"), null);
});

test("nothing happens while typing, blocked, turned off or with a modifier", () => {
  assert.equal(press("t", {}, { target: { tagName: "INPUT" } }), null);
  assert.equal(press("t", { blocked: true }), null);
  assert.equal(press("t", { enabled: false }), null);
  assert.equal(press("t", {}, { ctrlKey: true }), null);
});

test("mini mode takes only M and Escape", () => {
  assert.deepEqual(press("m", { mini: true }), { action: "mini" });
  assert.deepEqual(press("Escape", { mini: true }), { action: "mini" });
  assert.equal(press("t", { mini: true }), null);
});
