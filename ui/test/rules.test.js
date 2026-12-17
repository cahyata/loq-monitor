// LOQ Monitor | Tests of the reading rules
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Rules = require("../src/rules.js");

const limits = Rules.LIMITS;
/** Checks a rule at each value: [[input, level], ...]. */
const levels = (rule, table) => { for (const [input, level] of table) assert.equal(rule(input), level, "input " + input); };

/** A snapshot with nothing to report. */
function quiet(change = {}) {
  return {
    cpu: { tempC: 50 }, gpu: { tempC: 45, hotspotC: 55, vramUsedMB: 1000, vramTotalMB: 8000 }, ram: { loadPct: 40 },
    storage: [{ name: "Drive A", tempC: 45, usedPct: 50, lifePct: 95 }], battery: { levelPct: 80 }, hardware: [], ...change,
  };
}
const driveHardware = (name, sensors) => ({ name, type: "Storage", sensors: sensors.map(([type, n, value]) => ({ type, name: n, value })) });
const found = (change, user = limits) => Rules.findings(quiet(change), user).map((f) => [f.part, f.kind ?? null, f.level]);
/** The display words the page injects: a bare temperature and a bare percentage. */
const words = { temp: (c) => (c == null ? "--" : String(c)), pct: (v) => (v == null ? "--" : String(v)) };
const summary = (change, user = limits) => Rules.summary(quiet(change), user, words);

test("a CPU or GPU temperature follows the user's limits", () => {
  levels((c) => Rules.temp(c, limits), [[null, ""], [undefined, ""], [74.9, "ok"], [75, "warn"], [89.9, "warn"], [90, "hot"]]);
  assert.equal(Rules.temp(60, { warn: 50, hot: 60, spot: 70 }), "hot");
});

test("the hotspot warns from the hot limit and is critical from its own", () => {
  levels((c) => Rules.hotspot(c, limits), [[null, ""], [89, "ok"], [90, "warn"], [95, "hot"]]);
});

test("memory and load warn at 80 % and are critical at 90 %", () => {
  levels(Rules.capacity, [[null, "ok"], [79.9, "ok"], [80, "warn"], [89.9, "warn"], [90, "hot"]]);
});

test("the battery warns below 30 % and is critical below 15 %", () => {
  levels(Rules.battery, [[undefined, ""], [30, "ok"], [29, "warn"], [15, "warn"], [14, "hot"], [0, "hot"]]);
});

test("a drive temperature is a warning at 70 and critical at 80", () => {
  levels((c) => Rules.driveTemp(c), [[null, ""], [69, "ok"], [70, "warn"], [79, "warn"], [80, "hot"]]);
});

test("a drive's own lower limit makes it critical earlier, a higher one does not delay it", () => {
  assert.equal(Rules.driveTemp(76, 75), "hot");
  assert.equal(Rules.driveTemp(66, 65), "hot");
  assert.equal(Rules.driveTemp(80, 86), "hot");
  assert.equal(Rules.driveTemp(79, 0), "warn");
});

test("a full drive is never critical", () => {
  levels(Rules.driveFill, [[null, "ok"], [79, "ok"], [80, "warn"], [100, "warn"]]);
});

test("drive life warns at 20 % and is critical at 10 %", () => {
  levels(Rules.driveLife, [[null, ""], [75, "ok"], [21, "ok"], [20, "warn"], [11, "warn"], [10, "hot"], [0, "hot"]]);
});

test("drives join each storage record with its health sensors, also for two drives of one model", () => {
  const list = Rules.drives({
    storage: [{ name: "Twin", tempC: 40, usedPct: 10 }, { name: "Twin", usedPct: 20, lifePct: 50 }],
    hardware: [
      driveHardware("Twin", [["Level", "Life", 91], ["Temperature", "Warning Temperature", 82]]),
      driveHardware("Twin", [["Temperature", "Temperature #1", 55], ["Level", "Available Spare", 3], ["Level", "Available Spare Threshold", 5]]),
    ],
  });
  assert.deepEqual(list.map((d) => [d.key, d.temp, d.tempWarn, d.life, d.spare, d.fill]),
    [["Twin", 40, 82, 91, null, 10], ["Twin\u001f2", 55, null, 50, 3, 20]]);
});

test("a drive without health sensors still has what the storage record says", () => {
  const [d] = Rules.drives({ storage: [{ name: "Plain", tempC: 40, usedPct: 10, lifePct: 99 }] });
  assert.deepEqual([d.temp, d.fill, d.life, d.spare], [40, 10, 99, null]);
});

