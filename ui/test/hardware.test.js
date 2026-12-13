// LOQ Monitor | Tests of the Hardware page sections
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createHardware } = require("../src/hardware.js");

function setup({ saved, add = ["sensors", "machine"] } = {}) {
  const log = [], saves = [];
  const hw = createHardware({ saved, paint: (id) => log.push("paint " + id), save: (id) => saves.push(id) });
  const hooks = (id) => ({ show: () => log.push(id + ".show"), hide: () => log.push(id + ".hide"), draw: (s) => log.push(id + ".draw " + s.n) });
  for (const id of add) hw.add(id, hooks(id));
  const take = () => log.splice(0);
  return { hw, take, saves, hooks };
}

test("sections start on Sensors, or on the saved one", () => {
  assert.equal(setup().hw.selected, "sensors");
  assert.equal(setup({ saved: "machine" }).hw.selected, "machine");
  assert.equal(setup({ saved: "nonsense" }).hw.selected, "sensors");
});

test("a closed page tells its sections nothing", () => {
  const { hw, take } = setup();
  hw.draw({ n: 1 });
  hw.select("machine");
  assert.deepEqual(take(), ["paint machine"]);
});

test("opening the page shows the chosen section and draws the latest snapshot", () => {
  const { hw, take } = setup();
  hw.draw({ n: 4 });
  take();
  hw.show();
  assert.deepEqual(take(), ["paint sensors", "sensors.show", "sensors.draw 4"]);
});

test("switching section hides one, shows the other and keeps the choice", () => {
  const { hw, take, saves } = setup();
  hw.show(); hw.draw({ n: 2 });
  take();
  hw.select("machine");
  assert.deepEqual(take(), ["sensors.hide", "paint machine", "machine.show", "machine.draw 2"]);
  assert.deepEqual(saves, ["machine"]);
  hw.select("machine");
  assert.deepEqual(take(), []);
});

test("only the shown section is drawn", () => {
  const { hw, take } = setup();
  hw.show(); take();
  hw.draw({ n: 3 });
  assert.deepEqual(take(), ["sensors.draw 3"]);
});

test("leaving the page hides the shown section", () => {
  const { hw, take } = setup();
  hw.show(); take();
  hw.hide();
  assert.deepEqual(take(), ["sensors.hide"]);
});

test("a section added while the page is open on it is shown at once", () => {
  const { hw, take, hooks } = setup({ add: [] });
  hw.draw({ n: 5 });
  hw.show(); take();
  hw.add("sensors", hooks("sensors"));
  assert.deepEqual(take(), ["sensors.show", "sensors.draw 5"]);
});

test("an unknown section is ignored", () => {
  const { hw, take } = setup();
  hw.select("detail");
  assert.equal(hw.selected, "sensors");
  assert.deepEqual(take(), []);
});

test("a failing section reports via onError without throwing", (t) => {
  t.mock.method(console, "error", () => {});
  const reported = [];
  const hw = createHardware({
    saved: "sensors",
    paint() {},
    save() {},
    onError: (id, hook, err) => reported.push({ id, hook, msg: err.message }),
  });
  hw.add("sensors", { show: () => { throw new Error("sensor crash"); } });
  assert.doesNotThrow(() => hw.show());
  assert.deepEqual(reported, [{ id: "sensors", hook: "show", msg: "sensor crash" }]);
});
