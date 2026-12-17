// LOQ Monitor | Shared UI helpers
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* Small DOM and formatting helpers shared across the pages. */

var Ui = (() => {   // var, so a page that loads this file shares it with the scripts after it
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const pressed = (button, on) => { button.classList.toggle("on", on); button.setAttribute("aria-pressed", String(on)); };
  const rate = (b) => (b >= 1e6 ? (b / 1e6).toFixed(b >= 1e7 ? 0 : 1) + " MB/s" : Math.round(b / 1e3) + " KB/s");
  /** The same bytes per second, in the bits that providers sell a line in. */
  const bitRate = (b) => (b * 8 >= 1e6 ? (b * 8 / 1e6).toFixed(b * 8 >= 1e7 ? 0 : 1) + " Mbps" : Math.round(b * 8 / 1e3) + " kbps");
  /** A size in gigabytes, as GB or TB; "--" when there is no reading. */
  const bytes = (gb) => (gb == null ? "--" : gb >= 1000 ? (gb / 1000).toFixed(1) + " TB" : Math.round(gb) + " GB");
  /** An amount of data written or read in megabytes, as MB, GB or TB. */
  const moved = (mb) => (mb == null || !Number.isFinite(mb) ? "--" : mb >= 1048576 ? (mb / 1048576).toFixed(1) + " TB" : mb >= 1024 ? (mb / 1024).toFixed(1) + " GB" : mb.toFixed(mb < 10 ? 1 : 0) + " MB");
  const speed = (v) => (v < 0.005 ? "0" : v < 10 ? v.toFixed(2) : v.toFixed(0)) + " MB/s";
  /** Screen-reader name and tooltip for one thread's load bar, e.g. "Thread 3: 42 %". */
  const threadLabel = (thread, load) => `Thread ${thread}: ${Math.round(load)} %`;
  const noAccess = (what) => `Windows did not allow measuring ${what}. The sensor service needs administrator rights.`;
  const OLD_SERVICE = "No data. The sensor service that is running is older than this app. Update LOQ Monitor, or restart the service from the new install.";
  /** A length of time in seconds, as "45 s", "2 min 05 s" or "1 h 05 min". */
  const clock = (sec) => { const s = Math.round(sec), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return h ? h + " h " + String(m).padStart(2, "0") + " min" : m ? m + " min " + String(s % 60).padStart(2, "0") + " s" : s + " s"; };
  /** A local date and time as "14 Dec, 10:05", used by the diagnosis panels. */
  const when = (ms) => new Date(ms).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  /** A count of occurrences, as "1 time" or "3 times". */
  const times = (n) => n + (n === 1 ? " time" : " times");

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

  /** One row of a table drawn with elements. A cell given as text becomes a span with that text; an element is the
      cell itself. Every cell gets `role` unless it has one already. `cols` tells the style sheet how many columns. */
  function row(cls, cells, { role = "cell", cols = false } = {}) {
    const out = el("div", cls);
    out.setAttribute("role", "row");
    if (cols) out.style.setProperty("--cols", String(cells.length));
    for (const content of cells) {
      const cell = content !== null && typeof content === "object" ? content : el("span", null, content);
      if (!cell.getAttribute("role")) cell.setAttribute("role", role);
      out.append(cell);
    }
    return out;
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

  /** Extracts a readable message from any thrown value or rejection reason. */
  function errorText(err, fallback = "Unknown error") {
    if (err == null || err === "") return fallback;
    let text = "";
    if (typeof err === "string") text = err;
    else if (typeof err === "object") {
      if (typeof err.message === "string" && err.message.trim()) text = err.message;
      else if (typeof err.error === "string" && err.error.trim()) text = err.error;
      else if (typeof err.reason === "string" && err.reason.trim()) text = err.reason;
      else text = String(err);
    } else text = String(err);
    text = text.replace(/^Error:\s*/i, "").trim();
    return text && text !== "[object Object]" ? text : fallback;
  }

  /** Manages short status toasts and dismissible, deduplicated error/warning alerts. */
  function createNotifier({
    host,
    toastEl,
    setTimeout: delay = globalThis.setTimeout,
    clearTimeout: cancel = globalThis.clearTimeout,
    now = Date.now,
    maxErrors = 4,
    errorMs = 9000,
    infoMs = 1800,
    dedupeMs = 15_000,
  }) {
    let infoTimer = null;
    const active = [];
    const lastSeen = new Map();

    /* A modal dialog makes everything outside it inert, and a popover or fixed toast is no exception: it would show
       above the dialog but could not be clicked. So while a modal dialog is open the notices live inside it, and go
       back to their own place when it closes. */
    const homes = new Map();
    const modalDialog = () => { try { return globalThis.document?.querySelector?.("dialog:modal") ?? null; } catch { return null; } };
    function relocate(node) {
      if (!node) return;
      if (!homes.has(node)) homes.set(node, node.parentNode);
      const want = modalDialog() ?? homes.get(node);
      if (!want || node.parentNode === want) return;
      const shown = node.matches?.(":popover-open");
      if (shown) { try { node.hidePopover(); } catch { /* popover unsupported */ } }
      want.append(node);
      if (shown) { try { node.showPopover(); } catch { /* popover unsupported */ } }
    }
    const relocateAll = () => { relocate(host); relocate(toastEl); };
    if (typeof MutationObserver === "function" && globalThis.document?.documentElement) {
      new MutationObserver(relocateAll).observe(globalThis.document.documentElement, { subtree: true, attributes: true, attributeFilter: ["open"] });
    }

    function syncHost() {
      if (!host) return;
      relocate(host);
      const show = active.length > 0;
      if (show) {
        host.hidden = false;
        try { if (typeof host.showPopover === "function" && !host.matches?.(":popover-open")) host.showPopover(); } catch { /* popover unsupported */ }
      } else {
        try { if (typeof host.hidePopover === "function" && host.matches?.(":popover-open")) host.hidePopover(); } catch { /* popover unsupported */ }
        host.hidden = true;
      }
    }

    function removeItem(item) {
      const i = active.indexOf(item);
      if (i < 0) return;
      cancel(item.timer);
      item.timer = null;
      active.splice(i, 1);
      item.node.remove();
      syncHost();
    }

    function armTimer(item) {
      cancel(item.timer);
      if (item.sticky || item.paused || !(item.ttl > 0)) return;
      item.timer = delay(() => removeItem(item), item.ttl);
    }

    function info(msg) {
      if (!toastEl) return;
      relocate(toastEl);
      toastEl.textContent = msg;
      toastEl.hidden = false;
      cancel(infoTimer);
      infoTimer = delay(() => { toastEl.hidden = true; }, infoMs);
    }

    function error(title, err, opts = {}) {
      const base = errorText(title, "Something went wrong");
      const detail = err !== undefined ? errorText(err, "") : "";
      const text = detail && !base.toLowerCase().includes(detail.toLowerCase()) ? `${base}: ${detail}` : base;
      const level = opts.level === "warn" ? "warn" : "error";
      const key = opts.key ?? `${level}:${text}`;
      const sticky = Boolean(opts.sticky);
      const ttl = opts.durationMs ?? errorMs;
      const cooldown = opts.dedupeMs ?? dedupeMs;
      const t = now();

      const existing = active.find((x) => x.key === key);
      if (existing) {
        existing.count += 1;
        existing.msg.textContent = text;
        existing.countEl.textContent = "×" + existing.count;
        existing.countEl.hidden = false;
        if (sticky) existing.sticky = true;
        lastSeen.set(key, t);
        armTimer(existing);
        return existing;
      }

      if (cooldown > 0 && lastSeen.has(key) && t - lastSeen.get(key) < cooldown) return null;
      lastSeen.set(key, t);
      if (!host) return null;

      while (active.length >= maxErrors) {
        const drop = active.find((x) => !x.sticky) ?? active[0];
        removeItem(drop);
      }

      const card = el("div", "err-toast" + (level === "warn" ? " warn" : ""));
      card.setAttribute("role", "alert");
      const badge = el("span", "err-badge", level === "warn" ? "WARN" : "ERROR");
      const msg = el("span", "err-msg", text);
      const countEl = el("span", "err-count");
      countEl.hidden = true;
      const close = el("button", "err-close", "\u00D7");
      close.type = "button";
      close.setAttribute("aria-label", "Dismiss notification");

      const item = { key, count: 1, sticky, ttl, paused: false, timer: null, node: card, msg, countEl };
      close.onclick = () => removeItem(item);
      if (typeof card.addEventListener === "function") {
        card.addEventListener("mouseenter", () => { item.paused = true; cancel(item.timer); });
        card.addEventListener("mouseleave", () => { item.paused = false; armTimer(item); });
        card.addEventListener("focusin", () => { item.paused = true; cancel(item.timer); });
        card.addEventListener("focusout", () => { item.paused = false; armTimer(item); });
      }

      card.append(badge, msg, countEl, close);
      host.append(card);
      active.push(item);
      syncHost();
      armTimer(item);
      return item;
    }

    function clear() {
      for (const item of [...active]) removeItem(item);
    }

    return { info, error, clear, activeCount: () => active.length };
  }

  return { el, pressed, rate, bitRate, speed, threadLabel, bytes, moved, noAccess, OLD_SERVICE, clock, when, times, hours, money, sortRows, toggleSort, createSortHead, paintTable, row, errorText, createNotifier };
})();

if (typeof module !== "undefined") module.exports = Ui;   // for the tests, which run in Node
