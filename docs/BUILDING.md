# Build from source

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

To build the installer, run `npx tauri build --bundles nsis` in `ui`. The build signs the update package, so set `TAURI_SIGNING_PRIVATE_KEY` to your own key, or set `bundle.createUpdaterArtifacts` to `false` in `ui/src-tauri/tauri.conf.json`. [RELEASING.md](RELEASING.md) explains how a release is published.

## Project layout

| Path | Contents |
|---|---|
| `SensorService/` | The C# service that reads the hardware and serves snapshots |
| `SensorProbe/` | A console tool that prints raw sensor reads for diagnosis |
| `ui/src/` | The interface in plain HTML, CSS and JavaScript, without a bundler |
| `ui/src-tauri/` | The Rust shell: tray, overlay window, updater and installer hooks |
| `scripts/` | Service install, PresentMon download, release notes and license collection scripts |
| `docs/` | [Architecture](ARCHITECTURE.md), [sensors](SENSORS.md), [performance](PERFORMANCE.md) and [releasing](RELEASING.md) |
