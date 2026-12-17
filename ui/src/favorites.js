// LOQ Monitor | Favorite (pinned) sensors
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* The list of sensors the user pinned with a star. The storage is passed in, so its tests run in Node. */

var Favorites = (() => {
  /* The service sends no id, so a hardware item or a sensor is told apart from others of the same name by its place
     among them: the first keeps the plain name (so pins saved before this still work), the next ones get a suffix. */
  const SEP = "\u001f";
  const ids = new WeakMap();
  const nth = (name, n) => (n === 0 ? name : name + SEP + (n + 1));

  /** Gives each hardware item and each of its sensors a stable id. Call it on every new snapshot. */
  function assign(hardware) {
    const seenHw = new Map();
    for (const h of hardware ?? []) {
      const n = seenHw.get(h.name) ?? 0; seenHw.set(h.name, n + 1);
      ids.set(h, nth(h.name, n));
      const seen = new Map();
      for (const x of h.sensors ?? []) {
        const k = x.type + "|" + x.name, m = seen.get(k) ?? 0; seen.set(k, m + 1);
        ids.set(x, nth(k, m));
      }
    }
  }
  const hardwareId = (h) => ids.get(h) ?? h.name;
  const sensorId = (x) => ids.get(x) ?? x.type + "|" + x.name;

  /** One sensor is identified by its hardware, its type and its name, joined with a pipe. */
  const key = (hardware, sensor) => hardwareId(hardware) + "|" + sensorId(sensor);

  function createFavorites({ store, notifyError }) {
    let list = [];
    try {
      const v = JSON.parse(store.get("pins", "[]"));
      if (Array.isArray(v)) list = v.filter((k) => typeof k === "string");
    } catch (e) {
      notifyError("Could not load favorite sensors", e, { key: "pins-parse", level: "warn" });
    }
    return {
      key,
      assign,
      hardwareId,
      has: (k) => list.includes(k),
      toggle(k) { list = list.includes(k) ? list.filter((x) => x !== k) : [...list, k]; store.set("pins", JSON.stringify(list)); },
      resolve(s) {
        /* Each pin is looked up among the keys of this snapshot, so a pipe in a name cannot break the match. */
        const hw = s.hardware ?? [];
        assign(hw);
        const byKey = new Map();
        for (const h of hw) for (const x of h.sensors ?? []) { const k = key(h, x); if (!byKey.has(k)) byKey.set(k, { h, x }); }
        const out = [];
        for (const k of list) {
          const f = byKey.get(k);
          if (f) out.push({ key: k, hw: f.h.name, source: f.h, x: f.x });
        }
        return out;
      },
    };
  }

  return { key, assign, hardwareId, createFavorites };
})();

if (typeof module !== "undefined") module.exports = Favorites;   // for the tests, which run in Node
