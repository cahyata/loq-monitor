// LOQ Monitor | Tests of the shared UI helpers
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Ui = require("../src/ui.js");

test("rate formats bytes per second in KB/s and MB/s across boundaries", () => {
  assert.equal(Ui.rate(999), "1 KB/s");
  assert.equal(Ui.rate(1e6), "1.0 MB/s");
  assert.equal(Ui.rate(9.99e6), "10.0 MB/s");
  assert.equal(Ui.rate(1e7), "10 MB/s");
});

test("bitRate formats bytes per second in kbps and Mbps across boundaries", () => {
  assert.equal(Ui.bitRate(124), "1 kbps");
  assert.equal(Ui.bitRate(125000), "1.0 Mbps");
  assert.equal(Ui.bitRate(58.75e6), "470 Mbps");
});

test("speed formats MB/s across boundaries", () => {
  assert.equal(Ui.speed(0), "0 MB/s");
  assert.equal(Ui.speed(0.004), "0 MB/s");
  assert.equal(Ui.speed(0.005), "0.01 MB/s");
  assert.equal(Ui.speed(9.99), "9.99 MB/s");
  assert.equal(Ui.speed(10), "10 MB/s");
});

test("threadLabel names a thread and rounds its load for the bar tooltip", () => {
  assert.equal(Ui.threadLabel(3, 42), "Thread 3: 42 %");
  assert.equal(Ui.threadLabel(1, 41.6), "Thread 1: 42 %");
  assert.equal(Ui.threadLabel(16, 0), "Thread 16: 0 %");
  assert.equal(Ui.threadLabel(16, 100), "Thread 16: 100 %");
});

test("noAccess and OLD_SERVICE return the expected messages", () => {
  assert.equal(
    Ui.noAccess("disk activity"),
    "Windows did not allow measuring disk activity. The sensor service needs administrator rights.",
  );
  assert.equal(
    Ui.OLD_SERVICE,
    "No data. The sensor service that is running is older than this app. Update LOQ Monitor, or restart the service from the new install.",
  );
});

test("el creates an element and sets className and textContent only when given", () => {
  const prevDoc = global.document;
  global.document = {
    createElement(tag) {
      return { tagName: tag };
    },
  };
  try {
    const bare = Ui.el("div");
    assert.equal(bare.tagName, "div");
    assert.equal("className" in bare, false);
    assert.equal("textContent" in bare, false);

    const withCls = Ui.el("span", "note");
    assert.equal(withCls.className, "note");
    assert.equal("textContent" in withCls, false);

    const withEmptyText = Ui.el("p", null, "");
    assert.equal("className" in withEmptyText, false);
    assert.equal(withEmptyText.textContent, "");

    const withZero = Ui.el("b", "num", 0);
    assert.equal(withZero.className, "num");
    assert.equal(withZero.textContent, 0);
  } finally {
    global.document = prevDoc;
  }
});

test("pressed toggles the on class and sets aria-pressed", () => {
  const calls = [];
  const button = {
    classList: {
      toggle(cls, on) { calls.push(["toggle", cls, on]); },
    },
    setAttribute(name, val) { calls.push(["attr", name, val]); },
  };
  Ui.pressed(button, true);
  Ui.pressed(button, false);
  assert.deepEqual(calls, [
    ["toggle", "on", true],
    ["attr", "aria-pressed", "true"],
    ["toggle", "on", false],
    ["attr", "aria-pressed", "false"],
  ]);
});

test("clock names a length of time in seconds, minutes or hours", () => {
  const cases = [[0, "0 s"], [59, "59 s"], [60, "1 min 00 s"], [125, "2 min 05 s"], [3599, "59 min 59 s"], [3600, "1 h 00 min"], [7500, "2 h 05 min"], [0.4, "0 s"], [59.6, "1 min 00 s"]];
  for (const [seconds, text] of cases) assert.equal(Ui.clock(seconds), text, "seconds " + seconds);
});

test("money writes a currency code the locale's way and puts any other text before the number", () => {
  const plain = (...args) => Ui.money(...args).replace(/\s/g, " ");   // Intl uses non-breaking spaces
  assert.equal(plain(1.5, "USD", 2, "en-US"), "$1.50");
  assert.equal(plain(0.35, "eur", 2, "de-DE"), "0,35 €");
  assert.equal(plain(1234, "IDR", 0, "id-ID"), "Rp 1.234");
  assert.equal(plain(1234, "Rp", 0, "en-US"), "Rp 1,234");
  assert.equal(plain(2, "$", 2, "en-US"), "$ 2.00");
  assert.equal(plain(2, "", 2, "en-US"), "2.00");
});

