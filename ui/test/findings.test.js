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
