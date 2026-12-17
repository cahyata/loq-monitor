// LOQ Monitor | Speed test session
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* The session behind the STATS page's speed test: starting a run, following the progress events, cancelling,
   and ending on a result or a failure. The page passes the commands (commands.js), a clock, and the change and error
   callbacks in, and only draws what `state()` returns, so the rules run in Node tests.
   Tests: ui/test/speedtest.test.js. */

const SpeedTest = (() => {
  const SPEED_PHASES = { ping: "Measuring latency...", download: "Testing download...", upload: "Testing upload..." };

  /** The same readable message Ui.errorText gives, so the caller can pass that one in. */
  function defaultErrorText(err, fallback = "Unknown error") {
    if (err == null || err === "") return fallback;
    let text;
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

  function create({ commands, now = Date.now, onChange, onError, errorText = defaultErrorText } = {}) {
    let running = false, latest = {}, progress = null, phase = "", phaseKey = null, last = null;
    let status = "", meta = null, cancelPending = false;

    /** Local time of a finished test, in 24-hour form. */
    const clock = (d) => String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    const resultOf = (r) => ({
      downloadMbps: r?.downloadMbps, uploadMbps: r?.uploadMbps,
      pingMs: r?.pingMs, jitterMs: r?.jitterMs,
      publicIp: r?.publicIp ?? null, at: new Date(now()),
    });
    const valuesOf = (r) => (r ? {
      downloadMbps: r.downloadMbps, uploadMbps: r.uploadMbps,
      pingMs: r.pingMs, jitterMs: r.jitterMs,
    } : {});

    function state() {
      return {
        running, latest: { ...latest }, progress, phase, phaseKey,
        last: last ? { ...last } : null, status, meta,
      };
    }
    const emit = () => onChange?.(state());

    /** One progress event. It repeats the earlier readings on every phase, so only new numbers overwrite. */
    function apply(event) {
      if (!running) return;   // a late event from a finished run must not overwrite the idle state
      const p = event ?? {};
      if (p.pingMs != null) latest.pingMs = p.pingMs;
      if (p.jitterMs != null) latest.jitterMs = p.jitterMs;
      if (p.downloadMbps != null) latest.downloadMbps = p.downloadMbps;
      if (p.uploadMbps != null) latest.uploadMbps = p.uploadMbps;
      if (p.progressPct != null) { progress = p.progressPct; meta = p.progressPct + " %"; }
      const text = SPEED_PHASES[p.phase];
      if (text) { phase = text; phaseKey = p.phase; status = text; }
      emit();
    }

    /** The run is over: show the last completed result everywhere, or blanks when there is none. */
    function finish() {
      running = false;
      cancelPending = false;
      progress = null;
      phase = "";
      phaseKey = null;
      meta = null;
      latest = valuesOf(last);
    }

    function failed(e) {
      const cancelled = /cancel/i.test(errorText(e));
      const showing = last ? " \u00B7 showing " + clock(last.at) + " result" : "";
      finish();
      status = (cancelled ? "Cancelled" : "Failed") + showing;
      emit();
      if (!cancelled) onError?.("Speed test failed", e, { key: "speedtest" });
    }

    function toggle() {
      if (!commands?.available) {
        status = "Speed test requires the desktop app.";
        emit();
        return;
      }
      if (running) {
        if (cancelPending) return;
        cancelPending = true;
        const resume = status;
        status = "Cancelling...";
        emit();
        Promise.resolve(commands.cancelSpeedtest()).catch((e) => {
          // The test is still running when the command fails; go back to what it was showing.
          if (cancelPending && running) { status = resume || "Testing..."; cancelPending = false; emit(); }
          onError?.("Could not cancel the speed test", e, { key: "speedtest-cancel", level: "warn" });
        });
        return;
      }
      running = true;
      latest = {};
      progress = null;
      phase = "";
      phaseKey = null;
      meta = "";
      status = "Starting...";
      emit();
      Promise.resolve(commands.runSpeedtest()).then((r) => {
        last = resultOf(r);
        finish();
        status = "Tested " + clock(last.at);
        emit();
      }).catch(failed);
    }

    commands?.on?.speedtestProgress((e) => apply(e?.payload ?? {}));

    return { toggle, state };
  }

  return { create };
})();

if (typeof module !== "undefined") module.exports = SpeedTest;   // for the tests, which run in Node
