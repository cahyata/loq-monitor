# Architecture

LOQ Monitor is two processes. SensorService runs as administrator, reads the hardware, and publishes a JSON snapshot once per second on a loopback WebSocket. The Tauri app runs with normal rights, receives the snapshots, and draws them.

```
 Hardware                      Admin process                    User process
┌────────────────┐        ┌──────────────────────┐        ┌───────────────────────┐
│ CPU/GPU/RAM/   │  LHM   │                      │        │  LOQ Monitor (Tauri)  │
│ SSD/Battery    │───────▶│                      │  WS    │  WebView2             │
├────────────────┤        │    SensorService     │───────▶│  index.html           │
│ Lenovo EC, ACPI│  WMI   │    (.NET 8)          │  JSON  │  main.js, detail.js   │
│ (temps, fans,  │───────▶│                      │ 1 Hz   │  style.css, tokens    │
│  power mode)   │        │                      │        │  tray, notifications  │
└────────────────┘        └──────────────────────┘        └───────────────────────┘
                           127.0.0.1:47821 (/ws, /snapshot, /system)
```

The split exists because the Lenovo WMI calls and the LibreHardwareMonitor (LHM) driver need administrator rights, and the UI does not.

## Components

| Component | Location | Role |
|---|---|---|
| SensorService | `SensorService/` | Reads sensors, builds a `Snapshot`, broadcasts it. Its manifest requests `requireAdministrator`. |
| SensorProbe | `SensorProbe/` | Diagnostic console tool, run by hand. |
| UI | `ui/` | Tauri v2 app in plain HTML, CSS and JavaScript, with no framework or bundler. |

### SensorService

`SensorReader` in `SensorService/SensorReader.cs` opens LHM for CPU, GPU, memory, storage, battery, motherboard, controllers and network adapters, and reads the hardware. `SnapshotBuilder.cs` decides what the snapshot says, from plain data only: which GPU to show, the order of the processor threads, the sensor names on AMD and Intel, the fallbacks and the units. Its tests (`SensorService.Tests`) use a recording of a LOQ 83JC and made-up Intel and Radeon hardware. A value that is not a finite number is written as null. It keeps two WMI objects: `LENOVO_OTHER_METHOD` for the Lenovo fan and temperature reads, and `LENOVO_GAMEZONE_DATA` for the power mode. It also reads the ACPI thermal zones (`MSAcpi_ThermalZoneTemperature`). `Read()` updates every hardware item, copies it into plain data and hands it to the builder, which fills the typed records and lists every sensor in `hardware` for the Sensors section of the Hardware page. CPU clock and package power need the PawnIO driver (see `docs/SENSORS.md`); without it the clock falls back to Windows performance counters. The system facts, network probe and frame-rate meter keep their decisions in pure helpers (`SystemFacts.cs`, `NetworkFacts.cs`, `FrameFacts.cs`), so `SensorService.Tests` checks the code labels, adapter join, route, ping, Wi-Fi blob and frame statistics from plain values; WMI, the registry, P/Invoke and PresentMon only gather the inputs and consume the results.

A `PeriodicTimer` calls `Read()` every 1000 ms. The service serializes the result with camelCase names, omits null fields, and posts it to every connected client. Each connection has its own `ClientSession` (`ClientSession.cs`): it handles the commands through the `OnDemandReadings` registry, releases the on-demand data when the client leaves, and sends on its own, so the sensor loop never waits for a client. A slow client gets only the newest snapshot, and one whose send takes longer than 10 seconds is disconnected. The frame rate, program ranking, full program list, network probe and power limits are the readings in that registry, which owns their command names and the fields they add to a Snapshot; a counted lifecycle in `OnDemand.cs` starts each on the first acquire and stops it on the last release, with the frame meter waiting five seconds. `HttpListener` binds to `127.0.0.1` only and answers 403 to any request whose `Origin` header is not in the allowlist. `RequestGate.cs` makes every decision for a request from plain inputs, owning that allowlist, the route answers and the `/system` and `/events` caches, while `Program.cs` only writes the answer to the response. `EventHistory.cs` describes each Event Log read as a `Query` (log, filter, limit and mapping) that runs through an `ISource`; the Windows reader and the test fake are the two sources, so `SensorService.Tests` checks the reads and the decisions that follow them with made-up rows and no Event Log.

