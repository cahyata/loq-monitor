// LOQ Monitor | Tests of symptom filters over findings
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Symptoms = require("../src/symptoms.js");

const items = [
  { key: "crash:Blue screen" }, { key: "hardware" }, { key: "heat" },
  { key: "check:memory" }, { key: "check:drivers" }, { key: "update" },
  { key: "memory" }, { key: "cpulimit" }, { key: "driveErrors" }, { key: "drive:C:" },
  { key: "service:Spooler" }, { key: "check:drives" }, { key: "check:updatespace" },
  { key: "program:dwm.exe" }, { key: "graphics" }, { key: "check:sfc" }, { key: "check:dism" },
  { key: "battery" }, { key: "check:battery" }, { key: "check:energy" }, { key: "check:sleep" },
  { key: "check:internet" }, { key: "check:wifi" }, { key: "check:chkdsk" },
];
const keys = (id) => Symptoms.filter(items, id).items.map((x) => x.key);

test("LIST holds every symptom in its shown order", () => {
  assert.deepEqual(Symptoms.LIST.map((x) => x.id), ["all", "shutdown", "slow", "crashes", "hot", "battery", "internet", "storage"]);
  assert.deepEqual(Symptoms.LIST.map((x) => x.label), ["All", "Shuts down", "Slow", "Crashes", "Too hot", "Battery", "Internet", "Storage"]);
});

test("all and an unknown id keep every finding and offer no checks", () => {
  assert.deepEqual(Symptoms.filter(items, "all"), { items, checks: [] });
  assert.deepEqual(Symptoms.filter(items, "does-not-exist"), { items, checks: [] });
  assert.deepEqual(Symptoms.filter([], "all"), { items: [], checks: [] });
});

test("shutdown keeps crash prefixes and exact keys, offers memory and drivers", () => {
  assert.ok(keys("shutdown").includes("crash:Blue screen"));
  assert.ok(keys("shutdown").includes("hardware"));
  assert.ok(keys("shutdown").includes("update"));
  assert.ok(!keys("shutdown").includes("battery"));
  assert.deepEqual(Symptoms.filter(items, "shutdown").checks, ["memory", "drivers"]);
});

test("slow keeps service prefixes and drive readings, offers startup, drives and updatespace", () => {
  assert.ok(keys("slow").includes("service:Spooler"));
  assert.ok(keys("slow").includes("check:drives"));
  assert.ok(keys("slow").includes("driveErrors"));
  assert.ok(!keys("slow").includes("crash:Blue screen"));
  assert.deepEqual(Symptoms.filter(items, "slow").checks, ["startup", "drives", "updatespace"]);
});

test("crashes keeps program prefixes, offers sfc, dism and drivers", () => {
  assert.ok(keys("crashes").includes("program:dwm.exe"));
  assert.ok(keys("crashes").includes("check:sfc"));
  assert.ok(!keys("crashes").includes("heat"));
  assert.deepEqual(Symptoms.filter(items, "crashes").checks, ["sfc", "dism", "drivers"]);
});

test("hot keeps heat and cpulimit only, offers no checks", () => {
  assert.ok(keys("hot").includes("heat"));
  assert.ok(keys("hot").includes("cpulimit"));
  assert.ok(!keys("hot").includes("memory"));
  assert.deepEqual(Symptoms.filter(items, "hot").checks, []);
});

test("battery keeps battery and energy checks, offers battery, energy and sleep", () => {
  assert.ok(keys("battery").includes("battery"));
  assert.ok(keys("battery").includes("check:battery"));
  assert.ok(keys("battery").includes("check:energy"));
  assert.ok(!keys("battery").includes("heat"));
  assert.deepEqual(Symptoms.filter(items, "battery").checks, ["battery", "energy", "sleep"]);
});

test("internet keeps its checks, offers internet, wifi and drivers", () => {
  assert.ok(keys("internet").includes("check:internet"));
  assert.ok(keys("internet").includes("check:wifi"));
  assert.ok(keys("internet").includes("check:drivers"));
  assert.ok(!keys("internet").includes("heat"));
  assert.deepEqual(Symptoms.filter(items, "internet").checks, ["internet", "wifi", "drivers"]);
});

test("storage keeps drive prefixes, offers drives, chkdsk and updatespace", () => {
  assert.ok(keys("storage").includes("drive:C:"));
  assert.ok(keys("storage").includes("check:chkdsk"));
  assert.ok(!keys("storage").includes("heat"));
  assert.deepEqual(Symptoms.filter(items, "storage").checks, ["drives", "chkdsk", "updatespace"]);
});

test("filtering does not change the source array", () => {
  const before = items.map((x) => x.key);
  Symptoms.filter(items, "slow");
  assert.deepEqual(items.map((x) => x.key), before);
});
