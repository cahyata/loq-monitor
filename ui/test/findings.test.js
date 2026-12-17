// LOQ Monitor | Tests of the findings logic
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Rules = require("../src/rules.js");
const Findings = require("../src/findings.js");

const DAY = 86_400_000;
const NOW = 1_700_000_000_000;
const FORMAT = { temp: (c) => Math.round(c) + "°C", time: (ms) => "T" + ms };

function ev(time, kind, level, title, extra = {}) {
  return { time, kind, level, title, detail: null, source: "Service Control Manager", id: 1, ...extra };
}
function windows(over = {}) {
  return { days: 30, events: [], programs: [], powerEvents: [], failed: [], ...over };
}
function build(over = {}) {
  return Findings.build({
    events: windows(), heat: [], snapshot: null, limits: Rules.LIMITS, records: null,
    now: NOW, format: FORMAT, ...over,
  });
}
function items(over = {}) { return build(over).items; }

function crashNext(record, over = {}) {
  return items({
    events: windows({ events: [ev(NOW, "crash", "hot", "Blue screen")] }),
    records: record === undefined ? null : [record], ...over,
  })[0].next;
}

test("the repeat threshold for programs is exported from Rules", () => {
  assert.equal(Rules.PROGRAM_REPEAT, 3);
});

test("recordFor takes the newest record that ended before the crash", () => {
  const older = { start: NOW - 300_000, end: NOW - 200_000, samples: [] };
  const best = { start: NOW - 100_000, end: NOW - 10_000, samples: [] };
  const later = { start: NOW - 5_000, end: NOW + 5_000, samples: [] };
  assert.equal(Findings.recordFor(NOW, [older, best, later], []), best);
  assert.equal(Findings.recordFor(NOW, [], []), null);
  assert.equal(Findings.recordFor(NOW, null, []), null);
  assert.equal(Findings.recordFor(NOW, false, []), null);
});

test("recordFor rejects a run ended by a shutdown 30 s before its end", () => {
  const record = { start: NOW - 200_000, end: NOW - 60_000, samples: [] };
  assert.equal(Findings.recordFor(NOW, [record], [{ time: NOW - 90_000, action: "Shut down" }]), null);
  assert.equal(Findings.recordFor(NOW, [record], [{ time: NOW - 90_000, action: "Restart" }]), null);
});

test("recordFor rejects a power event between the end and the crash, but not one outside the window", () => {
  const record = { start: NOW - 200_000, end: NOW - 60_000, samples: [] };
  assert.equal(Findings.recordFor(NOW, [record], [{ time: NOW - 30_000, action: "Restart" }]), null);
  assert.equal(Findings.recordFor(NOW, [record], [{ time: NOW - 200_000, action: "Restart" }]), record);
  assert.equal(Findings.recordFor(NOW, [record], [{ time: NOW - 90_000, action: "Unexpected shutdown" }]), record);
});

test("peaks takes the highest readings of the last 60 s and the power brake bit", () => {
  const record = {
    start: NOW - 300_000, end: NOW,
    samples: [
      { t: NOW - 300_000, cpuTemp: 99, gpuTemp: 99, gpuHotspot: 99, throttle: 0x80 },
      { t: NOW - 61_000, cpuTemp: 88, gpuTemp: 78, gpuHotspot: 95, throttle: 0 },
      { t: NOW - 30_000, cpuTemp: 92, gpuTemp: 81, gpuHotspot: 101, throttle: 0x80 },
      { t: NOW, cpuTemp: 70, gpuTemp: 60, gpuHotspot: 80, throttle: 0 },
    ],
  };
  assert.deepEqual(Findings.peaks(record), { cpu: 92, gpu: 81, spot: 101, brake: true });
  assert.deepEqual(Findings.peaks({ end: NOW, samples: [] }), { cpu: null, gpu: null, spot: null, brake: false });
});

test("readingsRows uses the last sample at each offset, with no duplicates", () => {
  const a = { t: NOW - 300_000, cpuTemp: 1 };
  const b = { t: NOW - 60_000, cpuTemp: 2 };
  const c = { t: NOW, cpuTemp: 3 };
  const rows = Findings.readingsRows({ start: a.t, end: NOW, samples: [a, b, c] });
  assert.deepEqual(rows, [a, b, c]);
  assert.deepEqual(Findings.readingsRows(null), []);
});