`FlightRecorder.cs` also writes one sample of each reading to `flight\` next to the service, a folder only an administrator can write in an installed copy. The live log holds 600 to 1200 samples and is flushed every 5 seconds. When the service starts, the last 600 samples of the previous run become a record, and the 10 newest records are kept. No clean-shutdown marker is used, because Windows does not reliably tell the process that it is closing; the app decides from the Event Log which record ended in a crash.

### Game overlay

The overlay is a second Tauri window (`overlay`, page `overlay.html`). Its state, window and commands live in `ui/src-tauri/src/overlay.rs`. Rust creates it the first time it is shown, with no frame, a transparent background, always on top, no taskbar entry, and mouse events ignored, and afterwards only hides and shows it. A global shortcut (`tauri-plugin-global-shortcut`, default Ctrl+Shift+O) and the tray menu toggle it. The overlay page opens its own WebSocket to the service, so it works while the main window is hidden in the tray. `metrics.js` holds the catalog of readings and the function that draws them (the catalog and the settings are tested in Node); both the overlay page and the preview on the Overlay page use it. Settings live in `localStorage` (key `overlay`), which both windows share, and the overlay re-reads them on every update. The overlay page measures its own content and reports the size to Rust (`overlay_resize`), and Rust places the window in the chosen screen corner on the primary monitor. Drawing over a game depends on how the game presents: windowed and borderless fullscreen work, exclusive fullscreen does not, because the overlay is an ordinary window and does not inject into the game. The frame rate comes from PresentMon, which the service starts on request (`fps-on`) and which measures the program in focus without injecting into it.

### Speed test

The speed test runs in the desktop app (`ui/src-tauri/src/speedtest.rs`), not in the service or the page, so the page keeps its loopback-only CSP. The `run_speedtest` command measures latency, download and upload against `speed.cloudflare.com` over six connections and reports through `speedtest-progress` events; `cancel_speedtest` stops it. A run happens only when the user starts it. Cloudflare limits an address that downloads a lot, so the caps are kept low. `ui/src/speedtest.js` keeps the session state for the Stats page: it starts a run, follows the progress events, cancels and ends on a result or a failure, while the page only draws what it returns.

### Startup

`scripts/install-service.ps1` registers the scheduled task "LOQ Monitor Service", which starts SensorService at logon with the highest run level. `scripts/uninstall-service.ps1` removes it. The service allows one instance and has no console window. If the listener cannot start, it writes the reason to `service.log` next to the executable.

The app has its own choice, **Run at startup** in SETTINGS, off by default. `tauri-plugin-autostart` keeps it in the `Run` registry key of the user, with the argument `--autostart`. The main window is created hidden: a start with that argument stays in the tray and runs the service task, and any other start shows the window. The task needs no elevation to run, so this also works without the logon trigger. The uninstaller removes the registry value, and an update keeps it.

The close button of the main window hides it to the tray. **Close to tray** in SETTINGS, on by default, turns that off, and then the button quits the app. The page keeps the choice in `localStorage` and sends it to Rust with `set_close_to_tray` at each start.

While the main window is hidden in the tray, the app sets its WebView2 `MemoryUsageTargetLevel` to low, and sets it back to normal when the window opens. Scripts keep running, unlike with `TrySuspendAsync`, so readings and alerts go on. It lowers the private working set, not the committed memory.

Only one copy of the app runs (`tauri-plugin-single-instance`). A second start ends at once, and the running app shows its window, unless that start carries `--autostart`. An installed copy and a development build share the identifier, so quit one before you start the other.

### UI

The fields and event kinds the sensor service sends are recorded in `SensorService.Tests/Contract/`: a C# test keeps those files equal to what the service writes, and the UI tests read them.

`rules.js` is the one place that judges readings: the level of each temperature, fill, battery and drive value, the battery care advice, the network and Wi-Fi verdicts, the power-limit ratio, which sensors count as heat, what a snapshot has that needs attention (and which of it the System log and the pages list), the power mode names and which network adapters are virtual. It is pure, so the pages pass in the limits of the user and decide the words and colors. The main window and the overlay load it first, and `npm test` in `ui/` runs its tests in Node. `heat.js` counts since when a sensor has been at its limit and starts over after a gap in the readings; the alert, the heat banner and the heat log each hold a tracker and add their own waiting and merging. `samples.js` holds the time-stamped histories behind the charts. `ui.js` holds the small helpers that several pages share: building an element, marking a button as selected, the speed formats, the words for a refused or an old service, and the formats of a length of time, a date with a time and a count of times. `favorites.js` owns the pinned sensors: it keeps the "hardware|type|name" keys in `localStorage` through an injected store and resolves them against a snapshot, and the Sensors and Overview pages read them through `App`. `connection.js` decides when the offline overlay appears and when the connection warnings show, from injected timers and callbacks; `main.js` keeps the texts, the status line and the focus moves. `prefs.js` owns the preferences in `localStorage`: the temperature unit and its display helpers, and the Limits with their defaults, validation and saving; its storage is passed in, so its tests run in Node. The terms are defined in `GLOSSARY.md`.

`link.js` is the one place that talks to the service, and the main window and the overlay each make one link. It connects to the WebSocket and, after a disconnect, retries after 1 to 5 seconds (the delay grows by 0.5 s per attempt). A page says what it needs with `need` (programs, network, power limits, frame rate) and names itself as the owner; the link sends the on command when the first owner asks and the off command when the last one lets go, and asks again after a reconnect. It also reads `/system`, once for all pages until a refresh, and `/events`. `main.js` shows the connection state. Each snapshot goes to `Pages` and to the parts that belong to no page: the tray tooltip, the alerts, the heat banner, the power mode, the status line and mini mode. Only a new snapshot feeds the alerts and the banner; a redraw paints what they already decided. `theme.js`, `mini.js` and `shortcuts.js` hold the theme, mini mode and the keyboard shortcuts. `main.js` builds `App`, the context the page scripts read their shared names from instead of relying on classic-script globals. `settings.js` owns the Settings dialog (its tabs, field messages and controls) and exposes `Settings.open()` and `Settings.paintThermal()`, while `openSettings()` stays a global for the Stats page. `commands.js` is the one place that names the Rust commands and events the pages use.

`pages.js` owns the pages: one table gives their order, number keys, tabs and panels, and it opens them, remembers the open one and tells each when to work. A page file registers its hooks with `Pages.add`: `collect` receives every snapshot, so history and statistics are recorded also while another page or the tray is showing, and `draw` runs only while the page is open and the window can be seen and is not in mini mode. `show` and `hide` are the other hooks. The code builds DOM nodes with `createElement` and `textContent` and never assigns `innerHTML`. The window has no native frame. `index.html` draws its own title bar (drag region plus minimize, maximize and close buttons that call the Tauri window API), and the page scrolls inside `#scroller`, below the title bar and the row of pages, so the scrollbar starts under both. Closing the window hides it to the system tray instead of exiting. The tray icon shows a tooltip with the CPU and GPU temperatures, and its menu has Show and Quit. When a CPU or GPU temperature or the GPU hotspot stays at or above its limit for the alert delay in Settings (10 seconds by default), the UI asks the Rust side for a desktop notification (cooldown 10 minutes per sensor). The UI keeps every temperature in degrees Celsius and converts only for display (Celsius or Fahrenheit). The theme (auto follows the system, or dark, or light), FX, alerts, unit, limits, chart range, tab, sort, pinned sensors and network filter preferences go to `localStorage` inside `try/catch`, so the app still renders when storage is blocked.

