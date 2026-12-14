// LOQ Monitor | Tests of the plain verdicts read from Windows check output
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const CheckResults = require("../src/checkresults.js");

const verdict = (level, text) => ({ level, text });

test("drives judges the HealthStatus lines of a disk list", () => {
  assert.deepEqual(
    CheckResults.judge("drives", "FriendlyName : Samsung SSD\nHealthStatus : Healthy\nOperationalStatus : OK"),
    verdict("ok", "Windows reports every drive as healthy."),
  );
  assert.deepEqual(
    CheckResults.judge("drives", "FriendlyName : Disk A\nHealthStatus : Healthy\n\nFriendlyName : Disk B\nHealthStatus : Warning"),
    verdict("warn", "Windows reports a warning for a drive."),
  );
  assert.deepEqual(
    CheckResults.judge("drives", "HealthStatus : Healthy\nHealthStatus : Unhealthy"),
    verdict("hot", "Windows reports a drive as unhealthy."),
  );
  assert.deepEqual(
    CheckResults.judge("drives", "healthstatus : warning\nHEALTHSTATUS : HEALTHY"),
    verdict("warn", "Windows reports a warning for a drive."),
  );
});

test("chkdsk judges a clear file system answer", () => {
  assert.deepEqual(
    CheckResults.judge("chkdsk", "Windows has scanned the file system and found no problems."),
    verdict("ok", "No file system errors found."),
  );
  for (const output of [
    "Errors found. Correcting errors in the master file table.",
    "Windows found problems with the file system.",
    "A file record segment is corrupt.",
    "The volume must be fixed before it can be used.",
  ]) {
    assert.deepEqual(CheckResults.judge("chkdsk", output), verdict("hot", "The file system check found errors."), output);
  }
});

test("sfc judges a clear system-file answer", () => {
  assert.deepEqual(
    CheckResults.judge("sfc", "Windows Resource Protection did not find any integrity violations."),
    verdict("ok", "No damaged Windows files."),
  );
  for (const output of [
    "Windows Resource Protection found integrity violations.",
    "Windows Resource Protection found corrupt files but was unable to fix some of them.",
  ]) {
    assert.deepEqual(CheckResults.judge("sfc", output), verdict("warn", "Some Windows files are damaged."), output);
  }
});

test("dism judges a clear component-store answer", () => {
  assert.deepEqual(
    CheckResults.judge("dism", "No component store corruption detected."),
    verdict("ok", "The Windows image is intact."),
  );
  assert.deepEqual(
    CheckResults.judge("dism", "The component store corruption cannot be repaired."),
    verdict("hot", "The Windows image cannot be repaired."),
  );
  assert.deepEqual(
    CheckResults.judge("dism", "The component store is repairable."),
    verdict("warn", "The Windows image is damaged but can be repaired."),
  );
});

test("updatespace judges the cleanup recommendation", () => {
  assert.deepEqual(
    CheckResults.judge("updatespace", "Cleanup Recommended : No"),
    verdict("ok", "No update cleanup needed."),
  );
  assert.deepEqual(
    CheckResults.judge("updatespace", "Cleanup Recommended : Yes"),
    verdict("warn", "Windows suggests cleaning up old update files."),
  );
});

test("antivirus judges both Defender states, never just one", () => {
  assert.deepEqual(
    CheckResults.judge("antivirus", "Microsoft Defender antivirus: on\nReal-time protection: on"),
    verdict("ok", "Microsoft Defender is on."),
  );
  assert.deepEqual(
    CheckResults.judge("antivirus", "Microsoft Defender antivirus: on\nReal-time protection: OFF"),
    verdict("warn", "Microsoft Defender protection is off."),
  );
  assert.deepEqual(
    CheckResults.judge("antivirus", "MICROSOFT DEFENDER ANTIVIRUS: OFF\nReal-time protection: on"),
    verdict("warn", "Microsoft Defender protection is off."),
  );
});

test("drivers judges device status over the no-problem line", () => {
  assert.deepEqual(
    CheckResults.judge("drivers", "No connected device reports a problem."),
    verdict("ok", "No device reports a problem."),
  );
  for (const output of [
    "Class : Display\nFriendlyName : NVIDIA GeForce RTX 4060\nStatus : Error\nProblem : 31",
    "Class : HIDClass\nFriendlyName : Touchpad\nStatus : Degraded",
  ]) {
    assert.deepEqual(CheckResults.judge("drivers", output), verdict("warn", "A connected device reports a problem."), output);
  }
});

test("internet judges a failure before a partial success", () => {
  assert.deepEqual(
    CheckResults.judge("internet", "Looking up a name (DNS): OK\nReaching the internet: OK"),
    verdict("ok", "The internet is reachable."),
  );
  for (const output of [
    "Looking up a name (DNS): OK\nReaching the internet: FAILED",
    "Looking up a name (DNS): FAILED\nReaching the internet: OK",
  ]) {
    assert.deepEqual(CheckResults.judge("internet", output), verdict("warn", "The internet check failed."), output);
  }
});

test("an unrecognised, foreign or cut-short output has no verdict, never Passed", () => {
  assert.equal(CheckResults.judge("unknown", "anything"), null);
  assert.equal(CheckResults.judge("sfc", "Windows Resource Protection a trouvé des fichiers endommagés."), null);
  assert.equal(CheckResults.judge("internet", "Looking up a name (DNS): OK"), null);
  assert.equal(CheckResults.judge("drives", "FriendlyName : Disk A\nMediaType : SSD"), null);
  assert.equal(CheckResults.judge("antivirus", "Microsoft Defender did not answer. Another antivirus may be in charge."), null);
  assert.equal(CheckResults.judge("dism", "Scanning files... 12%"), null);
});