test("sortRows sorts numbers and strings asc/desc with missing values always last", () => {
  const items = [
    { name: "Module 10", val: 5 },
    { name: "Module 2", val: null },
    { name: "alpha", val: 12 },
    { name: "beta", val: "--" },
    { name: "gamma", val: 1 },
  ];
  assert.deepEqual(Ui.sortRows(items, { key: "val" }, "desc").map((r) => r.name), ["alpha", "Module 10", "gamma", "Module 2", "beta"]);
  assert.deepEqual(Ui.sortRows(items, { key: "val" }, "asc").map((r) => r.name), ["gamma", "Module 10", "alpha", "Module 2", "beta"]);
  assert.deepEqual(Ui.sortRows(items, { key: "name" }, "asc").map((r) => r.name), ["alpha", "beta", "gamma", "Module 2", "Module 10"]);
  assert.deepEqual(Ui.sortRows(items, { key: "name" }, "desc").map((r) => r.name), ["Module 10", "Module 2", "gamma", "beta", "alpha"]);
});

test("toggleSort flips direction on the active column and picks sensible defaults on a new column", () => {
  const state = { key: null, dir: "asc" };
  Ui.toggleSort(state, { key: "name" });
  assert.deepEqual(state, { key: "name", dir: "asc" });
  Ui.toggleSort(state, { key: "name" });
  assert.deepEqual(state, { key: "name", dir: "desc" });
  Ui.toggleSort(state, { key: "cpu", numeric: true });
  assert.deepEqual(state, { key: "cpu", dir: "desc" });
  Ui.toggleSort(state, { key: "cpu", numeric: true });
  assert.deepEqual(state, { key: "cpu", dir: "asc" });
});

test("hours writes a duration in hours as minutes or hours and minutes", () => {
  const cases = [
    [null, "--"], [undefined, "--"], [NaN, "--"], [Infinity, "--"],
    [0, "1 min"], [1 / 60, "1 min"], [0.5, "30 min"], [35 / 60, "35 min"],
    [1, "1 h 00 min"], [1.1, "1 h 06 min"], [23.99, "23 h 59 min"],
    [24, "more than a day"], [25, "more than a day"], [-1, "1 min"],
  ];
  for (const [hours, text] of cases) assert.equal(Ui.hours(hours), text, "hours " + hours);
});

test("bytes writes a size in gigabytes as GB or TB, with -- for a missing reading", () => {
  const cases = [
    [null, "--"], [undefined, "--"], [0, "0 GB"], [1, "1 GB"], [999, "999 GB"],
    [999.6, "1000 GB"], [1000, "1.0 TB"], [1536, "1.5 TB"],
  ];
  for (const [gb, text] of cases) assert.equal(Ui.bytes(gb), text, "GB " + gb);
});

test("moved writes data written or read as MB, GB or TB at the same boundaries", () => {
  const cases = [
    [0, "0.0 MB"], [9.9, "9.9 MB"], [10, "10 MB"], [1023, "1023 MB"],
    [1024, "1.0 GB"], [1536, "1.5 GB"], [1048575, "1024.0 GB"],
    [1048576, "1.0 TB"], [1572864, "1.5 TB"],
  ];
  for (const [mb, text] of cases) assert.equal(Ui.moved(mb), text, "MB " + mb);
});

test("errorText extracts readable messages without [object Object]", () => {
  assert.equal(Ui.errorText(new Error("boom")), "boom");
  assert.equal(Ui.errorText("Error: timed out"), "timed out");
  assert.equal(Ui.errorText({ error: "service busy" }), "service busy");
  assert.equal(Ui.errorText({ reason: "unreachable" }), "unreachable");
  assert.equal(Ui.errorText({}), "Unknown error");
  assert.equal(Ui.errorText(null, "Fallback"), "Fallback");
});

