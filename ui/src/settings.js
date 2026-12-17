// LOQ Monitor | Settings dialog (theme, unit, Limits, alerts and shortcuts)
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";

/* The Settings dialog. It reads the preferences, theme and single-key state that main.js owns.
   Uses App: $, store, CFG, tdeg, App.unit, prefs, themePref, notifyError, showTheme, setUnit, applyPrefs,
   redraw, confirmTwice. Its interface is the global Settings object with open()
   and paintThermal(); other pages open it through App.openSettings. */
const Settings = (() => {
  const { $, store, CFG, tdeg, prefs, themePref, notifyError, showTheme, setUnit, applyPrefs, redraw, confirmTwice } = App;
  /* ---------- settings dialog ---------- */
  // Every control saves and applies as soon as it changes. A number that is not valid yet (for example half typed)
  // is not saved, so the last good value stays in use, and the reason is shown once the field is left.
  const dlg = $("settings");
  const cfgIds = { warn: "cfgWarn", hot: "cfgHot", spot: "cfgSpot", hold: "cfgHold" };
  // A message belongs to the tab that shows the control it is about, so switching tabs hides and shows it again.
  const cfgMsgs = { general: "", alerts: "", tariff: "" };   // the price is on General, under its own key
  const cfgTabs = ["general", "alerts", "keys", "about"];
  const cfgFieldIds = [...Object.values(cfgIds), "cfgTariff"];
  let cfgTabNow = "general";
  const paintCfgErr = () => { $("cfgErr").textContent = (cfgTabNow === "general" && cfgMsgs.tariff) || (cfgMsgs[cfgTabNow] ?? ""); };
  function setCfgMsg(tab, msg) { cfgMsgs[tab] = msg; paintCfgErr(); }
  /** Marks one field as the cause of an error, or clears its mark. */
  function markCfgField(id, on) {
    const e = $(id);
    if (on) { e.setAttribute("aria-invalid", "true"); e.setAttribute("aria-describedby", "cfgErr"); }
    else { e.removeAttribute("aria-invalid"); e.removeAttribute("aria-describedby"); }
  }
  /** Marks the fields that cause the current error, and clears the mark on every other field. */
  function markCfgFields(ids = []) {
    for (const id of cfgFieldIds) markCfgField(id, ids.includes(id));
  }
  /* the note beside RESET LIMITS, shown for a moment after the second click */
  let resetMsgTimer = null;
  function clearResetMsg() { clearTimeout(resetMsgTimer); resetMsgTimer = null; $("cfgResetMsg").textContent = ""; }
  function showResetMsg() {
    clearResetMsg();
    $("cfgResetMsg").textContent = "Limits restored to defaults.";
    resetMsgTimer = setTimeout(clearResetMsg, 4000);
  }
  /** Clears every message and field mark, for a refill of the dialog. */
  function clearCfgFeedback() {
    for (const k of Object.keys(cfgMsgs)) cfgMsgs[k] = "";
    markCfgFields(); clearResetMsg(); paintCfgErr();
  }
  const shownLimit = (k) => prefs.shown(k, App.unit);
  function fillLimits() {
    document.querySelectorAll(".dlg-deg").forEach((e) => { e.textContent = "\u00B0" + App.unit; });
    for (const [k, id] of Object.entries(cfgIds)) $(id).value = shownLimit(k);
    paintThermal();
  }
  /** The scale the temperature limits are drawn on, in °C. */
  const THERMAL_MIN = 30, THERMAL_MAX = 120;
  /** Draws the normal, warm and hot zones and the three threshold marks. Values outside the scale are pinned to its ends. */
  function paintThermal() {
    const pct = (c) => Math.max(0, Math.min(100, ((c - THERMAL_MIN) / (THERMAL_MAX - THERMAL_MIN)) * 100));
    const bar = $("thermalBar"), w = pct(CFG.warn), h = pct(CFG.hot), s = pct(CFG.spot);
    bar.style.setProperty("--w", w + "%");
    bar.style.setProperty("--h", h + "%");
    bar.style.setProperty("--s", s + "%");
    $("tScaleMin").textContent = tdeg(THERMAL_MIN);
    $("tScaleMax").textContent = tdeg(THERMAL_MAX);
    $("tWarmVal").textContent = tdeg(CFG.warn);
    $("tHotVal").textContent = tdeg(CFG.hot);
    $("tSpotVal").textContent = tdeg(CFG.spot);
    bar.setAttribute("aria-label", `Normal below ${tdeg(CFG.warn)}, warm up to ${tdeg(CFG.hot)}, hot above. GPU hotspot limit ${tdeg(CFG.spot)}.`);
  }
  function syncThemePills() {
    const on = themePref();
    document.querySelectorAll("[data-theme-opt]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.themeOpt === on)));
  }
  function syncUnitPills() {
    document.querySelectorAll("[data-unit-opt]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.unitOpt === App.unit)));
  }
  function fillCfg() {
    $("cfgKeys").checked = prefs.isOn("keys"); $("cfgTray").checked = prefs.isOn("tray");
    $("cfgFx").checked = prefs.isOn("fx"); $("cfgAlerts").checked = prefs.isOn("alerts");
    syncThemePills(); syncUnitPills();
    fillLimits();
    $("cfgTariff").value = store.get("tariff", ""); fillCurrency();
    clearCfgFeedback();
    fillStartup();
  }

  // Windows holds this choice, not localStorage, because Task Manager can change it too.
  const autostart = window.__TAURI__?.autostart;
  /** Shows whether Windows starts the app at sign in. The box stays disabled until that is known. */
  async function fillStartup() {
    const box = $("cfgStartup");
    // Without the desktop app there is nothing to switch, so the row says why.
    $("cfgStartupNote").textContent = autostart ? "Opens in the tray when you sign in to Windows" : "Only available in the desktop app";
    box.disabled = true;
    if (!autostart) return;
    try { box.checked = await autostart.isEnabled(); box.disabled = false; }
    catch (e) {
      const m = "Could not read the startup setting: " + Ui.errorText(e);
      setCfgMsg("general", m);
      notifyError("Could not read startup setting", e, { key: "autostart-read" });
    }
  }
  $("cfgStartup").onchange = async () => {
    const box = $("cfgStartup"), on = box.checked;
    box.disabled = true;
    let failed = "";
    try { await (on ? autostart.enable() : autostart.disable()); }
    catch (e) {
      failed = "Could not change the startup setting: " + Ui.errorText(e);
      notifyError("Could not change startup setting", e, { dedupeMs: 0 });
    }
    await fillStartup();
    setCfgMsg("general", failed);
  };

  /** The four fields as typed, keyed by Limit name. */
  const limitInput = () => {
    const input = {};
    for (const [k, id] of Object.entries(cfgIds)) input[k] = $(id).value;
    return input;
  };
  /** Saves the four Limits through prefs.js and maps its fields back to the ids of the controls. */
  function saveLimits() {
    const r = prefs.setLimits(limitInput(), App.unit);
    return { msg: r.msg, ids: r.fields.map((k) => cfgIds[k]) };
  }
  for (const id of Object.values(cfgIds)) {
    // While typing, a valid entry clears the old error, but nothing is saved until the field is committed
    // (change: blur or Enter). Saving every keystroke would re-arm the alerts for "1", "12" and "120".
    $(id).oninput = () => {
      clearResetMsg();
      if (prefs.checkLimits(limitInput(), App.unit).ok) {
        Object.values(cfgIds).forEach((i) => markCfgField(i, false));
        setCfgMsg("alerts", "");
      }
    };
    $(id).onchange = () => {
      const r = saveLimits();
      markCfgFields(r.ids);
      setCfgMsg("alerts", r.msg);
    };
  }

  document.querySelectorAll("[data-theme-opt]").forEach((b) => {
    b.onclick = () => { prefs.setTheme(b.dataset.themeOpt); syncThemePills(); showTheme(b); };
  });
  document.querySelectorAll("[data-unit-opt]").forEach((b) => {
    b.onclick = () => { setUnit(b.dataset.unitOpt); syncUnitPills(); fillLimits(); markCfgFields(); setCfgMsg("alerts", ""); };
  });
  $("cfgFx").onchange = () => { prefs.setOn("fx", $("cfgFx").checked); applyPrefs(); redraw(); };
  $("cfgAlerts").onchange = () => { prefs.setOn("alerts", $("cfgAlerts").checked); applyPrefs(); redraw(); };
  $("cfgKeys").onchange = () => prefs.setOn("keys", $("cfgKeys").checked);
  // The desktop app decides what X does, so it is told at each start and on each change.
  const sendCloseToTray = () => App.commands.setCloseToTray(prefs.isOn("tray"))
    ?.catch((e) => notifyError("Could not apply close to tray", e, { dedupeMs: 0 }));
  $("cfgTray").onchange = () => { prefs.setOn("tray", $("cfgTray").checked); sendCloseToTray(); };
  sendCloseToTray();
  $("cfgTariff").oninput = () => {
    const e = $("cfgTariff"), tariff = e.value.trim();
    if (e.validity.badInput || (tariff !== "" && !(parseFloat(tariff) >= 0))) {
      markCfgField("cfgTariff", true);
      setCfgMsg("tariff", "The electricity price must be a number, or empty."); return;
    }
    markCfgField("cfgTariff", false);
    setCfgMsg("tariff", ""); store.set("tariff", tariff); redraw();
  };
  /** The stored currency is a code from the list, or any other text, which shows in the symbol field. */
  function fillCurrency() {
    const cur = store.get("currency", ""), code = cur.toUpperCase();
    const listed = [...$("cfgCurrency").options].some((o) => o.value === code);
    $("cfgCurrency").value = listed ? code : "custom";
    $("cfgSymbol").hidden = listed;
    $("cfgSymbol").value = listed ? "" : cur;
  }
  $("cfgCurrency").onchange = () => {
    const choice = $("cfgCurrency").value, own = choice === "custom";
    $("cfgSymbol").hidden = !own;
    if (own) $("cfgSymbol").focus();
    store.set("currency", own ? $("cfgSymbol").value.trim() : choice); redraw();
  };
  $("cfgSymbol").oninput = () => { store.set("currency", $("cfgSymbol").value.trim()); redraw(); };
  confirmTwice($("cfgReset"), "CLICK AGAIN TO RESET", () => {
    prefs.resetLimits();   // clears the Limits, re-arms the alerts and redraws through prefs.onChange
    fillLimits(); markCfgFields(); setCfgMsg("alerts", ""); showResetMsg();
  });

  /* ---------- the dialogs' tabs ---------- */
  const cfgPart = (name, kind) => $(kind + name[0].toUpperCase() + name.slice(1));
  function showCfgTab(name) {
    if (!cfgTabs.includes(name)) name = "general";
    cfgTabNow = name;
    for (const t of cfgTabs) {
      const on = t === name, b = cfgPart(t, "cfgTab");
      b.setAttribute("aria-selected", String(on));
      b.tabIndex = on ? 0 : -1;
      cfgPart(t, "cfgPanel").hidden = !on;
    }
    paintCfgErr();
  }
  /** Opens Settings on a tab, and on a control when one is named (the price from Stats does that). */
  function openSettings(tab = "general", focusId) {
    fillCfg();
    showCfgTab(tab);
    if (!dlg.open) dlg.showModal();
    const target = focusId && $(focusId);
    if (target) { target.focus(); try { target.select(); } catch { /* a number field cannot be selected */ } }
  }
  $("cfgTabs").onclick = (e) => {
    const b = e.target.closest("button[data-tab]");
    if (b) showCfgTab(b.dataset.tab);
  };
  $("cfgTabs").onkeydown = (e) => {
    const i = cfgTabs.indexOf(document.activeElement?.dataset?.tab);
    if (i < 0) return;
    const step = { ArrowRight: 1, ArrowLeft: -1, Home: -i, End: cfgTabs.length - 1 - i }[e.key];
    if (step == null) return;
    e.preventDefault();
    const next = cfgTabs[(i + step + cfgTabs.length) % cfgTabs.length];
    showCfgTab(next);
    cfgPart(next, "cfgTab").focus();
  };
  /* ---------- About: the project pages ---------- */
  const REPO = "https://github.com/cahyata/loq-monitor";
  function openProject(url) {
    if (!App.commands.available) { open(url, "_blank", "noopener"); return; }
    App.commands.openSource(url).catch((e) => notifyError("Could not open " + url, e, { dedupeMs: 0 }));
  }
  $("aboutRepo").onclick = () => openProject(REPO);
  $("aboutIssue").onclick = () => openProject(REPO + "/issues/new/choose");

  $("btnSettings").onclick = () => openSettings("general");

  return { open: openSettings, paintThermal };
})();
