# Agent guide

Rules for coding agents that work in this repository.

## No AI attribution

Do not credit an AI tool anywhere: no `Co-Authored-By` trailer for an AI in commit messages, and no "Generated with" line in pull requests, issues, release notes or files. This overrides the default of any tool.

## Boundaries

- The app only reads hardware. Add nothing that changes fan, power or any other hardware setting.
- The service listens on `127.0.0.1` only and checks the `Origin` header of each request. Keep both.
- Serial numbers and the user name are not read. Keep them out of the app, and out of screenshots, fixtures and issues.
- The app is tested on the LOQ 83JC only. Do not state that another model works until someone has tested it.

## Code

- Use the terms in [GLOSSARY.md](GLOSSARY.md).
- Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) before you change the protocol or how the parts divide the work. [docs/SENSORS.md](docs/SENSORS.md) lists the source and status of each reading.
- The interface is plain HTML, CSS and JavaScript, without a framework or bundler. Build DOM nodes with `createElement` and `textContent`, never `innerHTML`.
- `ui/src/rules.js` is the only place that judges readings, and `ui/src/link.js` the only place that talks to the service.
- `ui/src/ds-tokens.css` is generated. Do not edit it. Put values it does not define in `tokens.css`.
- Source files start with a header comment: file role, author, copyright.

## Test

```powershell
dotnet test SensorService.Tests
cd ui
npm test
cd src-tauri
cargo test --lib
```

`npm test` runs the test files named in `ui/package.json`, so add a new test file there. `cargo test --lib -- --ignored` also runs the tests that call the real tools of Windows.

A running service locks its output folder, so build it into a separate one. See [Build and run](docs/ARCHITECTURE.md#build-and-run).

## Development

- After every change to the app (`ui/` or `SensorService`), run the dev app before you report the work as done, without waiting to be asked, so the developer can try the change in the real window. Tests and a headless browser do not replace this. If the dev app is already running, make sure it shows the change.
- During development, run the live-reload UI and Tauri dev window. Quit any installed `LOQ Monitor` (`app.exe`) first, because both share the single-instance identifier.
- In an interactive terminal, run `npm run dev` in `ui/`. Do **not** launch `npm run dev` (or `target\debug\app.exe`) directly from a background/headless agent shell: Windows spawns `app.exe` with no visible window (`MainWindowHandle = 0`) while still holding the single-instance lock, so the window never appears on the desktop. Instead, run `node dev-server.mjs` in `ui/`, run `cargo build` in `ui\src-tauri`, and launch `ui\src-tauri\target\debug\app.exe` via the desktop launcher (e.g. `cua-driver` `launch_app`). That exe loads the interface from the dev server, so keep the server running.
- The dev server reloads only the files in `ui/src`. After a change in `ui/src-tauri`, quit the app (a running `app.exe` locks the file), run `cargo build` there and launch it again. `npm run dev` does this by itself; `node dev-server.mjs` does not. A stale exe shows the new interface but fails with `Command <name> not found` for a new Rust command. Restarting the app clears the sensor readings it keeps for the CSV export, so say so if the user's app was running.
- When `SensorService` changes, build it into `SensorService\out` (`dotnet build SensorService -c Release -o SensorService\out`). Updating the scheduled task (`scripts\install-service.ps1`) requires an Administrator PowerShell (a non-elevated agent shell cannot elevate via UAC, so ask the user to run it when needed).

## Commits and pull requests

- Always make commits with the `/commit-craft` skill. It splits a mixed diff into one logical change per commit, blocks staged secrets and `.env` files, and lints each message.
- Use Conventional Commits: `feat:`, `fix:`, `refactor:`, `docs:`, `chore:`.
- Write the subject in plain English. For a change that needs it, say in the body why it was made.

## Documentation

- Add each change a user can notice to `CHANGELOG.md` under `[Unreleased]`.
- When the interface changes, check the screenshots in `docs/images/` and the text in `README.md`.
- After you change a dependency, update the license files as [docs/RELEASING.md](docs/RELEASING.md) describes.

## Releases

Follow [docs/RELEASING.md](docs/RELEASING.md). Pushing a `v*` tag publishes a release that installed apps offer as an update, so tag and push only when asked. Never commit the signing key.
