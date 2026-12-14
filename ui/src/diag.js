// LOQ Monitor | Diagnosis tab
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* The DIAGNOSIS tab: the times a temperature passed its limit (kept across restarts), the problems
   Windows recorded in its Event Log, restart and shutdown history, and the export of the recent
   sensor readings to a CSV file.
   The history and the readings are collected from every snapshot, also while another tab or the tray
   is showing. The Event Log is read by the service only when this tab asks for it.
   Shares $, store, CFG, tf, tdeg, deg, unit, modeLabel, Link and invoke with main.js; Recording builds the CSV export
   FindingsPanel (findings.js) draws the summary at the top
   and TimelinePanel (timeline.js) the timeline. */

/** Pure grouping, summary and sorting helpers for the Diagnosis tables. Tested in ui/test/diag.test.js. */
const Diag = (() => {
  const R = typeof Rules !== "undefined" ? Rules : require("./rules.js");
  const U = typeof Ui !== "undefined" ? Ui : require("./ui.js");

  const SENSOR_NAMES = Object.fromEntries(R.HEAT_SENSORS.map(({ key, label }) => [key, label]));
  const HEAT_COLS = [
    { key: "t", label: "STARTED", numeric: true, value: (r) => r.t },
    { key: "s", label: "SENSOR", value: (r) => SENSOR_NAMES[r.s] ?? r.s },
    { key: "p", label: "PEAK", numeric: true, value: (r) => r.p },
    { key: "l", label: "LIMIT", numeric: true, value: (r) => r.l },
    { key: "lasted", label: "LASTED", numeric: true, value: (r) => r.e - r.t },
    { key: "m", label: "POWER MODE", value: (r) => R.powerMode(r.m) ?? "--" },
  ];
  const EVENT_COLS = [
    { key: "title", label: "WHAT HAPPENED", value: (g) => g.title },
    { key: "count", label: "HOW OFTEN", numeric: true, value: (g) => g.count },
    { key: "last", label: "LAST", numeric: true, value: (g) => g.last },
  ];
  const PROG_COLS = [
    { key: "name", label: "PROGRAM", value: (p) => p.name },
    { key: "crashes", label: "CRASHED", numeric: true, value: (p) => p.crashes },
    { key: "hangs", label: "NOT RESPONDING", numeric: true, value: (p) => p.hangs },
    { key: "last", label: "LAST", numeric: true, value: (p) => p.last },
    { key: "module", label: "FAULTY FILE", value: (p) => p.module },
  ];
  const POWER_COLS = [
    { key: "time", label: "WHEN", numeric: true, value: (p) => p.time },
    { key: "action", label: "ACTION", value: (p) => p.action },
    { key: "cause", label: "CAUSE", value: (p) => p.cause },
    { key: "program", label: "STARTED BY", value: (p) => p.program ?? p.source },
  ];

  const colByKey = (cols, key) => cols.find((c) => c.key === key) ?? cols[0];

  /** Keeps each blue screen or sudden shutdown on its own row; repeats of other problems are grouped together. */
  function groupEvents(list) {
    const groups = new Map();
    for (const x of list) {
      // The programs named by a low-memory entry differ each time, so those group by title alone and show the newest.
      const key = x.kind === "crash" ? String(x.time) + x.title : x.kind === "memory" ? x.kind + "|" + x.title : [x.kind, x.title, x.detail, x.id].join("|");
      const g = groups.get(key) ?? { ...x, count: 0, last: 0 };
      g.count++;
      g.last = Math.max(g.last, x.time);
      groups.set(key, g);
    }
    return [...groups.values()];
  }

  /** One-line summary of restarts, shutdowns and unexpected stops in the selected period. */
  function powerSummary(list, days) {
    if (!Array.isArray(list)) return "";
    if (!list.length) return `Windows recorded no restarts or shutdowns in the last ${days} days.`;
    const restarts = list.filter((x) => x.action === "Restart");
    const updates = restarts.filter((x) => String(x.cause).startsWith("Windows Update")).length;
    const shutdowns = list.filter((x) => x.action === "Shut down").length;
    const unexpected = list.filter((x) => x.action === "Unexpected shutdown" || x.action === "Blue screen").length;
    const parts = [];
    if (restarts.length) {
      const r = restarts.length + (restarts.length === 1 ? " restart" : " restarts");
      parts.push(updates ? `${r} (${updates} Windows Update)` : r);
    }
    if (shutdowns) parts.push(shutdowns + (shutdowns === 1 ? " shutdown" : " shutdowns"));
    if (unexpected) parts.push(unexpected + (unexpected === 1 ? " unexpected shutdown or crash" : " unexpected shutdowns or crashes"));
    return `Last ${days} days: ${parts.join(", ")}.`;
  }

  function sortBy(rows, cols, state) {
    return U.sortRows(rows, colByKey(cols, state.key), state.dir);
  }

  /** Search-friendly text for a Windows problem row. */
  function formatEventCopy(g) {
    const parts = [g.title, g.detail].filter(Boolean);
    const meta = [g.id != null ? "Event " + g.id : "", g.source].filter(Boolean).join(", ");
    if (meta) parts.push("(" + meta + ")");
    return parts.join(" ");
  }

  /** Search-friendly text for a crashed/not-responding program row. */
  function formatProgramCopy(p) {
    return [p.name, p.module, p.code ? "Exception code " + p.code : ""].filter(Boolean).join(" ");
  }

  /** Search-friendly text for a restart/shutdown history row. */
  function formatPowerCopy(p) {
    const parts = [p.action, p.cause, p.detail, p.program].filter(Boolean);
    const meta = [p.id != null ? "Event " + p.id : "", p.source].filter(Boolean).join(", ");
    if (meta) parts.push("(" + meta + ")");
    return parts.join(" ");
  }

  return { SENSOR_NAMES, HEAT_COLS, EVENT_COLS, PROG_COLS, POWER_COLS, groupEvents, powerSummary, sortBy, formatEventCopy, formatProgramCopy, formatPowerCopy };
})();

