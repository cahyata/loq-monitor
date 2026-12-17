// LOQ Monitor | Stats accounting
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* The accounting behind the STATS page: energy used, GPU limit time, session readings, the power of the rest of
   the laptop learned while it ran on battery, drive start counters and the five-minute network history. The page
   keeps the localStorage reads and writes; this module is pure, so the caller passes the time of each snapshot and
   saves what `toSave()` returns. `create({ saved, now })` starts from the saved day and rest value. `add(s, now)`
   records one snapshot, `view()` gives the page everything to draw and `toSave()` gives back the data to persist.
   Rules judges readings. Tests: ui/test/ledger.test.js. */

const Ledger = (() => {
  const R = typeof Rules !== "undefined" ? Rules : require("./rules.js");
  const S = typeof Samples !== "undefined" ? Samples : require("./samples.js");

  const NET_KEEP = 300;       // snapshots of network speed kept, about five minutes
  const DT_CAP_S = 5;         // a gap longer than this is one snapshot missing, not five seconds of use
  const REST_MAX_W = 80;      // the learned rest of the laptop never goes above this
  const REST_LEARN = 0.03;    // how much a new battery reading changes what was learned

  /** One bucket of statistics per measured value. */
  const bucket = () => ({ min: Infinity, max: -Infinity, sum: 0, n: 0 });
  const addValue = (b, v) => {
    if (v == null || !Number.isFinite(v)) return;
    b.min = Math.min(b.min, v); b.max = Math.max(b.max, v); b.sum += v; b.n++;
  };
  const fresh = (now) => ({
    start: now, wh: 0, limitSec: {}, disk: {}, secs: 0,
    stats: { cpuTemp: bucket(), gpuTemp: bucket(), cpuLoad: bucket(), gpuLoad: bucket(), gpuPower: bucket(), ram: bucket() },
  });

  const pad = (n) => String(n).padStart(2, "0");
  /** The local day of a timestamp, in the same year-month-day form the saved day record uses. */
  const dayKey = (now) => { const d = new Date(now); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
  const newDay = (date) => ({ date, wh: 0, limitSec: {}, disk: {} });
  const parts = (s) => (s?.cpu?.powerW ?? 0) + (s?.gpu?.powerW ?? 0);

  function create({ saved, now } = {}) {
    let sess = fresh(now ?? 0), last = null, prevAt = 0;
    const src = saved?.day;
    let day = src && typeof src === "object" && typeof src.date === "string"
      ? { date: src.date, wh: Number.isFinite(src.wh) ? src.wh : 0, limitSec: { ...(src.limitSec ?? {}) }, disk: { ...(src.disk ?? {}) } }
      : newDay(now != null ? dayKey(now) : "");
    if (now != null && day.date !== dayKey(now)) day = newDay(dayKey(now));
    let rest = saved?.rest != null && Number.isFinite(saved.rest) ? saved.rest : null;
    const netHist = S.create({ max: NET_KEEP });

    /* Only the battery measures the whole laptop, and only while it drains. The rest (screen, drives, fans,
       board) is learned from those moments as the difference to CPU plus GPU. */
    function learnRest(s) {
      const r = s?.battery?.rateW;
      if (r == null || r >= -0.5 || s?.cpu?.powerW == null || s?.gpu?.powerW == null) return;
      const other = Math.min(REST_MAX_W, Math.max(0, -r - parts(s)));
      rest = rest == null ? other : rest * (1 - REST_LEARN) + other * REST_LEARN;
    }

    /** Power now. `estimated` is true when the charger is in and the rest of the laptop is learned. */
    function power(s) {
      const r = s?.battery?.rateW;
      if (r != null && r < -0.5) return { w: -r, estimated: false, note: "The whole laptop, measured at the battery." };
      if (rest != null) return { w: parts(s) + rest, estimated: true, note: `Estimated: CPU and GPU plus about ${rest.toFixed(0)} W for the rest of the laptop, learned while it ran on battery.` };
      return { w: parts(s), estimated: false, note: "CPU and GPU only. Use the laptop on battery once and this page learns the power of the rest." };
    }

    /** Remembers where each drive's write counter stood at the start of the session and of the day. */
    function markDrives(s) {
      for (const d of R.drives(s ?? {})) {
        if (d.written == null) continue;
        sess.disk[d.key] ??= d.written;
        if (day.disk[d.key] == null) {
          // A day saved before drives had a stable key used "<position> <name>": take that baseline over once.
          day.disk[d.key] = day.disk[d.legacyKey] ?? d.written;
          delete day.disk[d.legacyKey];
        }
      }
    }

    function add(s, now) {
      last = s;
      const dt = prevAt ? Math.min(DT_CAP_S, (now - prevAt) / 1000) : 0;
      prevAt = now;
      // Start the new day before adding to it: the second that crosses midnight belongs to the new day.
      const key = dayKey(now);
      if (day.date !== key) day = newDay(key);
      if (dt > 0) {
        learnRest(s);
        const p = power(s), wh = (p.w * dt) / 3600;
        sess.wh += wh; day.wh += wh; sess.secs += dt;
        if (p.estimated) sess.est = true;
        for (const l of R.gpuLimits(s?.gpu?.throttleMask)) {
          sess.limitSec[l.bit] = (sess.limitSec[l.bit] ?? 0) + dt;
          day.limitSec[l.bit] = (day.limitSec[l.bit] ?? 0) + dt;
        }
      }
      markDrives(s);
      netHist.push(now, R.netRates(s ?? {}));
      const st = sess.stats;
      addValue(st.cpuTemp, s?.cpu?.tempC); addValue(st.gpuTemp, s?.gpu?.tempC);
      addValue(st.cpuLoad, s?.cpu?.load); addValue(st.gpuLoad, s?.gpu?.load);
      addValue(st.gpuPower, s?.gpu?.powerW); addValue(st.ram, s?.ram?.usedGB);
    }

    /** Starts a new session and marks the drives again from the latest snapshot. */
    function reset(now) { sess = fresh(now); if (last) markDrives(last); }

    /** Everything the page draws, plus the data it needs to compare with what is saved. */
    function view() {
      return {
        power: power(last ?? {}),
        sessionWh: sess.wh, dayWh: day.wh, estimated: !!sess.est,
        sessionLimitSec: sess.limitSec, dayLimitSec: day.limitSec,
        stats: sess.stats, sessionStart: sess.start,
        sessionDisk: sess.disk, dayDisk: day.disk,
        netHist: netHist.within(NET_KEEP * 1000).values, netKeep: NET_KEEP,
      };
    }

    /** The day record and learned rest, in the form the page stores them. */
    function toSave() {
      return { day: { ...day, limitSec: { ...day.limitSec }, disk: { ...day.disk } }, rest };
    }

    return { add, reset, view, toSave };
  }

  return { create, dayKey };
})();

if (typeof module !== "undefined") module.exports = Ledger;   // for the tests, which run in Node