test("drive issues come in a fixed order and a full drive counts from 90 %", () => {
  const issues = Rules.driveIssues({ spare: 5, spareMin: 5, life: 15, temp: 72, fill: 95 });
  assert.deepEqual(issues.map((x) => [x.kind, x.level]), [["spare", "hot"], ["life", "warn"], ["temp", "warn"], ["fill", "warn"]]);
  assert.deepEqual(Rules.driveIssues({ life: 75, temp: 61, fill: 89.9 }), []);
});

test("the condition of a drive is its worst issue, leaving out how full it is", () => {
  const condition = (d) => { const c = Rules.driveCondition(d); return [c.level, c.reason]; };
  assert.deepEqual(condition({ life: 90, temp: 50, fill: 99 }), ["ok", "healthy"]);
  assert.deepEqual(condition({ life: 15, temp: 85 }), ["hot", "temp"]);
  assert.deepEqual(condition({ life: 15, temp: 72 }), ["warn", "life"]);
  assert.deepEqual(condition({ life: 90, spare: 4, spareMin: 5 }), ["hot", "spare"]);
  assert.deepEqual(condition({ life: null, temp: 40 }), ["", "unknown"]);
});

test("the sensor list judges drive temperatures by the drive limits and leaves limit rows plain", () => {
  const drive = driveHardware("A", [["Temperature", "Composite Temperature", 78], ["Temperature", "Warning Temperature", 76]]);
  assert.equal(Rules.sensor(drive, drive.sensors[0], limits), "hot");
  assert.equal(Rules.sensor(drive, drive.sensors[1], limits), "");
  assert.equal(Rules.sensor(drive, { type: "Temperature", name: "A › Critical Temperature", value: 89 }, limits), "");
  assert.equal(Rules.sensor({ type: "Cpu", sensors: [] }, { type: "Temperature", name: "Core", value: 78 }, limits), "warn");
  assert.equal(Rules.sensor(drive, { type: "Load", name: "Used Space", value: 99 }, limits), "");
});

test("a quiet snapshot has nothing to report", () => {
  assert.deepEqual(found(), []);
});

test("findings list every problem in order", () => {
  assert.deepEqual(found({
    cpu: { tempC: 92 }, gpu: { tempC: 80, hotspotC: 96, vramUsedMB: 7000, vramTotalMB: 8000, throttleMask: 0x4 | 0x20 }, ram: { loadPct: 95 },
    storage: [{ name: "Drive A", tempC: 71, usedPct: 96, lifePct: 8 }], battery: { levelPct: 20 },
  }), [
    ["cpu", null, "hot"], ["gpu", null, "warn"], ["hotspot", null, "hot"], ["ram", null, "hot"], ["vram", null, "warn"],
    ["drive", "life", "hot"], ["drive", "temp", "warn"], ["drive", "fill", "warn"], ["gpuLimit", null, "hot"], ["battery", null, "warn"],
  ]);
});

test("a hotspot below its own limit and a plain power limit are not findings", () => {
  assert.deepEqual(found({ gpu: { tempC: 45, hotspotC: 92, throttleMask: 0x4 } }), []);
});

test("a laptop without a battery or video memory reading reports neither", () => {
  assert.deepEqual(found({ battery: undefined, gpu: { tempC: 45 } }), []);
});

test("power modes have one name each", () => {
  assert.deepEqual([1, 2, 3, 224, 255, 7, undefined].map(Rules.powerMode), ["Quiet", "Balanced", "Performance", "Custom", "Custom", null, null]);
});

test("virtual adapters are left out of the network speed", () => {
  const net = (name, down, up) => ({ name, type: "Network", sensors: [{ name: "Download Speed", value: down }, { name: "Upload Speed", value: up }] });
  const s = { hardware: [net("Wi-Fi", 100, 10), net("Local Area Connection* 1", 50, 5), net("vEthernet (Default Switch)", 7, 7), net("Ethernet", 1, 2)] };
  assert.deepEqual(Rules.netRates(s), { down: 101, up: 12 });
});

test("battery care advice checks high charge on mains, low charge on battery, and wear", () => {
  assert.deepEqual(Rules.batteryCare(null), []);
  assert.deepEqual(Rules.batteryCare(undefined), []);
  assert.deepEqual(Rules.batteryCare({}), []);
  assert.deepEqual(Rules.batteryCare({ acOnline: true, levelPct: 94.9, degradationPct: 19.9 }), []);
  assert.deepEqual(Rules.batteryCare({ acOnline: false, levelPct: 20, degradationPct: 0 }), []);
  assert.deepEqual(Rules.batteryCare({ acOnline: true, levelPct: 95 }), [{ kind: "high", level: "info", value: 95 }]);
  assert.deepEqual(Rules.batteryCare({ acOnline: false, levelPct: 95 }), []);
  assert.deepEqual(Rules.batteryCare({ acOnline: false, levelPct: 19.9 }), [{ kind: "low", level: "warn", value: 19.9 }]);
  assert.deepEqual(Rules.batteryCare({ acOnline: true, levelPct: 10 }), []);
  assert.deepEqual(Rules.batteryCare({ acOnline: true, levelPct: 98, degradationPct: 20 }), [
    { kind: "high", level: "info", value: 98 },
    { kind: "degraded", level: "warn", value: 20 },
  ]);
});

