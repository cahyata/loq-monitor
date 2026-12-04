// LOQ Monitor | Sustained heat
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* Since when each watched sensor has been at or above its limit. The one place that counts a stretch of heat:
   the alert, the banner and the heat log each hold their own tracker and add their own policy on top (how long
   to wait, when to stay quiet, how to merge). Rules.heatReadings says which sensors and limits to pass in.
   Pure: the caller gives the time. Tests: ui/test/heat.test.js. */

var Heat = (() => {   // var, so a page that loads this file shares it with the scripts after it
  /** A tracker for one consumer. `update(readings, now)` takes what Rules.heatReadings returns. A sensor with no
      reading, or below its limit, is not hot. */
  function createTracker() {
    const since = {};
    return {
      update(readings, now) {
        for (const { key, value, limit } of readings) {
          if (value == null || value < limit) since[key] = null;
          else since[key] ??= now;
        }
      },
      /** When the sensor reached its limit and has stayed there, or null if it is not hot. */
      since: (key) => since[key] ?? null,
      /** Forget one sensor, or all of them: its stretch of heat starts over if it is still hot. */
      reset(key) { if (key === undefined) for (const k of Object.keys(since)) delete since[k]; else delete since[key]; },
    };
  }
  return { createTracker };
})();

if (typeof module !== "undefined") module.exports = Heat;   // for the tests, which run in Node
