// LOQ Monitor | Insights tab
// Author: cahyata
// Copyright (c) 2026 cahyata
"use strict";
/* The STATS tab (file and ids keep the old name, insights): the power draw and the energy used, why the GPU is being held back, the network,
   drive health and data written, and min, average and max for this session. The session numbers and
   the energy total are collected from every snapshot, also while another tab or the tray is showing,
   so they are right when the tab is opened. The program ranking has its own page. Shares $, store,
   Link, tf and deg with main.js; rules.js judges the readings. */

(() => {
  const { el, pressed, rate, speed, noAccess, OLD_SERVICE, clock, sortRows, createSortHead, paintTable } = Ui;
  let active = false, last = null;
  let prevAt = 0;
  const PROGRAMS_SHOWN = 5;   // each program list starts this short; its button shows the rest
  let allDisk = false;

  /** One bucket of statistics per measured value. */
  const bucket = () => ({ min: Infinity, max: -Infinity, sum: 0, n: 0 });
  const add = (b, v) => { if (v == null || !Number.isFinite(v)) return; b.min = Math.min(b.min, v); b.max = Math.max(b.max, v); b.sum += v; b.n++; };
  const fresh = () => ({ start: Date.now(), wh: 0, limitSec: {}, disk: {}, stats: { cpuTemp: bucket(), gpuTemp: bucket(), cpuLoad: bucket(), gpuLoad: bucket(), gpuPower: bucket(), ram: bucket() }, secs: 0 });
  let sess = fresh();

  // Energy and limit time for today, kept across restarts.
  const dayKey = () => new Date().toISOString().slice(0, 10);
  let day = (() => {
    try { const d = JSON.parse(store.get("insday", "null")); if (d && d.date === dayKey()) return d; } catch { /* start a new day */ }
    return { date: dayKey(), wh: 0, limitSec: {} };
  })();
  day.disk ??= {};   // data written by each drive at the first reading of the day
  let savedAt = 0;
  const saveDay = () => { savedAt = Date.now(); store.set("insday", JSON.stringify(day)); };


  /* Only the battery measures the whole laptop, and only while it drains. The rest of the laptop (screen, drives, fans,
     board) is learned from those moments as the difference to CPU plus GPU, and added back while the charger is plugged in. */
  let rest = (() => { const v = parseFloat(store.get("insrest", "")); return Number.isFinite(v) ? v : null; })();
  let restSaved = 0;
  const parts = (s) => (s.cpu?.powerW ?? 0) + (s.gpu?.powerW ?? 0);

  function learnRest(s) {
    const r = s.battery?.rateW;
    if (r == null || r >= -0.5 || s.cpu?.powerW == null || s.gpu?.powerW == null) return;   // needs the whole-laptop reading and both parts
    const other = Math.min(80, Math.max(0, -r - parts(s)));
    rest = rest == null ? other : rest * 0.97 + other * 0.03;
    if (Date.now() - restSaved > 30000) { restSaved = Date.now(); store.set("insrest", rest.toFixed(1)); }
  }

  /** Power now. `estimated` is true when the charger is plugged in and the rest of the laptop comes from what was learned. */
  function power(s) {
    const r = s.battery?.rateW;
    if (r != null && r < -0.5) return { w: -r, estimated: false, note: "The whole laptop, measured at the battery." };
    if (rest != null) return { w: parts(s) + rest, estimated: true, note: `Estimated: CPU and GPU plus about ${rest.toFixed(0)} W for the rest of the laptop, learned while it ran on battery.` };
    return { w: parts(s), estimated: false, note: "CPU and GPU only. Use the laptop on battery once and this page learns the power of the rest." };
  }

  /* ---- network speed history (last 5 minutes), kept from every snapshot ---- */
  const netHist = [];
  const NET_KEEP = 300;

  /** Called for every snapshot. */
  function collect(s) {
    last = s;
    const now = Date.now(), dt = prevAt ? Math.min(5, (now - prevAt) / 1000) : 0;
    prevAt = now;
    if (dt > 0) {
      learnRest(s);
      const p = power(s);
      const wh = (p.w * dt) / 3600;
      sess.wh += wh; day.wh += wh; sess.secs += dt;
      if (p.estimated) sess.est = true;
      for (const l of Rules.gpuLimits(s.gpu?.throttleMask)) { sess.limitSec[l.bit] = (sess.limitSec[l.bit] ?? 0) + dt; day.limitSec[l.bit] = (day.limitSec[l.bit] ?? 0) + dt; }
      if (day.date !== dayKey()) day = { date: dayKey(), wh, limitSec: {}, disk: {} };
      if (now - savedAt > 30000) saveDay();
    }
    markDrives(s);
    netHist.push(Rules.netRates(s)); if (netHist.length > NET_KEEP) netHist.shift();
    const st = sess.stats;
    add(st.cpuTemp, s.cpu?.tempC); add(st.gpuTemp, s.gpu?.tempC); add(st.cpuLoad, s.cpu?.load); add(st.gpuLoad, s.gpu?.load);
    add(st.gpuPower, s.gpu?.powerW); add(st.ram, s.ram?.usedGB);
  }

  /* ---- drives ---- */
  /** Remembers where each drive's write counter stood at the start of the session and of the day. */
  function markDrives(s) {
    for (const d of Rules.drives(s)) {
      if (d.written == null) continue;
      sess.disk[d.key] ??= d.written;
      if (day.disk[d.key] == null) { day.disk[d.key] = d.written; saveDay(); }
    }
  }

  /* ---- what the service should measure ---- */
  function syncRequests() {
    const want = active && !document.hidden;
    for (const kind of ["procs", "net", "limits"]) Link.need(kind, want, "stats");
  }
  document.addEventListener("visibilitychange", syncRequests);

  /* ---- drawing ---- */
  const DISK_MEASURES = "disk activity";

  /** Offers the rest of a program list, when there is more than its short form. */
  function paintMore(button, count, all) {
    button.hidden = !(count > PROGRAMS_SHOWN);
    if (!button.hidden) button.textContent = all ? "SHOW FEWER PROGRAMS" : `SHOW ALL ${count} PROGRAMS`;
  }

  function row(cells, head) {
    const r = el("div", "sysrow" + (head ? " head" : "")); r.setAttribute("role", "row"); r.style.setProperty("--cols", String(cells.length));
    cells.forEach((c) => { const x = el("span", null, c); x.setAttribute("role", head ? "columnheader" : "cell"); r.append(x); });
    return r;
  }
  const sortWith = (list, cols, state) => {
    const col = cols.find((c) => c.key === state.key);
    return col ? sortRows(list, col, state.dir) : list;
  };

  function paintPower(s) {
    const p = power(s);
    $("insWatts").textContent = (p.estimated ? "~" : "") + p.w.toFixed(0);
    $("insWattsNote").textContent = p.note;
    const tariff = parseFloat(store.get("tariff", "")), cur = store.get("currency", "");
    const money = (wh) => (Number.isFinite(tariff) && tariff > 0 ? "  ·  " + (cur ? cur + " " : "") + ((wh / 1000) * tariff).toFixed(tariff >= 100 ? 0 : 2) : "");
    const dl = $("insEnergy");
    dl.replaceChildren(
      el("dt", null, "This session"), el("dd", null, sess.wh.toFixed(1) + " Wh" + money(sess.wh)),
      el("dt", null, "Today"), el("dd", null, day.wh.toFixed(1) + " Wh" + money(day.wh)));
    if (sess.est) dl.append(el("dt", null, "Note"), el("dd", null, "Includes estimates while the charger was plugged in."));
    $("insTariff").hidden = Number.isFinite(tariff) && tariff > 0;
  }

  const LIM_COLS = [
    { key: "name", label: "LIMIT", value: (l) => l.name },
    { key: "sess", label: "THIS SESSION", numeric: true, value: (l) => sess.limitSec[l.bit] ?? 0 },
    { key: "day", label: "TODAY", numeric: true, value: (l) => day.limitSec[l.bit] ?? 0 },
  ];
  const limSort = { key: null, dir: "desc" };
  const limHead = createSortHead("sysrow", LIM_COLS, limSort, () => { if (last) paintLimits(last); });
  limHead.row.style.setProperty("--cols", "3");

  function paintLimits(s) {
    const now = Rules.gpuLimits(s.gpu?.throttleMask);
    const worst = now[0];
    $("insLimitState").textContent = s.gpu?.throttleMask == null ? "Not available" : worst ? worst.label : "No limit";
    $("insLimitNow").textContent = s.gpu?.throttleMask == null
      ? "This needs an NVIDIA GPU with its driver, and a sensor service that is as new as this app."
      : worst ? worst.text : "The GPU is running without being held back right now.";
    // Only the limits that happened are listed, so the table is not a wall of zeros.
    const hit = sortWith(Rules.GPU_LIMITS.filter((l) => (sess.limitSec[l.bit] ?? 0) > 0 || (day.limitSec[l.bit] ?? 0) > 0), LIM_COLS, limSort);
    const wrap = $("insLimits");
    if (!hit.length) { wrap.replaceChildren(el("p", "note dim", "No limit has held the GPU back so far today.")); return; }
    paintTable(wrap, limHead.row, hit.map((l) => {
      const x = row([l.name, clock(sess.limitSec[l.bit] ?? 0), clock(day.limitSec[l.bit] ?? 0)]);
      x.title = l.text;
      return x;
    }));
  }

  /* ---- power limits card ---- */
  let modes = null, modesAsked = false, plHead = null, plModesSig = "", plCols = [];
  const plSort = { key: null, dir: "desc" };
  function loadModes() {
    if (modes || modesAsked) return;
    modesAsked = true;
    Link.system().then((d) => { modes = d.powerModes ?? []; if (last) paintLimitsCard(last); }).catch(() => { modesAsked = false; });
  }

  function lbar(label, value, limit, text, kind) {
    const li = el("li"), top = el("div", "ltop"), track = el("div", "ltrack"), fill = el("i");
    const ratio = limit ? Math.max(0, Math.min(1, value / limit)) : 0;
    fill.style.transform = `scaleX(${ratio})`;
    if (kind === "temp") fill.className = Rules.limitLevel(ratio);
    top.append(el("span", null, label), el("b", null, text)); track.append(fill); li.append(top, track);
    return li;
  }

  function paintLimitsCard(s) {
    const L = s.limits, bars = $("insPLBars"), mode = { 1: 1, 2: 2, 3: 3 }[s.powerMode] ?? 0;
    $("insPLMode").textContent = s.powerMode ? "Power mode: " + (Rules.powerMode(s.powerMode) ?? "--") : "";
    if (!L) {
      bars.replaceChildren(el("li", "empty", Link.overdue("limits") ? "No data. This laptop may not report its power limits, or the sensor service that is running is older than this app." : "Reading the limits..."));
    } else {
      const items = [];
      if (L.cpuSustainedW != null && s.cpu?.powerW != null)
        items.push(lbar("CPU power", s.cpu.powerW, L.cpuPeakW ?? L.cpuSustainedW, `${s.cpu.powerW.toFixed(0)} W of ${L.cpuSustainedW} W sustained${L.cpuPeakW ? ", " + L.cpuPeakW + " W peak" : ""}`));
      if (L.gpuW != null && s.gpu?.powerW != null)
        items.push(lbar("GPU power", s.gpu.powerW, L.gpuW, `${s.gpu.powerW.toFixed(0)} W of ${L.gpuW} W`));
      if (L.cpuTempC != null && s.cpu?.tempC != null)
        items.push(lbar("CPU temperature", s.cpu.tempC, L.cpuTempC, `${tf(s.cpu.tempC)}${deg()} of ${tf(L.cpuTempC)}${deg()}`, "temp"));
      if (L.gpuTempC != null && s.gpu?.tempC != null)
        items.push(lbar("GPU temperature", s.gpu.tempC, L.gpuTempC, `${tf(s.gpu.tempC)}${deg()} of ${tf(L.gpuTempC)}${deg()} slowdown`, "temp"));
      bars.replaceChildren(...items);
    }

    const wrap = $("insPLModes");
    if (modes && modes.length) {
      const mSig = modes.map((m) => m.name).join("|");
      if (mSig !== plModesSig) {
        plModesSig = mSig;
        plCols = [
          { key: "label", label: "LIMIT", value: (r) => r.label },
          ...modes.map((m, i) => ({ key: "m" + i, label: m.name.toUpperCase(), numeric: true, value: (r) => r.vals[i] })),
        ];
        plHead = createSortHead("sysrow modes", plCols, plSort, () => { if (last) paintLimitsCard(last); });
      }
      [...plHead.row.children].forEach((sp, i) => sp.classList.toggle("now", i > 0 && modes[i - 1] && mode === i));
      const plRow = (cells) => {
        const x = el("div", "sysrow modes"); x.setAttribute("role", "row");
        cells.forEach((c, i) => { const sp = el("span", i && modes[i - 1] && mode === i ? "now" : null, c); sp.setAttribute("role", "cell"); x.append(sp); });
        return x;
      };
      const items = [
        ["CPU sustained", "cpuSustainedW"], ["CPU short boost", "cpuShortW"], ["CPU peak", "cpuPeakW"],
        ["GPU base", "gpuBaseW"], ["GPU boost", "gpuBoostW"],
      ].map(([label, k]) => ({ label, vals: modes.map((m) => m[k] ?? null) }));
      paintTable(wrap, plHead.row, sortWith(items, plCols, plSort).map((r) =>
        plRow([r.label, ...r.vals.map((v) => (v == null ? "--" : v + " W"))])));
    } else wrap.replaceChildren(el("p", "note", modes ? "This laptop does not list limits per mode." : "Reading..."));

    $("insPLNote").textContent = "Read from the firmware (CPU) and the NVIDIA driver (GPU). Change the mode with Fn+Q or Lenovo Vantage. Reaching a limit is normal under heavy load."
      + (Rules.powerMode(s.powerMode) === "Custom" ? " Custom mode uses your own values, so the table shows only the defaults of the other modes." : "");
  }

  /* ---- one section at a time ---- */
  const SECTIONS = ["power", "net", "disks", "session"];
  const sectionButtons = [...$("insSecSeg").querySelectorAll("button")];
  function showSection(name) {
    for (const panel of document.querySelectorAll("#insightsTab .insgrid > [data-sec]")) panel.hidden = panel.dataset.sec !== name;
    for (const b of sectionButtons) pressed(b, b.dataset.sec === name);
  }
  for (const b of sectionButtons) b.onclick = () => {
    store.set("inssec", b.dataset.sec); showSection(b.dataset.sec);
    $("scroller").scrollTop = 0;
    paint();   // the network chart has no width until its section shows
  };
  const saved = store.get("inssec", SECTIONS[0]);
  showSection(SECTIONS.includes(saved) ? saved : SECTIONS[0]);

  /* ---- network card ---- */
  let netMask = store.get("insmask", "on") === "on";
  const hideIf = (t) => (netMask ? "hidden" : t);
  const BAR_COUNT = 5;
  function bars(pct) {
    const on = Math.max(1, Math.min(BAR_COUNT, Math.ceil(pct / 20)));
    const wrap = el("span", "bars"); wrap.setAttribute("aria-hidden", "true");
    for (let i = 0; i < BAR_COUNT; i++) wrap.append(el("span", i < on ? null : "off", "\u25AE"));
    return wrap;
  }

  /** A round number above the peak, for the top of the speed chart. */
  function niceTop(peak) {
    const exp = 10 ** Math.floor(Math.log10(peak)), m = peak / exp;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * exp;
  }

  function paintNetChart() {
    const cv = $("insNetChart"), dpr = window.devicePixelRatio || 1;
    const w = cv.clientWidth, h = cv.clientHeight;
    if (!w) return;
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const g = cv.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    const cs = getComputedStyle(document.documentElement);
    const cyan = cs.getPropertyValue("--accent-secondary").trim(), grid = cs.getPropertyValue("--divider").trim(), muted = cs.getPropertyValue("--text-muted").trim();
    const peak = Math.max(1e5, ...netHist.map((p) => Math.max(p.down, p.up)));
    const top = niceTop(peak);
    const L = 58, R = 4, T = 8, B = 4, pw = w - L - R, ph = h - T - B;
    g.font = "11px " + (cs.getPropertyValue("--font-mono").trim() || "monospace"); g.textBaseline = "middle"; g.lineWidth = 1;
    for (const f of [0, 0.5, 1]) {
      const y = T + ph * (1 - f);
      g.strokeStyle = grid; g.beginPath(); g.moveTo(L, y); g.lineTo(w - R, y); g.stroke();
      g.fillStyle = muted; g.fillText(rate(top * f), 0, Math.min(h - 6, Math.max(8, y)));
    }
    // The width stands for the readings kept so far, at least a minute, so a new chart is not mostly empty.
    const span = Math.min(NET_KEEP, Math.max(60, netHist.length));
    const x = (i) => L + (pw * i) / (span - 1), y = (v) => T + ph * (1 - Math.min(1, v / top));
    const off = span - netHist.length;
    for (const [key, color, fill] of [["up", muted, false], ["down", cyan, true]]) {
      if (!netHist.length) break;
      g.beginPath();
      netHist.forEach((p, i) => (i ? g.lineTo(x(i + off), y(p[key])) : g.moveTo(x(i + off), y(p[key]))));
      g.strokeStyle = color; g.lineWidth = 1.5; g.stroke();
      if (fill) { g.lineTo(x(netHist.length - 1 + off), T + ph); g.lineTo(x(off), T + ph); g.closePath(); g.globalAlpha = 0.15; g.fillStyle = color; g.fill(); g.globalAlpha = 1; }
    }
    const peakD = Math.max(0, ...netHist.map((p) => p.down)), peakU = Math.max(0, ...netHist.map((p) => p.up));
    $("insNetCap").textContent = `last ${netHist.length < 60 ? netHist.length + " s" : Math.floor(netHist.length / 60) + " min"} \u00B7 peak down ${rate(peakD)} \u00B7 peak up ${rate(peakU)}`;
    cv.setAttribute("aria-label", "Download and upload speed. " + $("insNetCap").textContent);
  }

  const NET_VERDICTS = {
    none: { label: "No connection", text: "No network with a gateway was found. Check the cable or the Wi-Fi." },
    gatewayBad: { label: "Problem", text: "The router drops replies or answers slowly. The problem is on your side: the Wi-Fi signal, the router, or this laptop's network adapter." },
    gatewayUnsteady: { label: "Unsteady", text: "The connection to the router is not steady. On Wi-Fi this usually means a weak signal or interference. Try moving closer or using the 5 GHz band." },
    dnsSlow: { label: "DNS slow", text: "The router is fine, but the DNS server is slow or does not answer. Pages may take long to start loading. Try another DNS server." },
    ok: { label: "Looks good", text: "The router answers quickly and steadily. If something online is slow, the cause is beyond your router: your provider or the site itself." },
  };
  const WIFI_WORDS = { excellent: "Excellent", good: "Good", fair: "Fair", weak: "Weak", unknown: "Weak" };

  /** One sentence for the verdict, worst problem first. Router trouble outranks DNS trouble. */
  function verdict(n) {
    const c = Rules.networkCondition(n);
    return { level: c.level, ...NET_VERDICTS[c.kind] };
  }

  const PING_COLS = [
    { key: "target", label: "TARGET", value: (r) => r.label },
    { key: "now", label: "NOW", numeric: true, value: (r) => r.p.rttMs },
    { key: "avg", label: "AVERAGE", numeric: true, value: (r) => r.p.avgMs },
    { key: "jitter", label: "JITTER", numeric: true, value: (r) => r.p.jitterMs },
    { key: "loss", label: "LOSS", numeric: true, value: (r) => r.p.lossPct },
  ];
  const pingSort = { key: null, dir: "asc" };
  const pingHead = createSortHead("sysrow net", PING_COLS, pingSort, () => { if (last) paintNetwork(last); });
  pingHead.row.style.setProperty("--cols", "5");

  function paintNetwork(s) {
    const r = Rules.netRates(s);
    $("insDown").textContent = rate(r.down); $("insUp").textContent = rate(r.up);
    $("insDown").title = ((r.down * 8) / 1e6).toFixed(1) + " Mbps"; $("insUp").title = ((r.up * 8) / 1e6).toFixed(1) + " Mbps";
    paintNetChart();
    $("insNetMask").textContent = netMask ? "SHOW NETWORK NAME AND ADDRESSES" : "HIDE NETWORK NAME AND ADDRESSES";

    const n = s.network, wifi = $("insWifi"), ping = $("insPing"), vd = $("insNetVerdict");
    if (!n) {
      vd.textContent = ""; vd.className = "dim"; wifi.replaceChildren(); ping.replaceChildren();
      $("insNetNote").textContent = Link.overdue("net") ? "No data. The sensor service that is running is older than this app and cannot measure the network." : "Measuring... the first numbers appear in a few seconds.";
      return;
    }
    const v = verdict(n);
    vd.textContent = v.label; vd.className = "dim " + v.level;
    $("insNetNote").textContent = v.text + (n.adapter ? " Measured through " + n.adapter + "." : "");

    if (n.wifi) {
      const w = n.wifi, q = w.signalPct, word = WIFI_WORDS[Rules.wifiSignal(q).kind];
      const sig = el("dd"); sig.append(bars(q), document.createTextNode("  " + q + " %  " + word));
      wifi.replaceChildren(
        el("dt", null, "Network"), el("dd", null, hideIf(w.ssid)),
        el("dt", null, "Signal"), sig,
        el("dt", null, "Link speed"), el("dd", null, w.rxMbps + " down, " + w.txMbps + " up Mbps"),
        el("dt", null, "Standard"), el("dd", null, w.standard),
        el("dt", null, "Channel"), el("dd", null, w.channel ? w.channel + (w.band ? " (" + w.band + ")" : "") : "--"));
    } else {
      wifi.replaceChildren(el("dt", null, "Wi-Fi"), el("dd", null, "Not connected by Wi-Fi."));
    }

    const netRow = (cells) => {
      const x = el("div", "sysrow net"); x.setAttribute("role", "row"); x.style.setProperty("--cols", String(cells.length));
      cells.forEach((c) => { const sp = el("span", null, c); sp.setAttribute("role", "cell"); x.append(sp); });
      return x;
    };
    const ms = (x) => (x == null ? "--" : x < 1 ? "<1 ms" : (Number.isInteger(x) ? x : x.toFixed(1)) + " ms");
    const items = [];
    if (n.gateway) items.push({ label: "Router" + (netMask ? "" : " " + (n.gateway.ip ?? "")), p: n.gateway });
    if (n.dns && n.dns.ip !== n.gateway?.ip) items.push({ label: "DNS" + (netMask ? "" : " " + n.dns.ip), p: n.dns });
    paintTable(ping, pingHead.row, sortWith(items, PING_COLS, pingSort).map(({ label, p }) =>
      netRow([label, p.rttMs == null ? "lost" : ms(p.rttMs), ms(p.avgMs), ms(p.jitterMs), p.lossPct + " %"])));
    if (n.dns && n.dns.ip === n.gateway?.ip) ping.append(el("p", "note dim", "The DNS server is the router, so one measurement covers both."));
  }

  /* ---- storage card ---- */
  const bytes = (gb) => (gb == null ? "--" : gb >= 1000 ? (gb / 1000).toFixed(1) + " TB" : Math.round(gb) + " GB");
  const moved = (mb) => (mb >= 1048576 ? (mb / 1048576).toFixed(1) + " TB" : mb >= 1024 ? (mb / 1024).toFixed(1) + " GB" : mb.toFixed(mb < 10 ? 1 : 0) + " MB");

  /** The words for what the rules found on a drive. */
  function driveState(d) {
    const { level, reason, value } = Rules.driveCondition(d);
    const label = reason === "spare" ? "Replace soon"
      : reason === "life" ? (level === "warn" ? "Wearing out" : value <= 0 ? "Past rated life" : "Replace soon")
      : reason === "temp" ? (level === "hot" ? "Too hot" : "Warm")
      : reason === "unknown" ? "No wear data" : "Healthy";
    return { level, label };
  }

  /** The head of a drive's column: its name, its state and the life it has left. */
  function driveHead(d) {
    const box = el("div", "drv"), head = el("div", "drvhead"), state = driveState(d);
    const name = el("h3", "drvname", d.name); name.title = d.name;
    head.append(name, el("span", "dim " + state.level, state.label));
    box.append(head);
    if (d.life == null) box.append(el("p", "note dim", "This drive does not report how much life it has left."));
    else {
      const life = el("div", "drvlife"); life.append(el("span", "bignum " + state.level, d.life.toFixed(0)), el("span", "unit", "% life left"));
      const track = el("div", "ltrack"), fill = el("i"); fill.className = state.level;
      fill.style.transform = `scaleX(${Math.max(0, Math.min(1, d.life / 100))})`; track.append(fill);
      box.append(life, track);
    }
    return box;
  }

  /** The drives side by side, so each reading is named once. A reading no drive reports is left out. */
  function driveTable(list) {
    const total = (gb) => (gb == null ? null : bytes(gb));
    const since = (d, base) => (d.written == null || base == null ? null : bytes(Math.max(0, d.written - base)));
    const count = (v, unit = "") => (v == null ? null : Math.round(v).toLocaleString("en-US") + unit);
    const groups = [
      ["DATA", [["Written in total", (d) => total(d.written)], ["Written this session", (d) => since(d, sess.disk[d.key])],
        ["Written today", (d) => since(d, day.disk[d.key])], ["Read in total", (d) => total(d.read)]]],
      ["CONDITION", [
        ["Temperature", (d) => (d.temp == null ? null : tf(d.temp) + deg() + (d.tempWarn == null ? "" : " (warns at " + tf(d.tempWarn) + deg() + ")"))],
        ["Spare blocks", (d) => (d.spare == null ? null : d.spare.toFixed(0) + " %" + (d.spareMin == null ? "" : " (warns at " + d.spareMin.toFixed(0) + " %)"))]]],
      ["AGE", [["Powered on", (d) => count(d.hours, " h")], ["Power cycles", (d) => count(d.cycles)]]],
    ];
    const table = el("div", "drvtable"); table.setAttribute("role", "table"); table.setAttribute("aria-label", "Drive health");
    table.style.setProperty("--drives", String(list.length));
    const line = (cls, cells) => {
      const r = el("div", "drvrow " + cls); r.setAttribute("role", "row");
      cells.forEach(([role, node]) => { node.setAttribute("role", role); r.append(node); });
      table.append(r);
    };
    line("head", [["columnheader", el("span")], ...list.map((d) => ["columnheader", driveHead(d)])]);
    for (const [title, readings] of groups) {
      const known = readings.map(([label, of]) => [label, list.map(of)]).filter(([, values]) => values.some((v) => v != null));
      if (!known.length) continue;
      line("group", [["rowheader", el("h4", null, title)]]);
      for (const [label, values] of known)
        line("", [["rowheader", el("span", "drvlabel", label)], ...values.map((v) => ["cell", el("span", "drvval", v ?? "--")])]);
    }
    return table;
  }

  const DISK_PROC_COLS = [
    { key: "name", label: "PROGRAM", value: (r) => r.name },
    { key: "readMBs", label: "READING", numeric: true, value: (r) => r.readMBs },
    { key: "writeMBs", label: "WRITING", numeric: true, value: (r) => r.writeMBs },
    { key: "readMB", label: "READ TOTAL", numeric: true, value: (r) => r.readMB },
    { key: "writtenMB", label: "WRITTEN TOTAL", numeric: true, value: (r) => r.writtenMB },
  ];
  const diskProcSort = { key: null, dir: "desc" };
  const diskProcHead = createSortHead("sysrow diskrow", DISK_PROC_COLS, diskProcSort, () => { if (last) paintStorage(last); });
  diskProcHead.row.style.setProperty("--cols", "5");

  const STATS_COLS = [
    { key: "name", label: "READING", value: (d) => d.name },
    { key: "min", label: "LOWEST", numeric: true, value: (d) => (d.b.n ? d.b.min : null) },
    { key: "avg", label: "AVERAGE", numeric: true, value: (d) => (d.b.n ? d.b.sum / d.b.n : null) },
    { key: "max", label: "HIGHEST", numeric: true, value: (d) => (d.b.n ? d.b.max : null) },
  ];
  const statsSort = { key: null, dir: "desc" };
  const statsHead = createSortHead("sysrow", STATS_COLS, statsSort, () => paintStats());
  statsHead.row.style.setProperty("--cols", "4");

  function paintStorage(s) {
    const list = Rules.drives(s);
    $("insDiskState").textContent = list.length ? list.length + (list.length === 1 ? " drive" : " drives") : "";
    $("insDrives").replaceChildren(list.length ? driveTable(list) : el("p", "note", "No drive reports its health."));

    const wrap = $("insDiskProcs"), rows = s.processes?.disk;
    paintMore($("insDiskMore"), rows?.length, allDisk);
    if (s.processes && rows === null) { wrap.replaceChildren(el("p", "note", noAccess(DISK_MEASURES))); return; }
    if (!rows) {
      wrap.replaceChildren(el("p", "note", Link.overdue("procs") ? OLD_SERVICE : "Measuring... the first numbers appear in a few seconds."));
      return;
    }
    const line = (cells) => { const x = row(cells); x.classList.add("diskrow"); return x; };
    const shown = sortWith(rows, DISK_PROC_COLS, diskProcSort).slice(0, allDisk ? rows.length : PROGRAMS_SHOWN);
    paintTable(wrap, diskProcHead.row, shown.length
      ? shown.map((r) => line([r.name + (r.count > 1 ? "  ×" + r.count : ""), speed(r.readMBs), speed(r.writeMBs), moved(r.readMB), moved(r.writtenMB)]))
      : [el("p", "note", "No program is reading or writing a drive right now.")]);
  }

  function paintStats() {
    $("insSessionLen").textContent = "Running for " + clock((Date.now() - sess.start) / 1000);
    const st = sess.stats, T = (b, k) => (b.n ? tf(k === "avg" ? b.sum / b.n : b[k], 0) + deg() : "--");
    const P = (b, k, d, u) => (b.n ? (k === "avg" ? b.sum / b.n : b[k]).toFixed(d) + u : "--");
    const defs = [
      { name: "CPU temperature", fmt: (b, k) => T(b, k), b: st.cpuTemp },
      { name: "GPU temperature", fmt: (b, k) => T(b, k), b: st.gpuTemp },
      { name: "CPU load", fmt: (b, k) => P(b, k, 0, " %"), b: st.cpuLoad },
      { name: "GPU load", fmt: (b, k) => P(b, k, 0, " %"), b: st.gpuLoad },
      { name: "GPU power", fmt: (b, k) => P(b, k, 0, " W"), b: st.gpuPower },
      { name: "RAM used", fmt: (b, k) => P(b, k, 1, " GB"), b: st.ram },
    ];
    paintTable($("insStats"), statsHead.row, sortWith(defs, STATS_COLS, statsSort).map((d) => row([d.name, d.fmt(d.b, "min"), d.fmt(d.b, "avg"), d.fmt(d.b, "max")])));
  }

  function paint() {
    if (!last) return;
    paintPower(last); paintLimits(last); paintLimitsCard(last); paintNetwork(last); paintStorage(last); paintStats();
  }

  /* ---- controls ---- */
  $("insDiskMore").onclick = () => { allDisk = !allDisk; if (last) paintStorage(last); };
  $("insNetMask").onclick = () => { netMask = !netMask; store.set("insmask", netMask ? "on" : "off"); if (last) paintNetwork(last); };
  confirmTwice($("insReset"), "CLICK AGAIN TO RESET", () => { sess = fresh(); if (last) { markDrives(last); paint(); } });
  $("insTariff").onclick = () => openSettings("power", "cfgTariff");
  addEventListener("beforeunload", saveDay);

  Pages.add("insights", {
    show() { active = true; syncRequests(); loadModes(); paint(); },
    hide() { active = false; syncRequests(); },
    collect,
    draw: paint,
  });
})();
