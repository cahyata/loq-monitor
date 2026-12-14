<div align="center">

<img src="ui/branding/logo.png" alt="LOQ//NET Hardware Monitor" width="480" />

# LOQ Monitor

[![Latest release](https://img.shields.io/github/v/release/cahyata/loq-monitor?style=flat-square&label=Release)](https://github.com/cahyata/loq-monitor/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/cahyata/loq-monitor/ci.yml?style=flat-square&label=CI)](https://github.com/cahyata/loq-monitor/actions/workflows/ci.yml)
[![Build](https://img.shields.io/github/actions/workflow/status/cahyata/loq-monitor/release.yml?style=flat-square&label=Build)](https://github.com/cahyata/loq-monitor/actions/workflows/release.yml)
![Platform: Windows 11](https://img.shields.io/badge/Platform-Windows_11_x64-0078d4?style=flat-square)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=flat-square)](LICENSE)

A hardware monitor and game overlay for the Lenovo LOQ laptop, with a NeonNet cyberwave interface.

[Install](#install) • [Features](#features) • [How it works](#how-it-works) • [Build from source](#build-from-source) • [Troubleshooting](#troubleshooting)

</div>

LOQ Monitor shows what the CPU, GPU, memory, drives, battery and network are doing, including values that only the Lenovo embedded controller reports: CPU temperature, fan speeds, power mode and power limits. It only reads. It never changes fan, power or any other hardware setting.

> [!NOTE]
> The app is built and tested on one model: the Lenovo LOQ 83JC (Ryzen 7 7435HS, RTX 4060 Laptop, Windows 11). Other LOQ models, including those with Intel processors, are not tested. Some readings can be missing or wrong on them. [docs/SENSORS.md](docs/SENSORS.md) lists the source and status of each reading.

<div align="center">

<picture><source media="(prefers-color-scheme: light)" srcset="docs/images/overview-light.png"><img src="docs/images/overview.png" alt="Overview page with CPU and GPU temperature charts, per-thread load, memory, video memory, battery, storage and the system log" width="800" /></picture>

</div>

## Screenshots

Each picture follows the theme of the page you read it on. The app has a dark and a light theme, and follows Windows by default (press <kbd>T</kbd> to switch).

| Dark | Light |
|---|---|
| <img src="docs/images/overview.png" alt="Overview page in the dark theme" width="400" /> | <img src="docs/images/overview-light.png" alt="Overview page in the light theme" width="400" /> |

| Stats | Drive health |
|---|---|
| <picture><source media="(prefers-color-scheme: light)" srcset="docs/images/insights-light.png"><img src="docs/images/insights.png" alt="Stats page, Power section with power draw, energy used, GPU limits and the power limits of each power mode" width="400" /></picture> | <picture><source media="(prefers-color-scheme: light)" srcset="docs/images/storage-light.png"><img src="docs/images/storage.png" alt="Stats page, Storage section with life left, data written, temperature and age for each drive" width="400" /></picture> |

| Hardware (Machine) | Overlay settings |
|---|---|
| <picture><source media="(prefers-color-scheme: light)" srcset="docs/images/system-light.png"><img src="docs/images/system.png" alt="Hardware page, Machine section with device, firmware, Windows, processor, graphics and battery facts" width="400" /></picture> | <picture><source media="(prefers-color-scheme: light)" srcset="docs/images/overlay-light.png"><img src="docs/images/overlay.png" alt="Overlay page with a live preview, the choice of readings and the placement and look settings" width="400" /></picture> |

## Features

| Page | What you get |
|---|---|
| **Overview** | CPU, GPU, RAM, VRAM, storage and battery panels, temperature charts over 1, 10 or 60 minutes, the reason the GPU is held back, and the battery time left. |
| **Programs** | Every running program with its CPU, memory, GPU, disk and network use, in a table you can sort and filter. Measured only while this page is open. |
| **Stats** | Drive health, total data written and the programs using the drives. Power draw, energy and cost. CPU and GPU power limits per power mode. Network speed, Wi-Fi signal and ping, and a speed test you start yourself. Session minimum, average and maximum. |
| **Hardware** | Two sections. Sensors: every sensor grouped by hardware, with value, minimum and maximum, a filter and pinned favorites. Machine: device, firmware, Windows, processor, graphics, memory, drives, network and battery facts, with hidden addresses and a plain text report to copy. |
| **Diagnosis** | A summary of what needs attention, with the evidence and a next step for each finding, filtered by symptom if you like, and saved as a text report. The readings the service kept from just before a blue screen or sudden shutdown. A timeline of problems, Windows updates, graphics driver installs and heat. Buttons that run the diagnosis tools of Windows, such as the battery report, drive health and a system file check; they repair nothing. The times a temperature passed its limit. Hardware errors, blue screens, driver and drive errors and program crashes from the Windows Event Log, and a history of restarts and shutdowns with their cause. CSV export of the sensor readings of the last 6 hours. |
| **Care** | What shortens the life of the battery, cooling, drives and adapter and what helps, each tip with its source, plus advice drawn from the current readings. |
| **Overlay** | A click-through panel over your game with the readings you pick, including FPS, frame time and 1% low. Presets, order, position, display, size, color and font are adjustable. |

Also included:

- Desktop notifications when the CPU, GPU or GPU hotspot stays above your limits, and when a Windows check finishes.
- An option to start in the tray when you sign in (**SETTINGS > General > Startup**).
- A tray icon, a small always-on-top mini window, dark, light and system themes, and °C or °F.
- Settings that save as you change them.
- Updates from GitHub Releases that install only when you click.
- Keyboard shortcuts. Press `?` in the app for the list, and `Ctrl+Shift+O` anywhere to toggle the overlay.

## Install

1. Download `LOQ.Monitor_<version>_x64-setup.exe` from the [latest release](https://github.com/cahyata/loq-monitor/releases/latest).
2. Run it and approve the administrator prompt.
3. Choose whether the sensor service starts when you sign in.

The installer copies the app and the sensor service to `C:\Program Files\LOQ Monitor`, registers the service as a scheduled task, and installs the [PawnIO](https://github.com/namazso/PawnIO) driver with `winget` when it is missing.

> [!WARNING]
> The installer is not code signed, so Windows SmartScreen can warn you. Choose **More info**, then **Run anyway**.

To remove the app, use **Add or remove programs**. This also removes the service. PawnIO stays, because other tools can use it.

### Update

The app checks for a newer version a few seconds after it starts. Click **INSTALL AND RESTART** on the banner. To check by hand or to turn the check off, open **SETTINGS > Power & Updates**. An update keeps your sign-in choice for the service.

## Game overlay

Turn it on in the **Overlay** tab, from the tray menu or with `Ctrl+Shift+O`. FPS readings come from [PresentMon](https://github.com/GameTechDev/PresentMon), which measures the program that has the focus without injecting into it.

> [!IMPORTANT]
> The overlay is an ordinary window, so it appears over windowed and borderless fullscreen games only. It cannot draw over exclusive fullscreen.

## How it works

```mermaid
flowchart LR
    HW["Hardware, drivers<br/>and Windows"] --> S["SensorService<br/>C#, .NET 8, administrator"]
    S -- "WebSocket on 127.0.0.1:47821" --> A["App window<br/>Tauri 2, HTML, CSS, JS"]
    S -- "same stream" --> O["Game overlay"]
```

- **SensorService** reads the hardware once per second and publishes a JSON snapshot. It runs as a scheduled task with the highest run level, so it starts without a UAC prompt.
- **The app** draws the snapshot and runs without administrator rights.
- **Costly measurements** (frame rate, program ranking, disk and network activity, network probe, power limits) run only while a window asks for them. The Event Log is read only when the Diagnosis tab asks.

The service listens on the local machine only and rejects web pages from other origins. The network traffic the app itself causes is the update check against GitHub, while Stats is open, pings to your router and DNS server, and, only when you click **RUN SPEED TEST**, a speed test against `speed.cloudflare.com`. The test downloads and uploads up to about 400 MB, and Cloudflare sees your public IP address, which the card shows. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) describes the protocol and design decisions.

## Build from source

You need Windows 11, the [.NET 8 SDK](https://dotnet.microsoft.com/download/dotnet/8.0), [Node.js](https://nodejs.org/) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) (Rust and the Microsoft C++ build tools).

```powershell
git clone https://github.com/cahyata/loq-monitor.git
cd loq-monitor

# Build the sensor service and fetch PresentMon next to it
dotnet publish SensorService -c Release -r win-x64 --self-contained true -o SensorService\publish
.\scripts\get-presentmon.ps1 -Destination SensorService\publish

# Register the service (administrator shell)
.\scripts\install-service.ps1 -Exe .\SensorService\publish\SensorService.exe

# Run the app with live reload
cd ui
npm install
npm run dev
```

> [!CAUTION]
> `install-service.ps1` replaces the scheduled task of an installed copy. To go back, run the script again with the path of `service\SensorService.exe` in the install folder.

Add `-NoAutoStart` to register the service without the sign-in trigger. `scripts\uninstall-service.ps1` removes it.

To build the installer, run `npx tauri build --bundles nsis` in `ui`. The build signs the update package, so set `TAURI_SIGNING_PRIVATE_KEY` to your own key, or set `bundle.createUpdaterArtifacts` to `false` in `ui/src-tauri/tauri.conf.json`. [docs/RELEASING.md](docs/RELEASING.md) explains how a release is published.

## Project layout

| Path | Contents |
|---|---|
| `SensorService/` | The C# service that reads the hardware and serves snapshots |
| `SensorProbe/` | A console tool that prints raw sensor reads for diagnosis |
| `ui/src/` | The interface in plain HTML, CSS and JavaScript, without a bundler |
| `ui/src-tauri/` | The Rust shell: tray, overlay window, updater and installer hooks |
| `scripts/` | Service install, PresentMon download, release notes and license collection scripts |
| `docs/` | [Architecture](docs/ARCHITECTURE.md), [sensors](docs/SENSORS.md), [performance](docs/PERFORMANCE.md) and [releasing](docs/RELEASING.md) |

Third-party components are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). LOQ Monitor is an independent project and is not affiliated with Lenovo.

## Troubleshooting

| Symptom | What to do |
|---|---|
| The app shows **OFFLINE** | Click **START SERVICE**. If it still fails, read `service.log` next to `SensorService.exe`. |
| CPU power shows `--` | The PawnIO driver is missing. Run `winget install --id namazso.PawnIO` in an administrator shell, then restart the service. |
| A card says the sensor service is older than the app | Update LOQ Monitor, or register the service from the new install. |
| Motherboard temperature or system fan reads 0 | The test model does not report them. |
| No GPU mode, battery conservation mode or Rapid Charge | These were not found in the Lenovo WMI interface of the test model. |
| A reading is missing on your machine | Run `dotnet run --project SensorProbe` in an administrator shell and compare its output with [docs/SENSORS.md](docs/SENSORS.md). |
