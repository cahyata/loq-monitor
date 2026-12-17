// LOQ Monitor | Tests of the overlay tab
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");

const source = readFileSync(join(__dirname, "../src/overlayui.js"), "utf8");

/** Loads overlayui.js on made-up DOM and App objects; returns its module, page hooks and elements. */
function setup({ metrics = [] } = {}) {
  const elements = new Map(), keydown = new Set();
  let created = 0, removed = 0, focused = null;
  const element = (id) => {
    if (!elements.has(id)) {
      const classes = new Set();
      elements.set(id, {
        id, textContent: "", value: "", checked: false, hidden: false, disabled: false,
        style: {}, offsetWidth: 100, clientWidth: 200, children: [],
        classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), contains: (c) => classes.has(c) },
        setAttribute() {}, focus() {}, addEventListener() {},
        append(...kids) { this.children.push(...kids); },
        replaceChildren(...kids) { this.children = kids; },
        querySelector() { return null; },
      });
    }
    return elements.get(id);
  };
  const hooks = {};
  const App = {
    $: element,
    store: { get: (_k, d) => d, set() {} },
    commands: { available: false, on: { overlayState: () => undefined }, overlayConfigure: () => undefined, emit: { overlayConfig: () => undefined } },
    notifyError() {},
    Pages: { add: (id, page) => { hooks[id] = page; }, note() {} },
  };
  const OvMetrics = {
    load: () => ({
      metrics, layout: "compact", corner: "tl", marginX: 16, marginY: 16, monitor: 0,
      accent: "#fff", font: "sans", spacing: "normal", radius: 8, statusColors: true,
      scale: 100, opacity: 100, bg: "#000", labels: true,
    }),
    GROUPS: [], LIST: [], BY_ID: Object.fromEntries(metrics.map((id) => [id, { id, group: "G", label: id.toUpperCase() }])), PRESETS: {}, draw() {},
  };
  const context = {
    App, OvMetrics, Ui: { errorText: (e) => String(e) }, console,
    document: {
      createElement: (tag) => {
        const e = element("created-" + ++created);
        e.tagName = tag; e.focus = () => { focused = e; };
        e.querySelectorAll = (sel) => (sel === "button" ? e.children.filter((c) => c.tagName === "button") : []);
        return e;
      },
      createTextNode: (text) => ({ textContent: text }),
      querySelectorAll: () => [],
      querySelector: () => null,
    },
    addEventListener: (ev, fn) => { if (ev === "keydown") keydown.add(fn); },
    removeEventListener: (ev, fn) => { if (ev === "keydown" && keydown.delete(fn)) removed++; },
  };
  vm.runInNewContext(source + "\nglobalThis.__overlay = OverlayUI;", context, { filename: "overlayui.js" });
  return { module: context.__overlay, hooks, element, keydown, removed: () => removed, focused: () => focused };
}

test("leaving the overlay page stops hotkey capture so keys work on other pages", () => {
  const { module, hooks, element, keydown, removed } = setup();
  assert.equal(module.capturing(), false);
  element("ovKeyBtn").onclick();                    // CHANGE starts capturing a new hotkey
  assert.equal(module.capturing(), true);
  assert.equal(keydown.size, 1);                   // the capture-phase keydown listener is in place
  hooks.overlay.hide();                            // the user leaves the Overlay page
  assert.equal(module.capturing(), false);
  assert.equal(keydown.size, 0, "the capture-phase keydown listener is removed");
  assert.equal(removed(), 1);
  assert.equal(element("ovKeyBtn").textContent, "CHANGE");
  assert.equal(element("ovMsg").textContent.includes("Cancelled"), false, "no cancel message for a page change");
});

test("after a move the focus stays on the arrow that was pressed, or goes to the other one at the end of the list", () => {
  const { element, focused } = setup({ metrics: ["a", "b", "c"] });
  const row = (i) => element("ovOrder").children[i];
  const buttons = (i) => row(i).children.filter((c) => c.tagName === "button");
  buttons(0)[1].onclick();                         // move a down: the list is now b, a, c and a is in row 1
  assert.equal(focused(), buttons(1)[1], "the down arrow of the moved reading keeps the focus");
  buttons(1)[1].onclick();                         // move a down again: it reaches the end, where down is off
  assert.equal(focused(), buttons(2)[0], "the up arrow takes over at the end");
  buttons(2)[0].onclick();                         // move a up: now in row 1
  assert.equal(focused(), buttons(1)[0]);
  buttons(1)[0].onclick();                         // move a up to the top, where up is off
  assert.equal(focused(), buttons(0)[1]);
});
