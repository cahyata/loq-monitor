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
function setup() {
  const elements = new Map(), keydown = new Set();
  let created = 0, removed = 0;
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
    commands: { available: false, on: { overlayState: () => undefined } },
    notifyError() {},
    Pages: { add: (id, page) => { hooks[id] = page; }, note() {} },
  };
  const OvMetrics = {
    load: () => ({
      metrics: [], layout: "compact", corner: "tl", marginX: 16, marginY: 16, monitor: 0,
      accent: "#fff", font: "sans", spacing: "normal", radius: 8, statusColors: true,
      scale: 100, opacity: 100, bg: "#000", labels: true,
    }),
    GROUPS: [], LIST: [], BY_ID: {}, PRESETS: {}, draw() {},
  };
  const context = {
    App, OvMetrics, Ui: { errorText: (e) => String(e) }, console,
    document: {
      createElement: () => element("created-" + ++created),
      createTextNode: (text) => ({ textContent: text }),
      querySelectorAll: () => [],
      querySelector: () => null,
    },
    addEventListener: (ev, fn) => { if (ev === "keydown") keydown.add(fn); },
    removeEventListener: (ev, fn) => { if (ev === "keydown" && keydown.delete(fn)) removed++; },
  };
  vm.runInNewContext(source + "\nglobalThis.__overlay = OverlayUI;", context, { filename: "overlayui.js" });
  return { module: context.__overlay, hooks, element, keydown, removed: () => removed };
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
