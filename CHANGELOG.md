# Changelog

This file follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.11.0] - 2026-12-17

### Added

- **SETTINGS > General > Close to tray** chooses what the close button does. It is on by default. When off, the button quits the app, so no alerts are raised until you open it again.
- **SETTINGS > About** has buttons that open the project on GitHub and report a problem.
- **STATS > Network** shows an Ethernet block (adapter and link speed) next to the Wi-Fi block. When a laptop is on both, the app measures through the cable, and until now it showed only the Wi-Fi link.
- **PROGRAMS** has an *Open file location* button on each row. It opens Explorer with the program's file selected, and says so when the program runs from more than one folder. It needs the new sensor service.

### Changed

- In Settings, the **Power & Updates** tab is now **About**. The electricity price and currency moved to **General**, and the keyboard shortcuts switch moved to **Shortcuts**.
- The app holds less RAM while it sits in the tray: it asks WebView2 for its low memory target and returns to normal when the window opens. Readings and alerts keep running.
- The Diagnosis page loads the Event Log about five times sooner: the service runs its reads at the same time.
- The System page opens at once: the service reads it when it starts, and the read now takes about 0.2 s instead of about a second, mainly because the network adapters come from a faster source.
- The Insights tab's program scan reads GPU use directly from the performance counters instead of through WMI, which takes a few milliseconds instead of about 50.

- **PROGRAMS** is easier to read and use:
  - The rows keep their order while the pointer or keyboard is on them, so a row no longer moves away from a click. The numbers still update.
  - Zeros are dimmed.
  - Programs with equal values are ordered by memory.
  - The title shows how many programs are listed.
  - The open-location button is a faint folder icon that brightens on its row.
  - In the table, Tab stops once and the arrow keys move between rows.
  - GPU shows one decimal, like CPU.
  - Escape empties the filter.
  - The table fits a narrow window.

- The temperature charts and the network chart show only readings from the chosen time, so "last 10 min" no longer includes readings from before the laptop slept.

### Fixed

- The System log on Overview no longer says all sensors are normal while the GPU is slowed by its heat limit.
- A heat alert and the heat banner wait their full delay again after the laptop sleeps or the sensor service disconnects, instead of counting the gap as hot time.
- Changing the unit or theme while the sensor service is stopped can no longer raise a heat alert from old readings.
- Turning notifications off and on again no longer leaves a heat alert stuck or fires it at once.
- Battery health shows `--` instead of 100 % when the laptop does not report it.
- The app reconnects after a brief error in the sensor service, instead of staying disconnected until the service restarts. It needs the new sensor service.
- The sensor service answers only requests from this computer, even when another computer on the network sends them with a local address. It needs the new sensor service.
- A web page can no longer make the sensor service re-read the System page or the Event Log over and over. It needs the new sensor service.
- Leaving the Overlay page while it waits for a new hotkey stops waiting, so keys work again on other pages.
- **DIAGNOSIS** no longer warns "Event Log access limited" on every load when every log was read.
- The battery advice "Plug in soon" no longer appears when Windows does not say whether the charger is connected.
- Leaving **PROGRAMS** while a scan runs can no longer break the program list. It needs the new sensor service.
- The program list can no longer bring back readings older than the ones already shown. It needs the new sensor service.
- Leaving **STATS > Network** no longer keeps old Wi-Fi and ping readings in the data the service sends. It needs the new sensor service.
- Showing the game overlay for the first time from the tray menu or the hotkey can no longer freeze the app. Two quick presses of the hotkey now show and then hide the overlay.
- A sensor that Windows does not report shows `--` instead of 0 °C, 0 RPM or 0 W, and an ACPI zone that reads 0 no longer shows −273 °C. It needs the new sensor service.
- The Windows battery charge and discharge rate is no longer lost when Windows reports it as unknown. It needs the new sensor service.
- The flight recorder keeps recording when it cannot rename its old file. It needs the new sensor service.
- A Wi-Fi 6E or 7 link on a low channel no longer shows as 2.4 GHz; the band is left out when it is not known. It needs the new sensor service.
- The sensor service no longer holds on to memory for frame-rate and program-traffic data of programs that have closed. It needs the new sensor service.
- An error from the sensor service no longer shows file paths, which can contain the user name. It needs the new sensor service.
- The overlay sits exactly in its corner on a second display with a different scale.
- Cancel stops the speed test at once, also during its first request or a ping.
- The Windows checks delete their report files from the temp folder, show error text from Windows correctly on non-English systems, and keep non-ASCII Wi-Fi names.
- An automatic update no longer stops on a message box or waits forever on the PawnIO driver install. Uninstalling stops the sensor service even when its uninstall script fails.
- The sensor service task is registered for the signed-in user, also when an administrator's password was typed at the install prompt.
- **SETTINGS**: a temperature limit is saved when you leave the field or press Enter, instead of on every key, and a saved limit that is out of range falls back to its default.
- **SETTINGS > About**: an update that installed without restarting the app can be installed again instead of staying on "Installing…".
- **PROGRAMS**: a sort chosen with the keyboard applies at once, reopening the page shows the current order, and a late *Open file location* result no longer shows after you leave. A failure now says the program may have closed, instead of always blaming Windows.
- On **PROGRAMS**, `/` and `F` focus the program filter instead of switching to Hardware.
- **HARDWARE**: two drives or sensors with the same name no longer share values or open together, a pinned sensor whose name contains `|` keeps its pin, and the star you pressed keeps the focus.
- The "written today" amount of a drive no longer resets when the drive order changes, and two drives of the same model get separate findings.
- **STATS > Network** shows `--` for a Wi-Fi reading that is missing, instead of "null %" or "Weak".
- **HARDWARE > Machine** leaves out missing threads and cache sizes instead of showing "undefined threads" or "L3 0 MB".
- Notices can be read and closed while Settings is open.
- The game overlay keeps an error on screen until its cause is gone, and the arrow you pressed keeps the focus when you reorder its readings.
- Mini mode no longer ends up the wrong size after two quick switches.
- The open-location folder icon on **PROGRAMS** is easier to see.

