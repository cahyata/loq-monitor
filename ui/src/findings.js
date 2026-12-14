// LOQ Monitor | Findings from the diagnosis data
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* The FINDINGS panel of the DIAGNOSIS tab. `Findings` is the pure part: which problems to show, what the readings
   just before a crash say, and what could not be checked. Thresholds and judgements of readings stay in rules.js.
   Tests: ui/test/findings.test.js. `FindingsPanel` draws the result for diag.js, filtered by Symptoms, and saves the
   report that Report builds. It shares $, Ui, CFG, unit, tdeg, modeLabel, invoke, Link, Checks and notifyError with
   the other scripts of the main window. */

const Findings = (() => {
  const R = typeof Rules !== "undefined" ? Rules : require("./rules.js");

  const DAY = 86_400_000, WEEK = 7 * DAY;
  const PEAK_WINDOW = 60_000, RECORD_WINDOW = 120_000, BRAKE = 0x80;
  // App updates arrive every few days, so nearly every problem follows one. Only drivers and Windows itself count.
  const SUSPECT = (c) => c?.kind === "driver" || /driver|^\d{4}-\d{2} (security|preview|cumulative) update/i.test(String(c?.title ?? ""));
  const OFFSETS = [600, 300, 120, 60, 30, 10, 5, 0];   // seconds before the end of a record

  const times = (n) => n + (n === 1 ? " time" : " times");
  const number = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const bigger = (a, b) => { const n = number(b); return n == null ? a : (a == null || n > a ? n : a); };
  const newest = (rows) => rows.reduce((a, b) => ((number(b.time) ?? -Infinity) > (number(a.time) ?? -Infinity) ? b : a), rows[0]);
  const lastOf = (rows) => rows.reduce((m, x) => bigger(m, x?.time) ?? m, 0);
  const firstOf = (rows) => rows.reduce((m, x) => { const n = number(x?.time); return n == null ? m : (m == null || n < m ? n : m); }, null);
  const detailOf = (row) => { const d = row?.detail; return typeof d === "string" && d.trim() ? d.trim() : null; };

  /** The record with the latest end before a crash, unless Windows recorded a restart or shutdown that breaks
      the link between the two. `records` may be null (not read) or false (no such endpoint). */
  function recordFor(crashTime, records, powerEvents) {
    const crash = number(crashTime);
    if (crash == null || !Array.isArray(records)) return null;
    let best = null;
    for (const r of records) {
      const end = number(r?.end);
      if (end == null || end >= crash) continue;
      if (!best || end > best.end) best = r;
    }
    if (!best) return null;
    for (const p of Array.isArray(powerEvents) ? powerEvents : []) {
      const at = number(p?.time);
      if (at == null || at >= crash) continue;
      if ((p.action === "Restart" || p.action === "Shut down") && at >= best.end - RECORD_WINDOW) return null;
      // An earlier crash after the record means the record belongs to that one.
      if ((p.action === "Unexpected shutdown" || p.action === "Blue screen") && at > best.end) return null;
    }
    return best;
  }

  /** Highest temperatures and the power brake flag over the last minute of a record, in Celsius. */
  function peaks(record) {
    const out = { cpu: null, gpu: null, spot: null, brake: false };
    const end = number(record?.end);
    if (end == null || !Array.isArray(record.samples)) return out;
    for (const s of record.samples) {
      const t = number(s?.t);
      if (t == null || t < end - PEAK_WINDOW) continue;
      out.cpu = bigger(out.cpu, s.cpuTemp);
      out.gpu = bigger(out.gpu, s.gpuTemp);
      out.spot = bigger(out.spot, s.gpuHotspot);
      if (!out.brake && R.gpuLimits(s.throttle).some((l) => l.bit === BRAKE)) out.brake = true;
    }
    return out;
  }

  /** One sample at each offset before the end of a record. Offsets with no reading, and repeats of a sample
      already chosen, are left out. */
  function readingsRows(record) {
    const end = number(record?.end);
    if (end == null || !Array.isArray(record.samples)) return [];
    const rows = [], seen = new Set();
    for (const sec of OFFSETS) {
      const target = end - sec * 1000;
      let pick = null;
      for (const s of record.samples) {
        const t = number(s?.t);
        if (t == null || t > target) continue;
        if (pick === null || t > pick.t) pick = s;
      }
      if (pick && !seen.has(pick)) { seen.add(pick); rows.push(pick); }
    }
    return rows;
  }

  /** The next step for a crash, from the readings of the record that belongs to it. */
  function crashNext(record, limits) {
    if (!record) return "No readings were kept from before it. Leave the service running, so the next one is recorded.";
    const p = peaks(record);
    if (R.temp(p.cpu, limits) === "hot" || R.temp(p.gpu, limits) === "hot" || R.hotspot(p.spot, limits) === "hot")
      return "Check the vents and fans, and use the laptop on a hard, flat surface.";
    if (p.brake) return "Check that the charger fits the laptop and is firmly plugged in.";
    return "The last readings show no overheating. Update drivers and Windows, and check the charger.";
  }

  /** Build the ordered items, the notes about what was not checked, and whether every source was read. */
  function build({ events = null, heat = [], snapshot = null, limits = R.LIMITS, records = null, now = 0, format = {}, results = null } = {}) {
    const fmtTemp = typeof format.temp === "function" ? format.temp : (c) => Math.round(c) + "\u00B0C";
    const fmtTime = typeof format.time === "function" ? format.time : (t) => String(t);
    const deg = (v) => { const n = number(v); return n == null ? "--" : fmtTemp(n); };
    const items = [];
    const list = Array.isArray(events?.events) ? events.events : [];
    const days = events?.days ?? 0;
    const power = Array.isArray(events?.powerEvents) ? events.powerEvents : [];
    const failed = Array.isArray(events?.failed) ? events.failed : [];
    const levelOf = (rows) => (rows.some((x) => x?.level === "hot") ? "hot" : "warn");
    const changes = Array.isArray(events?.changes) ? events.changes : [];
    // The log may not reach back over the whole period, so its oldest restart or shutdown bounds what is known.
    const logStart = firstOf(power);
    const start = Math.max(now - days * DAY, logStart ?? -Infinity);
    const firstByItem = new Map();
    const remember = (item, rows) => { firstByItem.set(item, firstOf(rows)); return item; };

    // Crashes: one item per title, with the record of the newest one of them.
    const crashes = new Map();
    for (const e of list) {
      if (e?.kind !== "crash") continue;
      const title = String(e.title ?? "");
      const group = crashes.get(title) ?? [];
      group.push(e);
      crashes.set(title, group);
    }
    for (const [title, group] of crashes) {
      const last = lastOf(group);
      const record = recordFor(last, records, power);
      let evidence = `${times(group.length)} in ${days} days, last ${fmtTime(last)}.`;
      if (record) {
        const p = peaks(record);
        evidence += ` Last reading ${fmtTime(record.end)}. Highest in the last minute: CPU ${deg(p.cpu)}, GPU ${deg(p.gpu)}, hotspot ${deg(p.spot)}.`;
      }
      items.push(remember({
        key: "crash:" + title, level: levelOf(group), title, evidence,
        next: Array.isArray(records) ? crashNext(record, limits) : "No readings are available from before it.", last, check: null, record,
      }, group));
    }

    // Windows problem groups: each keeps the shape count, last time and newest title.
    const group = (kind, key, title, next, check) => {
      const rows = list.filter((e) => e?.kind === kind);
      if (!rows.length) return;
      const last = lastOf(rows);
      items.push(remember({
        key, level: levelOf(rows), title,
        evidence: `${times(rows.length)} in ${days} days, last ${fmtTime(last)}. Newest: ${newest(rows).title ?? ""}.`,
        next, last, check, record: null,
      }, rows));
    };
    group("hardware", "hardware", "Hardware errors", "Run Memory test. If the errors repeat, back up your files.", "memory");
    group("graphics", "graphics", "Graphics driver errors", "Update the NVIDIA driver.", "drivers");
    group("drive", "driveErrors", "Drive errors", "Back up your files now, then check the drive.", "drives");

    // Programs that kept crashing or hanging, worst three first.
    const programs = (Array.isArray(events?.programs) ? events.programs : [])
      .filter((p) => (number(p?.crashes) ?? 0) + (number(p?.hangs) ?? 0) >= R.PROGRAM_REPEAT)
      .sort((a, b) => ((b.crashes ?? 0) + (b.hangs ?? 0)) - ((a.crashes ?? 0) + (a.hangs ?? 0)) || String(a.name).localeCompare(String(b.name)))
      .slice(0, 3);
    for (const p of programs) {
      const crashed = number(p.crashes) ?? 0, hung = number(p.hangs) ?? 0;
      const parts = [crashed ? `crashed ${times(crashed)}` : "", hung ? `stopped responding ${times(hung)}` : ""].filter(Boolean);
      const what = parts.join(", ") + (parts.length > 1 ? "," : "");
      const windows = /^svchost\.exe/i.test(String(p.name));   // a Windows service, which nobody can reinstall
      items.push({
        key: "program:" + p.name, level: "warn", title: `${p.name} keeps crashing`,
        evidence: `${what.charAt(0).toUpperCase() + what.slice(1)} in ${days} days.`,
        next: windows ? "It is part of Windows. Install Windows updates, then check the Windows files." : "Update or reinstall it.",
        last: number(p.last), check: windows ? "sfc" : null, record: null,
      });
    }

    // Sustained heat in the last week.
    const hot = (Array.isArray(heat) ? heat : []).filter((h) => number(h?.e) != null && h.e >= now - WEEK);
    if (hot.length) {
      const peak = hot.reduce((m, h) => bigger(m, h?.p), null);
      const last = hot.reduce((m, h) => bigger(m, h?.e) ?? m, 0);
      items.push({
        key: "heat", level: "warn", title: "Temperatures passed their limit",
        evidence: `${times(hot.length)} in the last 7 days. Highest ${deg(peak)}.`,
        next: "Check the vents and fans.", last, check: null, record: null,
      });
    }

    // Low memory: the newest event says which programs were using most of it.
    const memory = list.filter((e) => e?.kind === "memory");
    if (memory.length) {
      const last = lastOf(memory), detail = detailOf(newest(memory));
      items.push(remember({
        key: "memory", level: levelOf(memory), title: "Windows ran low on memory",
        evidence: `${times(memory.length)} in ${days} days, last ${fmtTime(last)}.${detail ? " " + detail + "." : ""}`,
        next: "Close heavy programs before they pile up, or let Windows manage a larger page file.",
        last, check: "startup", record: null,
      }, memory));
    }

    // The firmware held the processor back.
    const cpu = list.filter((e) => e?.kind === "cpulimit");
    if (cpu.length) {
      const last = lastOf(cpu);
      items.push(remember({
        key: "cpulimit", level: levelOf(cpu), title: "Firmware limited the processor speed",
        evidence: `${times(cpu.length)} in ${days} days, last ${fmtTime(last)}.`,
        next: "Check the charger and the vents.", last, check: null, record: null,
      }, cpu));
    }

    // A Windows service that kept stopping: one item per service, worst three first.
    const services = new Map();
    for (const e of list) {
      if (e?.kind !== "service") continue;
      const name = detailOf(e);
      if (!name) continue;
      const rows = services.get(name) ?? [];
      rows.push(e);
      services.set(name, rows);
    }
    const worst = [...services].filter(([, rows]) => rows.length >= R.PROGRAM_REPEAT)
      .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0])).slice(0, 3);
    for (const [name, rows] of worst) {
      const last = lastOf(rows);
      items.push(remember({
        key: "service:" + name, level: levelOf(rows), title: `${name} keeps stopping`,
        evidence: `${times(rows.length)} in ${days} days, last ${fmtTime(last)}.`,
        next: "Update the program it belongs to. If it is part of Windows, check the Windows files.",
        last, check: "sfc", record: null,
      }, rows));
    }

    // Failed updates, naming the newest one (its title is the detail of the event).
    const updates = list.filter((e) => e?.kind === "update");
    if (updates.length) {
      const last = lastOf(updates), latest = newest(updates);
      items.push({
        key: "update", level: levelOf(updates), title: "Windows updates failed to install",
        evidence: `${times(updates.length)} in ${days} days, last ${fmtTime(last)}. Newest: ${detailOf(latest) ?? latest.title ?? ""}.`,
        next: "Retry in Windows Update. If it keeps failing, check the Windows image.",
        last, check: "dism", record: null,
      });
    }

    // The last result of each check that found a problem, in the last 30 days.
    for (const [id, r] of Object.entries(results && typeof results === "object" ? results : {})) {
      const at = number(r?.at);
      if ((r?.level !== "warn" && r?.level !== "hot") || at == null || at < now - 30 * DAY) continue;
      const text = typeof r.text === "string" ? r.text.trim() : "";
      items.push({
        key: "check:" + id, level: r.level, title: `${r.name ?? id} found a problem`,
        evidence: `${text ? text + " " : ""}Checked ${fmtTime(at)}.`,
        next: "Run the check again after fixing it.", last: at, check: id, record: null,
      });
    }

    // A problem first seen just after a change says what came before it. Timing only, never a cause.
    for (const item of items) {
      const first = firstByItem.get(item);
      if (first == null || !changes.length) continue;
      let change = null;
      for (const c of changes) {
        const t = number(c?.time);
        if (t == null || t >= first || !SUSPECT(c)) continue;
        if (!change || t > number(change.time)) change = c;
      }
      if (!change) continue;
      const at = number(change.time);
      if (first - at > 3 * DAY || at - start < 7 * DAY) continue;
      const detail = detailOf(change);
      item.evidence += ` First seen ${fmtTime(first)}, after: ${detail ? `${change.title} (${detail})` : change.title}. This shows timing, not cause.`;
    }

    // Everything the current snapshot says needs attention.
    if (snapshot) {
      for (const d of R.drives(snapshot)) {
        for (const x of R.driveIssues(d)) {
          const wear = x.kind === "spare" || x.kind === "life";
          const evidence = x.kind === "spare" ? "spare blocks low"
            : x.kind === "life" ? `${Math.round(x.value)}% life left`
            : x.kind === "temp" ? deg(x.value) : `${Math.round(x.value)}% full`;
          const next = wear ? "Back up your files and plan to replace the drive."
            : x.kind === "temp" ? "Improve the airflow and let it cool." : "Free some space on it.";
          items.push({
            key: `drive:${d.name}:${x.kind}`, level: x.level, title: `Drive ${d.name}`,
            evidence, next, last: null, check: wear ? "drives" : null, record: null,
          });
        }
      }
      for (const b of R.batteryCare(snapshot.battery)) {
        if (b.kind !== "degraded") continue;
        items.push({
          key: "battery", level: "warn", title: "Battery is worn",
          evidence: `It has lost ${Math.round(b.value)}% of its new capacity.`,
          next: "Run Battery report.", last: null, check: "battery", record: null,
        });
      }
    }

    const rank = { hot: 0, warn: 1 };
    items.sort((a, b) => (rank[a.level] ?? 2) - (rank[b.level] ?? 2)
      || (b.last == null ? Infinity : b.last) - (a.last == null ? Infinity : a.last)
      || String(a.key).localeCompare(String(b.key)));

    const notes = [];
    if (!events) notes.push("Windows problems were not checked: the Event Log has not been read.");
    if (failed.length) notes.push(`Windows did not let the service read: ${failed.join(", ")}. Those were not checked.`);
    if (records === false) notes.push("This sensor service keeps no crash readings. Update LOQ Monitor, or restart the service.");

    return { items, notes, complete: events != null && failed.length === 0 };
  }

  return { recordFor, peaks, readingsRows, build };
})();

