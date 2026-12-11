// LOQ Monitor | Tests of the CSV recording
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Recording = require("../src/recording.js");

const noon = new Date(2026, 0, 2, 13, 4, 5).getTime();
/** A Snapshot with no readings, so a test only adds the values it cares about. */
const snap = (change = {}) => ({ cpu: {}, gpu: {}, ram: {}, battery: {}, ...change });
const lines = (out) => out.replace(/^\uFEFF/, "").split("\r\n");
/** The data rows of a CSV, without the header or the empty line after the last CRLF. */
const rows = (out) => lines(out).slice(1, -1);
const fields = (line, sep = ",") => line.split(sep);

const HEAD_C = "time,cpu_temp_c,cpu_load_pct,cpu_clock_mhz,cpu_power_w,cpu_fan_rpm,gpu_temp_c,gpu_hotspot_c,gpu_vram_temp_c,gpu_load_pct,gpu_power_w,gpu_clock_mhz,gpu_mem_clock_mhz,gpu_fan_rpm,vram_used_mb,ram_used_gb,ram_load_pct,battery_pct,battery_w,power_mode";
const HEAD_F = "time,cpu_temp_f,cpu_load_pct,cpu_clock_mhz,cpu_power_w,cpu_fan_rpm,gpu_temp_f,gpu_hotspot_f,gpu_vram_temp_f,gpu_load_pct,gpu_power_w,gpu_clock_mhz,gpu_mem_clock_mhz,gpu_fan_rpm,vram_used_mb,ram_used_gb,ram_load_pct,battery_pct,battery_w,power_mode";
const csv = (rec, format = "comma", unit = "C", lastSeconds = 0) => rec.text(lastSeconds, { format, unit });

test("headers name the unit for every temperature, in Celsius and Fahrenheit", () => {
  const rec = Recording.create();
  rec.add(snap(), noon);
  assert.equal(lines(csv(rec))[0], HEAD_C);
  assert.equal(lines(csv(rec, "comma", "F"))[0], HEAD_F);
});

test("the separator, decimal mark and temperature conversion follow the choices", () => {
  const rec = Recording.create();
  rec.add(snap({ cpu: { tempC: 36.5, load: 12.5 } }), noon);
  const comma = lines(csv(rec));
  const semi = lines(csv(rec, "semi"));
  assert.equal(comma[0], HEAD_C);
  assert.equal(semi[0], HEAD_C.replace(/,/g, ";"));
  assert.ok(comma[1].startsWith("2026-01-02 13:04:05,36.5,12.5,"), comma[1]);
  assert.ok(semi[1].startsWith("2026-01-02 13:04:05;36,5;12,5;"), semi[1]);

  const f = lines(csv(rec, "comma", "F"));
  assert.equal(f[0], HEAD_F);
  assert.ok(f[1].startsWith("2026-01-02 13:04:05,97.7,12.5,"), f[1]);
  const drive = Recording.create();
  drive.add(snap({ storage: [{ name: "SSD", tempC: 40 }] }), noon);
  const d = lines(csv(drive, "comma", "F"));
  assert.ok(d[0].endsWith(",drive_temp_f (SSD)"), d[0]);
  assert.ok(d[1].endsWith(",104"), d[1]);
});

test("text with a separator or a quote is quoted, with quotes doubled", () => {
  const comma = Recording.create();
  comma.add(snap({ storage: [{ name: 'Disk, "Fast"', tempC: 40 }] }), noon);
  const c = lines(csv(comma));
  assert.ok(c[0].endsWith(',"drive_temp_c (Disk, ""Fast"")"'), c[0]);
  assert.equal(fields(rows(csv(comma))[0]).length, 21);

  const semi = Recording.create();
  semi.add(snap({ storage: [{ name: 'Disk; "Slow"', tempC: 41 }] }), noon);
  const s = lines(csv(semi, "semi"));
  assert.ok(s[0].endsWith(';"drive_temp_c (Disk; ""Slow"")"'), s[0]);
});

