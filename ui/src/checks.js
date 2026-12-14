// LOQ Monitor | Windows checks on the Diagnosis tab
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* One button for each diagnosis tool of Windows. The app runs them (src-tauri/src/checks.rs), not the
   sensor service. CheckResults (checkresults.js) reads a clear pass or problem from the answer; only that
   verdict is kept, and `Checks.results()` hands the last ones to the findings and the report. A finished run
   raises a desktop notification, unless those are off in Settings. Uses App: $, store, commands and notifyError. */

/** The checks in the order they show. `id` must match one in checks.rs. Tested in ui/test/checks.test.js. */
const Checks = (() => {
  const LIST = [
    { id: "battery", name: "Battery report", what: "Capacity now and when new, and how the battery was used.", admin: false },
    { id: "energy", name: "Power waste", what: "Watches for 60 seconds and reports what drains the battery.", admin: true },
    { id: "sleep", name: "Sleep and wake", what: "What keeps the laptop awake, and what woke it.", admin: true },
    { id: "drives", name: "Drive health", what: "Whether Windows sees a drive as healthy.", admin: false },
    { id: "chkdsk", name: "File system", what: "Looks for errors on the Windows drive (chkdsk). Can take a few minutes.", admin: true },
    { id: "sfc", name: "Windows files", what: "Looks for damaged system files (sfc). Takes several minutes.", admin: true },
    { id: "dism", name: "Windows image", what: "Looks for damage in the store Windows repairs itself from (DISM). Takes several minutes.", admin: true },
    { id: "updatespace", name: "Update storage", what: "How much space Windows keeps for updates, and whether it suggests a cleanup. Takes a few minutes.", admin: true },
    { id: "updates", name: "Update history", what: "The last 15 updates Windows installed.", admin: false },
    { id: "antivirus", name: "Antivirus", what: "Whether Microsoft Defender is on, up to date and when it last scanned.", admin: false },
    { id: "startup", name: "Startup programs", what: "Programs set to start with Windows, also those you turned off in Task Manager.", admin: false },
    { id: "drivers", name: "Device drivers", what: "Lists connected devices that report a problem.", admin: false },
    { id: "internet", name: "Internet", what: "Whether a name can be looked up and the internet reached.", admin: false },
    { id: "wifi", name: "Wi-Fi report", what: "Connections and drops of the last 3 days.", admin: true },
    { id: "memory", name: "Memory test", what: "Opens Windows Memory Diagnostic. The test runs while the laptop restarts.", admin: true },
  ];
  /** The desktop notification for a finished run, or null for a check that only opens a Windows window. */
  function notice(check, verdict, answer) {
    if (check.id === "memory") return null;
    const how = !verdict ? "finished" : verdict.level === "ok" ? "passed" : "found a problem";
    const body = verdict?.text ?? (answer.includes("\n") ? "The result is on the Diagnosis page." : answer);
    return { title: `LOQ Monitor: ${check.name} ${how}`, body };
  }

  return { LIST, notice };
})();

if (typeof module !== "undefined") module.exports = Checks;

