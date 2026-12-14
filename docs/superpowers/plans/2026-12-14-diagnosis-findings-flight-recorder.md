# Diagnosis findings and flight recorder: implementation plan

**Goal:** A findings summary at the top of the Diagnosis page, and a sensor-service recorder that keeps the readings from just before a crash.

**Spec:** [../specs/2026-12-14-diagnosis-findings-flight-recorder-design.md](../specs/2026-12-14-diagnosis-findings-flight-recorder-design.md). Read it and `AGENTS.md` first.

**Order:** Tasks 1 and 2 are independent and touch different files. Task 3 needs both.

## Global constraints

- Read hardware only. Keep the `127.0.0.1` listener and the `Origin` check. No program names, serial numbers or user name in a record.
- Source files start with a header comment like the neighbouring files (file role, `Author: cahyata`, `Copyright (c) 2026 cahyata`).
- UI: plain JavaScript, no framework, DOM via `createElement`/`textContent`, never `innerHTML`. Judgements of readings belong in `ui/src/rules.js`.
- Write the failing test first. Do not commit, do not run the app, and edit only the files your task lists.

## Review focus

- A torn or NUL-filled last line after a power cut: skipped, other samples kept.
- A record that ended with a normal shutdown must not be matched to a later crash.
- Event Log unread or partly refused: never say that nothing is wrong.
- A service without `/flight`: the other findings still show.
- A GPU that sleeps: missing readings print as `--`, never `NaN` or `undefined`.

---

## Task 1: flight recorder in the service

**Files:** create `SensorService/FlightRecorder.cs`, `SensorService.Tests/FlightRecorderTests.cs`; modify `SensorService/RequestGate.cs`, `SensorService/Program.cs`, `SensorService.Tests/RequestGateTests.cs`, `SensorService.Tests/SensorService.Tests.csproj` (add the `Compile Include` link), `ui/src-tauri/installer-hooks.nsh`.

**Interfaces**

```csharp
record FlightSample(long T, float? CpuTemp, float? CpuLoad, float? CpuClock, float? CpuPower, int? CpuFan,
    float? GpuTemp, float? GpuHotspot, float? GpuLoad, float? GpuPower, float? GpuClock, int? GpuFan,
    float? VramUsed, float? RamLoad, int? Throttle, float? Battery, bool? Ac, int? Mode)
{ public static FlightSample From(Snapshot s); }   // non-finite floats become null; see Snapshot.cs

sealed class FlightRecorder : IDisposable
{
    public const int SegmentSize = 600, KeepRecords = 10, FlushEvery = 5;
    public FlightRecorder(string folder, Action<string>? log = null);  // archives the previous run
    public void Add(FlightSample sample);
    public string Json();   // {"records":[{"start":1,"end":2,"samples":[{"t":1,"cpuTemp":50}]}]}, newest first
    public void Dispose();
}
```

- Files in `folder`: `live.jsonl`, `live-old.jsonl`, `run-<end>.jsonl`. One camelCase JSON object per line, nulls omitted.
- When `live.jsonl` holds 600 lines it replaces `live-old.jsonl` and a new one starts. Every 5th sample calls `FileStream.Flush(true)`.
- The constructor reads `live-old` then `live`, skips unreadable lines, writes the last 600 samples to `run-<last t>.jsonl`, deletes the live files, and keeps the 10 newest run files by `<end>`.
- The constructor, `Add` and `Json` never throw on file errors; `log` is called at most once per 30 s.
- `RequestGate` takes a fourth argument `Func<string> flightJson` and answers `/flight` with 200, with the same CORS header rule as `/events`.
- `Program.cs`: create the recorder after the single-instance check, in `Path.Combine(AppContext.BaseDirectory, "flight")`, logging to `service.log` like the sensor loop does. Call `Add(FlightSample.From(snap))` for each loop reading (not in the `procs.Ready` republish).
- `installer-hooks.nsh`: add `!macro NSIS_HOOK_POSTUNINSTALL` with `RMDir /r "$INSTDIR\service\flight"`, then `RMDir "$INSTDIR\service"` and `RMDir "$INSTDIR"`, followed by `!macroend`.

**Tests** (xunit, each in its own temp folder)

- `ArchivesPreviousRunOnStart`: add t=1,2,3, dispose, new recorder → one record, `start` 1, `end` 3.
- `CurrentRunIsNotListed`: new folder, add a sample → `records` is empty.
- `KeepsLast600AcrossSegments`: add t=1..1500, restart → record has 600 samples, `start` 901, `end` 1500.
- `SkipsTornLine`: append `{"t":4` plus NUL characters to `live.jsonl` → record ends at 3.
- `KeepsTenNewestRecords`: 12 runs → 10 records, newest first.
- `UnwritableFolderDoesNotThrow`: pass a path of an existing file as the folder → constructor, `Add`, `Json` return.
- `FromDropsNonFinite`: a NaN CPU temperature gives `CpuTemp == null`.
- RequestGate: `/flight` returns the injected JSON with 200; a foreign origin gets 403.

**Verify:** `dotnet test SensorService.Tests` passes, then `dotnet build SensorService -c Release -o SensorService\out2` succeeds.

---

## Task 2: findings logic in the app

**Files:** create `ui/src/findings.js`, `ui/test/findings.test.js`; modify `ui/src/rules.js`, `ui/src/link.js`, `ui/test/link.test.js`, `ui/package.json` (add the new test file).

**Interfaces**