## [0.10.0] - 2026-12-14

### Added

- The Diagnosis page now reads more of the Windows Event Log: Windows running low on memory (with the programs using most), Windows services that stop unexpectedly, the firmware limiting the processor speed and updates that failed to install.
- A **TIMELINE** panel merges problems, Windows updates, graphics driver installs and heat history by time, and a finding says when a problem was first seen shortly after such a change.
- A row of symptoms above the findings (shuts down, slow, crashes, too hot, battery, internet, storage) shows the findings and checks that fit.
- A Windows check now shows **Passed** or **Problem found** when its answer says so clearly, and keeps that verdict with its date. A desktop notification says when a check finishes, unless notifications are off in Settings.
- **SAVE REPORT** writes the findings, check verdicts and timeline to a text file in Downloads, without serial numbers or the user name.
- A **FINDINGS** panel at the top of the Diagnosis page lists what needs attention, worst first, with the evidence and a next step: blue screens and sudden shutdowns, hardware, graphics driver and drive errors, programs that keep crashing, heat history, drive health and battery wear.
- The sensor service keeps the last 10 minutes of readings of each past run on disk, also while the app is closed, so a blue screen or sudden shutdown can show the temperatures, load and power from just before it. The readings hold no program names, serial numbers or user name.
- A **SPEED TEST** panel in the Network section of Stats measures download, upload, latency and jitter against Cloudflare's nearest edge over six connections at once, with a Mbps/MB/s switch and a cancel button while it runs. It starts only when you click it, shows your public IP address (hidden together with the other network addresses), and tells you how long to wait when Cloudflare limits your connection.
- Diagnosis tables now allow selecting and copying text directly, and each row in **Windows Problems**, **Programs that crashed or stopped responding**, and **Restart and Shutdown History** has a **COPY** button that copies a search-ready summary including the Event ID, source, or exception code.
- User-facing error alert and toast notifications across the main window and game overlay for caught errors, failed sensor-service API requests, Tauri command failures, storage/parsing issues, and unexpected runtime errors or rejections, with deduplication and dismiss controls.

### Changed

- The network chart, its current readings and its peaks now show Mbps by default, the unit providers sell a line in. The Mbps/MB/s switch on the speed test card changes them back to MB/s.
- The Programs page shows the last list at once when you return to it, while the new numbers are measured.
- The first numbers on the Programs page arrive sooner, mainly on a busy machine: CPU and memory are now read from Windows directly instead of through WMI.

