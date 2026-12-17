// LOQ Monitor | Programs page
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* The PROGRAMS page: one table of the running programs and their CPU, memory, GPU, disk and network use.
   The service measures the programs only while this page is open: all of them, or the top 10 of each column for an older service.
   Uses App: $, store, Link, commands, Pages. Tests: ui/test/programs.test.js. */

/** The formats, merging, sorting and filtering of the program table. Pure, so the tests can use it; the page below draws it. */
const Programs = (() => {
  const U = typeof Ui !== "undefined" ? Ui : require("./ui.js");

  const FORMATS = {
    cpu: { unit: "%", fmt: (v) => v.toFixed(1) + " %", empty: "Nothing is using noticeable CPU right now." },
    memMB: { unit: "MB", relative: true, fmt: (v) => (v >= 1024 ? (v / 1024).toFixed(1) + " GB" : Math.round(v) + " MB"), empty: "No data yet." },
    gpu: { unit: "%", fmt: (v) => v.toFixed(1) + " %", empty: "No program is using the GPU right now." },
    disk: { unit: "MB/s", relative: true, fmt: (v) => U.speed(v), empty: "No program is reading or writing a drive right now.", measures: "disk activity" },
    net: { unit: "B/s", relative: true, fmt: (v) => U.rate(v), empty: "No program is using the network right now.", measures: "network use" },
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
        ...(Array.isArray(r.pids) ? { pids: r.pids } : {}),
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

  /** Equal values go by memory, biggest first, then by name: a column where most programs read 0 still gives a useful order. */
  function tie(a, b) {
    const x = a.memMB, y = b.memMB;
    if (x != null || y != null) {
      if (x == null) return 1;
      if (y == null) return -1;
      if (x !== y) return y - x;
    }
    return a.name.localeCompare(b.name);
  }

  /** Sorts a copy of the rows by `key` ("name" or a value column), `dir` "asc" or "desc". Nulls always sort last; ties go by memory, then name. */
  const sortRows = (rows, key, dir) => U.sortRows(rows, { key, tie }, dir);

  /**
   * The rows in the order of `names`, the order shown before: used while the pointer or the keyboard is in the
   * table, so a row does not move away from a click. Programs that are new go after, in their own order.
   */
  function keepOrder(rows, names) {
    const at = new Map(names.map((n, i) => [n, i]));
    const known = rows.filter((r) => at.has(r.name)).sort((a, b) => at.get(a.name) - at.get(b.name));
    return [...known, ...rows.filter((r) => !at.has(r.name))];
  }

  /** How many programs the table lists: all of them, or how many the filter keeps. */
  function countLabel(shown, total) {
    if (shown === total) return total === 1 ? "1 program" : `${total} programs`;
    return `${shown} of ${total} programs`;
  }

  /** True when a value shows as zero in its column, such as 0.04 % showing "0.0 %". Those cells are dimmed. */
  const isZero = (key, v) => v != null && FORMATS[key].fmt(v) === FORMATS[key].fmt(0);

  /** The rows whose name contains `text`, ignoring case and the spaces around it. Empty text keeps every row. */
  function filterRows(rows, text) {
    const q = String(text ?? "").trim().toLowerCase();
    return q ? rows.filter((r) => r.name.toLowerCase().includes(q)) : rows;
  }

  const FOOT_ALL = "Every running program. A program's processes are added together. Measured only while this page is open.";
  const FOOT_TOP = "Only the top 10 programs of each column are measured, so a '-' means the program is lower than that. A program's processes are added together. Measured only while this page is open.";

  /** Decides what the programs page should show for one snapshot's processes and the current filter/sort state. */
  function view(processes, { filterText, sortKey, sortDir, overdue, kept = null }) {
    // The service drops its lists when the page is left, so show the last one until the new one arrives.
    if (!processes && kept && !overdue) {
      return { ...view(kept, { filterText, sortKey, sortDir, overdue }), note: "Last reading, updating..." };
    }
    const note = processes ? "Updates every 3 s" : "";
    if (!processes) {
      // An older sensor service ignores the request, so say so instead of waiting for ever.
      return {
        note,
        showTable: false,
        messages: [overdue
          ? "No data. The sensor service that is running is older than this app and cannot rank programs. Update LOQ Monitor, or restart the service from the new install."
          : "Measuring... the first numbers appear in a moment."],
        rows: [],
        complete: false,
        foot: "",
      };
    }
    // A traffic list can be missing: null when Windows refused it, absent from an older service.
    const notes = [];
    for (const key of ["disk", "net"]) {
      const msg = processes[key] === null ? U.noAccess(FORMATS[key].measures) : processes[key] === undefined ? U.OLD_SERVICE : null;
      if (msg && !notes.includes(msg)) notes.push(msg);
    }
    const complete = Array.isArray(processes.all);
    const all = mergePrograms(processes);
    if (!all.length) return { note, showTable: false, messages: [FORMATS.cpu.empty, ...notes], rows: [], complete, foot: "" };
    const rows = filterRows(sortRows(all, sortKey, sortDir), filterText);
    const messages = rows.length ? notes : [...notes, `No program matches "${String(filterText ?? "").trim()}".`];
    return { note, showTable: true, messages, rows, complete, foot: complete ? FOOT_ALL : FOOT_TOP, total: all.length };
  }

  /** A program can open its file location only in the desktop app, and only when it has a process to resolve. */
  function canOpenLocation(row, available) {
    return !!available && Array.isArray(row?.pids) && row.pids.length > 0;
  }

  /** The line shown after a successful open: one folder, or how many folders the program runs from. */
  function locationMessage(name, folders) {
    return folders === 1
      ? `Opened the folder of ${name}.`
      : `${name} runs from ${folders} folders. Opened the one of its biggest process.`;
  }

  /**
   * The line shown when the desktop app could not find where the program runs from. The desktop app gives one
   * error for both causes, a program that ended after the list was drawn and a process Windows keeps closed,
   * so the line covers both. Telling them apart needs location.rs to return a different error when
   * OpenProcess fails with "access denied" than when it fails because the process id is gone.
   */
  function locationFailure(name) {
    return `Could not find where ${name} runs from. It may have just closed, or Windows did not allow reading it.`;
  }

  /** Asks the desktop app to open a program's file location and reports the result as `say(text, opened)`. Never throws; always resolves. */
  async function openLocation(row, commands, say) {
    const report = (text, opened) => { try { say(text, opened); } catch (_) { /* the message line is optional */ } };
    try {
      const folders = await commands.openFileLocation(row.name, row.pids);
      const opened = Number.isInteger(folders) && folders > 0;
      report(opened ? locationMessage(row.name, folders) : locationFailure(row.name), opened);
    } catch (e) {
      report(locationFailure(row.name), false);
    }
  }

  /**
   * Lets only the newest request write its result: `wrap(say)` gives the `say` for one request and silences the
   * ones before it, and `cancel()` silences them all, such as when the page is hidden. A slow answer to an
   * older click then cannot overwrite the line of a newer one.
   */
  function latestOnly() {
    let n = 0;
    return {
      wrap: (say) => { const id = ++n; return (...args) => { if (id === n) say(...args); }; },
      cancel: () => { n++; },
    };
  }

  return { FORMATS, mergePrograms, sortRows, keepOrder, countLabel, isZero, filterRows, view, canOpenLocation, locationMessage, locationFailure, openLocation, latestOnly };
})();

if (typeof module !== "undefined") module.exports = Programs;   // for the tests, which run in Node

if (typeof document !== "undefined") (() => {
  const { $, store, Link, commands, Pages } = App;
  let active = false, last = null, kept = null;
  let lastRows = new Map(), rowButtons = [], shownOrder = null, tabStop = null, msgText = null;
  const locLine = Programs.latestOnly();
  const { FORMATS, view, keepOrder, countLabel, isZero, canOpenLocation, openLocation } = Programs;

  // Sorting starts on CPU, highest first, and the choice is remembered.
  const COLUMNS = [["name", "NAME"], ["cpu", "CPU"], ["memMB", "MEMORY"], ["gpu", "GPU"], ["disk", "DISK"], ["net", "NETWORK"]]
    .map(([key, label]) => ({ key, label, numeric: key !== "name", cls: key === "name" ? "pcell" : "pcell num" }));
  const sort = { key: store.get("prgsort", "cpu"), dir: store.get("prgdir", "desc") };
  if (!COLUMNS.some((c) => c.key === sort.key)) sort.key = "cpu";
  if (sort.dir !== "asc" && sort.dir !== "desc") sort.dir = "desc";
  let filterText = "";

  const { el } = Ui;
  const NOT_IN_TOP = "Not in the top 10 for this column";
  const NOT_MEASURED = "Windows did not allow measuring this";
  const SVG = "http://www.w3.org/2000/svg";

  /* ---- the table: the header is built once; the body is replaced every 3 s ---- */
  const table = $("progTable"), body = el("div", "progbody");
  const head = Ui.createSortHead("sysrow procrow", COLUMNS, sort, () => {
    store.set("prgsort", sort.key); store.set("prgdir", sort.dir);
    shownOrder = null;   // a sort the user asked for applies at once, even while the pointer holds the rows
    paint();
  });
  table.setAttribute("role", "table");
  table.setAttribute("aria-label", "Programs by resource use");
  body.setAttribute("role", "rowgroup");
  table.replaceChildren(head.row, body);

  /** A small folder outline, drawn in the text colour. */
  function folderIcon() {
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", "0 0 16 14");
    svg.setAttribute("width", "14");
    svg.setAttribute("height", "12");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", "M1.5 2.5h4.5l1.5 1.5h7v8.5h-13z");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.3");
    path.setAttribute("stroke-linejoin", "round");
    svg.append(path);
    return svg;
  }

  /** One program as a row. A missing value shows a dash that says what it means; a zero is dimmed. */
  function rowEl(r, complete) {
    const name = el("span", "pname");
    name.title = r.count > 1 ? r.name + " runs " + r.count + " processes. The numbers are added together." : r.name;
    name.append(el("span", "pname-text", r.name));
    if (r.count > 1) name.append(el("span", "pcount", "×" + r.count));   // outside the cut name, so it always shows
    if (canOpenLocation(r, commands.available)) {
      const button = el("button", "locbtn");
      button.append(folderIcon());
      button.type = "button";
      button.tabIndex = -1;   // one Tab stop for the whole table; the arrow keys move between rows
      button.title = "Open file location";
      button.setAttribute("aria-label", "Open file location of " + r.name);
      button.dataset.program = r.name;
      name.append(button);
    }
    const cells = [name];
    for (const { key } of COLUMNS.slice(1)) {
      const v = r[key];
      const c = el("span", isZero(key, v) ? "num zero" : "num", v == null ? "-" : FORMATS[key].fmt(v));
      if (v == null) c.title = complete ? NOT_MEASURED : NOT_IN_TOP;
      cells.push(c);
    }
    const row = Ui.row("sysrow procrow", cells);
    row.dataset.program = r.name;
    return row;
  }

  /** The result of an open file location click: a tag that says how it went, then the line. */
  function showLocation(text, opened) {
    $("progLoc").replaceChildren(el("span", opened ? "tag ok" : "tag warn", opened ? "OPENED" : "NOT OPENED"), el("span", "", text));
  }

  /** Puts messages above the table. They are plain lines, so they are set with textContent. */
  function showMessages(lines) {
    // The box is a live region and is painted every 3 s: touching it with the same text would read it out again.
    const text = lines.join("\n");
    if (text === msgText) return;
    msgText = text;
    $("progMsg").replaceChildren(...lines.map((t) => el("p", "note dim", t)));
  }

  /** While the pointer or the keyboard is in the rows, they keep their order and only the numbers change. */
  const held = () => body.matches(":hover") || body.contains(document.activeElement);

  /** Makes the button of `program`, or else the first one, the table's single Tab stop. */
  function setTabStop(program) {
    const target = rowButtons.find((b) => b.dataset.program === program) ?? rowButtons[0];
    for (const b of rowButtons) b.tabIndex = b === target ? 0 : -1;
    tabStop = target?.dataset.program ?? null;
    return target;
  }

  function paint(s = last) {
    if (!s) return;
    last = s;
    const v = view(s.processes, { filterText, sortKey: sort.key, sortDir: sort.dir, overdue: Link.overdue("procs"), kept });
    const hold = v.showTable && shownOrder && held();
    $("progNote").textContent = v.showTable
      ? [countLabel(v.rows.length, v.total), v.note, hold ? "order held" : ""].filter(Boolean).join(" · ")
      : v.note;
    table.hidden = !v.showTable;
    showMessages(v.messages);
    $("progFoot").textContent = v.foot;
    if (v.showTable) {
      const rows = hold ? keepOrder(v.rows, shownOrder) : v.rows;
      shownOrder = rows.map((r) => r.name);
      // Rows are rebuilt every 3 s: keep the keyboard on the same program's button when one has focus.
      const focused = document.activeElement?.closest("button.locbtn")?.dataset.program;
      const els = rows.map((r) => rowEl(r, v.complete));
      lastRows = new Map(rows.map((r) => [r.name, r]));
      rowButtons = els.map((row) => row.querySelector("button.locbtn")).filter(Boolean);
      body.replaceChildren(...els);
      const stop = setTabStop(focused ?? tabStop);
      if (focused && stop?.dataset.program === focused) stop.focus();
    }
  }

  // One listener for all rows: a row's buttons are replaced on every repaint.
  body.addEventListener("click", (e) => {
    const button = e.target.closest("button.locbtn");
    if (!button) return;
    const row = lastRows.get(button.dataset.program);
    if (!row) return;
    // Only the latest click may write the line, and not once the page is hidden or the line was cleared.
    openLocation(row, commands, locLine.wrap(showLocation));
  });

  // Up, Down, Home and End move between the rows' buttons.
  body.addEventListener("keydown", (e) => {
    const button = e.target.closest("button.locbtn");
    if (!button || !["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
    const i = rowButtons.indexOf(button);
    const next = e.key === "Home" ? 0 : e.key === "End" ? rowButtons.length - 1
      : Math.min(rowButtons.length - 1, Math.max(0, i + (e.key === "ArrowDown" ? 1 : -1)));
    e.preventDefault();
    setTabStop(rowButtons[next]?.dataset.program)?.focus();
  });
  body.addEventListener("focusin", (e) => {
    const program = e.target.closest("button.locbtn")?.dataset.program;
    if (program) setTabStop(program);
  });

  // Leaving the rows lets them take the new order at once.
  body.addEventListener("pointerleave", () => { if (!body.contains(document.activeElement)) paint(); });
  body.addEventListener("focusout", (e) => { if (!body.contains(e.relatedTarget) && !body.matches(":hover")) paint(); });

  /* ---- what the service should measure ---- */
  function syncRequests() {
    const want = active && !document.hidden;
    Link.need("procs", want, "programs");
    Link.need("programs", want, "programs");   // a service that does not know it only sends the top 10 of each column
  }
  document.addEventListener("visibilitychange", syncRequests);

  /* ---- search: only the body repaints, so the input keeps its focus ---- */
  const filter = $("progFilter");
  filter.addEventListener("input", (e) => {
    filterText = e.target.value;
    locLine.cancel();
    $("progLoc").replaceChildren();   // the line is about a row that may no longer be listed
    if (last) paint(last);
  });
  filter.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !filter.value) return;
    e.preventDefault();
    filter.value = "";
    filter.dispatchEvent(new Event("input"));
  });

  Pages.add("programs", {
    show() { active = true; syncRequests(); paint(); },
    hide() { active = false; locLine.cancel(); shownOrder = null; syncRequests(); $("progLoc").replaceChildren(); },
    collect(s) { last = s; if (s.processes) kept = s.processes; },
    draw: paint,
  });
})();
