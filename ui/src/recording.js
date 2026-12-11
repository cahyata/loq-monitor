// LOQ Monitor | CSV recording
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* The six hours of readings behind the CSV export on the DIAGNOSIS tab. `create({ keep })` starts an empty
   recording, `add(s, now)` records one Snapshot (one per second), `size()` and `oldest()` say what is kept, and
   `text(lastSeconds, { format, unit })` builds the CSV. The module is pure: the page owns the separator choice,
   localStorage and the file dialog, while this module converts Celsius itself and judges no Reading. Rules
   names the power mode. Drive temperatures are kept by drive name, so a drive that comes or goes during a
   recording keeps its own column. Tests: ui/test/recording.test.js. */

const Recording = (() => {
  const R = typeof Rules !== "undefined" ? Rules : require("./rules.js");

  const KEEP = 6 * 3600;    // one Snapshot per second for six hours
  const BOM = "\uFEFF";
  const CRLF = "\r\n";

  // [header, reader, true when the value is a temperature in Celsius]
  const COLUMNS = [
    ["cpu_temp", (s) => s.cpu?.tempC, true], ["cpu_load_pct", (s) => s.cpu?.load], ["cpu_clock_mhz", (s) => s.cpu?.clockMHz], ["cpu_power_w", (s) => s.cpu?.powerW], ["cpu_fan_rpm", (s) => s.cpu?.fanRpm],
    ["gpu_temp", (s) => s.gpu?.tempC, true], ["gpu_hotspot", (s) => s.gpu?.hotspotC, true], ["gpu_vram_temp", (s) => s.gpu?.vramTempC, true], ["gpu_load_pct", (s) => s.gpu?.load], ["gpu_power_w", (s) => s.gpu?.powerW],
    ["gpu_clock_mhz", (s) => s.gpu?.coreClockMHz], ["gpu_mem_clock_mhz", (s) => s.gpu?.memClockMHz], ["gpu_fan_rpm", (s) => s.gpu?.fanRpm], ["vram_used_mb", (s) => s.gpu?.vramUsedMB],
    ["ram_used_gb", (s) => s.ram?.usedGB], ["ram_load_pct", (s) => s.ram?.loadPct], ["battery_pct", (s) => s.battery?.levelPct], ["battery_w", (s) => s.battery?.rateW], ["power_mode", (s) => R.powerMode(s.powerMode)?.toUpperCase()],
  ];

  const pad = (n) => String(n).padStart(2, "0");
  /** The local time of a reading, as YYYY-MM-DD HH:MM:SS. */
  const stamp = (ms) => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  };

  /** Excel splits a CSV file on the list separator of Windows. Where the decimal mark is a comma, that is the semicolon. */
  const quote = (t) => (/[";,\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t);

  function create({ keep = KEEP } = {}) {
    const rows = [];   // { time, values in the order of COLUMNS, drives: { [name]: tempC } }

    function add(s, now) {
      const drives = {};
      for (const d of s?.storage ?? []) if (d?.name != null) drives[d.name] = d.tempC ?? null;
      rows.push({ time: now ?? s?.ts ?? Date.now(), values: COLUMNS.map(([, read]) => read(s ?? {}) ?? null), drives });
      if (rows.length > keep) rows.shift();
    }

    /** Drive names in the rows being exported, in the order each first appears. */
    function driveNames(list) {
      const names = [], seen = new Set();
      for (const r of list) for (const name of Object.keys(r.drives)) {
        if (!seen.has(name)) { seen.add(name); names.push(name); }
      }
      return names;
    }

    /** The CSV of the last `lastSeconds` readings, or of everything kept when that is 0. */
    function text(lastSeconds, { format, unit } = {}) {
      const list = lastSeconds ? rows.slice(-lastSeconds) : rows;
      const sep = format === "semi" ? ";" : ",";
      const u = (unit ?? "C").toLowerCase();
      const fahrenheit = u === "f";
      const num = (v, temp) => {
        if (v == null) return "";
        if (typeof v !== "number") return quote(String(v));
        const c = temp && fahrenheit ? (v * 9) / 5 + 32 : v;
        const t = String(Math.round(c * 10) / 10);
        return format === "semi" ? t.replace(".", ",") : t;
      };
      const names = driveNames(list);
      const head = ["time", ...COLUMNS.map(([name, , temp]) => (temp ? name + "_" + u : name)), ...names.map((n) => `drive_temp_${u} (${n})`)];
      const body = list.map((r) => [
        stamp(r.time),
        ...r.values.map((v, i) => num(v, COLUMNS[i][2])),
        ...names.map((n) => num(r.drives[n], true)),
      ].join(sep));
      return BOM + [head.map(quote).join(sep), ...body].join(CRLF) + CRLF;
    }

    return {
      add, text,
      size: () => rows.length,
      oldest: () => (rows.length ? rows[0].time : null),
    };
  }

  return { create, KEEP, stamp };
})();

if (typeof module !== "undefined") module.exports = Recording;   // for the tests, which run in Node
