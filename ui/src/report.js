// LOQ Monitor | Plain-text diagnosis report
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* Builds the .txt file to hand to someone else: the laptop, the findings, the verdict of each Windows check
   and the last 30 days of the timeline. Nothing is read from the machine here: every value is already in the
   model passed in. No serial number or user name is written: every user folder is reduced to `Users\...`.
   Tested in ui/test/report.test.js. */

/** Builds the report string. All line ends are CRLF, so it opens as-is in Notepad. */
const Report = (() => {
  const CRLF = "\r\n";
  // A user name may hold spaces, so the folder ends only at the next backslash, quote or line end.
  const USER_FOLDER = /\\Users\\[^\\\r\n"]+/gi;

  function text({ date = "", laptop = [], items = [], notes = [], results = [], timeline = [] } = {}) {
    const out = [];
    out.push("LOQ Monitor diagnosis report");
    out.push(String(date ?? ""));
    out.push("");

    out.push("LAPTOP");
    for (const [label, value] of Array.isArray(laptop) ? laptop : []) {
      if (value == null || String(value).trim() === "") continue;
      out.push(String(label ?? "") + ": " + String(value));
    }
    out.push("");

    out.push("FINDINGS");
    const findings = Array.isArray(items) ? items : [];
    if (!findings.length) out.push("No findings.");
    else findings.forEach((item, i) => {
      if (i) out.push("");
      out.push(`[${item?.level === "hot" ? "CRITICAL" : "WARNING"}] ${item?.title ?? ""}`);
      if (item?.evidence) out.push(String(item.evidence));
      if (item?.next) out.push("Next: " + String(item.next));
    });
    if (Array.isArray(notes) && notes.length) {
      out.push("");
      for (const note of notes) if (note != null && String(note) !== "") out.push(String(note));
    }
    out.push("");

    out.push("CHECKS");
    const checks = Array.isArray(results) ? results : [];
    if (!checks.length) out.push("No checks run.");
    else for (const r of checks) {
      let line = String(r?.name ?? "") + ": " + (r?.level === "ok" ? "Passed" : "Problem found");
      if (r?.when) line += " (" + String(r.when) + ")";
      if (r?.text) line += " - " + String(r.text);
      out.push(line);
    }
    out.push("");

    out.push("TIMELINE");
    const rows = Array.isArray(timeline) ? timeline : [];
    if (!rows.length) out.push("Nothing recorded.");
    else for (const r of rows) {
      let line = String(r?.when ?? "") + "  " + String(r?.title ?? "");
      if (r?.detail) line += " - " + String(r.detail);
      const count = Number(r?.count);
      if (Number.isFinite(count) && count > 1) line += " (x" + count + ")";
      out.push(line);
    }

    return out.join(CRLF).replace(USER_FOLDER, "\\Users\\...");
  }

  return { text };
})();

if (typeof module !== "undefined") module.exports = Report;