test("an unknown charger state never counts as running on battery", () => {
  assert.deepEqual(Rules.batteryCare({ acOnline: null, levelPct: 10 }), []);
  assert.deepEqual(Rules.batteryCare({ acOnline: undefined, levelPct: 10 }), []);
  assert.deepEqual(Rules.batteryCare({ acOnline: false, levelPct: 10 }), [{ kind: "low", level: "warn", value: 10 }]);
});

test("limit ratio warns from 0.9 and is critical from 0.97", () => {
  levels(Rules.limitLevel, [[null, ""], [undefined, ""], [0, ""], [0.899, ""], [0.9, "warn"], [0.969, "warn"], [0.97, "hot"], [1, "hot"]]);
});

test("network condition judges gateway trouble before DNS trouble", () => {
  assert.deepEqual(Rules.networkCondition(null), { kind: "none", level: "" });
  assert.deepEqual(Rules.networkCondition({}), { kind: "none", level: "" });
  assert.deepEqual(Rules.networkCondition({ gateway: { ip: "192.168.1.1", avgMs: 30, jitterMs: 15, lossPct: 0 } }), { kind: "ok", level: "ok" });
  assert.deepEqual(Rules.networkCondition({ gateway: { ip: "192.168.1.1", avgMs: 100, jitterMs: 0, lossPct: 9 } }), { kind: "gatewayUnsteady", level: "warn" });
  assert.deepEqual(Rules.networkCondition({ gateway: { ip: "192.168.1.1", avgMs: 101, lossPct: 0 } }), { kind: "gatewayBad", level: "hot" });
  assert.deepEqual(Rules.networkCondition({ gateway: { ip: "192.168.1.1", avgMs: 5, lossPct: 10 } }), { kind: "gatewayBad", level: "hot" });
  assert.deepEqual(Rules.networkCondition({ gateway: { ip: "192.168.1.1", avgMs: 31 } }), { kind: "gatewayUnsteady", level: "warn" });
  assert.deepEqual(Rules.networkCondition({ gateway: { ip: "192.168.1.1", jitterMs: 15.1 } }), { kind: "gatewayUnsteady", level: "warn" });
  assert.deepEqual(Rules.networkCondition({ gateway: { ip: "192.168.1.1", lossPct: 1 } }), { kind: "gatewayUnsteady", level: "warn" });
  assert.deepEqual(Rules.networkCondition({
    gateway: { ip: "192.168.1.1", avgMs: 10, jitterMs: 1, lossPct: 0 },
    dns: { ip: "192.168.1.1", avgMs: 200, lossPct: 50 },
  }), { kind: "ok", level: "ok" });
  assert.deepEqual(Rules.networkCondition({
    gateway: { ip: "192.168.1.1", avgMs: 10, jitterMs: 1, lossPct: 0 },
    dns: { ip: "1.1.1.1", avgMs: 150, lossPct: 9 },
  }), { kind: "ok", level: "ok" });
  assert.deepEqual(Rules.networkCondition({
    gateway: { ip: "192.168.1.1", avgMs: 10, jitterMs: 1, lossPct: 0 },
    dns: { ip: "1.1.1.1", avgMs: 151, lossPct: 0 },
  }), { kind: "dnsSlow", level: "warn" });
  assert.deepEqual(Rules.networkCondition({
    gateway: { ip: "192.168.1.1", avgMs: 10, jitterMs: 1, lossPct: 0 },
    dns: { ip: "1.1.1.1", avgMs: 20, lossPct: 10 },
  }), { kind: "dnsSlow", level: "warn" });
});

test("Wi-Fi signal bands classify percentage thresholds", () => {
  assert.deepEqual(Rules.wifiSignal(null), { kind: "unknown", level: "", value: null });
  assert.deepEqual(Rules.wifiSignal(undefined), { kind: "unknown", level: "", value: null });
  assert.deepEqual(Rules.wifiSignal(80), { kind: "excellent", level: "ok", value: 80 });
  assert.deepEqual(Rules.wifiSignal(79.9), { kind: "good", level: "ok", value: 79.9 });
  assert.deepEqual(Rules.wifiSignal(60), { kind: "good", level: "ok", value: 60 });
  assert.deepEqual(Rules.wifiSignal(59.9), { kind: "fair", level: "warn", value: 59.9 });
  assert.deepEqual(Rules.wifiSignal(40), { kind: "fair", level: "warn", value: 40 });
  assert.deepEqual(Rules.wifiSignal(39.9), { kind: "weak", level: "warn", value: 39.9 });
  assert.deepEqual(Rules.wifiSignal(0), { kind: "weak", level: "warn", value: 0 });
});