The temperature charts keep one hour of history (one sample per second, in memory only), and show the last 1 minute, 10 minutes or 1 hour with the warm and hot limit lines and a min, average and max caption. Diagnosis keeps its own six hours of readings and Stats the last five minutes of network speed, also in memory only. When a CPU or GPU temperature or the GPU hotspot stays at or above its limit for 30 seconds, a banner appears with Snooze and Dismiss buttons.

The window has a title bar and a pinned row of pages. The title bar carries the read only status (service link, Lenovo power mode, alerts, clock) and the window controls. The pinned row holds the pages as one joined control (Overview, Programs, Stats, Hardware, Diagnosis, Care, then Overlay set apart, with a gap between Stats and Hardware) and the MINI and SETTINGS buttons. The status summary line sits under it and scrolls with the content, which on Overview shares its row with the chart range. Keys 1 to 7 open the pages in that order, and on a tab the arrow keys, Home and End move along them. `focustip.js` shows a title explanation beside an element reached with the keyboard. A focusable element in the title bar carries `data-tauri-drag-region`, or it would stop the window drag.

Overview (`overview.js`) shows the panels. Care (`care.js`) holds the maintenance tips as data, each with its sources; a link opens through the Rust command `open_source`, which accepts only HTTPS addresses on the listed hosts. Diagnosis (`diag.js`) records the heat history in `localStorage` (key `heatlog`, 500 entries); `heathistory.js` owns that history for both Diagnosis and Care, so they read the same validated entries. Diagnosis shows `/events` (Windows problems and restart/shutdown history), and keeps one reading per second for 6 hours in memory with `recording.js` for the CSV export, which the Rust command `save_file` in `exports.rs` writes to the Downloads folder. `savedfile.js` owns saving a file to Downloads and showing its folder, for both the CSV export and the report. `diagnosisview.js` joins Findings, Symptoms, Timeline and Report into what the Diagnosis panels draw and the report writes. `diagsource.js` reads the Event Log and the flight records for the chosen period through the link. Programs (`programs.js`) lists every running program with its CPU, memory, GPU, disk and network use in a table that can be sorted and filtered, measured only while its page is open; `Programs.view` decides what the page shows for each snapshot, and the page only draws it. Each row has a small button that calls the Rust command `open_file_location` (`location.rs`): Rust looks up the paths from the process IDs, keeps only files whose name matches the program, opens Explorer with the first one selected and returns only the number of distinct folders, so a path (which contains the user name) never reaches the page. Stats (`insights.js`) shows power and energy, GPU limits, the network, drive health from the SMART sensors in `hardware`, and session statistics; its pure accounting (energy, limit time, drive counters, learned power and network history) lives in `ledger.js`, and the page keeps the storage and draws what the ledger's view returns. Hardware (`hardware.js`) holds two sections, one at a time: Sensors (`detail.js`) and Machine (`system.js`, the facts from `/system`, read only while Machine is shown). A section file registers its hooks with `Hardware.add`. Overlay (`overlayui.js`) configures the game overlay. Sensors lists every sensor in `hardware`, grouped by hardware and sensor type with value, minimum and maximum, a filter box, and expand and collapse controls. It sorts by default order, name, value, min or max (from the dropdown or by clicking any column header), hides virtual and idle network adapters on request, and has a Reset min/max button that sends `reset-minmax`. Every row-based table across the pages supports clicking a column header to sort ascending or descending. It refreshes only the sections that are open.

