// LOQ Monitor | Tests of the Event Log source for Diagnosis
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createDiagSource } = require("../src/diagsource.js");

const log = (days = 30) => ({ days, collectedAt: 1000, events: [], programs: [], powerEvents: [], failed: [] });
const flush = () => new Promise((done) => setImmediate(done));

/** A link on a made-up clock, with every answer under the test's control. */
function setup({ events = () => log(), flight = () => ({ records: [] }) } = {}) {
  const reads = [], flights = [], changes = [];
  let time = 1000;
  const link = {
    events: (days, force) => { reads.push({ days, force }); return Promise.resolve(events(reads.length)); },
    flight: () => { flights.push(true); return Promise.resolve(flight(flights.length)); },
  };
  const source = createDiagSource({ link, now: () => time, onChange: (s, error) => changes.push({ ...s, error }) });
  return { source, reads, flights, changes, advance: (ms) => { time += ms; } };
}

test("a successful read keeps the answer, the records and the period", async () => {
  const answer = log(30), records = [{ start: 1, end: 2 }];
  const { source, reads, flights } = setup({ events: () => answer, flight: () => ({ records }) });
  assert.equal(source.stale(60_000), true, "nothing read yet");
  assert.deepEqual(source.state(), { days: null, events: null, records: null, loading: false, message: "", failed: null });
  await source.want(30, { force: true });
  assert.deepEqual(reads, [{ days: 30, force: true }]);
  assert.equal(flights.length, 1);
  assert.deepEqual(source.state(), { days: 30, events: answer, records, loading: false, message: "", failed: [] });
  assert.equal(source.stale(60_000), false);
});

test("flight answers become records, false or null", async () => {
  const cases = [
    { flight: () => ({ records: [{ start: 1 }] }), records: [{ start: 1 }] },
    { flight: () => ({}), records: false },
    { flight: () => Promise.reject(Object.assign(new Error("old"), { reason: "older" })), records: false },
    { flight: () => Promise.reject(Object.assign(new Error("gone"), { status: 404 })), records: false },
    { flight: () => Promise.reject(new Error("offline")), records: null },
  ];
  for (const c of cases) {
    const { source } = setup({ events: () => log(7), flight: c.flight });
    await source.want(7);
    assert.deepEqual(source.state().records, c.records);
    assert.equal(source.state().message, "", "the flight answer does not fail the Event Log read");
    assert.equal(source.state().events.days, 7);
  }
});

test("each error reason says why the Event Log could not be read", async () => {
  const http = Object.assign(new Error("HTTP 500: WMI failed"), { reason: "http" });
  const cases = [
    [Object.assign(new Error("old"), { reason: "older" }), "The sensor service that is running is older than this app and cannot read the Event Log. Update LOQ Monitor, or restart the service from the new install."],
    [Object.assign(new Error("down"), { reason: "unreachable" }), "Could not reach the sensor service."],
    [http, "The service answered with HTTP 500: WMI failed."],
    [new Error("boom"), "boom"],
  ];
  for (const [error, message] of cases) {
    const { source, changes } = setup({ events: () => Promise.reject(error) });
    await source.want(30);
    assert.equal(source.state().message, message);
    assert.equal(source.state().events, null, "a first read that fails leaves no events");
    assert.equal(changes.filter((c) => c.error === error).length, 1, "one change raises the error toast");
  }
});

test("failed logs are said exactly as before", async () => {
  const answer = { ...log(), failed: ["System", "Application"] };
  const { source, changes } = setup({ events: () => answer });
  await source.want(30);
  assert.equal(source.state().message, "Windows did not let the service read this log: System, Application.");
  assert.equal(source.state().failed, answer.failed);
  assert.ok(changes.some((c) => c.failed === answer.failed));
});

test("a period changed during a read starts another read for the new period", async () => {
  const pending = [], reads = [];
  const link = {
    events: (days, force) => {
      reads.push({ days, force });
      let resolve;
      const promise = new Promise((done) => { resolve = done; });
      pending.push({ days, resolve });
      return promise;
    },
    flight: () => Promise.resolve({ records: [] }),
  };
  const source = createDiagSource({ link, now: () => 1000 });
  const first = source.want(7);
  assert.equal(source.state().loading, true);
  source.want(30);                    // queued while the seven-day read is in flight
  pending.shift().resolve(log(7));    // the old period finishes
  await first;
  await flush();
  assert.deepEqual(reads, [{ days: 7, force: false }, { days: 30, force: false }]);
  assert.equal(pending.length, 1);
  assert.equal(source.state().events.days, 7);
  pending.shift().resolve(log(30));   // the new period finishes
  await flush();
  assert.equal(source.state().events.days, 30, "the final answer is for the new period");
  assert.deepEqual([source.state().days, source.state().loading], [30, false]);
  assert.equal(source.stale(60_000), false);
});

test("a failed read for a new period clears the old events", async () => {
  let call = 0;
  const { source } = setup({ events: () => (++call === 1 ? Promise.resolve(log(7)) : Promise.reject(new Error("offline"))) });
  await source.want(7);
  assert.equal(source.state().events.days, 7);
  await source.want(30);
  assert.equal(source.state().events, null);
  assert.equal(source.state().message, "offline");
  assert.equal(source.stale(60_000), true);
});

test("a failed refresh of the same period keeps the old events", async () => {
  let call = 0;
  const { source } = setup({ events: () => (++call === 1 ? Promise.resolve(log(30)) : Promise.reject(new Error("offline"))) });
  await source.want(30);
  await source.want(30, { force: true });
  assert.equal(source.state().events.days, 30);
  assert.equal(source.state().message, "offline");
});

test("an answer is stale only after sixty seconds", async () => {
  const { source, advance } = setup();
  await source.want(30);
  assert.equal(source.stale(60_000), false);
  advance(60_000);
  assert.equal(source.stale(60_000), false);
  advance(1);
  assert.equal(source.stale(60_000), true);
  await source.want(30, { force: true });
  assert.equal(source.stale(60_000), false);
});

test("a period change while idle also makes the answer stale", async () => {
  const { source } = setup();
  await source.want(7);
  assert.equal(source.stale(60_000), false);
  const reading = source.want(90, { force: false });
  assert.equal(source.stale(60_000), true, "the answer is for another period");
  await reading;
});