if (typeof document !== "undefined") (() => {
  const { el } = Ui;
  const { $, store, commands, notifyError } = App;
  const buttons = [];
  const time = () => new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const when = (ms) => new Date(ms).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

  /* ---- the last verdict of each check ---- */
  let saved = {};
  try {
    const v = JSON.parse(store.get("checkresults", "{}"));
    if (v && typeof v === "object") saved = Object.fromEntries(Object.entries(v).filter(([, r]) => Number.isFinite(r?.at) && typeof r.text === "string"));
  } catch (e) { notifyError("Could not load the check results", e, { key: "checks-results", level: "warn" }); }
  Checks.results = () => saved;

  function showVerdict(id, line) {
    const r = saved[id];
    line.hidden = !r;
    if (!r) return;
    line.className = "note verdict " + r.level;
    line.replaceChildren(el("span", "tag " + r.level, r.level === "ok" ? "PASSED" : "PROBLEM"), el("span", null, when(r.at) + ": " + r.text));
  }
  /** Keeps the verdict of a finished run. An answer that says nothing clear replaces an older verdict with none. */
  function remember(check, answer) {
    const verdict = CheckResults.judge(check.id, answer);
    if (verdict) saved[check.id] = { ...verdict, at: Date.now(), name: check.name };
    else delete saved[check.id];
    store.set("checkresults", JSON.stringify(saved));
    document.dispatchEvent(new Event("checkdone"));
    return verdict;
  }
  /** Some checks take minutes, so the person is usually in another window when one ends. */
  function tell(message) {
    if (!message || store.get("alerts", "on") !== "on") return;
    commands.notify(message.title, message.body)?.catch((e) => notifyError("Could not show desktop notification", e, { key: "desktop-notify", dedupeMs: 60_000 }));
  }

  /** The box with the output of a check, and a button that copies it. */
  function outputBox(name) {
    const box = el("div", "out"), text = el("pre"), copy = el("button", "act copy", "COPY");
    box.hidden = true;
    text.tabIndex = 0;
    copy.type = "button";
    copy.title = "Copy the output of " + name;
    let reset = null;
    copy.onclick = async () => {
      try { await navigator.clipboard.writeText(text.textContent); copy.textContent = "COPIED"; }
      catch (e) {
        copy.textContent = "COULD NOT COPY";
        notifyError("Could not copy check output to clipboard", e, { dedupeMs: 0 });
      }
      clearTimeout(reset);
      reset = setTimeout(() => { copy.textContent = "COPY"; }, 2000);
    };
    box.append(text, copy);
    return { box, text };
  }

  // One check at a time: several of them read the same files and slow each other down.
  async function run(check, button, status, output, verdict) {
    const row = button.closest("li");
    row.classList.remove("done");
    row.classList.add("busy");
    buttons.forEach((b) => { b.disabled = true; });
    button.textContent = "RUNNING...";
    $("checkState").textContent = "Running: " + check.name;
    status.className = "note";
    status.textContent = check.admin ? "Say yes when Windows asks for permission, then wait." : "Please wait.";
    output.box.hidden = true;
    try {
      const answer = await commands.runCheck(check.id);
      const long = answer.includes("\n");
      status.textContent = "Finished at " + time() + (long ? "." : ": " + answer);
      output.text.textContent = long ? answer : "";
      output.box.hidden = !long;
      const judged = remember(check, answer);
      showVerdict(check.id, verdict);
      tell(Checks.notice(check, judged, answer));
    } catch (e) {
      status.className = "note warn";
      status.textContent = Ui.errorText(e);
      notifyError(check.name + " failed", e, { dedupeMs: 0 });
      tell({ title: `LOQ Monitor: ${check.name} did not finish`, body: Ui.errorText(e) });
    } finally {
      buttons.forEach((b) => { b.disabled = false; });
      button.textContent = "RUN";
      $("checkState").textContent = "";
      row.classList.remove("busy");
      row.classList.add("done");
    }
  }

  $("checkList").replaceChildren(...Checks.LIST.map((check) => {
    const text = el("span");
    text.append(el("b", null, check.name), el("small", null, check.what));
    const button = el("button", "act", "RUN");
    button.type = "button";
    button.disabled = !commands.available;
    button.setAttribute("aria-label", "Run " + check.name);
    const status = el("p", "note");
    status.setAttribute("role", "status");
    const output = outputBox(check.name);
    const verdict = el("p", "note verdict");
    showVerdict(check.id, verdict);
    button.onclick = () => run(check, button, status, output, verdict);
    buttons.push(button);
    const row = el("li");
    row.id = "check-" + check.id;
    row.append(text, el("span", "mark", check.admin ? "ADMIN" : ""), button, status, verdict, output.box);
    return row;
  }));
  if (!commands.available) $("checkNote").textContent = "The checks run only in the desktop app.";
})();