test("a quiet snapshot has a normal summary with no findings to name", () => {
  assert.deepEqual(summary(), { level: "ok", text: "Everything is within normal range" });
});

test("warnings alone make one watch line, in finding order", () => {
  assert.deepEqual(summary({ cpu: { tempC: 80 }, ram: { loadPct: 85 } }),
    { level: "warn", text: "Watch: CPU 80\u00B0, RAM 85%" });
});

test("critical findings come before warnings and keep their order", () => {
  const { level, text } = summary({
    cpu: { tempC: 92 },
    gpu: { tempC: 80, hotspotC: 96, vramUsedMB: 7000, vramTotalMB: 8000, throttleMask: 0x4 | 0x20 },
    ram: { loadPct: 95 },
    storage: [{ name: "Drive A", tempC: 71, usedPct: 96, lifePct: 8 }],
    battery: { levelPct: 20 },
  });
  assert.equal(level, "hot");
  assert.equal(text, "Hot or critical: CPU 92\u00B0, GPU hotspot 96\u00B0, RAM 95%, SSD 8% life left, GPU slowed (heat limit)" +
    "  \u00B7  Watch: GPU 80\u00B0, VRAM 87.5%, SSD 71\u00B0, SSD 96% full, Battery 20%");
});

test("a drive summary names the kind: temperature, fill, life or spare blocks", () => {
  assert.deepEqual(summary({ storage: [{ name: "Drive A", tempC: 75, usedPct: 50, lifePct: 95 }] }),
    { level: "warn", text: "Watch: SSD 75\u00B0" });
  assert.deepEqual(summary({ storage: [{ name: "Drive A", tempC: 45, usedPct: 95, lifePct: 95 }] }),
    { level: "warn", text: "Watch: SSD 95% full" });
  assert.deepEqual(summary({ storage: [{ name: "Drive A", tempC: 45, usedPct: 50, lifePct: 15 }] }),
    { level: "warn", text: "Watch: SSD 15% life left" });
  assert.deepEqual(summary({
    storage: [{ name: "Drive A", tempC: 45, usedPct: 50, lifePct: 95 }],
    hardware: [driveHardware("Drive A", [["Level", "Available Spare", 3], ["Level", "Available Spare Threshold", 5]])],
  }), { level: "hot", text: "Hot or critical: SSD spare blocks low" });
});

test("a GPU limit says the GPU was slowed and names the limit in lowercase", () => {
  assert.deepEqual(summary({ gpu: { tempC: 45, throttleMask: 0x80 } }),
    { level: "warn", text: "Watch: GPU slowed (power brake)" });
  assert.deepEqual(summary({ gpu: { tempC: 45, throttleMask: 0x20 } }),
    { level: "hot", text: "Hot or critical: GPU slowed (heat limit)" });
});

test("a critical hotspot is named GPU hotspot, not GPU", () => {
  assert.deepEqual(summary({ gpu: { tempC: 45, hotspotC: 96 } }),
    { level: "hot", text: "Hot or critical: GPU hotspot 96\u00B0" });
});

const calm = { cpu: { tempC: 50 }, gpu: { tempC: 50 }, ram: { loadPct: 40 } };
const logWords = { temp: (v) => v + "C", pct: (v) => String(Math.round(v)) };

test("the log names a GPU slowed by heat when every temperature is normal", () => {
  const s = { ...calm, gpu: { tempC: 50, throttleMask: 0x20 } };
  assert.deepEqual(Rules.logLines(s, Rules.LIMITS, logWords), [["CRIT", "GPU slowed (heat limit)"]]);
});

test("the log keeps to what is urgent", () => {
  assert.equal(Rules.logLines({ ...calm, ram: { loadPct: 85 } }, Rules.LIMITS, logWords)[0][0], "OK");
  const s = { ...calm, gpu: { tempC: 92, hotspotC: 99 } };
  assert.deepEqual(Rules.logLines(s, Rules.LIMITS, logWords), [["CRIT", "GPU hotspot 99C"]]);
});

test("partProblems lists drive issues, then battery advice", () => {
  const s = { storage: [{ name: "D", usedPct: 95 }], battery: { levelPct: 50, degradationPct: 30 } };
  assert.deepEqual(Rules.partProblems(s).map((x) => x.part + " " + x.kind), ["drive fill", "battery degraded"]);
});

test("battery health is unknown when the laptop does not say", () => {
  assert.equal(Rules.batteryHealth({ levelPct: 80 }), null);
  assert.equal(Rules.batteryHealth({ degradationPct: 12.5 }), 87.5);
  assert.equal(Rules.batteryHealth(undefined), null);
});