test("crash events make one item per title, with a count and the last time", () => {
  const list = [
    ev(NOW - 5_000, "crash", "hot", "Blue screen"),
    ev(NOW - 100_000, "crash", "hot", "Blue screen"),
    ev(NOW - 200_000, "crash", "warn", "Shut down without warning"),
  ];
  const out = items({ events: windows({ events: list }) });
  assert.equal(out.length, 2);
  const blue = out.find((x) => x.key === "crash:Blue screen");
  assert.deepEqual(
    [blue.level, blue.title, blue.evidence, blue.check, blue.last, blue.record],
    ["hot", "Blue screen", `2 times in 30 days, last ${FORMAT.time(NOW - 5_000)}.`, null, NOW - 5_000, null],
  );
  const shut = out.find((x) => x.key === "crash:Shut down without warning");
  assert.equal(shut.level, "warn");
  assert.equal(shut.evidence, `1 time in 30 days, last ${FORMAT.time(NOW - 200_000)}.`);
});

test("a crash item with a record shows the last reading and cools when a peak is hot", () => {
  const record = {
    start: NOW - 120_000, end: NOW - 10_000,
    samples: [
      { t: NOW - 30_000, cpuTemp: 70, gpuTemp: 60, gpuHotspot: 80, throttle: 0 },
      { t: NOW - 10_000, cpuTemp: 93, gpuTemp: 80, gpuHotspot: 104, throttle: 0 },
    ],
  };
  const item = items({
    events: windows({ events: [ev(NOW, "crash", "hot", "Blue screen")] }), records: [record],
  })[0];
  assert.equal(item.record, record);
  assert.equal(item.evidence, `1 time in 30 days, last ${FORMAT.time(NOW)}. Last reading ${FORMAT.time(NOW - 10_000)}. Highest in the last minute: CPU 93°C, GPU 80°C, hotspot 104°C.`);
  assert.equal(item.next, "Check the vents and fans, and use the laptop on a hard, flat surface.");
});

test("a missing value in the last reading prints as --", () => {
  const record = { start: NOW - 10_000, end: NOW, samples: [{ t: NOW, cpuTemp: null, gpuTemp: 80 }] };
  const item = items({
    events: windows({ events: [ev(NOW + 1_000, "crash", "hot", "Blue screen")] }), records: [record],
  })[0];
  assert.match(item.evidence, /Last reading T\d+\. Highest in the last minute: CPU --, GPU 80°C, hotspot --\.$/);
});

test("crash next steps: no record, brake, and no overheating", () => {
  assert.equal(
    crashNext(null),
    "No readings were kept from before it. Leave the service running, so the next one is recorded.",
  );
  assert.equal(
    crashNext({ start: NOW - 120_000, end: NOW - 10_000, samples: [{ t: NOW - 10_000, cpuTemp: 50, gpuTemp: 50, gpuHotspot: 60, throttle: 0x80 }] }),
    "Check that the charger fits the laptop and is firmly plugged in.",
  );
  assert.equal(
    crashNext({ start: NOW - 120_000, end: NOW - 10_000, samples: [{ t: NOW - 10_000, cpuTemp: 50, gpuTemp: 50, gpuHotspot: 60, throttle: 0 }] }),
    "The last readings show no overheating. Update drivers and Windows, and check the charger.",
  );
});

test("the crash record and next step come from the newest crash of that title", () => {
  const oldRecord = { start: NOW - 400_000, end: NOW - 300_000, samples: [{ t: NOW - 300_000, cpuTemp: 99, gpuTemp: 95, gpuHotspot: 110, throttle: 0 }] };
  const newRecord = { start: NOW - 120_000, end: NOW - 10_000, samples: [{ t: NOW - 10_000, cpuTemp: 50, gpuTemp: 50, gpuHotspot: 60, throttle: 0 }] };
  const item = items({
    events: windows({ events: [ev(NOW, "crash", "hot", "Blue screen"), ev(NOW - 200_000, "crash", "hot", "Blue screen")] }),
    records: [oldRecord, newRecord],
  })[0];
  assert.equal(item.record, newRecord);
  assert.equal(item.next, "The last readings show no overheating. Update drivers and Windows, and check the charger.");
});

