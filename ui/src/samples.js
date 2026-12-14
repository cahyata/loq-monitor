// LOQ Monitor | Time-stamped samples
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* A short history of one value that knows when each sample was taken, so "the last 10 minutes" never includes
   samples from before a sleep or a lost connection. The caller passes the time. Tests: ui/test/samples.test.js. */

var Samples = (() => {   // var, so a page that loads this file shares it with the scripts after it
  const SLACK_MS = 5000;   // snapshots come about once a second, not exactly

  /** Keeps at most `max` samples. A value of null or undefined is not a sample. */
  function create({ max }) {
    const times = [], values = [];
    return {
      push(at, value) {
        if (value == null) return;
        times.push(at); values.push(value);
        if (times.length > max) { times.shift(); values.shift(); }
      },
      /** The samples of the `ms` up to the newest one. `full` says the history reaches that far back. */
      within(ms) {
        let from = times.length;
        const start = times[from - 1] - ms;
        while (from > 0 && times[from - 1] > start) from--;
        const covered = from < times.length ? times[times.length - 1] - times[from] : 0;
        return { values: values.slice(from), full: covered >= ms - SLACK_MS };
      },
    };
  }

  return { create };
})();

if (typeof module !== "undefined") module.exports = Samples;   // for the tests, which run in Node