## [0.9.1] - 2026-12-12

### Changed

- Opening the Programs page now shows program measures in under a second instead of waiting 3–4 seconds for the first periodic scan.

### Fixed

- The `ALERTS OFF` indicator in the title bar now hides when desktop notifications are enabled instead of staying visible.

## [0.9.0] - 2026-12-11

### Added

- Diagnosis has a **Windows Checks** card with a button for each of these tools of Windows: battery report, power
  waste report, sleep and wake, drive health, file system (`chkdsk`), Windows files (`sfc`), Windows image (`DISM`),
  update storage, update history, antivirus, startup programs, device drivers, internet, Wi-Fi report and memory
  test. They only check and repair nothing. The app runs them
  itself, without the sensor service, and Windows asks for permission for those that need administrator rights.
  A **COPY** button on a result copies its text.
- A change of theme is animated: the new theme grows as a circle from the button you click, or from the middle of the
  window when you press **T** or Windows switches the theme. It switches at once when visual effects are off or Windows
  is set to show fewer animations.
- Diagnosis now includes a **Restart and Shutdown History** card from the Windows Event Log (`User32` event 1074,
  `Kernel-Power` 41, and `WER-SystemErrorReporting` 1001), showing when the laptop restarted or shut down, the cause
  (such as Windows Update, user action, application, or unexpected shutdown/blue screen), and the initiating program.
  Requires the updated sensor service.

### Changed

- The CPU card's per-thread load bars now show a faint full-height track (the 100 % level), and each bar names its thread and load in its tooltip and for screen readers.
- Overview fits a short window without scrolling: its cards use less padding, the rows sit closer together and the RAM, VRAM and battery cards follow their content, so Storage and System Log stay in view with two or three drives. No reading is made smaller.
- The Windows Checks list keeps its RUN buttons quiet until a check is running or has a result, and shows ADMIN as a small tag; Care advice is sorted by urgency and labelled ACT NOW, SOON or TIP.
- Each group of page tabs has its own colour: cyan for Overview, Programs and Stats, pink for Hardware, Diagnosis and
  Care, and mint for Overlay. A dim stripe along the top of a closed tab shows its group, and the open page carries the
  colour in its panels, section pickers, buttons, focus rings and scrollbar.
- The bars are animated: the highlight of the page tabs slides to the page you open, section pickers fill from the
  left, and every button lifts and glows on hover and shrinks on press. The movement is off when Windows is set to
  show fewer animations.
- All table-based layouts across Overview, Stats, Hardware (Sensors and Machine), and Diagnosis now have clickable
  column headers to sort ascending or descending.
- Settings is now a tabbed dialog (General, Alerts, Power & Updates, Shortcuts) that fits the smallest window
  without scrolling. Theme and temperature unit are one-click choices, the checkboxes are NeonNet switches, and the
  Alerts tab draws the normal, warm and hot zones on a live bar. **SET ELECTRICITY PRICE** on Stats opens the Power
  tab with the price field ready, and **RESET LIMITS** moved into the Alerts tab.
- Settings gives clearer feedback: a field with a wrong value gets a red border, its message shows only on its own
  tab, **RESET LIMITS** says when the limits are restored, **CHECK NOW** is greyed out while it checks, and
  **Run at startup** says why it is unavailable outside the desktop app. The switches are a little taller and the
  text under the temperature bar is larger. An error shows beside **CLOSE**, so the settings above it do not move,
  and the dialog fades in and out.
- The electricity cost works for any currency. Pick one such as USD, EUR or IDR and the amount is written the way
  your system language writes it, or type your own symbol to show it before the number.
- Drop-down lists follow the theme instead of the Windows style, and the number fields in Settings no longer show
  spin arrows.
- Every scrollbar looks like the page's: a square thumb in the page colour, without arrow buttons.
- The game overlay shows download and upload speed the same way as Stats: from 10 MB/s upward the decimal is left out (12 MB/s instead of 12.0 MB/s).
- The synthwave grid floor is much quieter in the light theme: the grid lines are faint and the floor's edge and glow are softer. The dark theme is unchanged.
- Labels and buttons use larger text.

