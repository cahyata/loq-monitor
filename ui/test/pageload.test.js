// LOQ Monitor | Tests of the scripts the two windows load
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const src = path.join(__dirname, "../src");
const scripts = (page) => [...fs.readFileSync(path.join(src, page), "utf8").matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
const OVERLAY_ONLY = ["overlay.js"];

test("the main window loads every script once", () => {
  const listed = scripts("index.html").sort();
  const files = fs.readdirSync(src).filter((f) => f.endsWith(".js") && !OVERLAY_ONLY.includes(f)).sort();
  assert.deepEqual(listed, files);
});

/* Classic scripts share one scope, so two files declaring one top-level name stop the second from loading. */
for (const page of ["index.html", "overlay.html"]) {
  test(`no two scripts of ${page} declare the same name`, () => {
    const owner = new Map();
    for (const file of scripts(page)) {
      const code = fs.readFileSync(path.join(src, file), "utf8");
      new vm.Script(code, { filename: file });
      for (const [, name] of code.matchAll(/^(?:const|let|class|async function|function|var) ([A-Za-z_$][\w$]*)/gm)) {
        assert.ok(!owner.has(name), `${name} in ${file} and ${owner.get(name)}`);
        owner.set(name, file);
      }
    }
  });
}