if (typeof module !== "undefined") module.exports = Findings;   // for the tests, which run in Node

const FindingsPanel = typeof document === "undefined" ? null : (() => {
  const { el } = Ui;
  const open = new Set();     // keys of the findings whose readings are showing
  let drawn = "", symptom = "all", latest = null, savedPath = null;

  // checks.js loads after diag.js, which may paint while the page is still loading.
  const checkList = () => (typeof Checks === "undefined" ? [] : Checks.LIST);
  const checkResults = () => (typeof Checks === "undefined" || !Checks.results ? {} : Checks.results());

  const when = (ms) => new Date(ms).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  const orDash = (v, text) => (v == null ? "--" : text(v));
  const pct = (v) => orDash(v, (n) => Math.round(n) + "%");
  const watt = (v) => orDash(v, (n) => Math.round(n) + " W");
  const COLUMNS = [
    ["TIME", (s) => new Date(s.t).toLocaleTimeString("en-GB")],
    ["CPU", (s) => orDash(s.cpuTemp, tdeg)], ["GPU", (s) => orDash(s.gpuTemp, tdeg)], ["HOTSPOT", (s) => orDash(s.gpuHotspot, tdeg)],
    ["CPU LOAD", (s) => pct(s.cpuLoad)], ["GPU LOAD", (s) => pct(s.gpuLoad)], ["RAM", (s) => pct(s.ramLoad)],
    ["CPU POWER", (s) => watt(s.cpuPower)], ["GPU POWER", (s) => watt(s.gpuPower)], ["MODE", (s) => modeLabel(s.mode)],
  ];

  function row(cls, role, cells) {
    const r = el("div", "sysrow" + cls); r.setAttribute("role", "row"); r.style.setProperty("--cols", String(cells.length));
    for (const text of cells) { const x = el("span", null, text); x.setAttribute("role", role); r.append(x); }
    return r;
  }
  function readings(record) {
    const table = el("div", "systable"); table.setAttribute("role", "table"); table.setAttribute("aria-label", "Readings before it");
    table.append(row(" head", "columnheader", COLUMNS.map(([name]) => name)),
      ...Findings.readingsRows(record).map((s) => row("", "cell", COLUMNS.map(([, read]) => read(s)))));
    return table;
  }

  const button = (text) => { const b = el("button", "act", text); b.type = "button"; return b; };
  function checkButton(id) {
    const name = checkList().find((c) => c.id === id)?.name ?? id;
    const b = button("RUN " + name.toUpperCase());
    b.onclick = () => {
      const target = $("check-" + id);
      if (!target) return;
      target.scrollIntoView({ block: "center" });
      const run = target.querySelector("button.act");
      if (!run.disabled) { run.focus(); run.click(); }
    };
    return b;
  }

  function entry(item) {
    const li = el("li", item.level);
    const dot = el("span", "dot"); dot.setAttribute("role", "img"); dot.setAttribute("aria-label", item.level === "hot" ? "Critical" : "Warning");
    const text = el("div");
    text.append(el("b", null, item.title), el("small", null, item.evidence), el("p", null, item.next));
    const acts = el("div", "findacts");
    li.append(dot, text, acts);
    if (item.record) {
      let table = null;
      const toggle = button("SHOW READINGS");
      const show = (on) => {
        table?.remove();
        table = on ? readings(item.record) : null;
        if (table) li.append(table);
        toggle.textContent = on ? "HIDE READINGS" : "SHOW READINGS";
        toggle.setAttribute("aria-expanded", String(on));
        if (on) open.add(item.key); else open.delete(item.key);
      };
      toggle.onclick = () => show(!table);
      show(open.has(item.key));
      acts.append(toggle);
    }
    if (item.check) acts.append(checkButton(item.check));
    return li;
  }

  const format = { temp: tdeg, time: when };
  const build = ({ events, heat, snapshot, records }) =>
    Findings.build({ events, heat, snapshot, limits: CFG, records, results: checkResults(), now: Date.now(), format });

  const symptomButtons = Symptoms.LIST.map((s) => {
    const b = button(s.label.toUpperCase());
    Ui.pressed(b, s.id === symptom);
    b.onclick = () => {
      symptom = s.id;
      symptomButtons.forEach((other) => Ui.pressed(other, other === b));
      if (latest) paint(latest);
    };
    return b;
  });
  $("findSymptoms").replaceChildren(...symptomButtons);

  /* ---- the report ---- */
  /** The facts about the laptop for the report. The computer name, addresses and part numbers are left out. */
  async function laptop() {
    try {
      const s = await Link.system();
      const gb = s.device?.ramBytes ? Math.round(s.device.ramBytes / 2 ** 30) + " GB" : null;
      return [
        ["Model", [s.device?.productName, s.device?.model].filter(Boolean).join(", ")],
        ["Windows", [s.os?.name, s.os?.release, s.os?.build && "build " + [s.os.build, s.os.revision].filter(Boolean).join(".")].filter(Boolean).join(" ")],
        ["BIOS", s.firmware?.bios?.version],
        ["Processor", s.cpu?.name],
        ["Graphics", (s.gpus ?? []).map((g) => [g.name, g.driver && "driver " + g.driver].filter(Boolean).join(", ")).join("; ")],
        ["Memory", gb],
      ];
    } catch (e) {
      return [["Laptop details", "not available: " + Ui.errorText(e)]];
    }
  }
  async function report() {
    const state = latest, model = build(state), since = Date.now() - 30 * 86_400_000;
    const timeline = Timeline.build({ events: state.events, heat: state.heat, now: Date.now(), format })
      .filter((r) => r.time >= since).map((r) => ({ ...r, when: when(r.time) }));
    const results = Object.values(checkResults()).map((r) => ({ name: r.name, level: r.level, text: r.text, when: when(r.at) }));
    return Report.text({ date: new Date().toLocaleString("en-GB"), laptop: await laptop(), items: model.items, notes: model.notes, results, timeline });
  }
  $("findReport").onclick = async () => {
    if (!latest) return;
    const msg = $("findReportMsg");
    $("findReveal").hidden = true; savedPath = null;
    try {
      const content = await report();
      const name = "loq-monitor-report-" + Recording.stamp(Date.now()).replace(/[-:]/g, "").replace(" ", "-") + ".txt";
      if (invoke) {
        savedPath = await invoke("save_csv", { name, content });
        msg.textContent = "Saved to " + savedPath + ". Read it before you share it: it lists program and service names.";
        $("findReveal").hidden = false;
      } else {
        const a = el("a"); a.href = URL.createObjectURL(new Blob([content], { type: "text/plain" })); a.download = name; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
        msg.textContent = "Downloaded " + name;
      }
    } catch (e) {
      msg.textContent = "Could not save the report: " + Ui.errorText(e);
      notifyError("Could not save the diagnosis report", e, { dedupeMs: 0 });
    }
  };
  $("findReveal").onclick = () => {
    if (savedPath) invoke("reveal_file", { path: savedPath }).catch((e) => {
      $("findReportMsg").textContent = "Could not open the folder: " + Ui.errorText(e);
      notifyError("Could not open the report folder", e, { dedupeMs: 0 });
    });
  };

  /** Draws the panel, and leaves it alone when nothing in it changed, so a selection or the focus stays put. */
  function paint(state) {
    latest = state;
    const { events, records, loading } = state;
    const model = build(state);
    const { items, checks } = Symptoms.filter(model.items, symptom);
    const reading = loading && !events;
    const notes = reading ? [] : [...model.notes];
    if (records === null && !loading && events) notes.push("The crash readings could not be read.");
    const summary = reading ? "Reading the Windows Event Log..."
      : items.length || !model.complete ? ""
      : symptom === "all" ? `No problems found in the last ${events.days} days.` : `Nothing recorded in the last ${events.days} days points to this.`;
    const next = JSON.stringify([items.map((i) => ({ ...i, record: i.record?.end ?? null })), notes, summary, unit, symptom, checkList().length]);
    if (next === drawn) return;
    drawn = next;
    $("findState").textContent = items.length ? items.length + (items.length === 1 ? " finding" : " findings") : "";
    $("findChecks").hidden = !checks.length;
    $("findChecks").replaceChildren(...(checks.length ? [el("span", null, "Checks that fit:"), ...checks.map(checkButton)] : []));
    $("findSum").textContent = summary;
    $("findSum").hidden = !summary;
    $("findList").replaceChildren(...items.map(entry));
    $("findNotes").replaceChildren(...notes.map((text) => el("p", "note warn", text)));
  }

  return { paint };
})();