test("createNotifier shows info toasts and deduplicated, dismissible error alerts", () => {
  const prevDoc = global.document;
  const makeNode = (tag) => {
    const node = {
      tagName: tag,
      children: [],
      attributes: {},
      hidden: false,
      textContent: "",
      className: "",
      setAttribute(k, v) { this.attributes[k] = v; },
      append(...items) { for (const x of items) { x.parent = this; this.children.push(x); } },
      remove() {
        if (!this.parent) return;
        const i = this.parent.children.indexOf(this);
        if (i >= 0) this.parent.children.splice(i, 1);
      },
    };
    return node;
  };
  global.document = { createElement: makeNode };
  try {
    let clock = 1000;
    const timers = [];
    let popOpen = false;
    const host = makeNode("div");
    host.hidden = true;
    host.matches = (sel) => sel === ":popover-open" && popOpen;
    host.showPopover = () => { popOpen = true; };
    host.hidePopover = () => { popOpen = false; };
    const toastEl = makeNode("div");
    toastEl.hidden = true;

    const notifier = Ui.createNotifier({
      host,
      toastEl,
      setTimeout: (fn, ms) => { const entry = { fn, ms, cleared: false }; timers.push(entry); return entry; },
      clearTimeout: (entry) => { if (entry) entry.cleared = true; },
      now: () => clock,
      maxErrors: 2,
      dedupeMs: 10_000,
    });

    notifier.info("Theme: DARK");
    assert.equal(toastEl.hidden, false);
    assert.equal(toastEl.textContent, "Theme: DARK");
    timers.at(-1).fn();
    assert.equal(toastEl.hidden, true);

    const first = notifier.error("Save failed", new Error("Disk full"));
    assert.equal(notifier.activeCount(), 1);
    assert.equal(host.hidden, false);
    assert.equal(popOpen, true);
    assert.equal(first.msg.textContent, "Save failed: Disk full");
    assert.equal(first.countEl.hidden, true);

    // Repeating the same error bumps the count instead of stacking a second card.
    notifier.error("Save failed", new Error("Disk full"));
    assert.equal(notifier.activeCount(), 1);
    assert.equal(first.countEl.hidden, false);
    assert.equal(first.countEl.textContent, "×2");

    // Dismissing hides host once empty and respects dedupe cooldown until expired.
    first.node.children[3].onclick();
    assert.equal(notifier.activeCount(), 0);
    assert.equal(host.hidden, true);
    assert.equal(popOpen, false);
    assert.equal(notifier.error("Save failed", new Error("Disk full")), null);

    clock += 10_000;
    assert.notEqual(notifier.error("Save failed", new Error("Disk full")), null);
    notifier.error("Network error", "HTTP 500");
    notifier.error("Third error", "Crash", { sticky: true });
    assert.equal(notifier.activeCount(), 2);
  } finally {
    global.document = prevDoc;
  }
});

test("when writes a local date and time in the format the diagnosis panels use", () => {
  const ms = new Date(2026, 11, 14, 10, 5).getTime();
  assert.equal(Ui.when(ms), new Date(ms).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }));
  assert.match(Ui.when(ms), /14 Dec, 10:05/);
});

test("times writes one time in the singular and every other count in the plural", () => {
  assert.equal(Ui.times(1), "1 time");
  assert.equal(Ui.times(0), "0 times");
  assert.equal(Ui.times(3), "3 times");
});

test("row gives every cell its role and keeps an element as the cell", () => {
  const node = () => ({ attrs: {}, children: [], style: { setProperty(k, v) { this[k] = v; } },
    setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k] ?? null; }, append(c) { this.children.push(c); } });
  const prevDoc = global.document;
  global.document = { createElement: node };
  try {
    const own = node();
    own.setAttribute("role", "rowheader");
    const r = Ui.row("sysrow", ["a", own], { cols: true });
    assert.equal(r.attrs.role, "row");
    assert.equal(r.style["--cols"], "2");
    assert.deepEqual(r.children.map((c) => c.attrs.role), ["cell", "rowheader"]);
    assert.equal(r.children[0].textContent, "a");
    assert.equal(r.children[1], own);
  } finally { global.document = prevDoc; }
});

test("notices move into an open modal dialog and back when it closes", () => {
  const prevDoc = global.document;
  try {
    const box = (name) => ({ name, kids: [], append(n) { n.parentNode?.kids.splice(n.parentNode.kids.indexOf(n), 1); n.parentNode = this; this.kids.push(n); } });
    const body = box("body"), dialog = box("dialog");
    let modal = null;
    global.document = { createElement: () => ({ children: [], setAttribute() {}, append() {}, remove() {}, style: {} }), querySelector: (sel) => (sel === "dialog:modal" ? modal : null) };
    let popOpen = false;
    const host = { hidden: true, parentNode: null, children: [], append() {}, matches: () => popOpen, showPopover: () => { popOpen = true; }, hidePopover: () => { popOpen = false; } };
    const toastEl = { hidden: true, parentNode: null };
    body.append(host); body.append(toastEl);
    const n = Ui.createNotifier({ host, toastEl, setTimeout: () => 0, clearTimeout() {} });
    n.error("Boom", "x");
    assert.equal(host.parentNode, body);
    modal = dialog;                               // Settings opens
    n.error("Second", "y");
    assert.equal(host.parentNode, dialog, "the error notices are inside the dialog, so they can be dismissed");
    assert.equal(popOpen, true);
    n.info("Saved");
    assert.equal(toastEl.parentNode, dialog, "the info toast is not behind the dialog");
    modal = null;                                 // Settings closes
    n.info("Done");
    assert.equal(toastEl.parentNode, body);
  } finally { global.document = prevDoc; }
});

test("moved gives -- for a missing value", () => {
  assert.equal(Ui.moved(null), "--");
  assert.equal(Ui.moved(undefined), "--");
  assert.equal(Ui.moved(512), "512 MB");
});
