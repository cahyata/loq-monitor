// LOQ Monitor | Programs page
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* The PROGRAMS page: one table of the programs that use the most CPU, memory, GPU, disk or network.
   The service measures the programs only while this page is open: all of them, or the top 10 of each column for an older service. Shares $, store and
   Link with main.js. Tests: ui/test/programs.test.js. */

/** The formats, merging, sorting and filtering of the program table. Pure, so the tests can use it; the page below draws it. */
const Programs = (() => {
  const rate = (b) => (b >= 1e6 ? (b / 1e6).toFixed(b >= 1e7 ? 0 : 1) + " MB/s" : Math.round(b / 1e3) + " KB/s");
  const speed = (v) => (v < 0.005 ? "0" : v < 10 ? v.toFixed(2) : v.toFixed(0)) + " MB/s";

  const FORMATS = {
    cpu: { unit: "%", fmt: (v) => v.toFixed(1) + " %", empty: "Nothing is using noticeable CPU right now." },
    memMB: { unit: "MB", relative: true, fmt: (v) => (v >= 1024 ? (v / 1024).toFixed(1) + " GB" : Math.round(v) + " MB"), empty: "No data yet." },
    gpu: { unit: "%", fmt: (v) => v.toFixed(0) + " %", empty: "No program is using the GPU right now." },
    disk: { unit: "MB/s", relative: true, fmt: (v) => speed(v), empty: "No program is reading or writing a drive right now.", measures: "disk activity" },
    net: { unit: "B/s", relative: true, fmt: (v) => rate(v), empty: "No program is using the network right now.", measures: "network use" },
  };

  /** The five lists the service sends, in the order a program's values are read from them. */
  const LISTS = ["cpu", "memMB", "gpu", "disk", "net"];

  /** The value a program has in one list: disk and network add their two directions together. */
  const valueIn = (key, item) => {
    if (key === "disk") return item.readMBs + item.writeMBs;
    if (key === "net") return item.downPerSecond + item.upPerSecond;
    return item.value;
  };

  /**
   * One row per program. A current service sends every running program in `all`, and then a value is null
   * only when Windows refused to measure it. An older one sends only the top 10 of each column, which are
   * merged by name; a value is then null when the program is not in that list. A list the service did not
   * send (null or absent) gives no values.
   */
  function mergePrograms(processes) {
    if (Array.isArray(processes?.all)) {
      return processes.all.map((r) => ({
        name: r.name, count: r.count ?? 1, cpu: r.cpu ?? null, memMB: r.memMB ?? null, gpu: r.gpu ?? null,
        disk: r.diskMBs ?? null, net: r.netPerSecond ?? null,
      }));
    }
    const byName = new Map();
    for (const key of LISTS) {
      const list = Array.isArray(processes?.[key]) ? processes[key] : [];
      for (const item of list) {
        let row = byName.get(item.name);
        if (!row) {
          row = { name: item.name, count: 1, cpu: null, memMB: null, gpu: null, disk: null, net: null };
          byName.set(item.name, row);
        }
        row.count = Math.max(row.count, item.count ?? 1);
        row[key] = valueIn(key, item);
      }
    }
    return [...byName.values()];
  }

  /** Sorts a copy of the rows by `key` ("name" or a value column), `dir` "asc" or "desc". Nulls always sort last; ties go by name. */
  function sortRows(rows, key, dir) {
    const sign = dir === "asc" ? 1 : -1;
    const byName = (a, b) => a.name.localeCompare(b.name);
    return [...rows].sort((a, b) => {
      if (key === "name") return sign * byName(a, b);
      const x = a[key], y = b[key];
      if (x == null && y == null) return byName(a, b);
      if (x == null) return 1;
      if (y == null) return -1;
      return x !== y ? sign * (x - y) : byName(a, b);
    });
  }

  /** The rows whose name contains `text`, ignoring case and the spaces around it. Empty text keeps every row. */
  function filterRows(rows, text) {
    const q = String(text ?? "").trim().toLowerCase();
    return q ? rows.filter((r) => r.name.toLowerCase().includes(q)) : rows;
  }

  const noAccess = (what) => `Windows did not allow measuring ${what}. The sensor service needs administrator rights.`;
  const OLD_SERVICE = "No data. The sensor service that is running is older than this app. Update LOQ Monitor, or restart the service from the new install.";
  const FOOT_ALL = "Every running program. A program's processes are added together. Measured only while this page is open.";
  const FOOT_TOP = "Only the top 10 programs of each column are measured, so a '-' means the program is lower than that. A program's processes are added together. Measured only while this page is open.";

  /** Decides what the programs page should show for one snapshot's processes and the current filter/sort state. */
  function view(processes, { filterText, sortKey, sortDir, overdue }) {
    const note = processes ? "Updates every 3 s" : "";
    if (!processes) {
      // An older sensor service ignores the request, so say so instead of waiting for ever.
      return {
        note,
        showTable: false,
        messages: [overdue
          ? "No data. The sensor service that is running is older than this app and cannot rank programs. Update LOQ Monitor, or restart the service from the new install."
          : "Measuring... the first numbers appear in a few seconds."],
        rows: [],
        complete: false,
        foot: "",
      };
    }
    // A traffic list can be missing: null when Windows refused it, absent from an older service.
    const notes = [];
    for (const key of ["disk", "net"]) {
      const msg = processes[key] === null ? noAccess(FORMATS[key].measures) : processes[key] === undefined ? OLD_SERVICE : null;
      if (msg && !notes.includes(msg)) notes.push(msg);
    }
    const complete = Array.isArray(processes.all);
    const all = mergePrograms(processes);
    if (!all.length) return { note, showTable: false, messages: [FORMATS.cpu.empty, ...notes], rows: [], complete, foot: "" };
    const rows = filterRows(sortRows(all, sortKey, sortDir), filterText);
    const messages = rows.length ? notes : [...notes, `No program matches "${String(filterText ?? "").trim()}".`];
    return { note, showTable: true, messages, rows, complete, foot: complete ? FOOT_ALL : FOOT_TOP };
  }

  return { FORMATS, mergePrograms, sortRows, filterRows, view };
})();