### Fixed

- On a wide window the two cards at the top of Stats > Power fill the row, and the Overlay page shows the display name on one line.
- The CSV export no longer puts a drive's temperature under another drive's name when the drives change during a
  recording. Each drive has its own column, empty on readings where it had no value.
- Stats starts a new day at local midnight instead of at 07:00 in UTC+7, and the second that crosses midnight now
  counts towards the new day.
- The light theme's scanlines are fainter, so 1px dividers and text read clean, and unselected buttons and pickers keep a visible outline in both themes.

## [0.8.0] - 2026-12-05

### Added

- The Programs page shows every running program in a table, with its CPU, memory, GPU, disk and network use.
  Sort by any column and filter by name. It replaces the ranking of one measure at a time and the limit of ten.
  This needs the new sensor service; with an older one the page shows the top ten of each column.

### Changed

- Programs is its own page, opened with key 2. Insights is renamed Stats and moves to key 3, with its power, network,
  storage and session sections.
- Detailed and System are now the Sensors and Machine sections of one Hardware page (key 4). Diagnosis, Care and
  Overlay move to keys 5, 6 and 7. A saved Detailed or System page opens Hardware.
- The page tabs are grouped: Overview, Programs and Stats, then Hardware, Diagnosis and Care, then Overlay.

### Fixed

- Bringing the window back from the tray no longer restarts the program measurement, so the programs on Stats
  are not empty for a few seconds, and Programs keeps updating with an older sensor service.

## [0.7.0] - 2026-11-30

### Added

- **SETTINGS > Startup** has a **Run at startup** option. When it is on, the app opens in the tray
  when you sign in to Windows and starts the sensor service.

### Changed

- Opening the app while it already runs shows its window. Before, a second copy started with its
  own tray icon.

## [0.6.0] - 2026-11-29

### Added

- Top programs can rank by disk: the programs moving the most data to and from the drives now, with reading and writing in the tooltip.
- Top programs can rank by network: the programs receiving and sending the most over TCP and UDP now, with both directions in the tooltip. Traffic that stays on the laptop is left out.
- Top programs lists five programs and shows up to ten with its new button. The Storage table of programs using the drives also goes up to ten.

### Changed

- Every page has a clearer order: larger card titles, quieter sub headings, and long explanations set below the data in small muted text.
- Pink and yellow now mark only a warm or hot reading. Card titles, card edges, chart lines and normal numbers use neutral colors or cyan.
- Cards are solid, so the background grid no longer shows through the text.
- The Overview storage card lists the drives in one table, and the GPU readings are split into heat and power, then clocks and PCIe.
- The Insights storage card is one table with a column for each drive, grouped under Data, Condition and Age.
- The network result is at the top of its card, and the GPU limits table appears only when a limit was hit.
- Each sensor group on the Detailed tab has one heading line, and the drive volumes on the System tab have their own heading.
- Insights shows one section at a time: programs, power, network, storage or session. The last one is remembered.
- Care names each source once at the foot of its card, instead of under every tip.
- A new network chart shows the last minute across its width, then widens up to five minutes.
- A drive without wear data no longer shows "--%", the status line is no longer cut off in a narrow
  window, the PCIe values keep apart, and the closing note on Care has its own background.
- In a narrow window the overlay preview sits above the choices and stays in view.
- Long drive, adapter and part names on the System tab wrap instead of being cut off.
- The System Log uses plain words.
- Footnotes are 12 px, and the RAM and VRAM cards keep one layout in a narrow window.
- Care shows one topic at a time, starting with the topic of the most urgent advice, with causes and remedies side by side.
- Insights lists five programs using the drives until you ask for all of them, and its footnotes are brief.

### Fixed

- When Windows refuses to measure disk activity, Insights says that the service needs administrator rights. It blamed an older sensor service before.

## [0.5.2] - 2026-11-29

### Fixed

- The system log marks RAM and video memory from 90 % as CRIT, like their cards and the summary, instead of WARN.

## [0.5.1] - 2026-11-27

### Changed