test("hardware errors are one hot item with a count, the last time and the newest title", () => {
  const list = [
    ev(NOW - 5_000, "hardware", "warn", "Corrected memory error"),
    ev(NOW - 20_000, "hardware", "hot", "Uncorrectable memory error"),
  ];
  const item = items({ events: windows({ events: list }) }).find((x) => x.key === "hardware");
  assert.deepEqual(
    [item.level, item.title, item.next, item.check, item.last],
    ["hot", "Hardware errors", "Run Memory test. If the errors repeat, back up your files.", "memory", NOW - 5_000],
  );
  assert.equal(item.evidence, `2 times in 30 days, last ${FORMAT.time(NOW - 5_000)}. Newest: Corrected memory error.`);
});

test("graphics driver errors are a warn item pointing to the NVIDIA driver", () => {
  const item = items({ events: windows({ events: [ev(NOW - 5_000, "graphics", "warn", "NVIDIA driver reported an error")] }) })
    .find((x) => x.key === "graphics");
  assert.deepEqual(
    [item.level, item.title, item.next, item.check],
    ["warn", "Graphics driver errors", "Update the NVIDIA driver.", "drivers"],
  );
  assert.equal(item.evidence, `1 time in 30 days, last ${FORMAT.time(NOW - 5_000)}. Newest: NVIDIA driver reported an error.`);
});

test("drive errors are hot when any is hot and ask for a backup", () => {
  const item = items({ events: windows({ events: [ev(NOW - 5_000, "drive", "hot", "Drive has a bad block")] }) })
    .find((x) => x.key === "driveErrors");
  assert.deepEqual(
    [item.level, item.title, item.next, item.check],
    ["hot", "Drive errors", "Back up your files now, then check the drive.", "drives"],
  );
});

test("programs repeated at least three times make up to three warn items", () => {
  const programs = [
    { name: "game.exe", crashes: 4, hangs: 1, last: NOW - 5_000 },
    { name: "dev.exe", crashes: 4, hangs: 0, last: NOW - 6_000 },
    { name: "tool.exe", crashes: 2, hangs: 1, last: NOW - 7_000 },
    { name: "small.exe", crashes: 2, hangs: 0, last: NOW - 8_000 },
  ];
  const out = items({ events: windows({ programs }) });
  const found = out.filter((x) => x.key.startsWith("program:"));
  assert.deepEqual(found.map((x) => x.key), ["program:game.exe", "program:dev.exe", "program:tool.exe"]);
  assert.deepEqual(
    [found[0].level, found[0].title, found[0].evidence, found[0].next, found[0].check, found[0].last],
    ["warn", "game.exe keeps crashing", "Crashed 4 times, stopped responding 1 time, in 30 days.", "Update or reinstall it.", null, NOW - 5_000],
  );
});

test("heat in the last seven days makes one warn item", () => {
  const heat = [
    { t: NOW - 2 * DAY, e: NOW - 2 * DAY + 1_000, s: "cpu", p: 96, l: 90, m: 3 },
    { t: NOW - 1 * DAY, e: NOW - 1 * DAY + 1_000, s: "gpu", p: 104, l: 90, m: 3 },
    { t: NOW - 10 * DAY, e: NOW - 10 * DAY + 1_000, s: "cpu", p: 120, l: 90, m: 3 },
  ];
  const item = items({ heat }).find((x) => x.key === "heat");
  assert.deepEqual(
    [item.level, item.title, item.evidence, item.next, item.check],
    ["warn", "Temperatures passed their limit", "2 times in the last 7 days. Highest 104°C.", "Check the vents and fans.", null],
  );
  assert.equal(item.last, NOW - 1 * DAY + 1_000);
});