The Windows checks on Diagnosis do not use the sensor service. `checks.js` draws a button per check and sends only its id to the Rust command `run_check` (`checks.rs`), which holds the fixed PowerShell commands; none of them repairs anything. A check that needs administrator rights starts a second PowerShell through the Windows permission prompt, which sends its output back through a named pipe with a random name. Text output is shown on the page, with the user folder name replaced. The battery, power and Wi-Fi reports can name the computer and its parts, so they open in the browser and are not shown in the app. `checks.rs` decides the result from the exit code and output in a pure function, so those decisions are tested without running the tools of Windows.

`ds-tokens.css` is generated from the NeonNet design system (`neon-design-system`) and must not be edited by hand. `tokens.css` holds only the values that system does not define.

Tauri embeds the frontend files at compile time, so a frontend change in a release build requires a new build. `npm run dev` in `ui/` instead serves `ui/src` from `dev-server.mjs` on `http://localhost:1420` and reloads the window when a file changes.

## Interface

| Endpoint | Behavior |
|---|---|
| `ws://127.0.0.1:47821/ws` | Sends the latest snapshot on connect, then one every 1000 ms. |
| `GET http://127.0.0.1:47821/snapshot` | Returns the latest snapshot as JSON. |
| `GET http://127.0.0.1:47821/system` | Returns the System page data: device, firmware, Windows, processor, graphics, memory modules, drives, volumes, network adapters and battery. It is read from WMI and the registry once in the background when the service starts (about 0.2 s, its parts at the same time) and kept. `?refresh=1` reads it again. The response carries `Access-Control-Allow-Origin` for an allowed origin, because the app fetches it. Serial numbers and the user name are not read. |
| `GET http://127.0.0.1:47821/events?days=30` | Returns the Windows Event Log entries of the last 1 to 90 days for the Diagnosis page (`EventHistory.cs` and `PowerHistory.cs`): `events[]` (hardware errors, blue screens and shutdowns without warning, graphics driver and drive errors, low memory with the programs using most, services that stopped, processor speed limited by the firmware and failed updates), `changes[]` (successful Windows updates, without Defender definitions and Store apps, and display driver packages from the driver store), `programs[]` (crash and not-responding counts per program), `powerEvents[]` (restarts and shutdowns with cause and initiating program, including Windows Update and unexpected shutdowns) and `failed[]` (logs that could not be read). At most 500 entries of each kind are read, the reads run at the same time, and the answer is kept for a minute (5 seconds with `?refresh=1`). Folder paths, computer names and user names are left out. It carries `Access-Control-Allow-Origin` like `/system`. |
| `GET http://127.0.0.1:47821/flight` | Returns the flight records, newest first: `records[]` of `{ start, end, samples[] }`. A sample has `t` in ms and, when the reading exists, `cpuTemp`, `cpuLoad`, `cpuClock`, `cpuPower`, `cpuFan`, `gpuTemp`, `gpuHotspot`, `gpuLoad`, `gpuPower`, `gpuClock`, `gpuFan`, `vramUsed`, `ramLoad`, `throttle`, `battery`, `ac`, `mode`. |
| WebSocket text `fps-on`, `fps-off` | Starts or stops PresentMon for this connection. Frame data appears in `fps` while at least one connection wants it. |
| WebSocket text `procs-on`, `procs-off` | Starts or stops the program ranking for this connection. `processes` appears in the snapshot while at least one connection wants it. |
| WebSocket text `programs-on`, `programs-off` | Starts or stops the full program list for this connection. It also starts the scan, so it needs no `procs-on`. `processes.all` appears while at least one connection wants it. An older service ignores it. |
| WebSocket text `net-on`, `net-off` | Starts or stops the network probe for this connection. `network` appears in the snapshot while at least one connection wants it. |
| WebSocket text `limits-on`, `limits-off` | Starts or stops reading the power limits for this connection. `limits` appears in the snapshot while at least one connection wants it, refreshed every 5 s. |
| WebSocket text `reset-minmax` | Resets the minimum and maximum of every sensor, including the Lenovo EC and ACPI values the service tracks itself. |

