// LOQ Monitor | UI Hardware page, Sensors section
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* Sensors section of the Hardware page: every sensor the service reports, grouped by hardware like HWMonitor.
   Uses App: $, fmt, store, tf, deg, CFG, Pins, Link, notifyError. rules.js colors the readings. */

const Detail = (() => {
  const { $, fmt, store, tf, deg, CFG, Pins, Link, notifyError } = App;
  const UNITS = { Voltage: "V", Current: "A", Power: "W", Clock: "MHz", Temperature: "°C", Load: "%", Frequency: "Hz",
    Fan: "RPM", Flow: "L/h", Control: "%", Level: "%", Factor: "", Data: "GB", SmallData: "MB", Throughput: "MB/s",
    TimeSpan: "s", Energy: "mWh", Noise: "dBA", Conductivity: "µS/cm", Humidity: "%" };
  const ORDER = ["Voltage", "Current", "Power", "Clock", "Temperature", "Load", "Fan", "Control", "Level", "Factor",
    "Data", "SmallData", "Throughput", "Energy", "Frequency", "Flow", "TimeSpan", "Noise", "Humidity", "Conductivity"];
  const NAMES = { Voltage: "Voltages", Current: "Currents", Power: "Powers", Clock: "Clocks", Temperature: "Temperatures",
    Load: "Utilization", Fan: "Fans", Control: "Controls", Level: "Levels", Factor: "Factors", Data: "Data",
    SmallData: "Small data", Throughput: "Throughput", Energy: "Energy", Frequency: "Frequencies", Flow: "Flow",
    TimeSpan: "Time", Noise: "Noise", Humidity: "Humidity", Conductivity: "Conductivity" };

  const { createSortHead, sortRows } = Ui;
  const open = new Set(["Favorites", "Lenovo embedded controller", "ACPI thermal zones"]); // expanded sections survive refreshes
  let sig = "", last = null, resetting = false;
  let sort = store.get("dsort", "default"), hideNet = store.get("dhide", "on") === "on";
  if (!["default", "name", "value", "min", "max"].includes(sort)) sort = "default";
  const savedDir = store.get("dsortdir", "");
  const sortState = {
    key: sort === "default" ? null : sort,
    dir: savedDir === "asc" || savedDir === "desc" ? savedDir : sort === "name" ? "asc" : "desc",
  };
  let headSyncs = [];
  const syncHeads = () => { for (const fn of headSyncs) fn(); };
  const idleNet = (h) => h.type === "Network" && (Rules.isVirtualAdapter(h.name) || h.sensors.every((x) => !x.value));
  const uidOf = (h) => Pins.hardwareId(h);   // the name, plus a number for the second and later items of one name
  const shown = (s) => s.hardware.filter((h) => !(hideNet && idleNet(h)));

  const rank = (t) => { const i = ORDER.indexOf(t); return i < 0 ? 99 : i; };
  const digits = (t) => (t === "Voltage" || t === "Factor" || t === "Current" ? 3 : t === "Throughput" || t === "Power" || t === "Temperature" || t === "Load" || t === "Level" || t === "Data" ? 1 : 0);

  function fmtSensor(type, v) {
    if (v == null) return "--";
    if (type === "Temperature") return tf(v, 1) + " " + deg();
    if (type === "Throughput") return fmt(v / 1e6, 2) + " MB/s";
    return Number(v).toFixed(digits(type)) + (UNITS[type] ? " " + UNITS[type] : "");
  }

  const visible = (h, filter) =>
    h.sensors.map((x, i) => ({ x, i })).filter(({ x }) => !filter || (h.name + " " + x.name + " " + x.type).toLowerCase().includes(filter));

  const SORT_COLS = {
    name: { key: "name", value: (r) => r._sort.name },
    value: { key: "value", numeric: true, value: (r) => r._sort.value },
    min: { key: "min", numeric: true, value: (r) => r._sort.min },
    max: { key: "max", numeric: true, value: (r) => r._sort.max },
  };

  function sortGroups(root) {
    const col = SORT_COLS[sortState.key];
    if (!col) return;
    root.querySelectorAll("details.hw[open] .grp").forEach((g) => {
      const cur = [...g.querySelectorAll(".srow:not(.head)")];
      const next = sortRows(cur, col, sortState.dir);
      if (next.every((r, i) => r === cur[i])) return;   // moving a row would drop the focus from a star inside it
      const focused = document.activeElement;
      next.forEach((r) => g.append(r));
      if (focused && focused !== document.activeElement && g.contains(focused)) focused.focus();
    });
  }

  function build(hw, filter) {
    const frag = document.createDocumentFragment();
    headSyncs = [];
    hw.forEach((h) => {
      const rows = visible(h, filter);
      if (!rows.length) return;
      const d = document.createElement("details");
      d.className = "hw"; d.dataset.name = h.name; d.dataset.uid = uidOf(h);
      d.open = open.has(uidOf(h)) || !!filter;
      d.addEventListener("toggle", () => { if (d.open) open.add(uidOf(h)); else open.delete(uidOf(h)); if (last) refresh(last); });
      const sm = document.createElement("summary");
      const a = document.createElement("span"), b = document.createElement("span");
      a.textContent = h.name; b.className = "dim"; b.textContent = rows.length + (rows.length === 1 ? " sensor" : " sensors");
      sm.title = SensorHelp.hardware(h.name, h.type);
      sm.append(a, b); d.append(sm);
      [...new Set(rows.map((r) => r.x.type))].sort((p, q) => rank(p) - rank(q)).forEach((t) => {
        const g = document.createElement("div"); g.className = "grp"; g.setAttribute("role", "table"); g.setAttribute("aria-label", (h.name + " " + (NAMES[t] ?? t)).trim());
        // The group name heads the sensor column, so each group needs one line above its readings instead of two.
        const cols = [
          { key: "name", label: NAMES[t] ?? t, labelEl: () => document.createElement("h4"), title: SensorHelp.group(t) },
          { key: "value", label: "VALUE", numeric: true, title: SensorHelp.column("VALUE") },
          { key: "min", label: "MIN", numeric: true, title: SensorHelp.column("MIN") },
          { key: "max", label: "MAX", numeric: true, title: SensorHelp.column("MAX") },
        ];
        const head = createSortHead("srow", cols, sortState, () => {
          sort = sortState.key ?? "default";
          $("dsort").value = sort;
          store.set("dsort", sort); store.set("dsortdir", sortState.dir);
          syncHeads();
          sortGroups($("dtree"));
        });
        headSyncs.push(head.sync);
        g.append(head.row);
        rows.filter((r) => r.x.type === t).forEach(({ x, i }) => {
          const r = document.createElement("div"); r.className = "srow"; r.dataset.i = i; r.setAttribute("role", "row");
          ["nm", "val", "mm", "mm"].forEach((c) => { const s = document.createElement("span"); s.className = c; s.setAttribute("role", "cell"); r.append(s); });
          const key = x.key ?? Pins.key(h, x);
          const pin = document.createElement("button");
          pin.type = "button"; pin.className = "pin"; pin.dataset.key = key;
          const paint = () => { const on = Pins.has(key); pin.textContent = on ? "\u2605" : "\u2606"; pin.setAttribute("aria-pressed", String(on)); pin.title = on ? "Remove from favorites" : "Add to favorites"; };
          paint();
          pin.setAttribute("aria-label", "Favorite " + x.name);
          pin.onclick = (ev) => { ev.stopPropagation(); Pins.toggle(key); sig = ""; if (last) refresh(last); };
          r.children[0].append(pin, document.createTextNode(x.name));
          r._sort = { name: x.name, value: x.value ?? null, min: x.min ?? null, max: x.max ?? null };
          r.title = x.name + "\n" + SensorHelp.sensor(x.type, x.name);   // plain-language hint on hover
          g.append(r);
        });
        d.append(g);
      });
      frag.append(d);
    });
    return frag;
  }

  function refresh(s) {
    const filter = $("dfilter").value.trim().toLowerCase();
    Pins.assign(s.hardware);
    const favs = Pins.resolve(s).map(({ key, hw: from, source, x }) => ({ ...x, key, source, name: from + " \u203A " + x.name }));
    const hw = favs.length ? [{ name: "Favorites", type: "Pins", sensors: favs }, ...shown(s)] : shown(s);
    const next = filter + "|" + hw.map((h) => uidOf(h) + ":" + h.sensors.length).join(",");
    const tree = $("dtree");
    if (next !== sig) {
      sig = next;
      const was = tree.contains(document.activeElement) && document.activeElement.classList.contains("pin") ? document.activeElement : null;
      const from = was && { key: was.dataset.key, uid: was.closest("details.hw")?.dataset.uid };
      tree.replaceChildren(build(hw, filter));
      if (from) {   // a rebuild would leave the focus on <body>: put it back on the same star
        const pins = [...tree.querySelectorAll(".pin")].filter((p) => p.dataset.key === from.key);
        (pins.find((p) => p.closest("details.hw")?.dataset.uid === from.uid) ?? pins[0])?.focus();
      }
    }
    tree.querySelectorAll("details.hw[open]").forEach((d) => {
      const h = hw.find((z) => uidOf(z) === d.dataset.uid);
      if (!h) return;
      d.querySelectorAll(".srow:not(.head)").forEach((r) => {
        const x = h.sensors[+r.dataset.i];
        if (!x) return;
        const c = Rules.sensor(x.source ?? h, x, CFG);
        r.children[1].textContent = fmtSensor(x.type, x.value);
        r.children[1].className = "val" + (c && c !== "ok" ? " " + c : "");
        r.children[2].textContent = resetting ? "--" : fmtSensor(x.type, x.min);
        r.children[3].textContent = resetting ? "--" : fmtSensor(x.type, x.max);
        r._sort = { name: x.name, value: x.value ?? null, min: resetting ? null : (x.min ?? null), max: resetting ? null : (x.max ?? null) };
      });
    });
    sortGroups(tree);
  }

  $("dsort").value = sort;
  $("dhide").checked = hideNet;
  $("dsort").onchange = () => {
    sort = $("dsort").value;
    sortState.key = sort === "default" ? null : sort;
    sortState.dir = sort === "name" ? "asc" : "desc";
    store.set("dsort", sort); store.set("dsortdir", sortState.dir);
    if (sort === "default") sig = "";
    else syncHeads();
    if (last) refresh(last);
  };
  $("dhide").onchange = () => { hideNet = $("dhide").checked; store.set("dhide", hideNet ? "on" : "off"); sig = ""; if (last) refresh(last); };
  /* The service restarts the minimum and maximum at its next reading. Until that reading must have arrived, the two
     columns show "--", then the new values fade in, so the button visibly does something. */
  const RESET_BLANK_MS = 1300;   // one reading every 1000 ms, plus the time to take it
  $("dreset").onclick = () => {
    const button = $("dreset"), tree = $("dtree");
    const label = (text, ms) => { button.textContent = text; setTimeout(() => { button.textContent = "RESET MIN/MAX"; button.disabled = false; }, ms); };
    button.disabled = true;
    if (!Link.command("reset-minmax")) {
      label("NOT CONNECTED", 1500);
      notifyError("Could not reset min/max", "Not connected to the sensor service", { dedupeMs: 0, level: "warn" });
      return;
    }
    button.textContent = "RESETTING...";
    resetting = true;
    tree.classList.remove("restored"); tree.classList.add("resetting");
    if (last) refresh(last);
    setTimeout(() => {
      resetting = false;
      tree.classList.replace("resetting", "restored");
      if (last) refresh(last);
      label("RESET DONE", 1200);
      setTimeout(() => tree.classList.remove("restored"), 900);   // so a section opened later does not play it
    }, RESET_BLANK_MS);
  };
  $("dfilter").oninput = () => { if (last) refresh(last); };
  $("dexp").onclick = () => { document.querySelectorAll("#dtree details").forEach((d) => (d.open = true)); };
  $("dcol").onclick = () => { document.querySelectorAll("#dtree details").forEach((d) => (d.open = false)); };

  Hardware.add("sensors", {
    show() { sig = ""; },
    draw(s) { last = s; if (s.hardware) refresh(s); },
  });

  return { fmt: fmtSensor };
})();
