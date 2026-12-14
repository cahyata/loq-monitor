// LOQ Monitor | Heat history
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* The one store of the heat history in localStorage (key `heatlog`), shared by Diagnosis and Care. It loads the
   saved entries with validation, owns the Heat.log tracker, writes an entry as soon as one is kept and at least
   every 10 s while an entry is still growing, clears the history and answers how many entries ended in the last
   `days` days. Diagnosis feeds every snapshot through `update`; both pages read the same instance.
   Tests: ui/test/heathistory.test.js. */

const HeatHistoryModule = (() => {
  const H = typeof Heat !== "undefined" ? Heat : require("./heat.js");
  const KEY = "heatlog";
  const LOG_MAX = 500;       // newest entries kept
  const GAP_MS = 15_000;     // readings stopped (sleep, lost connection): the entry ends at the last one
  const MERGE_MS = 10_000;   // a dip shorter than this does not start a new entry
  const SAVE_MS = 10_000;    // write a growing entry at least this often
  const DAY_MS = 86_400_000;

  function createHeatHistory({ store, notifyError, holdMs, now }) {
    const clock = typeof now === "function" ? now : Date.now;
    const hold = () => (typeof holdMs === "function" ? holdMs() : holdMs);

    function load() {
      try {
        const v = JSON.parse(store.get(KEY, "[]"));
        return Array.isArray(v) ? v.filter((x) => x && Number.isFinite(x.t) && Number.isFinite(x.p)) : [];
      } catch (e) {
        notifyError("Could not load heat history", e, { key: "diag-heatlog", level: "warn" });
        return [];
      }
    }

    let entries = load();
    const tracker = H.log({ entries, holdMs: hold, gapMs: GAP_MS, mergeMs: MERGE_MS, max: LOG_MAX });
    let savedAt = 0;

    function save() {
      savedAt = clock();
      entries = tracker.entries();
      store.set(KEY, JSON.stringify(entries));
    }

    return {
      max: LOG_MAX,
      entries: () => entries,
      running: () => tracker.running(),
      save,
      update(readings, at, powerMode) {
        const d = tracker.update(readings, at, powerMode);
        entries = tracker.entries();
        if (d.save || (d.running && clock() - savedAt > SAVE_MS)) save();
        return d;
      },
      clear() { tracker.clear(); save(); },
      recent(days) {
        const since = clock() - days * DAY_MS;
        return entries.filter((r) => r.e >= since);
      },
    };
  }

  return { createHeatHistory, KEY, LOG_MAX, GAP_MS, MERGE_MS, SAVE_MS, DAY_MS };
})();

var HeatHistory = typeof document !== "undefined" && typeof App !== "undefined"
  ? HeatHistoryModule.createHeatHistory({
    store: App.store,
    notifyError: App.notifyError,
    holdMs: () => App.CFG.hold * 1000,
    now: Date.now,
  })
  : null;   // the Node tests create their own instances

if (typeof module !== "undefined") module.exports = HeatHistoryModule;
