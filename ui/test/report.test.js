// LOQ Monitor | Tests of the plain-text diagnosis report
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Report = require("../src/report.js");

const lines = (...parts) => parts.join("\r\n");

test("report writes all sections in order from a full model", () => {
  const text = Report.text({
    date: "14 December 2026",
    laptop: [["Model", "LOQ 83JC"], ["Windows", "Windows 11"], ["BIOS", ""]],
    items: [
      { level: "hot", title: "Blue screen", evidence: "1 time in 30 days, last 12 Dec.", next: "Check the vents and fans." },
      { level: "warn", title: "Windows ran low on memory", evidence: "2 times in 30 days, last 13 Dec.", next: "Close heavy programs." },
    ],
    notes: ["Windows problems were not checked: the Event Log has not been read."],
    results: [
      { name: "Drive health", level: "ok", text: "Windows reports every drive as healthy.", when: "14 Dec, 10:00" },
      { name: "File system", level: "hot", text: "The file system check found errors.", when: "14 Dec, 10:05" },
    ],
    timeline: [
      { when: "12 Dec 09:00", title: "Blue screen", detail: "Stop code 0x1", count: 1 },
      { when: "13 Dec 10:00", title: "Windows ran low on memory", detail: "Using most: python.exe (12.0 GB)", count: 2 },
    ],
  });
  assert.equal(text, lines(
    "LOQ Monitor diagnosis report",
    "14 December 2026",
    "",
    "LAPTOP",
    "Model: LOQ 83JC",
    "Windows: Windows 11",
    "",
    "FINDINGS",
    "[CRITICAL] Blue screen",
    "1 time in 30 days, last 12 Dec.",
    "Next: Check the vents and fans.",
    "",
    "[WARNING] Windows ran low on memory",
    "2 times in 30 days, last 13 Dec.",
    "Next: Close heavy programs.",
    "",
    "Windows problems were not checked: the Event Log has not been read.",
    "",
    "CHECKS",
    "Drive health: Passed (14 Dec, 10:00) - Windows reports every drive as healthy.",
    "File system: Problem found (14 Dec, 10:05) - The file system check found errors.",
    "",
    "TIMELINE",
    "12 Dec 09:00  Blue screen - Stop code 0x1",
    "13 Dec 10:00  Windows ran low on memory - Using most: python.exe (12.0 GB) (x2)",
  ));
  assert.ok(!/(^|[^\r])\n/.test(text), "every line end is CRLF");
});

test("report with empty inputs still has every section and says so", () => {
  assert.equal(Report.text({ date: "14 December 2026" }), lines(
    "LOQ Monitor diagnosis report",
    "14 December 2026",
    "",
    "LAPTOP",
    "",
    "FINDINGS",
    "No findings.",
    "",
    "CHECKS",
    "No checks run.",
    "",
    "TIMELINE",
    "Nothing recorded.",
  ));
});

test("report redacts every user folder anywhere in the text", () => {
  const text = Report.text({
    date: "14 December 2026",
    laptop: [["User", String.raw`C:\Users\Carol`]],
    items: [{ level: "warn", title: "Crash", evidence: String.raw`Saved in C:\Users\Carol\Documents`, next: String.raw`See C:\Users\Alice\notes.txt` }],
    notes: [String.raw`Copied from C:\Users\Bob`],
    results: [{ name: "Check", level: "ok", text: String.raw`Read C:\Users\Carol`, when: "now" }],
    timeline: [{ when: "today", title: "Change", detail: String.raw`C:\Users\Carol\file`, count: 3 }],
  });
  assert.ok(!/\\Users\\(Carol|Alice|Bob)/.test(text), "no folder name is left");
  assert.equal((text.match(/\\Users\\\.\.\./g) || []).length, 6);
  assert.ok(text.includes(String.raw`C:\Users\...\Documents`));
});

test("report leaves out empty laptop values and handles missing item fields", () => {
  const text = Report.text({
    date: "today",
    laptop: [["BIOS", ""], ["Model", null], ["Windows", "Windows 11"]],
    items: [{ level: "warn", title: "Only a title" }],
    results: [{ name: "Memory", level: "warn" }],
    timeline: [{ when: "now", title: "Only a title" }],
  });
  assert.equal(text, lines(
    "LOQ Monitor diagnosis report",
    "today",
    "",
    "LAPTOP",
    "Windows: Windows 11",
    "",
    "FINDINGS",
    "[WARNING] Only a title",
    "",
    "CHECKS",
    "Memory: Problem found",
    "",
    "TIMELINE",
    "now  Only a title",
  ));
});

test("a user name with a space is hidden whole", () => {
  const out = Report.text({ date: "d", items: [{ level: "warn", title: "C:\\Users\\John Smith\\app.exe", evidence: "", next: "" }] });
  assert.ok(out.includes("C:\\Users\\...\\app.exe"));
  assert.ok(!out.includes("Smith"));
});