- Reset min/max on the Detailed tab shows "--" in both columns until the new values arrive, then fades them in.
- Every page judges a reading by the same rules.
- SSD remaining life is a warning at 20 % or less and critical at 10 % or less. The drive card no longer turns yellow at 80 %.
- An SSD temperature is a warning at 70 °C and critical at 80 °C, or earlier at the warning temperature of the drive. Care and Insights follow the same limits.
- The Overview summary, the system log and Care also report low drive life and low spare blocks.
- A full drive is a warning and no longer shows CRITICAL.
- The Detailed tab colors SSD temperatures by the SSD limits and leaves the warning and critical temperature rows uncolored.
- Adapters named "Local Area Connection" count as virtual on every page.

### Fixed

- The Size, Opacity and Corner radius sliders of the Overlay tab have names for screen readers.
- Reset session on the Insights tab asks for a second click, and a preset on the Overlay tab can be undone.
- A warm or hot value shows a mark beside its color on the drive cards, the GPU hotspot, the Detailed tab, mini mode and the overlay.
- The explanations that appeared only under the mouse also appear when reached with the keyboard.
- The tabs follow the arrow keys, Home and End, and Overview is announced as a tab panel.
- A program that connected to the sensor service and stopped reading could stop the sensor updates for the app, the overlay and the tray. Such a client is now disconnected after 10 seconds and does not hold up the others.
- The tooltip of the Overlay tab named key 5. The key is 7.
- The RAM status tag was cut off in a narrow window.
- Mini mode showed a scrollbar.
- The system log reported a Lenovo controller link also when no controller answered.
- Insights no longer blames an old sensor service alone when no power limits arrive: the laptop may not report them.

## [0.5.0] - 2026-11-26

### Added

- A Diagnosis tab.
- Heat history: when a CPU, GPU or GPU hotspot temperature passed its limit, how high it went, how long it lasted and the power mode. It is kept across restarts.
- Windows problems from the Event Log for the last 7, 30 or 90 days: hardware errors (WHEA), blue screens and shutdowns without warning, graphics driver and drive errors, and programs that crashed or stopped responding.
- Export of the sensor readings of the last 6 hours to a CSV file in the Downloads folder, with a decimal point or a decimal comma.
- A Care tab: what shortens the life of the battery, cooling, SSD and adapter and what helps, with a link to the source of each tip, and advice drawn from the current readings.
- The installer includes the MIT license of LOQ Monitor and the license texts of the software it ships.

### Changed

- Key 5 opens Diagnosis, key 6 opens Care, and the Overlay tab moved to key 7.
- The row of pages stays fixed, and the scrollbar starts under it.
- A tidier layout: Overview fits the default window without scrolling and keeps the CPU and GPU side by side in the smallest window, Settings keeps CLOSE in view, the program crash list starts with eight entries, and the Care cards fill their columns.

### Fixed

- The sensor service no longer stops on processors whose threads are named by core and thread, which is expected on Intel models with Hyper-Threading.
- On laptops with both a built-in AMD graphics processor and an NVIDIA GPU, the GPU panel uses the NVIDIA GPU.
- CPU power and the fallback CPU temperature are read on Intel processors.
- The window can be dragged by the status text in the title bar (service, power mode, alerts and clock).
- A sensor that reports infinity or no number no longer stops the service. The value shows as `--`.

The processor, graphics and sensor fixes are tested with simulated sensors, not on Intel or Radeon hardware.

## [0.4.0] - 2026-11-26

### Added

- A Storage card on the Insights tab: life left, total data written and read, data written this session and today, power-on hours, power cycles, spare blocks and temperature for each drive, from its SMART health report.
- A table of the programs using the drives, with reading and writing speed and the totals since the tab was opened.

### Changed

- The disk ranking moved from Top programs to the Storage card.
- Settings are saved and applied as soon as you change them. The Save and Cancel buttons are gone.

### Fixed

- Using a control in Settings or Help with the keyboard no longer closes the window.
- The disk ranking counted pipes, network traffic and cached reads as disk use, and could show tens of MB/s while the drives were idle. It now counts only data that goes to or from a drive.

## [0.3.0] - 2026-11-25