if (typeof module !== "undefined") module.exports = Diag;

if (typeof document !== "undefined") (() => {
  const { el, clock, createSortHead, paintTable } = Ui;
  const { SENSOR_NAMES, HEAT_COLS, EVENT_COLS, PROG_COLS, POWER_COLS, groupEvents, powerSummary, sortBy, formatEventCopy, formatProgramCopy, formatPowerCopy } = Diag;
  let lastTs = 0, drawn = null;

  const when = (ms) => new Date(ms).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  const times = (n) => n + (n === 1 ? " time" : " times");
  function line(cls, cells) {
    const r = el("div", "sysrow " + cls); r.setAttribute("role", "row");
    cells.forEach((c) => { const x = el("span"); x.append(c); x.setAttribute("role", "cell"); r.append(x); });
    return r;
  }
  function copyButton(text, label) {
    const btn = el("button", "act diag-copy", "COPY");
    btn.type = "button";
    btn.title = "Copy details to clipboard";
    btn.setAttribute("aria-label", label);
    let reset = null;
    btn.onclick = async () => {
      try { await navigator.clipboard.writeText(text); btn.textContent = "COPIED"; }
      catch (e) {
        btn.textContent = "FAILED";
        notifyError("Could not copy to clipboard", e, { dedupeMs: 0 });
      }
      clearTimeout(reset);
      reset = setTimeout(() => { btn.textContent = "COPY"; }, 2000);
    };
    return btn;
  }
  function padHead(head) {
    const pad = el("span"); pad.setAttribute("aria-hidden", "true");
    head.row.append(pad);
    return head;
  }

  /* ---- heat history ---- */
  const LOG_MAX = 500, SHOWN = 15;
  const MERGE_MS = 10_000;   // a dip shorter than this does not start a new entry
  const GAP_MS = 15_000;     // readings stopped (sleep, lost connection): the entry ends at the last one
  let log = (() => {
    try { const v = JSON.parse(store.get("heatlog", "[]")); return Array.isArray(v) ? v.filter((x) => x && Number.isFinite(x.t) && Number.isFinite(x.p)) : []; }
    catch (e) { notifyError("Could not load heat history", e, { key: "diag-heatlog", level: "warn" }); return []; }
  })();
  const heatLog = Heat.log({ entries: log, holdMs: () => CFG.hold * 1000, gapMs: GAP_MS, mergeMs: MERGE_MS, max: LOG_MAX });
  let savedAt = 0, showAll = false, heatDirty = true;
  const save = () => { savedAt = Date.now(); log = heatLog.entries(); store.set("heatlog", JSON.stringify(log)); };
  const heatSort = { key: "t", dir: "desc" };
  const heatHead = createSortHead("sysrow heatrow", HEAT_COLS, heatSort, () => paintHeat());

  function track(s, now) {
    const readings = Rules.heatReadings(s, CFG);
    const d = heatLog.update(readings, now, s.powerMode ?? null);
    log = heatLog.entries();
    if (d.changed) heatDirty = true;
    if (d.save || (d.running && Date.now() - savedAt > 10_000)) save();
  }

  function paintHeat() {
    heatDirty = false;
    const wrap = $("diagHeat"), week = Date.now() - 7 * 86_400_000;
    const recent = log.filter((r) => r.e >= week);
    const state = $("diagHeatState");
    state.textContent = log.length ? log.length + (log.length === 1 ? " entry" : " entries") : "";
    const by = Rules.HEAT_SENSORS.map(({ key, label }) => [label, recent.filter((r) => r.s === key).length]).filter(([, n]) => n);
    $("diagHeatSum").textContent = recent.length
      ? `Last 7 days: ${times(recent.length)} above the limit (${by.map(([n, c]) => n + " " + c).join(", ")}). Highest ${tdeg(Math.max(...recent.map((r) => r.p)))}.`
      : log.length ? "No temperature passed its limit in the last 7 days." : "No temperature has passed its limit since the app started keeping this history.";
    $("diagHeatMore").hidden = log.length <= SHOWN;
    $("diagHeatMore").textContent = showAll ? "SHOW NEWEST ONLY" : "SHOW ALL";
    $("diagHeatClear").hidden = !log.length;
    if (!log.length) { wrap.replaceChildren(); return; }
    const running = new Set(heatLog.running());
    const rows = sortBy(log, HEAT_COLS, heatSort).slice(0, showAll ? LOG_MAX : SHOWN).map((r) => {
      const name = el("span", null, SENSOR_NAMES[r.s] ?? r.s);
      const peak = el("span", "hot", tdeg(r.p));
      const length = running.has(r) ? el("span", "hot", clock((r.e - r.t) / 1000) + ", now") : clock((r.e - r.t) / 1000);
      return line("heatrow", [when(r.t), name, peak, tdeg(r.l), length, modeLabel(r.m)]);
    });
    paintTable(wrap, heatHead.row, rows);
  }

  confirmTwice($("diagHeatClear"), "CLICK AGAIN TO CLEAR", () => { heatLog.clear(); log = heatLog.entries(); showAll = false; save(); paintHeat(); paintFindings(); });
  $("diagHeatMore").onclick = () => { showAll = !showAll; paintHeat(); };

  /* ---- Windows problems & restart/shutdown history ---- */
  const KINDS = [["hardware", "Hardware errors"], ["crash", "Blue screens and sudden shutdowns"], ["graphics", "Graphics driver errors"], ["drive", "Drive errors"],
    ["memory", "Low memory"], ["service", "Service failures"], ["cpulimit", "Processor limited"], ["update", "Failed updates"]];
  let days = [7, 30, 90].includes(+store.get("evdays", "30")) ? +store.get("evdays", "30") : 30;
  let events = null, eventsFor = 0, eventsAt = 0, loading = false;
  let records = null;   // the service's flight records; false when the service is too old to keep any

  const paintFindings = () => {
    FindingsPanel.paint({ events, heat: log, snapshot: drawn, records, loading });
    TimelinePanel.paint({ events, heat: log });
  };
  document.addEventListener("checkdone", paintFindings);
  const readRecords = () => Link.flight().then(
    (answer) => (Array.isArray(answer?.records) ? answer.records : false),
    (e) => (e.reason === "older" || e.status === 404 ? false : null));

  const evSort = { key: "last", dir: "desc" };
  const progSort = { key: "crashes", dir: "desc" };
  const powerSort = { key: "time", dir: "desc" };
  const evHead = padHead(createSortHead("sysrow evrow", EVENT_COLS, evSort, () => paintEvents()));
  const progHead = padHead(createSortHead("sysrow progrow", PROG_COLS, progSort, () => paintEvents()));
  const powerHead = padHead(createSortHead("sysrow powerrow", POWER_COLS, powerSort, () => paintPower()));

  const say = (t) => { $("diagEvMsg").textContent = t; };
  const syncPeriodControls = (busy) => {
    $("diagEvDays").value = String(days);
    $("diagPowerDays").value = String(days);
    $("diagEvRefresh").disabled = busy;
    $("diagPowerRefresh").disabled = busy;
  };

  async function load(force) {
    if (loading) return;
    loading = true;
    const asked = days;
    syncPeriodControls(true);
    if (!events || eventsFor !== asked) say("Reading the Windows Event Log...");
    paintFindings();
    try {
      const flight = readRecords();
      events = await Link.events(asked, force); eventsFor = asked; eventsAt = Date.now();
      records = await flight;
      if (events.failed?.length) {
        const failedText = "Windows did not let the service read this log: " + events.failed.join(", ") + ".";
        say(failedText);
        notifyError("Event Log access limited", failedText, { key: "diag-ev-failed", level: "warn" });
      } else say("");
      paintEvents();
      paintPower();
    } catch (e) {
      const msg = e.reason === "older" ? "The sensor service that is running is older than this app and cannot read the Event Log. Update LOQ Monitor, or restart the service from the new install."
        : e.reason === "unreachable" ? "Could not reach the sensor service."
        : e.reason === "http" ? "The service answered with " + Ui.errorText(e) + "."
        : Ui.errorText(e);
      say(msg);
      notifyError("Could not read Windows problems", msg, { dedupeMs: 0 });
      if (eventsFor !== asked) { events = null; paintEvents(); paintPower(); }
    } finally {
      loading = false; syncPeriodControls(false);
      paintFindings();
      if (days !== asked) load(false);       // the period changed while this one was being read
    }
  }

  const PROGRAMS_SHOWN = 8, POWER_SHOWN = 15;
  let allPrograms = false, allPower = false;

  function paintEvents() {
    const tiles = $("diagTiles"), list = $("diagEvents"), progs = $("diagPrograms"), more = $("diagProgMore");
    $("diagProgTitle").hidden = !events;
    more.hidden = !events || events.programs.length <= PROGRAMS_SHOWN;
    more.textContent = allPrograms ? "SHOW FEWER PROGRAMS" : events ? "SHOW ALL " + events.programs.length + " PROGRAMS" : "";
    if (!events) { tiles.replaceChildren(); list.replaceChildren(); progs.replaceChildren(); $("diagEvState").textContent = ""; return; }
    $("diagEvState").textContent = "Read at " + new Date(events.collectedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    tiles.replaceChildren(...KINDS.map(([kind, label]) => {
      const mine = events.events.filter((x) => x.kind === kind);
      const level = mine.some((x) => x.level === "hot") ? "hot" : mine.length ? "warn" : "ok";
      const t = el("div", "tile"); t.append(el("b", "bignum " + level, String(mine.length)), el("span", null, label)); return t;
    }));

    const rows = sortBy(groupEvents(events.events), EVENT_COLS, evSort).map((g) => {
      const what = el("span", "evwhat"); what.append(el("b", g.level, g.title));
      if (g.detail) what.append(el("small", null, g.detail));
      const r = line("evrow", [what, times(g.count), when(g.last), copyButton(formatEventCopy(g), "Copy " + g.title)]);
      r.title = "Windows event " + g.id + " from " + g.source;
      return r;
    });
    if (rows.length) paintTable(list, evHead.row, rows);
    else list.replaceChildren(el("p", "note", `Windows recorded no hardware, crash, graphics driver or drive problem in the last ${events.days} days.`));

    if (events.programs.length) {
      const progRows = sortBy(events.programs, PROG_COLS, progSort).slice(0, allPrograms ? Infinity : PROGRAMS_SHOWN).map((p) => {
        const r = line("progrow", [p.name, String(p.crashes), String(p.hangs), when(p.last), p.module ?? "--", copyButton(formatProgramCopy(p), "Copy " + p.name)]);
        r.title = p.name + (p.code ? "\nException code " + p.code : "");
        return r;
      });
      paintTable(progs, progHead.row, progRows);
    } else progs.replaceChildren(el("p", "note", `No program crashed or stopped responding in the last ${events.days} days.`));
  }

  function paintPower() {
    const wrap = $("diagPower"), sum = $("diagPowerSum"), more = $("diagPowerMore"), state = $("diagPowerState");
    if (!events) {
      wrap.replaceChildren(); sum.textContent = ""; more.hidden = true; state.textContent = "";
      return;
    }
    state.textContent = "Read at " + new Date(events.collectedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
    const list = events.powerEvents;
    if (list === undefined) {
      sum.textContent = "";
      more.hidden = true;
      wrap.replaceChildren(el("p", "note warn", "The sensor service that is running is older than this app and cannot read restart and shutdown history. Update LOQ Monitor, or restart the service from the new install."));
      return;
    }
    sum.textContent = powerSummary(list, events.days);
    more.hidden = list.length <= POWER_SHOWN;
    more.textContent = allPower ? "SHOW NEWEST ONLY" : "SHOW ALL " + list.length + " EVENTS";
    if (!list.length) { wrap.replaceChildren(); return; }
    const rows = sortBy(list, POWER_COLS, powerSort).slice(0, allPower ? Infinity : POWER_SHOWN).map((p) => {
      const act = el("span", "evwhat");
      act.append(el("b", p.level === "hot" || p.level === "warn" ? p.level : null, p.action));
      const cause = el("span", "evwhat");
      cause.append(el("b", null, p.cause));
      if (p.detail) cause.append(el("small", null, p.detail));
      const by = p.program ?? p.source ?? "--";
      const r = line("powerrow", [when(p.time), act, cause, by, copyButton(formatPowerCopy(p), "Copy " + p.action)]);
      r.title = "Windows event " + p.id + " from " + p.source;
      return r;
    });
    paintTable(wrap, powerHead.row, rows);
  }

  const changeDays = (next) => { days = +next; store.set("evdays", String(days)); syncPeriodControls(loading); load(false); };
  $("diagProgMore").onclick = () => { allPrograms = !allPrograms; paintEvents(); };
  $("diagPowerMore").onclick = () => { allPower = !allPower; paintPower(); };
  syncPeriodControls(false);
  $("diagEvDays").onchange = () => changeDays($("diagEvDays").value);
  $("diagPowerDays").onchange = () => changeDays($("diagPowerDays").value);
  $("diagEvRefresh").onclick = () => load(true);
  $("diagPowerRefresh").onclick = () => load(true);

  /* ---- CSV export ---- */
  const rec = Recording.create();
  // Excel splits a CSV file on the list separator of Windows. Where the decimal mark is a comma, that is the semicolon.
  let format = store.get("csvfmt", "") || ((1.5).toLocaleString().includes(",") ? "semi" : "comma");
  const range = () => +$("diagRange").value || 0;
  const chosen = () => { const sec = range(); return sec ? Math.min(sec, rec.size()) : rec.size(); };
  const csv = () => rec.text(range(), { format, unit });
  let savedPath = null;
  function paintExport() {
    $("diagKept").textContent = rec.size() ? clock(rec.size()) + " of readings" : "";
    $("diagCsv").disabled = !rec.size();
    $("diagExportNote").textContent = rec.size() ? `${chosen().toLocaleString("en-US")} rows would be saved. The oldest reading is from ${when(rec.oldest())}.` : "No readings yet.";
  }

  $("diagRange").onchange = paintExport;
  $("diagFormat").value = format;
  $("diagFormat").onchange = () => { format = $("diagFormat").value; store.set("csvfmt", format); };
  $("diagCsv").onclick = async () => {
    const count = chosen();
    if (!count) return;
    const name = "loq-monitor-" + Recording.stamp(Date.now()).replace(/[-:]/g, "").replace(" ", "-") + ".csv";
    const msg = $("diagCsvMsg");
    $("diagReveal").hidden = true; savedPath = null;
    try {
      const content = csv();
      if (invoke) {
        savedPath = await invoke("save_csv", { name, content });
        msg.textContent = "Saved " + count.toLocaleString("en-US") + " rows to " + savedPath;
        $("diagReveal").hidden = false;
      } else {
        const a = el("a"); a.href = URL.createObjectURL(new Blob([content], { type: "text/csv" })); a.download = name; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
        msg.textContent = "Downloaded " + name;
      }
    } catch (e) {
      msg.textContent = "Could not save the file: " + Ui.errorText(e);
      notifyError("Could not save CSV export", e, { dedupeMs: 0 });
    }
  };
  $("diagReveal").onclick = () => {
    if (savedPath) invoke("reveal_file", { path: savedPath }).catch((e) => {
      $("diagCsvMsg").textContent = "Could not open the folder: " + Ui.errorText(e);
      notifyError("Could not open export folder", e, { dedupeMs: 0 });
    });
  };

  /* ---- every snapshot ---- */
  function collect(s) {
    const now = s.ts || Date.now();
    if (now === lastTs) return;
    lastTs = now;
    track(s, now); rec.add(s, now);
  }

  function draw(s) {
    if (heatDirty || s === drawn) paintHeat();   // the same snapshot again means the unit or a limit may have changed
    drawn = s;
    paintFindings();
    paintExport();
  }

  addEventListener("beforeunload", save);

  Pages.add("diagnosis", {
    collect,
    draw,
    show() {
      paintHeat(); paintExport(); paintFindings();
      if (!events || eventsFor !== days || Date.now() - eventsAt > 60_000) load(false);
    },
  });
})();