test("drive issues from the snapshot make one item each, with the right check", () => {
  const snapshot = {
    storage: [{ name: "SSD", tempC: 85, usedPct: 95, lifePct: 5 }],
    hardware: [{ type: "Storage", name: "SSD", sensors: [
      { type: "Level", name: "Available Spare", value: 4 },
      { type: "Level", name: "Available Spare Threshold", value: 10 },
    ] }],
  };
  const out = items({ snapshot });
  const spare = out.find((x) => x.key === "drive:SSD:spare");
  const life = out.find((x) => x.key === "drive:SSD:life");
  const temp = out.find((x) => x.key === "drive:SSD:temp");
  const fill = out.find((x) => x.key === "drive:SSD:fill");
  assert.deepEqual(
    [spare.level, spare.title, spare.evidence, spare.next, spare.check, spare.last],
    ["hot", "Drive SSD", "spare blocks low", "Back up your files and plan to replace the drive.", "drives", null],
  );
  assert.deepEqual(
    [life.level, life.evidence, life.next, life.check],
    ["hot", "5% life left", "Back up your files and plan to replace the drive.", "drives"],
  );
  assert.deepEqual(
    [temp.level, temp.evidence, temp.next, temp.check],
    ["hot", "85°C", "Improve the airflow and let it cool.", null],
  );
  assert.deepEqual(
    [fill.level, fill.evidence, fill.next, fill.check],
    ["warn", "95% full", "Free some space on it.", null],
  );
});

test("battery wear makes one warn item pointing to the battery report", () => {
  const snapshot = { battery: { levelPct: 80, degradationPct: 22, acOnline: true } };
  const item = items({ snapshot }).find((x) => x.key === "battery");
  assert.deepEqual(
    [item.level, item.title, item.evidence, item.next, item.check, item.last],
    ["warn", "Battery is worn", "It has lost 22% of its new capacity.", "Run Battery report.", "battery", null],
  );
});

test("items are ordered hot first, then by newest last, with null as now", () => {
  const out = items({
    events: windows({ events: [
      ev(NOW - 1_000, "crash", "warn", "A"),
      ev(NOW - 5_000, "crash", "hot", "B"),
      ev(NOW - 2_000, "graphics", "hot", "G"),
    ] }),
    snapshot: { battery: { levelPct: 80, degradationPct: 22, acOnline: true } },
  });
  assert.deepEqual(out.map((x) => x.key), ["graphics", "crash:B", "battery", "crash:A"]);
});

test("notes say what was not checked, and complete depends only on events and failures", () => {
  const none = build({ events: null, snapshot: null, records: null });
  assert.deepEqual(none.items, []);
  assert.deepEqual(none.notes, ["Windows problems were not checked: the Event Log has not been read."]);
  assert.equal(none.complete, false);

  const failed = build({ events: windows({ failed: ["Programs", "Drives"] }) });
  assert.deepEqual(failed.notes, ["Windows did not let the service read: Programs, Drives. Those were not checked."]);
  assert.equal(failed.complete, false);

  const noFlight = build({ records: false });
  assert.deepEqual(noFlight.notes, ["This sensor service keeps no crash readings. Update LOQ Monitor, or restart the service."]);
  assert.equal(noFlight.complete, true);

  assert.equal(build().complete, true);
  assert.deepEqual(build().notes, []);
});

test("null events, snapshot, heat and records together do not throw", () => {
  const out = Findings.build({ events: null, heat: null, snapshot: null, limits: Rules.LIMITS, records: null, now: NOW, format: FORMAT });
  assert.deepEqual(out.items, []);
  assert.equal(out.complete, false);
  assert.equal(out.notes.length, 1);
});

test("recordFor leaves a record to the earlier crash that followed it", () => {
  const records = [{ start: 0, end: 1_000_000, samples: [] }];
  const power = [{ time: 1_100_000, action: "Unexpected shutdown" }, { time: 2_000_000, action: "Blue screen" }];
  assert.equal(Findings.recordFor(1_100_000, records, power), records[0]);
  assert.equal(Findings.recordFor(2_000_000, records, power), null);
});