if (typeof module !== "undefined") module.exports = Programs;   // for the tests, which run in Node

if (typeof document !== "undefined") (() => {
  let active = false, last = null;
  const { FORMATS, view } = Programs;

  // Sorting starts on CPU, highest first, and the choice is remembered.
  const COLUMNS = [["name", "NAME"], ["cpu", "CPU"], ["memMB", "MEMORY"], ["gpu", "GPU"], ["disk", "DISK"], ["net", "NETWORK"]];
  let sortKey = store.get("prgsort", "cpu"), sortDir = store.get("prgdir", "desc");
  if (!COLUMNS.some(([k]) => k === sortKey)) sortKey = "cpu";
  if (sortDir !== "asc" && sortDir !== "desc") sortDir = "desc";
  let filterText = "";

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const NOT_IN_TOP = "Not in the top 10 for this column";
  const NOT_MEASURED = "Windows did not allow measuring this";

  /* ---- the table: the header is built once; the body is replaced every 3 s ---- */
  const table = $("progTable"), headRow = el("div", "sysrow procrow head"), body = el("div", "progbody");
  table.setAttribute("role", "table");
  table.setAttribute("aria-label", "Programs by resource use");
  headRow.setAttribute("role", "row");
  const headCells = {};
  for (const [key, label] of COLUMNS) {
    const cell = el("span", key === "name" ? "pcell" : "pcell num");
    cell.setAttribute("role", "columnheader");
    const button = el("button");
    button.type = "button";
    button.dataset.k = key;
    button.onclick = () => {
      if (key === sortKey) sortDir = sortDir === "asc" ? "desc" : "asc";
      else { sortKey = key; sortDir = key === "name" ? "asc" : "desc"; }
      store.set("prgsort", sortKey); store.set("prgdir", sortDir);
      paint();
    };
    cell.append(button);
    headCells[key] = { cell, button, label };
    headRow.append(cell);
  }
  body.setAttribute("role", "rowgroup");
  table.replaceChildren(headRow, body);

  /** Shows the sort arrow and aria-sort on the column that the table is sorted by. */
  function paintHead() {
    for (const [key] of COLUMNS) {
      const { cell, button, label } = headCells[key];
      const on = key === sortKey;
      cell.setAttribute("aria-sort", on ? (sortDir === "asc" ? "ascending" : "descending") : "none");
      button.textContent = label + (on ? (sortDir === "asc" ? " ▲" : " ▼") : "");
    }
  }

  /** One program as a row. A missing value shows a dash that says what it means. */
  function rowEl(r, complete) {
    const row = el("div", "sysrow procrow");
    row.setAttribute("role", "row");
    const name = el("span", "pname", r.name + (r.count > 1 ? "  ×" + r.count : ""));
    name.setAttribute("role", "cell");
    name.title = r.count > 1 ? r.name + " runs " + r.count + " processes. The numbers are added together." : r.name;
    const cells = [name];
    for (const [key] of COLUMNS.slice(1)) {
      const v = r[key];
      const c = el("span", "num", v == null ? "-" : FORMATS[key].fmt(v));
      c.setAttribute("role", "cell");
      if (v == null) c.title = complete ? NOT_MEASURED : NOT_IN_TOP;
      cells.push(c);
    }
    row.append(...cells);
    return row;
  }

  /** Puts messages above the table. They are plain lines, so they are set with textContent. */
  function showMessages(lines) {
    $("progMsg").replaceChildren(...lines.map((t) => el("p", "note dim", t)));
  }

  function paint(s = last) {
    if (!s) { paintHead(); return; }
    last = s;
    paintHead();
    const v = view(s.processes, { filterText, sortKey, sortDir, overdue: Link.overdue("procs") });
    $("progNote").textContent = v.note;
    table.hidden = !v.showTable;
    showMessages(v.messages);
    $("progFoot").textContent = v.foot;
    if (v.showTable) body.replaceChildren(...v.rows.map((r) => rowEl(r, v.complete)));
  }

  /* ---- what the service should measure ---- */
  function syncRequests() {
    const want = active && !document.hidden;
    Link.need("procs", want, "programs");
    Link.need("programs", want, "programs");   // a service that does not know it only sends the top 10 of each column
  }
  document.addEventListener("visibilitychange", syncRequests);

  /* ---- search: only the body repaints, so the input keeps its focus ---- */
  $("progFilter").addEventListener("input", (e) => { filterText = e.target.value; if (last) paint(last); });

  paintHead();
  Pages.add("programs", {
    show() { active = true; syncRequests(); paint(); },
    hide() { active = false; syncRequests(); },
    collect(s) { last = s; },
    draw: paint,
  });
})();
