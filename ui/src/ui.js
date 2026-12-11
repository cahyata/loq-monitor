// LOQ Monitor | Shared UI helpers
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* Small DOM and formatting helpers shared across the pages. */

var Ui = (() => {   // var, so a page that loads this file shares it with the scripts after it
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const pressed = (button, on) => { button.classList.toggle("on", on); button.setAttribute("aria-pressed", String(on)); };
  const rate = (b) => (b >= 1e6 ? (b / 1e6).toFixed(b >= 1e7 ? 0 : 1) + " MB/s" : Math.round(b / 1e3) + " KB/s");
  /** A size in gigabytes, as GB or TB; "--" when there is no reading. */
  const bytes = (gb) => (gb == null ? "--" : gb >= 1000 ? (gb / 1000).toFixed(1) + " TB" : Math.round(gb) + " GB");
  /** An amount of data written or read in megabytes, as MB, GB or TB. */
  const moved = (mb) => (mb >= 1048576 ? (mb / 1048576).toFixed(1) + " TB" : mb >= 1024 ? (mb / 1024).toFixed(1) + " GB" : mb.toFixed(mb < 10 ? 1 : 0) + " MB");
  const speed = (v) => (v < 0.005 ? "0" : v < 10 ? v.toFixed(2) : v.toFixed(0)) + " MB/s";
  /** Screen-reader name and tooltip for one thread's load bar, e.g. "Thread 3: 42 %". */
  const threadLabel = (thread, load) => `Thread ${thread}: ${Math.round(load)} %`;
  const noAccess = (what) => `Windows did not allow measuring ${what}. The sensor service needs administrator rights.`;
  const OLD_SERVICE = "No data. The sensor service that is running is older than this app. Update LOQ Monitor, or restart the service from the new install.";
  /** A length of time in seconds, as "45 s", "2 min 05 s" or "1 h 05 min". */
  const clock = (sec) => { const s = Math.round(sec), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return h ? h + " h " + String(m).padStart(2, "0") + " min" : m ? m + " min " + String(s % 60).padStart(2, "0") + " s" : s + " s"; };

  /** Hours as a short phrase: "35 min", "1 h 05 min", or "--" when the value is not a number. */
  const hours = (h) => {
    if (!Number.isFinite(h)) return "--";
    const m = Math.round(h * 60);
    if (m >= 1440) return "more than a day";
    return m >= 60 ? Math.floor(m / 60) + " h " + String(m % 60).padStart(2, "0") + " min" : Math.max(1, m) + " min";
  };

  /** An amount of money. A currency code such as "EUR" is written the way `locale` (default: the system's) writes it;
      any other text, such as a symbol, goes before the number. */
  function money(value, currency, decimals, locale) {
    const digits = { minimumFractionDigits: decimals, maximumFractionDigits: decimals };
    const code = currency.toUpperCase();
    if (Intl.supportedValuesOf("currency").includes(code))
      return new Intl.NumberFormat(locale, { style: "currency", currency: code, ...digits }).format(value);
    return (currency ? currency + " " : "") + new Intl.NumberFormat(locale, digits).format(value);
  }

  const missing = (v) =>v == null || v === "" || v === "--" || (typeof v === "number" && Number.isNaN(v));

  /** Sorts a copy of `rows` by `col` ({ key, value?, tie? }), `dir` "asc" or "desc". Missing values always sort last. */
  function sortRows(rows, col, dir) {
    if (!col || (dir !== "asc" && dir !== "desc")) return [...rows];
    const read = typeof col === "function" ? col : col.value ?? ((r) => r[col.key]);
    const tie = typeof col === "object" && col.tie ? col.tie : null;
    const sign = dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => {
      const x = read(a), y = read(b);
      const mx = missing(x), my = missing(y);
      if (mx && my) return tie ? tie(a, b) : 0;
      if (mx) return 1;
      if (my) return -1;
      const diff = typeof x === "number" && typeof y === "number"
        ? x - y
        : String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: "base" });
      return diff !== 0 ? sign * diff : tie ? tie(a, b) : 0;
    });
  }

  /** Switches or reverses the active sort column in `state` ({ key, dir }). */
  function toggleSort(state, col) {
    if (state.key === col.key) state.dir = state.dir === "asc" ? "desc" : "asc";
    else { state.key = col.key; state.dir = col.dir ?? (col.numeric ? "desc" : "asc"); }
    return state;
  }

  /** Builds a table header row once whose column buttons update `state` and keep keyboard focus across redraws. */
  function createSortHead(cls, columns, state, onSort) {
    const row = el("div", cls + " head");
    row.setAttribute("role", "row");
    const cells = columns.map((col) => {
      const cell = el("span", col.cls ?? null);
      cell.setAttribute("role", "columnheader");
      if (col.title) cell.title = col.title;
      const button = el("button", "sortbtn");
      button.type = "button";
      const labelEl = col.labelEl ? col.labelEl() : null;
      if (labelEl) button.append(labelEl);
      if (col.ariaLabel) button.setAttribute("aria-label", col.ariaLabel);
      button.onclick = () => {
        toggleSort(state, col);
        sync();
        onSort(state);
      };
      cell.append(button);
      row.append(cell);
      return { col, cell, button, labelEl };
    });
    function sync() {
      for (const { col, cell, button, labelEl } of cells) {
        const on = col.key === state.key;
        cell.setAttribute("aria-sort", on ? (state.dir === "asc" ? "ascending" : "descending") : "none");
        const text = (col.label ?? "") + (on ? (state.dir === "asc" ? " ▲" : " ▼") : "");
        if (labelEl) labelEl.textContent = text;
        else button.textContent = text;
      }
    }
    sync();
    return { row, sync };
  }

  /** Keeps `headRow` attached as the first child of `wrap` and replaces only the data rows after it. */
  function paintTable(wrap, headRow, rowEls) {
    if (wrap.firstElementChild !== headRow) wrap.replaceChildren(headRow);
    else while (headRow.nextSibling) headRow.nextSibling.remove();
    if (rowEls.length) wrap.append(...rowEls);
  }

  return { el, pressed, rate, speed, threadLabel, bytes, moved, noAccess, OLD_SERVICE, clock, hours, money, sortRows, toggleSort, createSortHead, paintTable };
})();

if (typeof module !== "undefined") module.exports = Ui;   // for the tests, which run in Node
