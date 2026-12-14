// LOQ Monitor | Sustained heat
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* The one place that counts how long a watched sensor has been at its Limit. Rules.heatReadings says which sensors
   and Limits to pass in. createTracker only counts a stretch of heat, and ends it after a gap in the readings; alerts, banner and log turn that stretch into
   a decision, each pure and driven by the time the caller gives. The caller keeps the words, the desktop
   notification and localStorage. Hold is read on every update, so a change in Settings takes effect at once.
   Tests: ui/test/heat.test.js. */

var Heat = (() => {   // var, so a page that loads this file shares it with the scripts after it
  /** Readings that stop for longer than this (sleep, a lost connection) end every stretch of heat: what happened in
      between is unknown, so it does not count. */
  const GAP_MS = 15_000;

  /** A tracker for one consumer. `update(readings, now)` takes what Rules.heatReadings returns. A sensor with no
      reading, or below its limit, is not hot. A stretch starts over after a gap longer than `gapMs`. */
  function createTracker({ gapMs = GAP_MS } = {}) {
    const since = {}, seen = {};
    return {
      update(readings, now) {
        for (const { key, value, limit } of readings) {
          if (now - seen[key] > gapMs) since[key] = null;
          seen[key] = now;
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

  /** Desktop alerts. One notification per stretch of heat, then quiet until the sensor cools enough to re-arm.
      `update(readings, now, send)` returns the readings that should notify now; the caller writes the words and invokes
      "notify". With `send` false (notifications off) the stretches and re-arming still run, so nothing is stale when
      they are turned on again. `reset()` forgets the sent times and armed flags when the Limits change, but leaves the
      stretches. */
  function alerts({ holdMs, cooldownMs, rearmDelta, gapMs }) {
    const tracker = createTracker({ gapMs });
    const state = {};
    const hold = () => (typeof holdMs === "function" ? holdMs() : holdMs);
    return {
      update(readings, now, send = true) {
        tracker.update(readings, now);
        const out = [];
        for (const r of readings) {
          const st = (state[r.key] ??= { sent: 0, armed: true });
          const since = tracker.since(r.key);
          if (since == null) {
            if (r.value == null || r.value < r.limit - rearmDelta) st.armed = true;
            continue;
          }
          if (send && st.armed && now - since >= hold() && now - st.sent >= cooldownMs) {
            st.armed = false; st.sent = now;
            out.push(r);
          }
        }
        return out;
      },
      reset() { for (const k of Object.keys(state)) delete state[k]; },
    };
  }

  /** Sustained-heat banner. `update(readings, now)` returns `{ show, hot, sig, announce }`, where `hot` lists the
      sensors hot past `afterMs` and not dismissed, `show` also respects a snooze, `sig` is the screen-reader
      signature of the shown sensors and `announce` says whether it changed on this update. `dismiss()` quiets the
      sensors in the last banner until each one cools; `snooze(now)` hides the banner for `snoozeMs`. */
  function banner({ afterMs, snoozeMs, gapMs }) {
    const tracker = createTracker({ gapMs });
    const dismissed = {};
    let snoozeUntil = 0, live = [], sig;
    return {
      update(readings, now) {
        tracker.update(readings, now);
        const hot = [];
        for (const r of readings) {
          const since = tracker.since(r.key);
          if (since == null) { dismissed[r.key] = false; continue; }
          if (!dismissed[r.key] && now - since >= afterMs) hot.push({ key: r.key, since, value: r.value, label: r.label });
        }
        live = hot.map((h) => h.key);
        const show = hot.length > 0 && now >= snoozeUntil;
        const next = show ? live.join() : "";
        const announce = next !== sig;
        sig = next;
        return { show, hot, sig: next, announce };
      },
      dismiss() { for (const k of live) dismissed[k] = true; },
      snooze(now) { snoozeUntil = now + snoozeMs; },
    };
  }

  /** What the main window watches: the alerts and the banner, fed by each new Snapshot and by nothing else, so a
      redraw cannot count old readings again. `take(readings, now, send)` returns the alerts that are due and whether the
      banner changed; `shown()` is the banner to paint, with `at`, the time of the readings it was made from. */
  function watch(options) {
    const due = alerts(options), strip = banner(options);
    let last = { show: false, hot: [], sig: "", announce: false, at: 0 };
    return {
      take(readings, now, send) {
        last = { ...strip.update(readings, now), at: now };
        return { alerts: due.update(readings, now, send), announce: last.announce };
      },
      shown: () => last,
      dismiss() { strip.dismiss(); last = { ...last, show: false }; },
      snooze(now) { strip.snooze(now); last = { ...last, show: false }; },
      /** For new Limits: the alerts arm again. */
      rearm: () => due.reset(),
    };
  }

  /** Heat log. `update(readings, now, powerMode)` returns a decision: `changed` says the table needs repainting,
      `kept` says a new entry was added, `save` says the entries need writing and `running` says an entry is still
      growing. `entries()` are the records in the persisted format { s, t, e, p, l, m }; `clear()` forgets them and
      every running episode. An entry starts at the first over-limit reading, tracks the highest value and its power
      mode, and is added once heat has lasted `holdMs`. A gap in readings (`gapMs`) ends the episode before the
      next update; a dip (`mergeMs`) ends it when it is long enough. */
  function log({ entries = [], holdMs, gapMs = GAP_MS, mergeMs, max }) {
    let log = Array.isArray(entries) ? entries.slice() : [];
    const tracker = createTracker({ gapMs });
    const live = {};
    const hold = () => (typeof holdMs === "function" ? holdMs() : holdMs);
    return {
      update(readings, now, powerMode) {
        const mode = powerMode ?? null;
        let changed = false, added = false, save = false;
        for (const { key, value: v, limit } of readings) {
          let st = live[key];
          if (st && now - st.seen > gapMs) {
            delete live[key]; tracker.reset(key); st = null; changed = true; save = true;
          }
          tracker.update([{ key, value: v, limit }], now);   // after the gap check, so heat that outlasts a gap starts a new stretch
          const over = v != null && v >= limit;
          if (over) {
            st ??= live[key] = { kept: false, rec: { s: key, t: now, e: now, p: v, l: limit, m: mode } };
            const r = st.rec;
            r.e = now;
            if (v > r.p) { r.p = v; r.m = mode; changed = true; }
            // An entry is kept once the heat lasted as long as a notification needs: "Alert delay" in Settings.
            if (!st.kept && now - tracker.since(key) >= hold()) {
              st.kept = true; log.push(r); if (log.length > max) log = log.slice(-max);
              added = true; changed = true; save = true;
            }
          } else if (st) {
            if (now - st.rec.e >= mergeMs) { delete live[key]; changed = true; save = true; }
          }
          if (st) st.seen = now;
        }
        const running = Object.values(live).some((st) => st.kept);
        if (running) changed = true;
        return { changed, kept: added, save, running };
      },
      entries: () => log,
      /** Records of the kept episodes that are still growing. */
      running: () => Object.values(live).filter((st) => st.kept).map((st) => st.rec),
      clear() { log = []; for (const k of Object.keys(live)) delete live[k]; tracker.reset(); },
    };
  }

  return { GAP_MS, createTracker, alerts, banner, watch, log };
})();

if (typeof module !== "undefined") module.exports = Heat;   // for the tests, which run in Node