- `Rules.PROGRAM_REPEAT = 3` (crashes + hangs), exported.
- `link.flight()` → `get("/flight")`, next to `events` in `ui/src/link.js`.
- `findings.js` follows the module pattern at the top of `ui/src/diag.js` (`const Findings = (() => {...})()`, `require("./rules.js")` under node, `module.exports`). Pure: no DOM in this task.

```js
Findings.recordFor(crashTime, records, powerEvents) // → record | null
Findings.peaks(record)          // → { cpu, gpu, spot, brake }  over the last 60 s; numbers or null, brake boolean
Findings.readingsRows(record)   // → samples at 600,300,120,60,30,10,5,0 s before end: for each, the last sample with t <= end - offset; missing and duplicate ones left out
Findings.build({ events, heat, snapshot, limits, records, now, format }) // → { items, notes, complete }
```

- `events`: the service's `/events` answer or null: `{ days, events:[{time,kind,level,title,detail,source,id}], programs:[{name,crashes,hangs,last}], powerEvents:[{time,action}], failed:[] }`.
- `heat`: `[{ t, e, s, p, l, m }]`. `limits`: `{ warn, hot, spot }`. `records`: array, `null` (not read) or `false` (service has no `/flight`).
- `format`: `{ temp(c) → "93", time(ms) → string }`.
- item: `{ key, level: "hot"|"warn", title, evidence, next, last: number|null, check: string|null, record: record|null }`.
- Order: `hot` before `warn`, then newest `last` first; `last: null` (a current condition) counts as `now`.
- `complete` is true only when `events` is set and `failed` is empty.

`recordFor`: the record with the latest `end < crashTime`; null if a power event with action `Restart` or `Shut down` has `record.end - 120000 <= time < crashTime`.

**Items.** `{n}` and `{days}` come from the data; use "1 time", "2 times".

| Source | title | evidence | next | check |
|---|---|---|---|---|
| `kind:"crash"`, one item per title | the title | `{n} times in {days} days, last {time}.` + with a record ` Last reading {time}: CPU 93°C, GPU 80°C, hotspot 104°C.` (`--` for a missing value) | see below | null |
| `kind:"hardware"`, one item; hot if any is hot | `Hardware errors` | count and last, then the newest title | `Run Memory test. If the errors repeat, back up your files.` | `memory` |
| `kind:"graphics"` | `Graphics driver errors` | same shape | `Update the NVIDIA driver.` | `drivers` |
| `kind:"drive"`; hot if any is hot | `Drive errors` | same shape | `Back up your files now, then check the drive.` | `drives` |
| programs with `crashes + hangs >= PROGRAM_REPEAT`, top 3 | `{name} keeps crashing` | `Crashed {c} times, not responding {h} times, in {days} days.` | `Update or reinstall it.` | null |
| heat entries with `e >= now - 7 days`, one item, warn | `Temperatures passed their limit` | `{n} times in the last 7 days. Highest {p}°C.` | `Check the vents and fans.` | null |
| `Rules.drives(snapshot)` + `Rules.driveIssues` | `Drive {name}` | `spare blocks low` / `{v}% life left` / `{t}°C` / `{v}% full` | spare, life: `Back up your files and plan to replace the drive.` temp: `Improve the airflow and let it cool.` fill: `Free some space on it.` | `drives` for spare and life |
| `Rules.batteryCare` kind `degraded` | `Battery is worn` | `It has lost {v}% of its new capacity.` | `Run Battery report.` | `battery` |

Crash `next`, first match: no record → `No readings were kept from before it. Leave the service running, so the next one is recorded.`; a peak whose `Rules.temp`/`Rules.hotspot` level is `hot` → `Check the vents and fans, and use the laptop on a hard, flat surface.`; `brake` (some `Rules.gpuLimits(throttle)` entry has bit `0x80`) → `Check that the charger fits the laptop and is firmly plugged in.`; else `The last readings show no overheating. Update drivers and Windows, and check the charger.` The record and next step belong to the newest crash of that title.

**Notes** (strings in `notes`):
- no `events`: `Windows problems were not checked: the Event Log has not been read.`
- `failed` non-empty: `Windows did not let the service read: {list}. Those were not checked.`
- `records === false`: `This sensor service keeps no crash readings. Update LOQ Monitor, or restart the service.`

**Tests** (node:test): one per table row; each branch of crash `next`; `recordFor` picks the latest earlier record, and returns null after a `Shut down` 30 s before `end`, or between `end` and the crash; `readingsRows` on a 3-sample record has no duplicates; ordering; each note and `complete`; `snapshot: null`, `events: null` and `records: null` together give no items and do not throw; `link.flight()` requests `/flight`.

**Verify:** `cd ui; npm test` passes.

---

## Task 3: panel, wiring and docs

**Files:** `ui/src/index.html`, `ui/src/findings.js` (DOM part), `ui/src/diag.js`, `ui/src/checks.js`, `ui/src/style.css`, `GLOSSARY.md`, `docs/ARCHITECTURE.md`, `CHANGELOG.md`, `README.md`.

- [ ] FINDINGS panel first on the page, WINDOWS CHECKS second; `findings.js` loaded before `diag.js`.
- [ ] Panel: item rows with level mark, title, evidence, next step; SHOW READINGS table; check button that scrolls to the check row and clicks its RUN; notes; `No problems found in the last {days} days.` only when `complete` and there are no items.
- [ ] `diag.js` reads `/flight` with the events (`reason` `"older"` or status 404 → `false`) and repaints the panel.
- [ ] Docs as the spec lists.
- [ ] `npm test`, `dotnet test SensorService.Tests`, `cargo test --lib`, then run the dev app as `AGENTS.md` describes.