test("low-memory events make one finding with the newest program list", () => {
  const list = [
    ev(NOW - 20_000, "memory", "warn", "Windows ran low on memory", { detail: "Using most: python.exe (12.0 GB)" }),
    ev(NOW - 5_000, "memory", "warn", "Windows ran low on memory", { detail: "Using most: brave.exe (1.5 GB)" }),
  ];
  const item = items({ events: windows({ events: list }) }).find((x) => x.key === "memory");
  assert.deepEqual(
    [item.level, item.title, item.evidence, item.next, item.check, item.last, item.record],
    ["warn", "Windows ran low on memory", `2 times in 30 days, last ${FORMAT.time(NOW - 5_000)}. Using most: brave.exe (1.5 GB).`,
      "Close heavy programs before they pile up, or let Windows manage a larger page file.", "startup", NOW - 5_000, null],
  );
});

test("a low-memory event with no program slots leaves the detail out", () => {
  const item = items({ events: windows({ events: [ev(NOW, "memory", "warn", "Windows ran low on memory")] }) })
    .find((x) => x.key === "memory");
  assert.equal(item.evidence, `1 time in 30 days, last ${FORMAT.time(NOW)}.`);
});

test("firmware processor limits make one finding with no check", () => {
  const item = items({ events: windows({ events: [ev(NOW, "cpulimit", "warn", "Firmware limited the processor speed")] }) })
    .find((x) => x.key === "cpulimit");
  assert.deepEqual(
    [item.level, item.title, item.evidence, item.next, item.check],
    ["warn", "Firmware limited the processor speed", `1 time in 30 days, last ${FORMAT.time(NOW)}.`,
      "Check the charger and the vents.", null],
  );
});

test("a service needs three stops and the worst three are shown", () => {
  const stops = (detail, n, last) => Array.from({ length: n }, (_, i) =>
    ev(last - i * 1_000, "service", "warn", "A Windows service stopped unexpectedly", { detail }));
  const list = [
    ...stops("Clipboard User Service", 5, NOW),
    ...stops("Windows Camera Frame Server", 4, NOW - 10_000),
    ...stops("Print Spooler", 3, NOW - 20_000),
    ...stops("SysMain", 3, NOW - 30_000),
    ev(NOW - 50_000, "service", "warn", "A Windows service stopped unexpectedly", { detail: "One-off Service" }),
  ];
  const out = items({ events: windows({ events: list }) }).filter((x) => x.key.startsWith("service:"));
  assert.deepEqual(out.map((x) => x.key),
    ["service:Clipboard User Service", "service:Windows Camera Frame Server", "service:Print Spooler"]);
  assert.deepEqual(
    [out[0].level, out[0].title, out[0].evidence, out[0].next, out[0].check, out[0].last],
    ["warn", "Clipboard User Service keeps stopping", `5 times in 30 days, last ${FORMAT.time(NOW)}.`,
      "Update the program it belongs to. If it is part of Windows, check the Windows files.", "sfc", NOW],
  );
});

test("failed updates make one finding with the newest title and a dism check", () => {
  const list = [
    ev(NOW - 20_000, "update", "warn", "A Windows update failed to install", { detail: "2026-12 Security Update (KB5143579)" }),
    ev(NOW - 5_000, "update", "warn", "A Windows update failed to install", { detail: "Cumulative Update (KB123)" }),
  ];
  const item = items({ events: windows({ events: list }) }).find((x) => x.key === "update");
  assert.deepEqual(
    [item.level, item.title, item.evidence, item.next, item.check, item.last],
    ["warn", "Windows updates failed to install", `2 times in 30 days, last ${FORMAT.time(NOW - 5_000)}. Newest: Cumulative Update (KB123).`,
      "Retry in Windows Update. If it keeps failing, check the Windows image.", "dism", NOW - 5_000],
  );
});

test("recent check results with a problem make a finding each, old and ok ones do not", () => {
  const results = {
    drives: { at: NOW - 1_000, level: "hot", text: "Windows reports a drive as unhealthy.", name: "Drives" },
    internet: { at: NOW - 2_000, level: "warn", text: "The internet check failed.", name: "Internet" },
    processor: { at: NOW - 500, level: "ok", text: "Everything is fine.", name: "Processor" },
    battery: { at: NOW - 40 * DAY, level: "hot", text: "Battery is worn.", name: "Battery" },
  };
  const out = items({ results }).filter((x) => x.key.startsWith("check:"));
  assert.deepEqual(out.map((x) => x.key), ["check:drives", "check:internet"]);
  assert.deepEqual(
    [out[0].level, out[0].title, out[0].evidence, out[0].next, out[0].check, out[0].last],
    ["hot", "Drives found a problem", `Windows reports a drive as unhealthy. Checked ${FORMAT.time(NOW - 1_000)}.`,
      "Run the check again after fixing it.", "drives", NOW - 1_000],
  );
  assert.equal(out[1].check, "internet");
  assert.deepEqual(items({ results: null }).filter((x) => x.key.startsWith("check:")), []);
});

