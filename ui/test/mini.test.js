// LOQ Monitor | Tests of mini mode
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createMiniMode } = require("../src/mini.js");

const root = { classList: { toggle() {} } };
function fakeTauri(calls, fail = false) {
  const win = new Proxy({}, { get: (_t, name) => async (arg) => { if (fail) throw new Error("no"); calls.push([name, arg?.w ?? arg]); } });
  return { window: { getCurrentWindow: () => win }, dpi: { LogicalSize: class { constructor(w) { this.w = w; } } } };
}

test("leaving mini mode restores the size the window had", async () => {
  const calls = [];
  let painted = 0;
  const mini = createMiniMode({ root, tauri: fakeTauri(calls), size: () => ({ width: 900, height: 600 }), changed: () => painted++, onError: assert.fail });
  await mini.set(true);
  assert.equal(mini.on(), true);
  await mini.set(false);
  assert.deepEqual(calls.at(-1), ["setSize", 900]);
  assert.equal(painted, 2);
});

test("a window that will not resize is reported, and outside the app only the layout changes", async () => {
  const errors = [];
  const failing = createMiniMode({ root, tauri: fakeTauri([], true), size: () => ({ width: 1, height: 1 }), changed() {}, onError: (e) => errors.push(e.message) });
  await failing.set(true);
  assert.deepEqual(errors, ["no"]);
  const web = createMiniMode({ root, tauri: undefined, changed() {}, onError: assert.fail });
  await web.set(true);
  assert.equal(web.on(), true);
});

test("a second switch to mini keeps the full size, and quick switches run one after the other", async () => {
  const calls = [];
  const mini = createMiniMode({ root, tauri: fakeTauri(calls), size: () => ({ width: calls.some(([n]) => n === "setSize") ? 280 : 900, height: 600 }), changed() {}, onError: assert.fail });
  const first = mini.set(true);
  const second = mini.set(true);
  const third = mini.set(false);
  await Promise.all([first, second, third]);
  assert.equal(mini.on(), false);
  assert.deepEqual(calls.at(-1), ["setSize", 900], "the full size, not the mini size, comes back");
  assert.deepEqual(calls.slice(0, 4).map(([n]) => n), ["unmaximize", "setMinSize", "setSize", "setAlwaysOnTop"], "the first switch finishes before the next starts");
});