### Added
- A POWER LIMITS card on the Insights tab. It shows the CPU and GPU power and temperature against their limits (CPU from the Lenovo firmware, GPU from the NVIDIA driver) and a table of what each Lenovo power mode allows, with the active mode highlighted. The service reads the limits only while the Insights tab is open.
- The battery panel says whether the charger is connected and whether charging is paused.
- Not added, because this model does not expose them through WMI: the GPU mode switch, Battery Conservation Mode and Rapid Charge. See `docs/SENSORS.md`.
- A NETWORK card on the Insights tab. It graphs download and upload speed for the last five minutes, shows the Wi-Fi network, signal strength (with bars and a word), link speed, standard and channel, and measures ping to the router and the DNS server (now, average, jitter, loss). A verdict says whether the router connection looks good, is unsteady or has a problem, and explains the likely cause. The network name and addresses are hidden by default. The service reads the Wi-Fi link from the Windows WLAN API and pings only the router and DNS server it already uses, and only while the Insights tab is open.
- An INSIGHTS tab (key 2). TOP PROGRAMS ranks programs by CPU, memory, GPU or disk. POWER shows the current draw, the energy used this session and today, and an optional cost. With the charger plugged in it adds an estimate for the rest of the laptop, learned from the difference between the battery reading and CPU plus GPU while the laptop ran on battery, and marks the number with a tilde. GPU LIMITS says why the GPU is held back and for how long. THIS SESSION shows the lowest, average and highest values since the app opened.
- A chip next to the GPU temperature says when the GPU is held back (power limit, heat limit, power brake or hardware slowdown) and explains it on hover. A heat limit or hardware slowdown also appears in the status line.
- The battery panel shows the time left on battery, or the time to full while charging.
- SETTINGS has an electricity price and currency for the cost estimate.
- The service reads the GPU throttle reasons from NVML and ranks programs from the raw Windows performance counters. The ranking runs only while the Insights tab is open.
- A SYSTEM tab (key 4) with the facts about the machine: device and mainboard, BIOS and Secure Boot, Windows version and uptime, processor, graphics and driver, memory modules, drives and volumes, network adapters, and battery capacity and cycles. It can hide the host name, IP and MAC addresses, which is on by default, and COPY REPORT puts the page in the clipboard as plain text. The service reads Windows once and serves it at `GET /system`. Serial numbers and the user name are never read.

### Changed
- With visual effects on, the default, the window used about half a core while it had focus, because the moving grid ran as a 60 Hz CSS animation. A timer now steps it ten times a second and stops it on battery power. It uses about a tenth of that.
- A hot temperature chip blinks with a class flipped twice a second instead of a CSS animation, which cost about 6 points of CPU on the Overview.
- The program scan on the Insights tab skips GPU engines that were never used, which lowers the service CPU by about a quarter while the tab is open.
- The header is sorted by purpose. Read only status (service, power mode, alerts, clock) moved to the title bar, next to the window controls. Below it, the pages are one joined control in the order Overview, Insights, Detailed, System, with Overlay set apart because it is a feature and shows a dot while the overlay is on. MINI and SETTINGS are separate buttons with icons on the right. The status line moved under the pages and scrolls away, so only one row stays pinned. The keys 1 to 5 follow the new order.
- Layout pass over every page. The tabs stay in view while a page scrolls, and each page opens at its top. The history selector moved from the tab bar to the top of the Overview charts. The CPU and GPU panel titles lost their brackets to match the other panels. Tabs show their key in a tooltip.
- The Overlay page puts the preview and the appearance settings side by side, with the preview pinned while the settings scroll, and groups the settings into Placement, Look and Style. The page is a third shorter.
- On the System page paired cards share a height, and the battery sits next to the graphics card instead of leaving a gap.

## [0.2.0] - 2026-11-25

### Changed
- The window uses about one eighth of the CPU on the Overview tab (40 % of a core before, about 5 % now). The bars grow with `transform` and no longer animate, which stops the layout and GPU work that ran on every frame.
- The service reads the Lenovo values once per tick and refreshes the power mode, the ACPI zones and the battery power less often. One tick takes 159 ms instead of 260 ms. See `docs/PERFORMANCE.md`.

### Added
- FPS, frame time and 1% low readings in the game overlay, measured by PresentMon for the program that has the focus. The service starts PresentMon only while the overlay is visible and shows one of these readings. `scripts/get-presentmon.ps1` downloads it, and the release workflow adds it to the installer.
- More overlay settings: eight positions including top center, bottom center and the middle of each side, separate horizontal and vertical offsets, a choice of display, an accent color, three fonts, three spacings, a corner radius, a switch for status colors, and a list that sets the order of the readings.

