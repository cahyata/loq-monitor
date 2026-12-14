// LOQ Monitor | Timeline of problems, changes and heat
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* The timeline merges the problems Windows recorded, the changes that came before them and the times a sensor
   passed its limit into one ordered list. Repeats of one entry on one local day share a row and carry a count.
   Pure: no page, no storage, no clock; the caller passes `now` and the formatter. Tests: ui/test/timeline.test.js. */

const Timeline = (() => {
  const R = typeof Rules !== "undefined" ? Rules : require("./rules.js");
  const DAY = 86_400_000;

  const number = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const LABEL = new Map(R.HEAT_SENSORS.map(({ key, label }) => [key, label]));

  /** The local calendar day of a time, so repeats group by the day the user saw, not a UTC boundary. */
  const dayOf = (ms) => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  };

  const row = (time, type, level, title, detail) => ({ time, type, level, title, detail, count: 1 });

  function build({ events = null, heat = [], now = 0, format = {}, days = null } = {}) {
    const fmtTemp = typeof format?.temp === "function" ? format.temp : (c) => Math.round(c) + "\u00B0C";
    const windowMs = number(days) ?? number(events?.days) ?? 30;
    const start = number(now) - windowMs * DAY;
    const rows = [];

    for (const e of Array.isArray(events?.events) ? events.events : []) {
      const time = number(e?.time);
      if (time == null) continue;
      const level = e.level === "hot" || e.level === "warn" ? e.level : null;
      rows.push(row(time, "problem", level, String(e.title ?? ""), e.detail == null ? null : String(e.detail)));
    }

    for (const c of Array.isArray(events?.changes) ? events.changes : []) {
      const time = number(c?.time);
      if (time == null) continue;
      rows.push(row(time, "change", null, String(c.title ?? ""), c.detail == null ? null : String(c.detail)));
    }

    for (const p of Array.isArray(events?.programs) ? events.programs : []) {
      const time = number(p?.last);
      if (time == null) continue;
      const crashes = number(p.crashes) ?? 0, hangs = number(p.hangs) ?? 0;
      const what = crashes && hangs ? "crashed or stopped responding" : hangs ? "stopped responding" : "crashed";
      rows.push(row(time, "problem", "warn", `${p.name ?? ""} ${what}`,
        `${crashes} ${crashes === 1 ? "crash" : "crashes"}, ${hangs} ${hangs === 1 ? "hang" : "hangs"} in the period`));
    }

    for (const h of Array.isArray(heat) ? heat : []) {
      const time = number(h?.t);
      if (time == null || time < start) continue;
      rows.push(row(time, "heat", "warn", `${LABEL.get(h.s) ?? h.s} passed its limit`,
        `Peak ${fmtTemp(number(h.p) ?? 0)}`));
    }

    // Repeats of one entry on one local day share a row; the newest time and its level win.
    const merged = new Map();
    for (const r of rows) {
      const key = [dayOf(r.time), r.type, r.title, r.detail].join("|");
      const at = merged.get(key);
      if (!at) merged.set(key, r);
      else {
        at.count++;
        if (r.time > at.time) { at.time = r.time; at.level = r.level; }
      }
    }
    return [...merged.values()].sort((a, b) => b.time - a.time);
  }

  /** All rows, or only the ones of one type. */
  const filter = (rows, type) => (type == null || type === "all"
    ? rows : (Array.isArray(rows) ? rows : []).filter((r) => r?.type === type));

  return { build, filter };
})();

if (typeof module !== "undefined") module.exports = Timeline;   // for the tests, which run in Node

/** The TIMELINE panel. Shares $, Ui and tdeg with the other scripts of the main window. */
const TimelinePanel = typeof document === "undefined" ? null : (() => {
  const { el, paintTable } = Ui;
  const SHOWN = 20;
  const TYPES = { problem: "Problem", change: "Change", heat: "Heat" };
  let all = false, latest = null, drawn = "";

  const when = (ms) => new Date(ms).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  const head = el("div", "sysrow timerow head"); head.setAttribute("role", "row");
  for (const name of ["LAST", "KIND", "WHAT", "DETAIL"]) { const c = el("span", null, name); c.setAttribute("role", "columnheader"); head.append(c); }

  function line(r) {
    const row = el("div", "sysrow timerow"); row.setAttribute("role", "row");
    const what = el("span", r.level, r.title + (r.count > 1 ? " (x" + r.count + ")" : ""));
    for (const cell of [el("span", null, when(r.time)), el("span", null, TYPES[r.type]), what, el("span", null, r.detail ?? "")]) {
      cell.setAttribute("role", "cell"); row.append(cell);
    }
    return row;
  }

  function paint(state) {
    latest = state;
    const { events, heat } = state;
    const rows = Timeline.filter(DiagnosisView.view({ events, heat, now: Date.now(), format: { temp: tdeg } }).timeline, $("timeType").value);
    const next = JSON.stringify([rows, all]);
    if (next === drawn) return;
    drawn = next;
    $("timeState").textContent = rows.length ? rows.length + (rows.length === 1 ? " entry" : " entries") : "";
    $("timeMore").hidden = rows.length <= SHOWN;
    $("timeMore").textContent = all ? "SHOW NEWEST ONLY" : "SHOW ALL " + rows.length + " ENTRIES";
    if (!rows.length) { $("timeRows").replaceChildren(el("p", "note", events ? "Nothing recorded." : "The Event Log has not been read.")); return; }
    paintTable($("timeRows"), head, rows.slice(0, all ? Infinity : SHOWN).map(line));
  }
  $("timeType").onchange = () => { drawn = ""; if (latest) paint(latest); };
  $("timeMore").onclick = () => { all = !all; if (latest) paint(latest); };

  return { paint };
})();
