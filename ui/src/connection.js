// LOQ Monitor | Service connection state
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* When the offline screen appears and when the connection warnings show. Only plain callbacks are used,
   so the module keeps no DOM and its tests run in Node with fake timers. main.js owns the texts and the focus. */

var Connection = (() => {
  const OFFLINE_AFTER_MS = 3000;

  function createConnection({
    setTimeout: delay = globalThis.setTimeout,
    clearTimeout: cancel = globalThis.clearTimeout,
    onShowOffline,
    onToast,
    onLost,
    onOnlineChange,
  }) {
    let timer = null, wasOnline = false, droppedOnce = false;
    const showOffline = (show) => { onShowOffline?.(show); };

    return {
      /** `on` is every change and every failed attempt to reconnect. */
      set(on) {
        if (on) {
          if (droppedOnce) { onToast?.("Reconnected to the sensor service"); droppedOnce = false; }
          if (!wasOnline) { wasOnline = true; onOnlineChange?.(true); }
          cancel(timer); timer = null; showOffline(false);
        } else {
          if (wasOnline && !droppedOnce) { droppedOnce = true; onLost?.(); }
          // A brief drop stays quiet; another attempt must not restart this timer.
          if (!timer) timer = delay(() => showOffline(true), OFFLINE_AFTER_MS);
        }
      },
      get wasOnline() { return wasOnline; },
    };
  }

  return { createConnection, OFFLINE_AFTER_MS };
})();

if (typeof module !== "undefined") module.exports = Connection;   // for the tests, which run in Node