## [0.1.2] - 2026-11-25

### Fixed
- The battery power was blank while the laptop ran on battery, because LibreHardwareMonitor leaves its rate sensor empty while discharging. The service now reads it from Windows (`BatteryStatus` in `root\WMI`), so the battery panel and the overlay show the drain in watts.

## [0.1.1] - 2026-11-25

### Added
- Auto update from GitHub Releases. The app checks at start, shows a banner when a newer version exists, and installs it on request. SETTINGS has an Updates group. Releases are built and signed by a GitHub Actions workflow when a version tag is pushed (see `docs/RELEASING.md`).
- The NSIS installer bundles the sensor service (self-contained), asks whether it starts at sign in, installs the PawnIO driver with winget when missing, and registers the scheduled task. `install-service.ps1` has a new `-NoAutoStart` switch.
- System tray icon with a Show and Quit menu and a tooltip with the CPU and GPU temperatures. The close button hides the window to the tray.
- Desktop notification when CPU or GPU temperature stays at 90 °C or more, or the GPU hotspot at 95 °C or more, for 10 seconds. An ALERTS button toggles it.
- `scripts/install-service.ps1` and `scripts/uninstall-service.ps1` register or remove a scheduled task that starts SensorService at logon with the highest run level.
- CPU clock and CPU package power in the CPU panel. Power needs the PawnIO driver (see `docs/SENSORS.md`).
- DETAILED tab next to OVERVIEW: every sensor (LibreHardwareMonitor, Lenovo EC, ACPI thermal zones, network) grouped by hardware with value, min and max, a filter box, and expand or collapse controls. The snapshot gains a `hardware` array.
- Plain-language hints in the Detailed tab: hover a sensor row, a hardware section, a group heading or a column title (`ui/src/help.js`).
- Temperature unit switch, degrees Celsius or Fahrenheit, in SETTINGS or with the U key. The service and all limits stay in Celsius.
- Pin sensors with the star in the Detailed tab. Pinned sensors appear in a Favorites section at the top of the Detailed tab and in a Favorites panel in Overview.
- Keyboard shortcuts (1, 2, /, F, T, U, M, S, ?) with a list in SETTINGS.
- Theme can follow the operating system. THEME now cycles AUTO, DARK and LIGHT, and AUTO is the default.
- Banner when the CPU, GPU or GPU hotspot stays at or above its limit for 30 seconds, with Snooze (30 minutes) and Dismiss.
- Chart range switch (1 minute, 10 minutes, 1 hour), warm and hot limit lines, and a min, average and max caption.
- Detailed tab: sort by default, name or value, a switch that hides virtual and idle network adapters, and a RESET MIN/MAX button. The service accepts the WebSocket message `reset-minmax`.
- Status chip next to each temperature (NORMAL, WARM, HOT) so state does not depend on colour alone.
- Tooltips on the CPU and GPU labels that explain each reading.
- SETTINGS dialog for the warm, hot and GPU hotspot limits and the alert delay, saved between launches.
- MINI button: a small always-on-top window with CPU, GPU and RAM, and a FULL VIEW button to return.
- Offline screen with START SERVICE (runs the scheduled task without elevation) and RETRY NOW.
- Lenovo power mode (Quiet, Balanced, Performance, Custom) in the top bar, read-only.
- Dev mode with live reload: `npm run dev` in `ui/`.

