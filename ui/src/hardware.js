// LOQ Monitor | Hardware page
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* The HARDWARE page holds two sections, one at a time: SENSORS (every sensor, detail.js) and MACHINE (facts about
   the computer, system.js). Each section file registers its hooks with Hardware.add(id, hooks) once; the hooks are
   those of Pages (show, hide, draw), and only the shown section receives them while this page is open.
   Uses App: $, store, notifyError, Pages. Tests: ui/test/hardware.test.js. */

const HARDWARE_SECTIONS = ["sensors", "machine"];

/** The life of the sections. `paint(id)` marks the chosen one on screen and `save(id)` keeps the choice. */
function createHardware({ saved, paint, save, onError }) {
  const hooks = new Map();
  let selected = HARDWARE_SECTIONS.includes(saved) ? saved : HARDWARE_SECTIONS[0], open = false, last = null;

  /** A section that fails must not stop the page. */
  const call = (id, hook, arg) => {
    try { hooks.get(id)?.[hook]?.(arg); }
    catch (e) { console.error(e); onError?.(id, hook, e); }
  };
  const draw = () => { if (open && last) call(selected, "draw", last); };

  return {
    /** A section file registers once. When the page is open on it already, it is shown at once. */
    add(id, h) {
      hooks.set(id, h);
      if (open && id === selected) { call(id, "show"); draw(); }
    },
    /** Opens a section. Opening the open one again does nothing. */
    select(id) {
      if (!HARDWARE_SECTIONS.includes(id) || id === selected) return;
      if (open) call(selected, "hide");
      selected = id;
      paint(selected);
      save(selected);
      if (open) { call(selected, "show"); draw(); }
    },
    show() { open = true; paint(selected); call(selected, "show"); draw(); },
    hide() { open = false; call(selected, "hide"); },
    draw(s) { last = s; draw(); },
    get selected() { return selected; },
  };
}

if (typeof module !== "undefined") module.exports = { createHardware, HARDWARE_SECTIONS };   // for the tests, which run in Node

const Hardware = typeof document === "undefined" ? null : (() => {
  const { $, store, notifyError, Pages } = App;
  const { pressed } = Ui;
  const panels = { sensors: $("detail"), machine: $("systemTab") };
  const buttons = [...$("hwSeg").querySelectorAll("button")];
  const hw = createHardware({
    saved: store.get("hwsub", HARDWARE_SECTIONS[0]),
    save: (id) => store.set("hwsub", id),
    onError: (id, hook, e) => notifyError(`Hardware (${id}) error`, e, { key: `hw:${id}:${hook}` }),
    paint(id) {
      for (const [name, panel] of Object.entries(panels)) panel.hidden = name !== id;
      for (const b of buttons) pressed(b, b.dataset.sub === id);
    },
  });
  for (const b of buttons) b.onclick = () => { hw.select(b.dataset.sub); $("scroller").scrollTop = 0; };
  Pages.add("hardware", { show: hw.show, hide: hw.hide, draw: hw.draw });
  return hw;
})();
