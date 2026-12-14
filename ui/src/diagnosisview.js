// LOQ Monitor | Diagnosis view
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* Joins Findings, Symptoms, Timeline and Report into what the Diagnosis panels draw and the report writes.
   Pure: no page, no storage, no clock of its own; the caller passes `now` and the formatter. Tests:
   ui/test/diagnosisview.test.js. */

const DiagnosisView = (() => {
  const DAY = 86_400_000;
  const KINDS = [["hardware", "Hardware errors"], ["crash", "Blue screens and sudden shutdowns"], ["graphics", "Graphics driver errors"], ["drive", "Drive errors"],
    ["memory", "Low memory"], ["service", "Service failures"], ["cpulimit", "Processor limited"], ["update", "Failed updates"]];

  // The scripts load after this one, so resolve them when a view is asked for, not here. In Node the
  // `require` branch supplies the same modules that the window has already loaded as globals.
  const modules = () => ({
    F: typeof Findings !== "undefined" ? Findings : require("./findings.js"),
    S: typeof Symptoms !== "undefined" ? Symptoms : require("./symptoms.js"),
    T: typeof Timeline !== "undefined" ? Timeline : require("./timeline.js"),
    Report: typeof Report !== "undefined" ? Report : require("./report.js"),
    R: typeof Rules !== "undefined" ? Rules : require("./rules.js"),
  });

  const modelOf = ({ events, heat, records, results, snapshot, limits, now, format }, F, R) =>
    F.build({ events, heat, snapshot, limits: limits ?? R.LIMITS, records, results, now, format });

  /** Everything the Diagnosis panels need for one state, in one pass over the pure modules. */
  function view({ events = null, heat = [], records = null, results = null, snapshot = null,
    limits = null, symptom = "all", loading = false, now = 0, format = {} } = {}) {
    const { F, S, T, R } = modules();
    const model = modelOf({ events, heat, records, results, snapshot, limits, now, format }, F, R);
    const { items, checks } = S.filter(model.items, symptom);
    const reading = loading && !events;
    const notes = reading ? [] : [...model.notes];
    if (records === null && !loading && events) notes.push("The crash readings could not be read.");
    const summary = reading ? "Reading the Windows Event Log..."
      : items.length || !model.complete ? ""
      : symptom === "all" ? `No problems found in the last ${events.days} days.` : `Nothing recorded in the last ${events.days} days points to this.`;
    return { items, notes, summary, checks, tiles: tiles(events), timeline: T.build({ events, heat, now, format }), complete: model.complete };
  }

  /** One count per kind of Windows problem, with the Level of the worst one. */
  function tiles(events) {
    const list = Array.isArray(events?.events) ? events.events : [];
    return KINDS.map(([kind, label]) => {
      const mine = list.filter((x) => x?.kind === kind);
      const level = mine.some((x) => x?.level === "hot") ? "hot" : mine.length ? "warn" : "ok";
      return { kind, label, count: mine.length, level };
    });
  }

  /** The report always uses every finding, whatever symptom is selected on the page. */
  function reportText({ events = null, heat = [], records = null, results = null, snapshot = null,
    limits = null, symptom = "all", loading = false, now = 0, format = {}, date = "", laptop = [] } = {}) {
    const { F, T, Report, R } = modules();
    const model = modelOf({ events, heat, records, results, snapshot, limits, now, format }, F, R);
    const fmtTime = typeof format?.time === "function" ? format.time : (t) => String(t);
    const since = now - 30 * DAY;
    const timeline = T.build({ events, heat, now, format })
      .filter((r) => r.time >= since).map((r) => ({ ...r, when: fmtTime(r.time) }));
    const checks = Object.values(results && typeof results === "object" ? results : {})
      .map((r) => ({ name: r.name, level: r.level, text: r.text, when: fmtTime(r.at) }));
    return Report.text({ date, laptop, items: model.items, notes: model.notes, results: checks, timeline });
  }

  return { view, tiles, reportText };
})();

if (typeof module !== "undefined") module.exports = DiagnosisView;   // for the tests, which run in Node
