// LOQ Monitor | Tests of the Stats ledger
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Ledger = require("../src/ledger.js");

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
/** The local day of a timestamp, the same year-month-day form the saved day record uses. */
const localDay = (ms) => {
  const d = new Date(ms), p = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
};
const noon = new Date(2026, 0, 1, 12).getTime();

/** A snapshot with no readings, so a test only adds the values it cares about. */
const snap = (change = {}) => ({ cpu: {}, gpu: {}, ram: {}, battery: {}, ...change });
/** A snapshot discharging at `w`, with no CPU or GPU power to learn from. */
const draining = (w, change = {}) => snap({ battery: { rateW: -w }, ...change });
const saved = (now) => ({ day: { date: localDay(now), wh: 0, limitSec: {}, disk: {} }, rest: null });
const ledgerAt = (now, data = saved(now)) => Ledger.create({ saved: data, now });

test("energy uses the time between snapshots, capped at five seconds", () => {
  const led = ledgerAt(noon), s = draining(10);
  led.add(s, noon);                 // the first snapshot has no previous time
  near(led.view().sessionWh, 0);
  led.add(s, noon + 1000);          // one second
  near(led.view().sessionWh, 10 / 3600);
  led.add(s, noon + 7000);          // six seconds, counted as five
  near(led.view().sessionWh, 60 / 3600);
  near(led.view().dayWh, 60 / 3600);
  assert.equal(led.view().power.w, 10);
  assert.equal(led.view().power.estimated, false);
  assert.match(led.view().power.note, /measured at the battery/);
});

test("power on the mains is estimated from the rest learned while on battery", () => {
  const led = ledgerAt(noon);
  led.add(snap({ cpu: { powerW: 10 }, gpu: { powerW: 5 } }), noon);
  assert.equal(led.view().power.estimated, false);
  assert.match(led.view().power.note, /CPU and GPU only/);

  // The battery gives 30 W while CPU and GPU use 15, so 15 W is the rest of the laptop.
  led.add(snap({ battery: { rateW: -30 }, cpu: { powerW: 10 }, gpu: { powerW: 5 } }), noon + 1000);
  led.add(snap({ battery: { rateW: 0 }, cpu: { powerW: 10 }, gpu: { powerW: 5 } }), noon + 2000);
  const v = led.view();
  assert.equal(v.power.w, 30);
  assert.equal(v.power.estimated, true);
  assert.match(v.power.note, /about 15 W/);
  assert.equal(v.estimated, true);   // the session energy includes estimates
  assert.equal(led.toSave().rest, 15);
});

test("a saved rest is smoothed by battery readings and capped at 80 W", () => {
  const led = ledgerAt(noon, { ...saved(noon), rest: 20 });
  const battery = snap({ battery: { rateW: -30 }, cpu: { powerW: 10 }, gpu: { powerW: 5 } });
  led.add(battery, noon);
  led.add(battery, noon + 1000);     // 20 * 0.97 + 15 * 0.03 = 19.85
  led.add(snap({ battery: { rateW: 0 }, cpu: { powerW: 10 }, gpu: { powerW: 5 } }), noon + 2000);
  near(led.view().power.w, 34.85);
  assert.match(led.view().power.note, /about 20 W/);

  const high = ledgerAt(noon, saved(noon));
  high.add(snap({ battery: { rateW: -200 }, cpu: { powerW: 10 }, gpu: { powerW: 5 } }), noon);
  high.add(snap({ battery: { rateW: -200 }, cpu: { powerW: 10 }, gpu: { powerW: 5 } }), noon + 1000);
  assert.equal(high.toSave().rest, 80);
});

test("the day rolls over at local midnight and the crossing second joins the new day", () => {
  const before = new Date(2026, 0, 1, 23, 59, 59).getTime();
  const after = new Date(2026, 0, 2, 0, 0, 0).getTime();
  assert.notEqual(localDay(before), localDay(after));
  const led = ledgerAt(before, { day: { date: localDay(before), wh: 1, limitSec: { 4: 9 }, disk: {} }, rest: null });
  const s = draining(10, { gpu: { throttleMask: 0x4 } });

  led.add(s, before);
  near(led.view().dayWh, 1);         // yesterday's energy is still there
  led.add(s, after);                 // one second, crossing midnight

  const data = led.toSave();
  assert.equal(data.day.date, localDay(after));
  near(data.day.wh, 10 / 3600);      // the crossing second is in the new day, not lost or left in the old one
  assert.deepEqual(data.day.limitSec, { 4: 1 });
  near(led.view().sessionLimitSec[0x4], 1);
  near(led.view().sessionWh, 10 / 3600);
  assert.deepEqual(JSON.parse(JSON.stringify(data.day)), data.day);   // still a plain saved record
});