### Changed
- The game overlay uses a rounded card with a soft highlight, status colors for normal, warm and hot values, and a lighter halo in text-only mode. The preview shrinks to fit.
- SensorService runs without a console window and allows one instance.
- The UI text is in English.
- Overview layout: the large page title is replaced by a compact header (the brand stays in the title bar), and a summary under the tabs says whether anything needs attention. It always reserves two lines, so a longer message does not move the panels. The history range moved next to it.
- The bar under each temperature is now labelled LOAD and stays cyan. Bar colours carry status instead: cyan normal, green healthy battery, yellow high, pink critical. A full battery no longer shows as an alarm.
- RAM, VRAM, battery and drives show status chips (OK, HIGH, LOW, CRITICAL). Drive temperature now uses its own limits (70 and 80 degrees Celsius) in the card, the log and the summary. Only the temperature chips blink.
- Temperature charts scale to the data and always include both limits. Axis labels sit in a left gutter and no longer overlap the line.
- CPU and GPU cards are balanced: the per-thread load bars fill the free space, and secondary text is larger.
- Game overlay: a transparent, always-on-top window that ignores the mouse, so clicks pass through to the game. The new OVERLAY tab turns it on or off, picks what it shows from 22 readings in four groups (CPU, GPU, Memory, System), sets the layout (vertical list or horizontal bar), screen corner, distance from the edge, size, opacity, background and labels, and previews the result live. A global hotkey (default Ctrl+Shift+O, changeable) and a tray menu item show or hide it while a game has focus. It works over windowed and borderless fullscreen games. It cannot draw over exclusive fullscreen and does not show FPS.
- The top bar keeps only MINI and SETTINGS. Theme, visual effects, desktop notifications and the shortcut list moved into SETTINGS, which is now grouped into Appearance, Alerts and Keyboard. The T and U keys show a short message, and the bar shows ALERTS OFF while notifications are disabled.
- The browser right-click menu (Back, Reload, Inspect) is disabled. Text fields keep their menu so Paste still works.
- Accessibility pass against WCAG 2.2 AA: tabs report their selected state and control their panels, the toggle buttons report pressed state, panel titles are real headings, sensors in the Detailed tab are exposed as tables, the charts have a text summary, and the sustained-heat banner is announced once instead of every second.
- Click targets are at least 24 by 24 px, and the outlines of inputs and buttons reach 3:1 contrast against the page.
- The offline screen moves focus to START SERVICE and blocks the page behind it. Dialogs close when you click outside them.
- Single-key shortcuts can be turned off in SETTINGS.
- Labels are at least 11 px, as the design system requires.
- The window uses a custom NeonNet title bar and scrolls below it.

### Fixed
- The SHOW OVERLAY button did nothing, because the window was built on the main thread. The command is now async and reports an error when the window cannot be created.
- CPU clock and CPU package power are available. They need the PawnIO driver, which the installer now installs.

### Known issues
- Motherboard temperature and system fan speed always read 0 on the test machine.
- The sign of the battery charge and discharge rate is unverified.
- The game overlay does not draw over exclusive fullscreen games, and it shows no FPS.

See `docs/SENSORS.md` for the causes of the sensor issues.

## [0.1.0] - 2026-11-24

First release. Tested on a Lenovo LOQ 83JC (Ryzen 7 7435HS, RTX 4060 Laptop, Windows 11).

### Added
- SensorService, a .NET 8 program that runs as administrator and sends a JSON snapshot every 1000 ms over `ws://127.0.0.1:47821/ws`. `GET /snapshot` returns the latest snapshot.
- SensorProbe, a console tool that lists LibreHardwareMonitor sensors and Lenovo WMI classes.
- LOQ Monitor, a Tauri v2 desktop app that reconnects to the service automatically.
- CPU panel: temperature, total load, load per thread, fan speed.
- GPU panel: temperature, hotspot, VRAM temperature, load, power, core and memory clocks, fan speed, PCIe RX/TX throughput, VRAM used and total.
- RAM, VRAM and battery panels. The battery panel shows level, charge/discharge rate, health, and design and full-charge capacity in Wh.
- Storage panel with one card per disk: temperature, used space, remaining life, read and write speed.
- Temperature history charts (90 seconds) for CPU and GPU.
- System log panel with OK, INFO, WARN and CRIT lines derived from the thresholds in `docs/SENSORS.md`.
- NeonNet cyberwave design with Dark and Light themes, plus FX and THEME toggles that persist between launches.
- Application icon and logo in `ui/branding/`.
- Origin allowlist on the WebSocket and a Content Security Policy in the app.

### Known issues
- CPU clock and CPU power are unavailable.
- Motherboard temperature and system fan speed always read 0.
- The sign of the battery rate is unverified, and the Light theme has not been checked on screen.

See `docs/SENSORS.md` for the causes.

[Unreleased]: #
[0.1.0]: #