The allowed origins are the empty origin (non-browser clients), `tauri://localhost`, `http://tauri.localhost`, `https://tauri.localhost` and `http://localhost:1420`.

```
Snapshot { ts, cpu, gpu, ram, storage[], battery?, powerMode?, hardware[] }
cpu     { name, load, tempC, fanRpm, clockMHz, powerW, coreLoads[] }
gpu     { name, load, tempC, hotspotC, vramTempC, fanRpm, powerW, coreClockMHz,
          memClockMHz, vramUsedMB, vramTotalMB, pcieRxMBs, pcieTxMBs }
ram     { loadPct, usedGB, availableGB }
storage { name, tempC, usedPct, lifePct, readMBs, writeMBs, activityPct }
battery { levelPct, rateW, degradationPct, designedWh, fullWh }
hardware[] { name, type, sensors[] { type, name, value, min, max } }
```

`gpu.throttleMask` is the NVIDIA clock throttle reason mask from `nvml.dll` (0x4 power limit, 0x8 hardware slowdown, 0x20 heat limit, 0x40 hardware heat limit, 0x80 power brake), or absent without an NVIDIA driver. `processes` holds the top ten programs by CPU, private memory and GPU, summed over all processes of a program, read every 3 s while requested (`ProcessSampler.cs`): CPU time and private memory from one `NtQuerySystemInformation` call (`SystemProcesses.cs`), GPU time from the raw Windows performance counters; `ProgramRanking.cs` turns the rows into rates and rankings. `processes.all` is sent only while a connection asked with `programs-on` and lists every running program, not only ten: `name`, `count`, `cpu` (percent of the whole CPU), `memMB`, `gpu` (percent), `diskMBs` (read and write together), `netPerSecond` (down and up together, in bytes) and `pids` (the process IDs of the program, biggest private memory first, at most 64; only `processes.all` carries it). Traffic below the limits of the top lists counts as zero; `diskMBs` and `netPerSecond` are left out when Windows refuses the trace. On the test machine it lists 148 programs and adds about 14 KB to each snapshot. The Programs page uses it, and falls back to merging the top ten of each measure for a service that does not send it. The top ten lists stay as they are for the Stats page. `processes.disk` holds the ten programs that moved the most data to and from the drives in the last interval (read and write in MB/s, plus the totals in MB since the list was requested), from the kernel's disk events. `processes.net` holds the ten programs that moved the most data over TCP and UDP in that interval (down and up in bytes per second), from the kernel's network events, without traffic that stays on the machine and without packet headers; a VPN can count the same data for the program and for itself. Both come from one ETW session (`KernelTracer.cs`, named `LOQMonitorDisk`) that exists only while requested, and `ProgramTraffic.cs` adds the processes of a program together and ranks them. `disk` and `net` are null when Windows refuses the trace, and are written even then, so the app can tell this from an older service that sends no field. The per-process I/O counters are not used for this, because they also count pipes, network and cached reads. `network` (`NetProbe.cs`, every 2 s while requested) holds the Wi-Fi link from the Windows WLAN API (`wlanapi.dll`: network name, signal quality in percent, link speed, standard, channel, band when known), the wired link (`ethernet`: adapter name and link speed, plus `onCable`) when the default route is on Ethernet, and ping statistics (now, average, jitter and loss over the last 30 replies) to the default gateway and to the first IPv4 DNS server of the same connection. It never contacts a host the machine does not already use. `limits` holds the CPU sustained, short-term and peak power limits and the CPU temperature limit from the Lenovo firmware, and the GPU enforced power limit and slowdown temperature from NVML. `battery.acOnline` and `battery.charging` come from the Windows battery status. `/system` also returns `powerModes`, the default limits of each Lenovo power mode. `powerMode` is the Lenovo power mode: 1 Quiet, 2 Balanced, 3 Performance, 224 or 255 Custom. `hardware` carries every sensor (about 17 KB per snapshot on the test machine), so the Sensors section needs no second request. `min` and `max` for the Lenovo EC and ACPI groups are tracked by the service since it started.

