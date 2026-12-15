<div align="center">

<img src="ui/branding/logo.png" alt="LOQ//NET Hardware Monitor" width="480" />

# LOQ Monitor

[![Latest release](https://img.shields.io/github/v/release/cahyata/loq-monitor?style=flat-square&label=Release)](https://github.com/cahyata/loq-monitor/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/cahyata/loq-monitor/ci.yml?style=flat-square&label=CI)](https://github.com/cahyata/loq-monitor/actions/workflows/ci.yml)
[![Build](https://img.shields.io/github/actions/workflow/status/cahyata/loq-monitor/release.yml?style=flat-square&label=Build)](https://github.com/cahyata/loq-monitor/actions/workflows/release.yml)
![Platform: Windows 11](https://img.shields.io/badge/Platform-Windows_11_x64-0078d4?style=flat-square)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=flat-square)](LICENSE)

### Find out why your Lenovo LOQ is hot, loud or dropping frames

A free, open source hardware monitor and game overlay, with a NeonNet cyberwave interface.

**[Download for Windows 11](https://github.com/cahyata/loq-monitor/releases/latest)**

[Why](#why-loq-monitor) • [Install](#install) • [Features](#features) • [How it works](#how-it-works) • [Build from source](docs/BUILDING.md) • [Troubleshooting](#troubleshooting)

</div>

## Why LOQ Monitor

Your fans spin up, the game starts to stutter, or the laptop shuts down on its own. Task Manager shows how busy it is, but not the CPU temperature, the fan speeds or the power mode, so you are left guessing. The Lenovo embedded controller knows all three. LOQ Monitor reads them and puts them next to everything else.

| When this happens | LOQ Monitor shows you |
|---|---|
| A game stutters or the frame rate drops | FPS, frame time, 1% low and temperatures over the game, and the reason the GPU is held back. |
| The fans get loud or the laptop gets hot | CPU temperature, fan speeds, power mode, temperature charts and the programs using the machine. |
| A blue screen or sudden shutdown | The readings from just before it, beside the errors and shutdown causes that Windows logged. |
| Something is wrong and you don't know where to look | A list of what needs attention, with the evidence and a next step for each finding. |
| You want the battery and drives to last | Drive life left, data written, and care tips with their sources. |

It is safe to leave running. LOQ Monitor only reads: it never changes fan, power or any other hardware setting. It does not read serial numbers or your user name, and its sensor service listens on your own computer only.

> [!NOTE]
> The app is built and tested on one model: the Lenovo LOQ 83JC (Ryzen 7 7435HS, RTX 4060 Laptop, Windows 11). Other LOQ models, including those with Intel processors, are not tested. Some readings can be missing or wrong on them. [docs/SENSORS.md](docs/SENSORS.md) lists the source and status of each reading.

<div align="center">

<picture><source media="(prefers-color-scheme: light)" srcset="docs/images/overview-light.png"><img src="docs/images/overview.png" alt="Overview page with CPU and GPU temperature charts, per-thread load, memory, video memory, battery, storage and the system log" width="800" /></picture>

</div>

## Screenshots

Each picture follows the theme of the page you read it on. The app has a dark and a light theme, and follows Windows by default (press <kbd>T</kbd> to switch).

| Stats | Drive health |
|---|---|
| <picture><source media="(prefers-color-scheme: light)" srcset="docs/images/insights-light.png"><img src="docs/images/insights.png" alt="Stats page, Power section with power draw, energy used, GPU limits and the power limits of each power mode" width="400" /></picture> | <picture><source media="(prefers-color-scheme: light)" srcset="docs/images/storage-light.png"><img src="docs/images/storage.png" alt="Stats page, Storage section with life left, data written, temperature and age for each drive" width="400" /></picture> |

| Hardware (Machine) | Overlay settings |
|---|---|
| <picture><source media="(prefers-color-scheme: light)" srcset="docs/images/system-light.png"><img src="docs/images/system.png" alt="Hardware page, Machine section with device, firmware, Windows, processor, graphics and battery facts" width="400" /></picture> | <picture><source media="(prefers-color-scheme: light)" srcset="docs/images/overlay-light.png"><img src="docs/images/overlay.png" alt="Overlay page with a live preview, the choice of readings and the placement and look settings" width="400" /></picture> |

## Features

| Page | What you get |
|---|---|
| **Overview** | CPU, GPU, memory, storage and battery at a glance, temperature charts up to 60 minutes and the reason the GPU is held back. |
| **Programs** | What each running program uses of CPU, memory, GPU, disk and network, and a button that opens a program's file location. |
| **Stats** | Drive health, power draw and energy cost, CPU and GPU power limits, network speed and a speed test. |
| **Hardware** | Every sensor with its minimum and maximum, and the facts about your machine as a report you can copy. |
| **Diagnosis** | What needs attention and what to do next, with errors, blue screens and restarts from the Windows Event Log. |
| **Care** | Tips to make the battery, cooling, drives and adapter last longer, each with its source. |
| **Overlay** | FPS, frame time, 1% low and the readings you pick, in a click-through panel over your game. |

Also included:

- Desktop notifications when the CPU, GPU or GPU hotspot stays above your limits, and when a Windows check finishes.
- An option to start in the tray when you sign in (**SETTINGS > General > Startup**).
- A tray icon with an optional close to tray (**SETTINGS > General**), a small always-on-top mini window, dark, light and system themes, and °C or °F.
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

The app checks for a newer version a few seconds after it starts. Click **INSTALL AND RESTART** on the banner. To check by hand or to turn the check off, open **SETTINGS > About**. An update keeps your sign-in choice for the service.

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

The service reads the hardware once per second with administrator rights. The app draws the readings and runs without them.

The service listens on the local machine only and rejects web pages from other origins. The network traffic the app itself causes is the update check against GitHub, while Stats is open, pings to your router and DNS server, and, only when you click **RUN SPEED TEST**, a speed test against `speed.cloudflare.com`. The test downloads and uploads up to about 400 MB, and Cloudflare sees your public IP address, which the card shows. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) describes the protocol and design decisions.

## Build from source

[docs/BUILDING.md](docs/BUILDING.md) explains how to build the app and the sensor service, and where each part of the code lives.

## Troubleshooting

| Symptom | What to do |
|---|---|
| The app shows **OFFLINE** | Click **START SERVICE**. If it still fails, read `service.log` next to `SensorService.exe`. |
| CPU power shows `--` | The PawnIO driver is missing. Run `winget install --id namazso.PawnIO` in an administrator shell, then restart the service. |
| A card says the sensor service is older than the app | Update LOQ Monitor, or register the service from the new install. |
| Motherboard temperature or system fan reads 0 | The test model does not report them. |
| No GPU mode, battery conservation mode or Rapid Charge | These were not found in the Lenovo WMI interface of the test model. |
| A reading is missing on your machine | Run `dotnet run --project SensorProbe` in an administrator shell and compare its output with [docs/SENSORS.md](docs/SENSORS.md). |

Third-party components are listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). LOQ Monitor is an independent project and is not affiliated with Lenovo.