test("GPU limit seconds accumulate for each limit in the session and the day", () => {
  const led = ledgerAt(noon);
  const s = draining(10, { gpu: { throttleMask: 0x24 } });   // heat limit and power limit
  led.add(s, noon);
  led.add(s, noon + 2000);
  led.add(s, noon + 4000);
  const v = led.view();
  for (const bit of [0x20, 0x4]) {
    near(v.sessionLimitSec[bit], 4);
    near(v.dayLimitSec[bit], 4);
  }
  assert.deepEqual(led.toSave().day.limitSec, { 32: 4, 4: 4 });
});

test("session buckets ignore absent, null and non-finite readings", () => {
  const led = Ledger.create({ saved: null, now: noon });
  led.add(snap(), noon);
  led.add(snap({ cpu: { tempC: 50, load: 20 }, ram: { usedGB: 8 } }), noon + 1000);
  led.add(snap({ cpu: { tempC: NaN, load: null, powerW: Infinity }, ram: { usedGB: NaN } }), noon + 2000);
  led.add(snap({ cpu: { tempC: 60, load: 40 }, ram: { usedGB: 9 } }), noon + 3000);
  const st = led.view().stats;
  assert.deepEqual(st.cpuTemp, { min: 50, max: 60, sum: 110, n: 2 });
  assert.deepEqual(st.cpuLoad, { min: 20, max: 40, sum: 60, n: 2 });
  assert.deepEqual(st.ram, { min: 8, max: 9, sum: 17, n: 2 });
  assert.equal(st.gpuPower.n, 0);
  near(st.cpuTemp.sum / st.cpuTemp.n, 55);
});

test("drive write counters are marked at the first reading and reset only for a new day", () => {
  const led = Ledger.create({ saved: null, now: noon });
  const drive = (mb) => snap({
    storage: [{ name: "Disk A" }],
    hardware: [{ name: "Disk A", type: "Storage", sensors: [{ type: "Data", name: "Data Written", value: mb }] }],
  });
  led.add(drive(100), noon);
  led.add(drive(150), noon + 1000);
  const v = led.view();
  assert.equal(v.sessionDisk["Disk A"], 100);
  assert.equal(v.dayDisk["Disk A"], 100);
  assert.equal(led.toSave().day.disk["Disk A"], 100);

  led.add(drive(200), new Date(2026, 0, 2, 0, 0, 0).getTime());
  assert.equal(led.view().sessionDisk["Disk A"], 100);
  assert.equal(led.view().dayDisk["Disk A"], 200);
});

test("the network history keeps the last five minutes of snapshots", () => {
  const led = Ledger.create({ saved: null, now: noon });
  assert.equal(led.view().netKeep, 300);
  for (let i = 0; i <= 305; i++) led.add(snap(), noon + i * 1000);
  assert.equal(led.view().netHist.length, 300);
  assert.deepEqual(led.view().netHist[299], { down: 0, up: 0 });
});

test("a reset starts a new session and marks the drives again", () => {
  const led = Ledger.create({ saved: null, now: noon });
  const drive = snap({
    storage: [{ name: "Disk A" }],
    hardware: [{ name: "Disk A", type: "Storage", sensors: [{ type: "Data", name: "Data Written", value: 100 }] }],
  });
  led.add(drive, noon);
  led.add({ ...drive, battery: { rateW: -10 } }, noon + 1000);
  led.reset(noon + 2000);
  const v = led.view();
  near(v.sessionWh, 0);
  assert.equal(v.sessionStart, noon + 2000);
  assert.equal(v.sessionDisk["Disk A"], 100);
});

/** A snapshot with storage drives named in the given order, each with its own Data Written (GB). */
const withDrives = (list) => snap({
  storage: list.map(([name]) => ({ name })),
  hardware: list.map(([name, gb]) => ({ type: "Storage", name, sensors: [{ type: "Data", name: "Data Written", value: gb }] })),
});

test("the written-today baseline of a drive survives a change of the drive order", () => {
  const led = ledgerAt(noon);
  led.add(withDrives([["A", 100], ["B", 500]]), noon);
  const data = led.toSave();
  const next = ledgerAt(noon + 1000, data);
  next.add(withDrives([["B", 510], ["A", 103]]), noon + 1000);   // B is now listed first
  const v = next.view();
  assert.deepEqual([v.dayDisk["A"], v.dayDisk["B"]], [100, 500]);
});

test("two drives of one model keep separate baselines", () => {
  const led = ledgerAt(noon);
  led.add(withDrives([["SSD", 100], ["SSD", 900]]), noon);
  const day = led.view().dayDisk;
  assert.equal(Object.keys(day).length, 2);
  assert.deepEqual(Object.values(day).sort((a, b) => a - b), [100, 900]);
});

test("a day saved with the older position keys is read once and moved to the new keys", () => {
  const data = { day: { date: localDay(noon), wh: 0, limitSec: {}, disk: { "0 A": 40 } }, rest: null };
  const led = ledgerAt(noon, data);
  led.add(withDrives([["A", 100]]), noon);
  assert.equal(led.view().dayDisk["A"], 40);
  assert.equal("0 A" in led.view().dayDisk, false);
});
