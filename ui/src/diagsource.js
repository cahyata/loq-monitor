// LOQ Monitor | Event Log source for Diagnosis
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* Reads the Windows Event Log and the flight records of one period through the link, and keeps the last answer
   until the page asks for another one. `createDiagSource` takes the link, a clock and a change callback, so the
   tests can stand in for them. The page owns the period control, its storage, the toasts and the painting; this
   module owns when a read happens and the words that say why one failed. Tests: ui/test/diagsource.test.js. */

/** Wrapped so its helpers stay out of the scope the main-window scripts share. */
const createDiagSource = (() => {
  const U = typeof Ui !== "undefined" ? Ui : require("./ui.js");

  const READING = "Reading the Windows Event Log...";
  const OLD_SERVICE = "The sensor service that is running is older than this app and cannot read the Event Log. Update LOQ Monitor, or restart the service from the new install.";
  const UNREACHABLE = "Could not reach the sensor service.";

  /** The reason of a failed read, in the same words as before. */
  function messageFor(e) {
    if (e?.reason === "older") return OLD_SERVICE;
    if (e?.reason === "unreachable") return UNREACHABLE;
    if (e?.reason === "http") return "The service answered with " + U.errorText(e) + ".";
    return U.errorText(e);
  }

  /** The browser's link and clock are passed in, along with the callback the page repaints from. */
  function createDiagSource({ link, now = Date.now, onChange = () => {} }) {
    let days = null;                 // the period the page wants, set by want()
    let events = null, eventsFor = null, eventsAt = 0;
    let records = null;              // false when the service is too old to keep flight records
    let loading = false, message = "", failed = null;

    function emit(error = null) {
      onChange({ days, events, records, loading, message, failed }, error);
    }

    /** The flight answer becomes an array of records, false for a service with no such endpoint, or null
        when the records could not be read. */
    function readRecords() {
      return link.flight().then(
        (answer) => (Array.isArray(answer?.records) ? answer.records : false),
        (e) => (e?.reason === "older" || e?.status === 404 ? false : null));
    }

    async function load(force) {
      if (loading) return;
      loading = true;
      const asked = days;
      if (!events || eventsFor !== asked) message = READING;
      emit();
      try {
        const flight = readRecords();
        const answer = await link.events(asked, force);
        events = answer; eventsFor = asked; eventsAt = now();
        records = await flight;
        failed = events?.failed ?? null;
        message = failed?.length ? "Windows did not let the service read this log: " + failed.join(", ") + "." : "";
        emit();
      } catch (e) {
        message = messageFor(e);
        if (eventsFor !== asked) { events = null; failed = null; }
        emit(e);                     // the page raises the error toast only for this change
      } finally {
        loading = false;
        emit();
        if (days !== asked) load(false);   // the period changed while this one was being read
      }
    }

    return {
      /** Want the Event Log for `days` days; `force` asks the service to read it again. A want during a read
          queues the new period, which is read as soon as the running one finishes. */
      want(next, { force = false } = {}) {
        if (next !== days) { days = next; emit(); }
        if (loading) return;
        return load(force);
      },
      /** True when there is no answer, it is for another period, or it is older than `maxAgeMs`. */
      stale(maxAgeMs) {
        return !events || eventsFor !== days || now() - eventsAt > maxAgeMs;
      },
      state: () => ({ days, events, records, loading, message, failed }),
    };
  }

  return createDiagSource;
})();

if (typeof module !== "undefined") module.exports = { createDiagSource };   // for the tests, which run in Node
