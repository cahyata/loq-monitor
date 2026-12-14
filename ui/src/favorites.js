// LOQ Monitor | Favorite (pinned) sensors
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* The list of sensors the user pinned with a star. The storage is passed in, so its tests run in Node. */

var Favorites = (() => {
  /** One sensor is identified by its hardware, its type and its name, joined with a pipe. */
  const key = (hardware, sensor) => hardware.name + "|" + sensor.type + "|" + sensor.name;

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
      has: (k) => list.includes(k),
      toggle(k) { list = list.includes(k) ? list.filter((x) => x !== k) : [...list, k]; store.set("pins", JSON.stringify(list)); },
      resolve(s) {
        const out = [];
        for (const k of list) {
          const [hn, type, ...rest] = k.split("|"), name = rest.join("|");
          const h = (s.hardware ?? []).find((z) => z.name === hn);
          const x = h?.sensors.find((z) => z.type === type && z.name === name);
          if (x) out.push({ key: k, hw: h.name, source: h, x });
        }
        return out;
      },
    };
  }

  return { key, createFavorites };
})();

if (typeof module !== "undefined") module.exports = Favorites;   // for the tests, which run in Node
