// LOQ Monitor | Tests of the service connection state
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createConnection, OFFLINE_AFTER_MS } = require("../src/connection.js");

function setup() {
  const timers = [];
  let now = 0, id = 0;
  const events = { offline: [], toasts: [], lost: 0, online: [] };
  const conn = createConnection({
    setTimeout: (fn, ms) => {
      const t = { id: ++id, fn, ms, at: now + ms, cleared: false, fired: false };
      timers.push(t);
      return t;
    },
    clearTimeout: (t) => { if (t) t.cleared = true; },
    onShowOffline: (show) => events.offline.push([now, show]),
    onToast: (msg) => events.toasts.push([now, msg]),
    onLost: () => { events.lost++; },
    onOnlineChange: (on) => events.online.push([now, on]),
  });
  function advance(ms) {
    const end = now + ms;
    for (;;) {
      const next = timers.filter((t) => !t.cleared && !t.fired && t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      now = next.at;
      next.fired = true;
      next.fn();
    }
    now = end;
  }
  const shown = () => events.offline.filter(([, on]) => on === true);
  return { conn, events, timers, advance, shown, get now() { return now; } };
}

test("the offline delay is three seconds", () => {
  assert.equal(OFFLINE_AFTER_MS, 3000);
});

test("a short drop that reconnects never shows the offline screen", () => {
  const { conn, events, advance, shown } = setup();
  conn.set(false);
  advance(2000);
  conn.set(true);
  advance(5000);
  assert.deepEqual(shown(), []);
  assert.deepEqual(events.online, [[2000, true]]);
  assert.equal(conn.wasOnline, true);
});

test("the offline screen appears only after three seconds without a connection", () => {
  const { conn, advance, shown } = setup();
  conn.set(false);
  advance(2999);
  assert.deepEqual(shown(), []);
  advance(1);
  assert.deepEqual(shown(), [[3000, true]]);
});

test("another reconnect attempt does not restart the offline timer", () => {
  const { conn, advance, shown } = setup();
  conn.set(false);
  advance(2000);
  conn.set(false);
  advance(1000);
  assert.deepEqual(shown(), [[3000, true]]);
  conn.set(false);
  advance(3000);
  assert.equal(shown().length, 1);
});

test("the lost warning waits for the first connection and fires once per drop", () => {
  const { conn, events, advance } = setup();
  conn.set(false);
  advance(3100);
  assert.equal(events.lost, 0);
  conn.set(true);
  assert.deepEqual(events.online, [[3100, true]]);
  conn.set(false);
  conn.set(false);
  advance(3100);
  assert.equal(events.lost, 1);
  conn.set(true);
  assert.deepEqual(events.toasts, [[6200, "Reconnected to the sensor service"]]);
  conn.set(true);
  assert.equal(events.toasts.length, 1);
  conn.set(false);
  assert.equal(events.lost, 2);
});

test("reconnecting without a drop shows no toast", () => {
  const { conn, events } = setup();
  conn.set(true);
  conn.set(true);
  assert.deepEqual(events.toasts, []);
  assert.equal(events.lost, 0);
});