test("a problem first seen just after a change says what changed first", () => {
  const first = NOW - 10 * DAY;
  const change = { time: first - DAY, kind: "driver", title: "Graphics driver installed", detail: "NVIDIA, version 32.0.15.9649" };
  const list = [ev(first, "crash", "hot", "Blue screen"), ev(NOW - 1_000, "crash", "hot", "Blue screen")];
  const item = items({ events: windows({ events: list, changes: [change] }) }).find((x) => x.key === "crash:Blue screen");
  assert.equal(item.evidence, `2 times in 30 days, last ${FORMAT.time(NOW - 1_000)}. First seen ${FORMAT.time(first)}, after: Graphics driver installed (NVIDIA, version 32.0.15.9649). This shows timing, not cause.`);
});

test("the change sentence leaves out a change with no detail", () => {
  const first = NOW - 10 * DAY;
  const change = { time: first - DAY, kind: "update", title: "2026-12 Security Update (KB5143579)", detail: null };
  const item = items({ events: windows({ events: [ev(first, "crash", "warn", "Blue screen")], changes: [change] }) })
    .find((x) => x.key === "crash:Blue screen");
  assert.equal(item.evidence, `1 time in 30 days, last ${FORMAT.time(first)}. First seen ${FORMAT.time(first)}, after: 2026-12 Security Update (KB5143579). This shows timing, not cause.`);
});

test("the change sentence is left out when the change is too old, too early, or after the problem", () => {
  const one = (time, changes) => items({ events: windows({ events: [ev(time, "crash", "warn", "Blue screen")], changes }) })
    .find((x) => x.key === "crash:Blue screen").evidence;
  const at = (time) => ({ time, kind: "driver", title: "Graphics driver installed", detail: "NVIDIA" });
  const first = NOW - 10 * DAY;
  const base = `1 time in 30 days, last ${FORMAT.time(first)}.`;
  assert.equal(one(first, [at(first - 4 * DAY)]), base);   // more than three days before the problem
  assert.equal(one(first, [at(first + DAY)]), base);       // the change came after the problem
  assert.equal(one(first, null), base);                    // an older answer with no changes
  const nearFirst = NOW - 22 * DAY;                         // eight days after the start of the period
  assert.equal(one(nearFirst, [at(NOW - 24 * DAY)]), `1 time in 30 days, last ${FORMAT.time(nearFirst)}.`);  // only six quiet days
});

test("an app update is not named as what came before a problem", () => {
  const first = NOW - 10 * DAY;
  const changes = [{ time: first - DAY, kind: "update", title: "Windows Subsystem for Linux 3.0.5.0 (x64)", detail: null },
    { time: first - DAY, kind: "update", title: "2026-12 .NET Framework Security Update (KB5137299)", detail: null }];
  const item = items({ events: windows({ events: [ev(first, "crash", "warn", "Blue screen")], changes }) })
    .find((x) => x.key === "crash:Blue screen");
  assert.ok(!item.evidence.includes("First seen"));
});

test("two drives of one model make separate findings with different keys", () => {
  const snapshot = {
    storage: [{ name: "SSD", usedPct: 95 }, { name: "SSD", usedPct: 96 }],
    hardware: [{ type: "Storage", name: "SSD", sensors: [] }, { type: "Storage", name: "SSD", sensors: [] }],
  };
  const keys = items({ snapshot }).filter((x) => x.key.startsWith("drive:")).map((x) => x.key);
  assert.equal(keys.length, 2);
  assert.equal(new Set(keys).size, 2);
  assert.ok(keys.includes("drive:SSD:fill"));
});
