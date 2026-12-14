# Diagnosis: findings summary and flight recorder

## Intent

The Diagnosis page shows evidence in separate tables and leaves the user to connect it. This change adds a summary that says what is wrong and what to do, and keeps the readings from just before a crash, which the app loses today.

## Goals

- A FINDINGS block at the top of the Diagnosis page, worst first, each with evidence and a next step.
- The sensor service keeps the last minutes of readings on disk, also while the app is closed.
- A blue screen or sudden shutdown shows the readings recorded just before it.

## Non-goals

- No hardware setting changes. The app only reads.
- No program names, serial numbers or user name in the flight record.
- No timeline, symptom picker, parsed check results or new Windows event sources.
- No readings for problems that did not end the run, such as a graphics driver reset.

## Approaches

| Approach | Gets | Costs |
|---|---|---|
| A. Record in the sensor service (chosen) | Records whenever the service runs | The service must be reinstalled once as administrator |
| B. Record in the desktop app | No service change | Records only while the app is open |

A was chosen because a crash does not wait for the app to be open.

## Flight recorder (service)

`SensorService/FlightRecorder.cs`, fed by the 1-second loop in `Program.cs`.

- A sample holds: `t` (ms), `cpuTemp`, `cpuLoad`, `cpuClock`, `cpuPower`, `cpuFan`, `gpuTemp`, `gpuHotspot`, `gpuLoad`, `gpuPower`, `gpuClock`, `gpuFan`, `vramUsed`, `ramLoad`, `throttle`, `battery`, `ac`, `mode`. Missing readings are left out.
- Stored as one JSON line per sample in `flight\` next to the service, a folder only an administrator can write in an installed copy.
- The live log holds 600 to 1200 samples in two segment files, and is flushed to disk every 5 seconds. A sudden power cut can lose the last few seconds.
- When the service starts, the last 600 samples of the previous run become one record, `run-<end>.jsonl`. The 10 newest records are kept. No clean-shutdown marker is used, because Windows does not reliably tell the process that it is closing.
- A broken line is skipped. A write failure never stops the sensor loop, and is logged at most every 30 seconds.
- `GET /flight` answers `{ "records": [ { "start", "end", "samples": [...] } ] }`, newest first, past runs only, behind the same `Origin` check as `/events`.

## Findings summary (app)

`ui/src/findings.js`: a pure `Findings` part, tested with node, and the panel that draws it. Thresholds stay in `rules.js`.

| Source | Finding | Level | Next step |
|---|---|---|---|
| Events, kind `crash` | Blue screen, or shut down without warning, with count and last time | as Windows recorded | Depends on the flight record, see below |
| Events, kind `hardware` | Hardware errors | hot if not corrected, else warn | Memory test; back up if they repeat |
| Events, kind `graphics` | Graphics driver errors | warn | Update the NVIDIA driver; run Device drivers |
| Events, kind `drive` | Drive errors | as recorded | Back up; run Drive health |
| Events, programs | One finding per program that crashed or hung 3 times or more | warn | Update or reinstall it |
| Heat history, last 7 days | Temperatures over the limit | warn | Check the vents and fans |
| Snapshot, `Rules.drives` and `Rules.driveIssues` | Drive health, temperature or space | from Rules | Back up or free space |
| Snapshot, `Rules.batteryCare` | Battery wear | from Rules | Run Battery report |

- A record belongs to a crash when it has the latest `end` before the time of the crash event, and Windows recorded no restart, shutdown or earlier crash between the two. The time of the last reading is always shown.
- With a record, the evidence gives the highest temperatures of the last 60 seconds. If a temperature was at its limit, the next step is the cooling. If the GPU throttle mask has the power brake bit, it is the charger. Otherwise the text says the readings show no overheating, and points to drivers and Windows updates.
- SHOW READINGS opens a small table: 10, 5, 2 and 1 minutes, 30, 10 and 5 seconds before the end, and the last reading.
- With nothing found, the block says so for the chosen period. If the Event Log could not be read, it says what was not checked and never says that nothing is wrong.
- A service without `/flight` gets a note asking to restart or update it. The other findings still show.
- A check button scrolls to that check and runs it.
- The Windows checks panel moves below the findings, where it is now the second panel.

## Also

- `GLOSSARY.md`: widen **Finding** to cover recorded problems; add **Flight record**.
- `docs/ARCHITECTURE.md`, `CHANGELOG.md`, `README.md`.
- The uninstall hook removes the `flight` folder.

## Left to the builder

Exact wording within the rules above, CSS within the existing tokens, and the internal shape of the modules.