The records in `SensorService/Snapshot.cs` define this schema. A numeric field is absent when its sensor has no value, and the UI then shows `--`.

## Design decisions

| Decision | Reason |
|---|---|
| Tauri v2 for the UI | It renders with the WebView2 runtime installed on Windows and bundles no browser engine. |
| Plain HTML, CSS and JavaScript | The app has few screens, so a framework and a frontend build step add nothing. |
| Separate service and UI processes | Only the service needs administrator rights, so the UI runs without them. |
| WebSocket on loopback | Further clients, such as an overlay, can read the same stream without changes to the service. |
| Everything in the snapshot | The Sensors section reads `hardware` from the same stream, so the service has one output path and no extra endpoint. |
| Custom title bar and tray | The window looks like the NeonNet design and keeps running in the background for notifications. |
| Port 47821 | Port 8765 is in use by another program on the development machine. |
| CPU temperature from the Lenovo EC first | LHM returns 0 for CPU temperature on the test machine (see `docs/SENSORS.md`), while the EC value works. |
| Read-only service | No endpoint changes fan or power settings. |
| Origin allowlist | A web page in a browser cannot read the stream through `ws://127.0.0.1`. |

## Updates

The Tauri updater plugin (`tauri-plugin-updater`) does the work. `ui/src/updater.js` calls `check()` eight seconds after start, and again from SETTINGS on request. The plugin reads `latest.json` from the latest GitHub Release, compares the version, and verifies the downloaded installer against the public key in `tauri.conf.json` (`plugins.updater.pubkey`) before it runs it. The installer runs in passive mode and needs administrator rights.

Before it copies files, the installer stops the sensor service, because the running service locks its files. After the copy, the hook registers the scheduled task again with `install-service.ps1 -Update`, which keeps the sign-in choice of the existing task. Publishing a release is described in `RELEASING.md`.

## Security

- The listener binds to `127.0.0.1`, so the network cannot reach it.
- Every request is checked against the origin allowlist.
- The app CSP is `default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src ws://127.0.0.1:47821 http://127.0.0.1:47821`.
- The service ignores incoming WebSocket messages except a close frame and the text messages `reset-minmax`, `fps-on`, `fps-off`, `procs-on`, `procs-off`, `programs-on`, `programs-off`, `net-on`, `net-off`, `limits-on` and `limits-off`, which restart min and max tracking or ask for frame and program data. No message changes a hardware or power setting.

## Build and run

Build the service into a separate folder, because a running administrator process locks the files in its own output folder. To update an installed service, build into `SensorService\out2`, stop the task, copy the files over `out`, and run `scripts\install-service.ps1` from an administrator shell.

```powershell
dotnet build SensorService -c Release -o SensorService\out
# first install: run scripts\install-service.ps1 as administrator

cd ui
npm install
npx tauri build --debug --no-bundle
# output: ui\src-tauri\target\debug\app.exe

# development with live reload (from an interactive terminal; non-interactive/background
# agent shells hide the spawned GUI window while holding the single-instance lock, so in
# that case start `node dev-server.mjs` and launch `src-tauri\target\debug\app.exe` on
# the interactive desktop instead)
npm run dev

# tests
npm test
dotnet test ..\SensorService.Tests
```
