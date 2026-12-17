// LOQ Monitor | Tests of the speed test session
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const SpeedTest = require("../src/speedtest.js");
const { createCommands } = require("../src/commands.js");

const flush = () => new Promise((resolve) => setImmediate(resolve));

/** A promise whose result the test decides, so a run stays open while progress arrives. */
function deferred() {
  const d = {};
  d.promise = new Promise((resolve, reject) => { d.resolve = resolve; d.reject = reject; });
  return d;
}

/** A speed test on a fake invoke, event listener, clock and callbacks. */
function setup({ answers = {}, invoke, now = new Date(2026, 0, 2, 9, 5) } = {}) {
  const calls = [], errors = [], changes = [], listened = [];
  let handler;
  let clock = now;
  const scripted = (name) => {
    calls.push(name);
    const scripts = answers[name];
    const answer = Array.isArray(scripts) ? scripts.shift() : scripts;
    if (answer instanceof Error) return Promise.reject(answer);
    if (answer?.promise) return answer.promise;
    return Promise.resolve(answer);
  };
  const api = SpeedTest.create({
    commands: createCommands({
      invoke: invoke === null ? undefined : (invoke ?? scripted),
      listen: (event, fn) => { listened.push(event); handler = fn; },
    }),
    now: () => clock,
    onChange: (s) => changes.push(s),
    onError: (title, err, opts) => errors.push({ title, err, opts }),
  });
  return {
    api, calls, errors, changes, listened,
    emit: (payload) => handler({ event: "speedtest-progress", payload }),
    advance: (minutes) => { clock = new Date(clock.getTime() + minutes * 60_000); },
  };
}

const RESULT = { downloadMbps: 94.2, uploadMbps: 41.7, pingMs: 12, jitterMs: 2.4, publicIp: "192.0.2.1" };
const VALUES = { downloadMbps: 94.2, uploadMbps: 41.7, pingMs: 12, jitterMs: 2.4 };

test("listens for progress before any run", () => {
  const t = setup();
  assert.deepEqual(t.listened, ["speedtest-progress"]);
  assert.deepEqual(t.api.state(), {
    running: false, latest: {}, progress: null, phase: "", phaseKey: null,
    last: null, status: "", meta: null,
  });
});

test("a successful run keeps the result, the numbers and the time", async () => {
  const t = setup({ answers: { run_speedtest: RESULT } });
  t.api.toggle();
  assert.deepEqual(t.calls, ["run_speedtest"]);
  assert.equal(t.api.state().running, true);
  assert.equal(t.api.state().status, "Starting...");
  assert.equal(t.api.state().meta, "");
  await flush();
  const s = t.api.state();
  assert.equal(s.running, false);
  assert.equal(s.status, "Tested 09:05");
  assert.deepEqual(s.latest, VALUES);
  assert.equal(s.last.publicIp, RESULT.publicIp);
  assert.equal(s.last.at.getHours(), 9);
  assert.equal(s.last.at.getMinutes(), 5);
  assert.deepEqual(t.errors, []);
});

test("progress events update the numbers, the percent and the phase text", async () => {
  const run = deferred();
  const t = setup({ answers: { run_speedtest: run } });
  t.api.toggle();
  t.emit({ phase: "ping", pingMs: 11, jitterMs: 1.5, progressPct: 10 });
  let s = t.api.state();
  assert.deepEqual(s.latest, { pingMs: 11, jitterMs: 1.5 });
  assert.equal(s.progress, 10);
  assert.equal(s.meta, "10 %");
  assert.equal(s.phase, "Measuring latency...");
  assert.equal(s.status, "Measuring latency...");

  t.emit({ phase: "download", pingMs: 11, jitterMs: 1.5, downloadMbps: 93.4, progressPct: 45 });
  s = t.api.state();
  assert.deepEqual(s.latest, { pingMs: 11, jitterMs: 1.5, downloadMbps: 93.4 });
  assert.equal(s.progress, 45);
  assert.equal(s.phase, "Testing download...");
  assert.equal(s.status, "Testing download...");
  assert.equal(t.changes.length, 3, "the change callback fires on start and each event");
  run.resolve(RESULT);
  await flush();
  assert.equal(t.api.state().status, "Tested 09:05");
});

