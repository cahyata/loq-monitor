// LOQ Monitor | Tests of the named Rust commands and events
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { COMMANDS, EVENTS, createCommands, createNotifications } = require("../src/commands.js");

/** Records the bridge calls, so a rename of a command is caught by a test. */
function fake() {
  const calls = [], listeners = [], emits = [];
  const commands = createCommands({
    invoke: (name, args) => { calls.push({ name, args }); return Promise.resolve("ok"); },
    listen: (name, fn) => { listeners.push({ name, fn }); return Promise.resolve(); },
    emit: (name, payload) => { emits.push({ name, payload }); return Promise.resolve(); },
  });
  return { commands, calls, listeners, emits };
}

test("every command calls invoke with its name and argument shape", async () => {
  const cases = [
    ["notify", ["a title", "a body"], "notify", { title: "a title", body: "a body" }],
    ["setTooltip", ["CPU 50 °C"], "set_tooltip", { text: "CPU 50 °C" }],
    ["startService", [], "start_service", undefined],
    ["saveFile", ["a.csv", "1,2"], "save_file", { name: "a.csv", content: "1,2" }],
    ["revealFile", ["C:\\Downloads\\a.csv"], "reveal_file", { path: "C:\\Downloads\\a.csv" }],
    ["openFileLocation", ["chrome", [4, 8]], "open_file_location", { name: "chrome", pids: [4, 8] }],
    ["setCloseToTray", [false], "set_close_to_tray", { enabled: false }],
    ["openSource", ["https://example.com"], "open_source", { url: "https://example.com" }],
    ["runCheck", ["sfc"], "run_check", { id: "sfc" }],
    ["overlayConfigure", [{ corner: "tl", marginX: 16, marginY: 16, monitor: 0 }],
      "overlay_configure", { corner: "tl", marginX: 16, marginY: 16, monitor: 0 }],
    ["overlayMonitors", [], "overlay_monitors", undefined],
    ["overlayResize", [320, 80], "overlay_resize", { w: 320, h: 80 }],
    ["overlayShow", [true], "overlay_show", { visible: true }],
    ["overlayIsVisible", [], "overlay_is_visible", undefined],
    ["overlayRaise", [], "overlay_raise", undefined],
    ["overlayHotkey", ["Ctrl+Shift+O"], "overlay_hotkey", { accelerator: "Ctrl+Shift+O" }],
    ["runSpeedtest", [], "run_speedtest", undefined],
    ["cancelSpeedtest", [], "cancel_speedtest", undefined],
  ];
  for (const [method, args, name, payload] of cases) {
    const { commands, calls } = fake();
    assert.equal(await commands[method](...args), "ok", method);
    assert.deepEqual(calls, [{ name, args: payload }], method);
  }
  assert.deepEqual(COMMANDS.slice().sort(), cases.map((c) => c[2]).sort());
});

test("listeners and emitters use the event names", () => {
  const { commands, listeners, emits } = fake();
  const fn = () => {};
  const onNames = ["appError", "overlayConfig", "overlayState", "overlayError", "speedtestProgress"];
  for (const name of onNames) commands.on[name](fn);
  assert.deepEqual(listeners.map((l) => l.name), ["app-error", "overlay-config", "overlay-state", "overlay-error", "speedtest-progress"]);
  assert.ok(listeners.every((l) => l.fn === fn));

  commands.emit.overlayConfig({ layout: "vertical" });
  commands.emit.overlayError("bad reading");
  assert.deepEqual(emits, [
    { name: "overlay-config", payload: { layout: "vertical" } },
    { name: "overlay-error", payload: "bad reading" },
  ]);
  const used = new Set([...listeners.map((l) => l.name), ...emits.map((e) => e.name)]);
  assert.deepEqual([...used].sort(), EVENTS.slice().sort());
});

test("without the Tauri bridge the module is unavailable and does nothing", () => {
  const commands = createCommands({});
  assert.equal(commands.available, false);
  for (const method of ["startService", "overlayMonitors", "overlayIsVisible", "runSpeedtest"]) {
    assert.equal(commands[method](), undefined, method);
  }
  assert.equal(commands.notify("t", "b"), undefined);
  assert.equal(commands.on.appError(() => {}), undefined);
  assert.equal(commands.emit.overlayError("x"), undefined);
  assert.equal(createCommands().available, false);
});

test("the names match the commands registered in lib.rs", () => {
  const rust = fs.readFileSync(path.join(__dirname, "../src-tauri/src/lib.rs"), "utf8");
  const block = rust.match(/generate_handler!\[([\s\S]*?)\]\)/);
  assert.ok(block, "generate_handler! list not found in lib.rs");
  const registered = block[1].split(",").map((s) => s.trim()).filter(Boolean).map((s) => s.split("::").pop());

  // save_file is renamed from save_csv in a parallel change: until that change lands, either name is fine.
  const old = "save_csv";
  for (const name of COMMANDS) {
    if (name === "save_file" && registered.includes(old)) continue;
    assert.ok(registered.includes(name), `${name} is not registered in lib.rs`);
  }
  for (const name of registered) {
    if (name === old && COMMANDS.includes("save_file")) continue;
    assert.ok(COMMANDS.includes(name), `${name} is registered in lib.rs but not named in commands.js`);
  }
  assert.equal(new Set(COMMANDS).size, COMMANDS.length);
  assert.equal(new Set(EVENTS).size, EVENTS.length);
});

test("a notification is sent only while wanted and possible", () => {
  const sent = [];
  let on = false;
  const commands = { available: true, notify: (title) => { sent.push(title); return Promise.resolve(); } };
  const n = createNotifications({ commands, enabled: () => on, onError: () => {} });
  n.send("a", "");
  on = true;
  n.send("b", "");
  commands.available = false;
  n.send("c", "");
  assert.deepEqual(sent, ["b"]);
});
