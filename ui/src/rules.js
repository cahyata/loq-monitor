// LOQ Monitor | Reading rules
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* The one place that judges readings: which level a temperature, a fill, the battery or a drive is at, what a
   snapshot has that needs attention, and how raw codes are named. Pure: no page, no storage, no clock. The
   caller passes the user's temperature limits and the formatters for the summary; the pages decide the colors.

   A level is "ok" (Normal), "warn" (Warning) or "hot" (Critical), the class names the style sheets use, and
   "" when there is no reading. Tests: ui/test/rules.test.js. */

var Rules = (() => {   // var, so a page that loads this file shares it with the scripts after it
  const NORMAL = "ok", WARNING = "warn", CRITICAL = "hot", NONE = "";

  /** Temperature limits in °C until the user changes them: CPU and GPU warm and hot, GPU hotspot. */
  const LIMITS = Object.freeze({ warn: 75, hot: 90, spot: 95 });
  const PROGRAM_REPEAT = 3;   // crashes and hangs of one program before it becomes a finding
  const DRIVE_WARN_C = 70, DRIVE_HOT_C = 80;
  const FILL_WARN = 80, FILL_CRITICAL = 90, DRIVE_FILL_ATTENTION = 90;
  const BATTERY_WARN = 30, BATTERY_CRITICAL = 15;
  const LIFE_WARN = 20, LIFE_CRITICAL = 10;

  /** The sensors whose sustained heat the app watches, in order, and the name each goes by. */
  const HEAT_SENSORS = Object.freeze([{ key: "cpu", label: "CPU" }, { key: "gpu", label: "GPU" }, { key: "spot", label: "GPU hotspot" }]);

  const atLeast = (v, warn, critical) => (v == null ? NONE : v >= critical ? CRITICAL : v >= warn ? WARNING : NORMAL);

  /** A CPU or GPU temperature. */
  const temp = (c, limits) => atLeast(c, limits.warn, limits.hot);
  /** The GPU hotspot runs above the core, so it is a warning from the core's hot limit and critical from its own. */
  const hotspot = (c, limits) => atLeast(c, limits.hot, limits.spot);
  /** RAM, video memory or processor load, in percent. A missing value counts as normal. */
  const capacity = (pct) => atLeast(pct ?? 0, FILL_WARN, FILL_CRITICAL);
  const battery = (pct) => (pct == null ? NONE : pct < BATTERY_CRITICAL ? CRITICAL : pct < BATTERY_WARN ? WARNING : NORMAL);

  /** A drive temperature. A drive that reports a lower warning temperature of its own is critical from there. */
  const driveTemp = (c, ownLimit) => atLeast(c, DRIVE_WARN_C, ownLimit > 0 ? Math.min(ownLimit, DRIVE_HOT_C) : DRIVE_HOT_C);
  /** A full drive needs tidying but is no emergency, so it never goes past a warning. */
  const driveFill = (pct) => ((pct ?? 0) >= FILL_WARN ? WARNING : NORMAL);
  /** The life a drive reports as left, in percent. */
  const driveLife = (pct) => (pct == null ? NONE : pct <= LIFE_CRITICAL ? CRITICAL : pct <= LIFE_WARN ? WARNING : NORMAL);

  /** The drives of a snapshot: the storage record of each, joined with the health values among its sensors. */
  function drives(s) {
    const unused = (s.hardware ?? []).filter((h) => h.type === "Storage");
    const seen = new Map();
    return (s.storage ?? []).map((d, i) => {
      const n = seen.get(d.name) ?? 0; seen.set(d.name, n + 1);
      const at = unused.findIndex((h) => h.name === d.name);   // two drives of one model keep their order
      const sensors = at < 0 ? [] : unused.splice(at, 1)[0].sensors;
      const v = (type, name) => sensors.find((x) => x.type === type && x.name === name)?.value ?? null;
      return {
        /* key tells drives apart without their position in the list, so a changed order keeps each drive's counters: the
           name for the first drive of a model, the name and its number for the next. legacyKey is the older position form. */
        key: n === 0 ? d.name : d.name + "\u001f" + (n + 1), legacyKey: i + " " + d.name, name: d.name,
        temp: d.tempC ?? v("Temperature", "Composite Temperature") ?? v("Temperature", "Temperature #1"),
        tempWarn: v("Temperature", "Warning Temperature"),
        fill: d.usedPct ?? null, readMBs: d.readMBs ?? null, writeMBs: d.writeMBs ?? null,
        life: d.lifePct ?? v("Level", "Life"), spare: v("Level", "Available Spare"), spareMin: v("Level", "Available Spare Threshold"),
        written: v("Data", "Data Written"), read: v("Data", "Data Read"),
        hours: v("Factor", "Power On Hours"), cycles: v("Factor", "Power On Count"),
      };
    });
  }

  /** What needs attention on one drive, in a fixed order: spare blocks, life, temperature, fill.
      Each is { kind, level, value }. */
  function driveIssues(d) {
    const out = [];
    const add = (kind, level, value) => { if (level === WARNING || level === CRITICAL) out.push({ kind, level, value }); };
    if (d.spare != null && d.spareMin != null && d.spare <= d.spareMin) add("spare", CRITICAL, d.spare);
    add("life", driveLife(d.life), d.life);
    add("temp", driveTemp(d.temp, d.tempWarn), d.temp);
    if ((d.fill ?? 0) >= DRIVE_FILL_ATTENTION) add("fill", WARNING, d.fill);
    return out;
  }

  /** The health of a drive in one answer: its worst issue, leaving out how full it is.
      `reason` is "spare", "life", "temp", "unknown" (no wear data) or "healthy". */
  function driveCondition(d) {
    const health = driveIssues(d).filter((x) => x.kind !== "fill");
    const worst = health.find((x) => x.level === CRITICAL) ?? health[0];
    if (worst) return { level: worst.level, reason: worst.kind, value: worst.value };
    return d.life == null ? { level: NONE, reason: "unknown" } : { level: NORMAL, reason: "healthy" };
  }

  /** The level of one sensor in the full sensor list. `hardware` is the entry the sensor belongs to. */
  function sensor(hardware, x, limits) {
    if (x.type !== "Temperature" || /(Warning|Critical) Temperature$/.test(x.name)) return NONE;   // those two are limits, not measurements
    if (hardware?.type !== "Storage") return temp(x.value, limits);
    return driveTemp(x.value, hardware.sensors.find((y) => y.type === "Temperature" && y.name === "Warning Temperature")?.value);
  }

  /* Why the NVIDIA GPU is held back. Each entry is a bit of the throttle mask from the service, worst first. */
  const GPU_LIMITS = [
    { bit: 0x40, label: "HEAT LIMIT", level: CRITICAL, name: "Hardware heat limit", text: "The GPU hardware is cutting its speed because it is too hot. Check the vents, the fans and the power mode." },
    { bit: 0x20, label: "HEAT LIMIT", level: CRITICAL, name: "Heat limit", text: "The GPU is slowing down to cool off. Check the vents and fans, or use a higher power mode." },
    { bit: 0x80, label: "POWER BRAKE", level: WARNING, name: "Power brake", text: "The charger or battery cannot give the GPU enough power, so it slows down. Check that the charger fits the laptop." },
    { bit: 0x8, label: "SLOWDOWN", level: WARNING, name: "Hardware slowdown", text: "The GPU hardware is slowing itself down because of heat or power. If it lasts, check the cooling and the charger." },
    { bit: 0x4, label: "POWER LIMIT", level: "info", name: "Power limit", text: "The GPU is held back by its power limit. This is normal under heavy load on a laptop." },
  ];
  const gpuLimits = (mask) => GPU_LIMITS.filter((l) => (mask ?? 0) & l.bit);

  const vramPct = (gpu) => (gpu?.vramTotalMB ? (gpu.vramUsedMB / gpu.vramTotalMB) * 100 : 0);

  /** Everything in a snapshot that needs attention, in the order CPU, GPU, hotspot, RAM, video memory, drives,
      GPU limit, battery. Each is { part, level, value }; a drive adds `name` and `kind`, a GPU limit adds `limit`. */
  function findings(s, limits) {
    const out = [];
    const add = (part, level, value, more) => { if (level === WARNING || level === CRITICAL) out.push({ part, level, value, ...more }); };
    add("cpu", temp(s.cpu.tempC, limits), s.cpu.tempC);
    add("gpu", temp(s.gpu.tempC, limits), s.gpu.tempC);
    if (hotspot(s.gpu.hotspotC, limits) === CRITICAL) add("hotspot", CRITICAL, s.gpu.hotspotC);   // below its own limit the GPU temperature speaks for it
    add("ram", capacity(s.ram.loadPct), s.ram.loadPct);
    if (s.gpu.vramTotalMB) add("vram", capacity(vramPct(s.gpu)), vramPct(s.gpu));
    for (const x of partProblems(s)) if (x.part === "drive") add("drive", x.level, x.value, { name: x.drive.name, kind: x.kind });
    const slowed = gpuLimits(s.gpu.throttleMask).find((l) => l.level !== "info");
    if (slowed) add("gpuLimit", slowed.level, null, { limit: slowed });
    if (s.battery) add("battery", battery(s.battery.levelPct), s.battery.levelPct);
    return out;
  }

  /** The lasting problems of the laptop's parts, which Diagnosis and Care both list: every drive issue, then the
      battery advice. A drive entry is { part: "drive", drive, kind, level, value }, a battery entry
      { part: "battery", kind, level, value }. */
  function partProblems(s) {
    const out = [];
    for (const drive of drives(s)) for (const x of driveIssues(drive)) out.push({ part: "drive", drive, ...x });
    for (const x of batteryCare(s.battery)) out.push({ part: "battery", ...x });
    return out;
  }

  /** The lines of the System log, from the same findings as the summary. The log keeps to what is urgent: memory only
      when nearly full, and one line for the GPU temperatures. `format` holds `temp(c)` with its unit and `pct(v)`
      without a percent sign. Each line is [word, text], the word "CRIT", "WARN" or "OK". */
  function logLines(s, limits, format) {
    const DRIVE = {
      temp: (f) => `is at ${format.temp(f.value)}`,
      fill: (f) => `is ${format.pct(f.value)}% full`,
      life: (f) => `has ${format.pct(f.value)}% life left`,
      spare: () => "is low on spare blocks",
    };
    const found = findings(s, limits);
    const hotspotSpeaks = found.some((f) => f.part === "hotspot");
    const say = {
      cpu: (f) => `CPU temperature ${format.temp(f.value)}${f.level === CRITICAL ? ", near thermal limit" : ""}`,
      gpu: (f) => (hotspotSpeaks ? null : `GPU temperature ${format.temp(f.value)}`),
      hotspot: (f) => `GPU hotspot ${format.temp(f.value)}`,
      ram: (f) => (f.level === CRITICAL ? `RAM ${format.pct(f.value)}% used` : null),
      vram: (f) => (f.level === CRITICAL ? `Video memory ${format.pct(f.value)}% used` : null),
      drive: (f) => `${f.name} ${DRIVE[f.kind](f)}`,
      gpuLimit: (f) => `GPU slowed (${f.limit.label.toLowerCase()})`,
      battery: (f) => `Battery at ${format.pct(f.value)}%`,
    };
    const out = [];
    for (const f of found) {
      const text = say[f.part](f);
      if (text) out.push([f.level === CRITICAL ? "CRIT" : "WARN", text]);
    }
    return out.length ? out : [["OK", "All sensors are within the normal range"]];
  }

  /** The share of its design capacity a battery still holds, in percent, or null when the laptop does not say. */
  const batteryHealth = (b) => (b?.degradationPct == null ? null : 100 - b.degradationPct);

  /** One line that says whether anything needs attention, so the answer does not hide in the log.
      `format` holds the display words: `temp(c)` without a degree sign, `pct(v)` without a percent sign.
      Returns { level, text }; the level is "hot", "warn" or "ok". */
  function summary(s, limits, format) {
    const NAME = { cpu: "CPU", gpu: "GPU", hotspot: "GPU hotspot", ram: "RAM", vram: "VRAM", battery: "Battery" };
    const DRIVE = {
      temp: (f) => `${format.temp(f.value)}\u00B0`,
      fill: (f) => `${format.pct(f.value)}% full`,
      life: (f) => `${format.pct(f.value)}% life left`,
      spare: () => "spare blocks low",
    };
    const say = (f) => {
      if (f.part === "drive") return "SSD " + DRIVE[f.kind](f);
      if (f.part === "gpuLimit") return "GPU slowed (" + f.limit.label.toLowerCase() + ")";
      const temperature = f.part === "cpu" || f.part === "gpu" || f.part === "hotspot";
      return NAME[f.part] + " " + (temperature ? format.temp(f.value) + "\u00B0" : format.pct(f.value) + "%");
    };
    const found = findings(s, limits);
    const hot = found.filter((f) => f.level === CRITICAL).map(say), watch = found.filter((f) => f.level === WARNING).map(say);
    const parts = [];
    if (hot.length) parts.push("Hot or critical: " + hot.join(", "));
    if (watch.length) parts.push("Watch: " + watch.join(", "));
    const level = hot.length ? CRITICAL : watch.length ? WARNING : NORMAL;
    return { level, text: parts.join("  \u00B7  ") || "Everything is within normal range" };
  }

  /** The temperature of each watched sensor next to the limit it is held to: CPU and GPU to the hot limit, the
      hotspot to its own. Each is { key, label, value, limit }; `value` is null when there is no reading. */
  function heatReadings(s, limits) {
    const value = { cpu: s.cpu?.tempC, gpu: s.gpu?.tempC, spot: s.gpu?.hotspotC };
    return HEAT_SENSORS.map(({ key, label }) => ({ key, label, value: value[key] ?? null, limit: key === "spot" ? limits.spot : limits.hot }));
  }

  const BATTERY_CARE_HIGH = 95, BATTERY_CARE_LOW = 20, BATTERY_CARE_DEGRADED = 20;
  const LIMIT_RATIO_WARN = 0.9, LIMIT_RATIO_HOT = 0.97;
  const PING_LOSS_BAD = 10, PING_GW_HOT_MS = 100, PING_GW_WARN_MS = 30, PING_GW_JITTER_MS = 15, PING_DNS_WARN_MS = 150;
  const WIFI_EXCELLENT = 80, WIFI_GOOD = 60, WIFI_FAIR = 40;

  /** Care advice for a battery reading, in a fixed order: high charge on mains, low charge on battery, degradation.
      Each is { kind, level, value }. High charge on mains is a habit tip ("info"); the others are warnings. */
  function batteryCare(b) {
    const out = [];
    if (!b) return out;
    if (b.acOnline && (b.levelPct ?? 0) >= BATTERY_CARE_HIGH) out.push({ kind: "high", level: "info", value: b.levelPct });
    if ((b.levelPct ?? 100) < BATTERY_CARE_LOW && b.acOnline === false) out.push({ kind: "low", level: WARNING, value: b.levelPct });
    if ((b.degradationPct ?? 0) >= BATTERY_CARE_DEGRADED) out.push({ kind: "degraded", level: WARNING, value: b.degradationPct });
    return out;
  }

  /** Level of a temperature-to-limit ratio on the power-limits card. */
  const limitLevel = (ratio) => (ratio == null ? NONE : ratio >= LIMIT_RATIO_HOT ? CRITICAL : ratio >= LIMIT_RATIO_WARN ? WARNING : NONE);

  /** Network connection condition, worst problem first: gateway trouble outranks DNS trouble.
      Returns { kind, level }. */
  function networkCondition(n) {
    const g = n?.gateway, d = n?.dns;
    if (!g) return { kind: "none", level: NONE };
    if (g.lossPct >= PING_LOSS_BAD || (g.avgMs ?? 0) > PING_GW_HOT_MS) return { kind: "gatewayBad", level: CRITICAL };
    if ((g.avgMs ?? 0) > PING_GW_WARN_MS || (g.jitterMs ?? 0) > PING_GW_JITTER_MS || g.lossPct > 0) return { kind: "gatewayUnsteady", level: WARNING };
    if (d && d.ip !== g.ip && (d.lossPct >= PING_LOSS_BAD || (d.avgMs ?? 0) > PING_DNS_WARN_MS)) return { kind: "dnsSlow", level: WARNING };
    return { kind: "ok", level: NORMAL };
  }

  /** Wi-Fi signal quality band as { kind, level, value }. */
  function wifiSignal(pct) {
    if (pct == null) return { kind: "unknown", level: NONE, value: null };
    if (pct >= WIFI_EXCELLENT) return { kind: "excellent", level: NORMAL, value: pct };
    if (pct >= WIFI_GOOD) return { kind: "good", level: NORMAL, value: pct };
    if (pct >= WIFI_FAIR) return { kind: "fair", level: WARNING, value: pct };
    return { kind: "weak", level: WARNING, value: pct };
  }

  const MODES = { 1: "Quiet", 2: "Balanced", 3: "Performance", 224: "Custom", 255: "Custom" };
  /** The name of a Lenovo power mode, or null for a code it does not know. */
  const powerMode = (code) => MODES[code] ?? null;

  const VIRTUAL = /vmware|virtualbox|hyper-v|vethernet|openvpn|wireguard|tap-|loopback|bluetooth|local area connection|wan miniport/i;
  /** True for a network adapter that is not a physical connection of the laptop. */
  const isVirtualAdapter = (name) => VIRTUAL.test(name ?? "");

  /** Download and upload speed over the physical adapters, in bytes per second. */
  function netRates(s) {
    let down = 0, up = 0;
    for (const h of s.hardware ?? []) {
      if (h.type !== "Network" || isVirtualAdapter(h.name)) continue;
      for (const x of h.sensors) { if (x.name === "Download Speed") down += x.value || 0; else if (x.name === "Upload Speed") up += x.value || 0; }
    }
    return { down, up };
  }

  return { LIMITS, PROGRAM_REPEAT, GPU_LIMITS, HEAT_SENSORS, heatReadings, temp, hotspot, capacity, battery, driveTemp, driveFill, driveLife, drives, driveIssues, driveCondition, sensor, vramPct, gpuLimits, findings, summary, partProblems, logLines, batteryHealth, powerMode, isVirtualAdapter, netRates, batteryCare, limitLevel, networkCondition, wifiSignal };
})();

if (typeof module !== "undefined") module.exports = Rules;   // for the tests, which run in Node
