// LOQ Monitor | Tests of the theme
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { createTheme } = require("../src/theme.js");
const { createPrefs } = require("../src/prefs.js");

test("the chosen theme and effects set the classes, and cycling says which", () => {
  const classes = new Set(), badge = {}, said = [], kept = new Map();
  const classList = { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), contains: (c) => classes.has(c) };
  const document = { documentElement: { classList }, getElementById: () => badge };
  const prefs = createPrefs({ storage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) } });
  const theme = createTheme({ prefs, document, systemLight: { matches: true, addEventListener() {} }, calm: { matches: false }, redraw() {}, toast: (t) => said.push(t) });
  prefs.setOn("fx", false);
  theme.apply();
  assert.deepEqual([classes.has("light"), classes.has("nofx"), badge.hidden], [true, true, true]);
  theme.cycle();
  assert.deepEqual([classes.has("light"), said], [false, ["Theme: DARK"]]);
});