test("the file starts with a UTF-8 BOM and ends every line with CRLF", () => {
  const rec = Recording.create();
  rec.add(snap(), noon);
  rec.add(snap(), noon + 1000);
  const out = csv(rec);
  assert.ok(out.startsWith("\uFEFF"));
  assert.ok(out.endsWith("\r\n"));
  assert.equal(out.split("\r\n").length, 4);   // the header, two readings, then the final empty line
  assert.ok(!out.replace(/\r\n/g, "").includes("\n"));
});

test("a Reading without a value is an empty field", () => {
  const rec = Recording.create();
  rec.add(snap({ cpu: { tempC: null, load: undefined }, storage: [{ name: "SSD", tempC: null }] }), noon);
  const row = fields(rows(csv(rec))[0]);
  assert.equal(row[0], "2026-01-02 13:04:05");
  assert.equal(row[1], "");
  assert.equal(row[2], "");
  assert.equal(row[row.length - 1], "");
  assert.equal(row.length, 21);   // time, 19 columns, one drive
});

test("the power mode is written as uppercase text, blank when unknown", () => {
  const rec = Recording.create();
  rec.add(snap({ powerMode: 3 }), noon);
  rec.add(snap({ powerMode: 1 }), noon + 1000);
  rec.add(snap({ powerMode: 999 }), noon + 2000);
  assert.deepEqual(rows(csv(rec)).map((l) => fields(l)[19]), ["PERFORMANCE", "QUIET", ""]);
});

test("only the six most recent hours of one-per-second readings are kept", () => {
  assert.equal(Recording.KEEP, 6 * 3600);
  const rec = Recording.create();
  for (let i = 0; i <= Recording.KEEP; i++) rec.add(snap(), noon + i * 1000);
  assert.equal(rec.size(), Recording.KEEP);
  assert.equal(rec.oldest(), noon + 1000);
  rec.add(snap(), noon + (Recording.KEEP + 1) * 1000);
  assert.equal(rec.size(), Recording.KEEP);
  assert.equal(rec.oldest(), noon + 2000);

  const small = Recording.create({ keep: 3 });
  for (let i = 0; i < 5; i++) small.add(snap({ cpu: { tempC: i } }), noon + i * 1000);
  assert.equal(small.size(), 3);
  assert.equal(small.oldest(), noon + 2000);
  assert.deepEqual(rows(csv(small)).map((l) => fields(l)[1]), ["2", "3", "4"]);
});

test("a time range selects only the last seconds of the recording", () => {
  const rec = Recording.create();
  for (let i = 0; i < 5; i++) rec.add(snap({ cpu: { tempC: 20 + i } }), noon + i * 1000);
  assert.equal(rows(csv(rec)).length, 5);
  assert.deepEqual(rows(csv(rec, "comma", "C", 2)).map((l) => fields(l)[1]), ["23", "24"]);
  assert.deepEqual(lines(csv(rec, "comma", "C", 10)), lines(csv(rec)));
});

test("each drive keeps its own column when the drives change mid-recording", () => {
  const rec = Recording.create();
  rec.add(snap({ storage: [{ name: "Disk A", tempC: 30 }] }), noon);
  rec.add(snap({ storage: [{ name: "Disk B", tempC: 40 }] }), noon + 1000);
  rec.add(snap({ storage: [{ name: "Disk A", tempC: 31 }, { name: "Disk C", tempC: 50 }] }), noon + 2000);
  const out = lines(csv(rec));
  assert.deepEqual(fields(out[0]).slice(-3), ["drive_temp_c (Disk A)", "drive_temp_c (Disk B)", "drive_temp_c (Disk C)"]);
  assert.deepEqual(rows(csv(rec)).map((l) => fields(l).slice(-3)), [["30", "", ""], ["", "40", ""], ["31", "", "50"]]);
});
