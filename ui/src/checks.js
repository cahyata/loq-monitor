// LOQ Monitor | Windows checks on the Diagnosis tab
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* One button for each diagnosis tool of Windows. The app runs them (src-tauri/src/checks.rs), not the
   sensor service. Shares $, Ui and invoke with main.js. */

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
    { id: "drivers", name: "Device drivers", what: "Lists connected devices that report a problem.", admin: false },
    { id: "internet", name: "Internet", what: "Whether a name can be looked up and the internet reached.", admin: false },
    { id: "wifi", name: "Wi-Fi report", what: "Connections and drops of the last 3 days.", admin: true },
    { id: "memory", name: "Memory test", what: "Opens Windows Memory Diagnostic. The test runs while the laptop restarts.", admin: true },
  ];
  return { LIST };
})();

if (typeof module !== "undefined") module.exports = Checks;

if (typeof document !== "undefined") (() => {
  const { el } = Ui;
  const buttons = [];
  const time = () => new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

  // One check at a time: several of them read the same files and slow each other down.
  async function run(check, button, status, output) {
    buttons.forEach((b) => { b.disabled = true; });
    button.textContent = "RUNNING...";
    $("checkState").textContent = "Running: " + check.name;
    status.className = "note";
    status.textContent = check.admin ? "Say yes when Windows asks for permission, then wait." : "Please wait.";
    output.hidden = true;
    try {
      const answer = await invoke("run_check", { id: check.id });
      const long = answer.includes("\n");
      status.textContent = "Finished at " + time() + (long ? "." : ": " + answer);
      output.textContent = long ? answer : "";
      output.hidden = !long;
    } catch (e) {
      status.className = "note warn";
      status.textContent = String(e);
    } finally {
      buttons.forEach((b) => { b.disabled = false; });
      button.textContent = "RUN";
      $("checkState").textContent = "";
    }
  }

  $("checkList").replaceChildren(...Checks.LIST.map((check) => {
    const text = el("span");
    text.append(el("b", null, check.name), el("small", null, check.what));
    const button = el("button", "act", "RUN");
    button.type = "button";
    button.disabled = !invoke;
    button.setAttribute("aria-label", "Run " + check.name);
    const status = el("p", "note");
    status.setAttribute("role", "status");
    const output = el("pre");
    output.hidden = true;
    output.tabIndex = 0;
    button.onclick = () => run(check, button, status, output);
    buttons.push(button);
    const row = el("li");
    row.append(text, el("span", "mark", check.admin ? "ADMIN" : ""), button, status, output);
    return row;
  }));
  if (!invoke) $("checkNote").textContent = "The checks run only in the desktop app.";
})();