test("cancelling while running says Cancelled and raises no error toast", async () => {
  const run = deferred(), cancel = deferred();
  const t = setup({ answers: { run_speedtest: run, cancel_speedtest: cancel } });
  t.api.toggle();
  t.emit({ phase: "download", downloadMbps: 50, progressPct: 30 });
  t.api.toggle();
  assert.deepEqual(t.calls, ["run_speedtest", "cancel_speedtest"]);
  assert.equal(t.api.state().status, "Cancelling...");
  assert.equal(t.api.state().running, true);
  run.reject(new Error("speedtest cancelled by user"));
  cancel.resolve();
  await flush();
  const s = t.api.state();
  assert.equal(s.running, false);
  assert.equal(s.status, "Cancelled");
  assert.deepEqual(s.latest, {});
  assert.deepEqual(t.errors, []);
});

test("a failed run says Failed and raises one error toast", async () => {
  const t = setup({ answers: { run_speedtest: new Error("Cloudflare refused the test") } });
  t.api.toggle();
  await flush();
  const s = t.api.state();
  assert.equal(s.running, false);
  assert.equal(s.status, "Failed");
  assert.deepEqual(s.latest, {});
  assert.equal(t.errors.length, 1);
  assert.equal(t.errors[0].title, "Speed test failed");
  assert.equal(t.errors[0].opts.key, "speedtest");
});

test("a failure after a success shows the earlier result and says showing time", async () => {
  const t = setup({ answers: { run_speedtest: [RESULT, new Error("network down")] } });
  t.api.toggle();
  await flush();
  assert.equal(t.api.state().status, "Tested 09:05");

  t.api.toggle();
  assert.deepEqual(t.api.state().latest, {}, "a new run clears this run's numbers");
  t.emit({ phase: "download", downloadMbps: 7, progressPct: 5 });
  await flush();
  const s = t.api.state();
  assert.equal(s.running, false);
  assert.equal(s.status, "Failed \u00B7 showing 09:05 result");
  assert.deepEqual(s.latest, VALUES, "the last completed result is drawn again");
  assert.equal(t.errors.length, 1);
  assert.equal(t.errors[0].title, "Speed test failed");
});

test("a refused cancel command reports a warning, not a failed test", async () => {
  const run = deferred();
  const t = setup({ answers: { run_speedtest: run, cancel_speedtest: new Error("command blocked") } });
  t.api.toggle();
  t.api.toggle();
  await flush();
  assert.equal(t.api.state().status, "Starting...", "the status goes back instead of staying on Cancelling...");
  assert.equal(t.api.state().running, true);
  assert.equal(t.errors.length, 1);
  assert.equal(t.errors[0].title, "Could not cancel the speed test");
  assert.equal(t.errors[0].opts.key, "speedtest-cancel");
  run.reject(new Error("speedtest cancelled"));
  await flush();
  assert.equal(t.api.state().status, "Cancelled");
});

test("a progress event that arrives when no run is going is ignored", async () => {
  const t = setup({ answers: { run_speedtest: RESULT } });
  t.api.toggle();
  await flush();
  const before = t.api.state();
  t.emit({ phase: "upload", uploadMbps: 999, progressPct: 80 });
  const after = t.api.state();
  assert.equal(after.running, false);
  assert.equal(after.status, before.status);
  assert.deepEqual(after.latest, before.latest);
  assert.equal(after.progress, null);
});

test("without invoke the page is told the desktop app is required", () => {
  const t = setup({ invoke: null });
  t.api.toggle();
  assert.equal(t.api.state().status, "Speed test requires the desktop app.");
  assert.equal(t.api.state().running, false);
  assert.deepEqual(t.calls, []);
  assert.deepEqual(t.errors, []);
});
