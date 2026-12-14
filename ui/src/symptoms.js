// LOQ Monitor | Symptom choices over the findings
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* The row of symptoms above the FINDINGS panel. A choice keeps the findings that fit it and names the checks
   that can answer them. It only selects what is already there: it never runs a check or changes a reading.
   Tested in ui/test/symptoms.test.js. */

/** The choices in the order they are shown. A match ending in `:` is a key prefix, anything else is exact. */
const Symptoms = (() => {
  const LIST = [
    { id: "all", label: "All", match: [], checks: [] },
    { id: "shutdown", label: "Shuts down", match: ["crash:", "hardware", "heat", "check:memory", "check:drivers", "update"], checks: ["memory", "drivers"] },
    { id: "slow", label: "Slow", match: ["memory", "heat", "cpulimit", "driveErrors", "drive:", "service:", "check:drives", "check:updatespace"], checks: ["startup", "drives", "updatespace"] },
    { id: "crashes", label: "Crashes", match: ["program:", "memory", "graphics", "hardware", "service:", "check:sfc", "check:dism", "check:drivers"], checks: ["sfc", "dism", "drivers"] },
    { id: "hot", label: "Too hot", match: ["heat", "cpulimit"], checks: [] },
    { id: "battery", label: "Battery", match: ["battery", "check:battery", "check:energy"], checks: ["battery", "energy", "sleep"] },
    { id: "internet", label: "Internet", match: ["check:internet", "check:wifi", "check:drivers"], checks: ["internet", "wifi", "drivers"] },
    { id: "storage", label: "Storage", match: ["drive:", "driveErrors", "check:drives", "check:chkdsk"], checks: ["drives", "chkdsk", "updatespace"] },
  ];

  /** Keeps the findings that fit a symptom and returns the checks that go with it. `all` and an unknown id
      keep everything and offer no checks. */
  function filter(items, id) {
    const row = LIST.find((x) => x.id === id && x.id !== "all");
    if (!row) return { items: Array.isArray(items) ? items.slice() : [], checks: [] };
    const exact = new Set(row.match.filter((m) => !m.endsWith(":")));
    const prefixes = row.match.filter((m) => m.endsWith(":"));
    const kept = (Array.isArray(items) ? items : []).filter((item) => {
      const key = String(item?.key ?? "");
      return exact.has(key) || prefixes.some((p) => key.startsWith(p));
    });
    return { items: kept, checks: row.checks.slice() };
  }

  return { LIST, filter };
})();

if (typeof module !== "undefined") module.exports = Symptoms;
