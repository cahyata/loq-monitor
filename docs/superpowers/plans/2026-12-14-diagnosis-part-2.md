# Diagnosis part 2: implementation plan

**Spec:** [../specs/2026-12-14-diagnosis-timeline-symptoms-checks-report-design.md](../specs/2026-12-14-diagnosis-timeline-symptoms-checks-report-design.md). Read it and `AGENTS.md` first.

Tasks A, B and C are independent and edit different files. Task D integrates them.

## Global constraints

- Read only. Never read serial numbers, device instance IDs or the user name.
- New source files start with the header comment of their neighbours (role, `Author: cahyata`, `Copyright (c) 2026 cahyata`).
- App modules follow the pattern of `ui/src/diag.js`: `const Name = (() => {...})()`, `require` under node, `module.exports`. Pure, no DOM.
- Write the failing test first. Do not commit, do not run the app, edit only your task's files. `ui/package.json` is edited in Task D only.

## Review focus

- A check output in another language or cut short: no verdict, never "Passed".
- An answer from an older service with no `changes`: nothing throws.
- A low-memory event with empty process slots (`ID` 0, empty name).
- An update title that is a Store app (`9PLM9XGG6VKS-OpenAI.Codex`) or a Defender definition (`KB2267602`).
- A problem already present before a change must not be blamed on it.

---

## Task A: new events and changes (service)

**Files:** create `SensorService/ChangeHistory.cs`, `SensorService.Tests/ChangeHistoryTests.cs`; modify `SensorService/EventHistory.cs`, `SensorService.Tests/SensorService.Tests.csproj` (`Compile Include` link for `ChangeHistory.cs` only; `EventHistory.cs` is not linked, so keep testable logic in `ChangeHistory.cs`).

**Interfaces**

```csharp
static class ChangeHistory
{
    public record Change(long Time, string Kind, string Title, string? Detail);
    public static bool IsRoutine(string title);          // contains "KB2267602", or matches ^[0-9A-Z]{12}-
    public static string? MemoryHogs(string eventXml);   // "Using most: python.exe (12.0 GB), brave.exe (1.5 GB)"; GB = bytes/1024^3, one decimal, invariant culture
    public static string ServiceName(string name);       // strips a trailing _ followed by 4 or more hex digits
    public static (string? Provider, string? Version) Inf(string folderName, IEnumerable<string> lines);  // null version unless Class=Display
    public static List<Change> Drivers(string repositoryFolder, DateTime sinceUtc);
}
```

- `MemoryHogs` reads `ProcessInfo/Process_N/Name` and `CommitCharge` (namespace `http://www.microsoft.com/Windows/Resource/Exhaustion/Detector/Events`, inside `UserData`), skips empty names, takes the first 3, returns null on bad XML. Use `EventRecord.ToXml()` to get the input.
- `Inf`: `.inf` lines look like `Class=Display` or `Class       = "Display"  ; comment`, and `DriverVer = 12/08/2026,32.0.15.9649`. Provider comes from the folder name: starts with `nv` → `NVIDIA`; starts with `u0` or `amd` → `AMD`; starts with `iigd` → `Intel`; else null.
- `Drivers`: folders created after `sinceUtc` whose first `.inf` is a display driver. Kind `driver`, title `Graphics driver installed`, detail `NVIDIA, version 32.0.15.9649` (or `version …` without provider). Folder time = creation time. Never throws.
- `EventHistory`: add the four kinds in the spec table (levels `warn`). Service name is property 0 of 7031/7034. Update title is property `updateTitle` and error `errorCode` (read by name with `ToXml`, or by index 0 = errorCode, 1 = updateTitle for event 20; for event 19 index 0 = updateTitle). Skip routine titles.
- `Result` gains `ChangeHistory.Change[] Changes` (serialized `changes`), newest first: event 19 entries (kind `update`, title = update title) plus `Drivers(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "DriverStore", "FileRepository"), …)`.
- `System(...)`-style reads use `PerQuery`; for event 19 the routine filter runs after reading.

**Tests:** `IsRoutine` for a Defender title, a Store title, `2026-12 Security Update (KB5143579)`; `MemoryHogs` with 4 slots of which one is empty, and with garbage; `ServiceName` for `Clipboard User Service_1a2b3` and `Windows Camera Frame Server`; `Inf` for both line styles and a non-display class; `Drivers` on a temp folder.

**Verify:** `dotnet test SensorService.Tests` passes; `dotnet build SensorService -c Release -o SensorService\out2` succeeds.

---

## Task B: check results, symptoms and report (app, pure)

**Files:** create `ui/src/checkresults.js`, `ui/src/symptoms.js`, `ui/src/report.js`, `ui/test/checkresults.test.js`, `ui/test/symptoms.test.js`, `ui/test/report.test.js`. Touch nothing else.

```js
CheckResults.judge(id, output)   // → { level: "ok"|"warn"|"hot", text } | null
Symptoms.LIST                    // [{ id, label, match: [..], checks: [..] }]
Symptoms.filter(items, id)       // → { items, checks }; unknown id behaves as "all"
Report.text({ date, laptop, items, notes, results, timeline })   // → string, CRLF line ends
```

**judge** (case-insensitive; anything not matched → null)

| id | rule → level, text |
|---|---|
| `drives` | lines `HealthStatus : X`: any `Unhealthy` → hot, `Windows reports a drive as unhealthy.`; any `Warning` → warn, `Windows reports a warning for a drive.`; at least one and all `Healthy` → ok, `Windows reports every drive as healthy.` |
| `chkdsk` | `found no problems` → ok, `No file system errors found.`; else `found problems`, `errors found`, `corrupt` or `must be fixed` → hot, `The file system check found errors.` |
| `sfc` | `did not find any integrity violations` → ok, `No damaged Windows files.`; `found integrity violations` or `found corrupt files` → warn, `Some Windows files are damaged.` |
| `dism` | `no component store corruption detected` → ok, `The Windows image is intact.`; `cannot be repaired` → hot, `The Windows image cannot be repaired.`; `is repairable` → warn, `The Windows image is damaged but can be repaired.` |
| `updatespace` | `Cleanup Recommended : Yes` → warn, `Windows suggests cleaning up old update files.`; `: No` → ok, `No update cleanup needed.` |
| `antivirus` | `antivirus: OFF` or `Real-time protection: OFF` → warn, `Microsoft Defender protection is off.`; both `on` → ok, `Microsoft Defender is on.` |
| `drivers` | `No connected device reports a problem` → ok, `No device reports a problem.`; `Status : Error` or `Degraded` → warn, `A connected device reports a problem.` |
| `internet` | `FAILED` → warn, `The internet check failed.`; `(DNS): OK` and `Reaching the internet: OK` → ok, `The internet is reachable.` |

**Symptoms** (`match` entries ending in `:` are key prefixes, others exact keys; `all` keeps everything and offers no checks)

| id | label | match | checks |
|---|---|---|---|
| `all` | All | | |
| `shutdown` | Shuts down | `crash:` `hardware` `heat` `check:memory` `check:drivers` `update` | memory, drivers |
| `slow` | Slow | `memory` `heat` `cpulimit` `driveErrors` `drive:` `service:` `check:drives` `check:updatespace` | startup, drives, updatespace |
| `crashes` | Crashes | `program:` `memory` `graphics` `hardware` `service:` `check:sfc` `check:dism` `check:drivers` | sfc, dism, drivers |
| `hot` | Too hot | `heat` `cpulimit` | |
| `battery` | Battery | `battery` `check:battery` `check:energy` | battery, energy, sleep |
| `internet` | Internet | `check:internet` `check:wifi` `check:drivers` | internet, wifi, drivers |
| `storage` | Storage | `drive:` `driveErrors` `check:drives` `check:chkdsk` | drives, chkdsk, updatespace |

**Report.** Inputs: `date` string; `laptop` `[[label, value]]` (skip empty values); `items` `[{level,title,evidence,next}]`; `notes` `string[]`; `results` `[{name, level, text, when}]`; `timeline` `[{when, title, detail, count}]`. Sections, in order, with these headings: `LOQ Monitor diagnosis report`, the date, `LAPTOP`, `FINDINGS` (`[CRITICAL]`/`[WARNING]` title, then evidence and `Next:`; `No findings.` when empty; notes after), `CHECKS` (`name: Passed|Problem found (when) - text`; `No checks run.`), `TIMELINE` (`when  title - detail (xN)`; `Nothing recorded.`). Every `\Users\<name>` becomes `\Users\...` in the whole text.

**Tests:** one per judge row plus a no-match case; each symptom's filter for one kept and one dropped item; report sections, empty inputs, and the user-folder replacement.

**Verify:** `cd ui; node --test test/checkresults.test.js test/symptoms.test.js test/report.test.js` passes.

---

## Task C: timeline and new findings (app, pure)

**Files:** create `ui/src/timeline.js`, `ui/test/timeline.test.js`; modify `ui/src/findings.js` (the `Findings` part only, not `FindingsPanel`), `ui/test/findings.test.js`.

```js
Timeline.build({ events, heat, now, format })   // → [{ time, type: "problem"|"change"|"heat", level: "hot"|"warn"|null, title, detail: string|null, count }]
Timeline.filter(rows, type)                     // "all" or a type
Findings.build({ ..., results })                // results: { [checkId]: { at, level, text, name } }
```

**Timeline:** `events.events` → problem (title, detail, level); `events.changes` → change (level null); `events.programs` → problem `{name} last crashed` at `last`, detail `{crashes} crashes, {hangs} hangs in the period`; `heat` entries `{t,e,s,p}` with `t >= now - days*86400000` → heat, `warn`, title `{Rules.HEAT_SENSORS label} passed its limit`, detail `Peak {format.temp(p)}`. Entries of the same local calendar day, type, title and detail become one row with `count`, keeping the newest time. Newest first. `events` null or without `changes` → no throw.

**New findings** (same item shape and order rules as now; `{days}` from `events.days`)

| source | key | title | evidence | next | check |
|---|---|---|---|---|---|
| kind `memory` | `memory` | `Windows ran low on memory` | `{n} times in {days} days, last {time}. {newest detail}.` (no detail part when null) | `Close heavy programs before they pile up, or let Windows manage a larger page file.` | `startup` |
| kind `cpulimit` | `cpulimit` | `Firmware limited the processor speed` | `{n} times in {days} days, last {time}.` | `Check the charger and the vents.` | null |
| kind `service`, per `detail` with `n >= Rules.PROGRAM_REPEAT`, top 3 | `service:{detail}` | `{detail} keeps stopping` | `{n} times in {days} days, last {time}.` | `It belongs to Windows or a driver. Install Windows updates, then check the Windows files.` | `sfc` |
| kind `update` | `update` | `Windows updates failed to install` | `{n} times in {days} days, last {time}. Newest: {newest detail}.` | `Retry in Windows Update. If it keeps failing, check the Windows image.` | `dism` |
| `results` with level `warn` or `hot` and `at >= now - 30 days` | `check:{id}` | `{name} found a problem` | `{text} Checked {time(at)}.` | `Run the check again after fixing it.` | the id |

`last` of a check item is `at`.

**What changed first.** For the items from event kinds `crash`, `hardware`, `graphics`, `drive`, `memory`, `cpulimit`, `service`: let `first` be the oldest time in the item's events, `start = now - days*86400000`, and `change` the newest of `events.changes` with `change.time < first`. If `first - change.time <= 3 days` and `change.time - start >= 7 days`, append ` First seen {time(first)}, after: {change.detail ? change.title + " (" + change.detail + ")" : change.title}.` to the evidence.

**Tests:** one per new row; service below the threshold; an old check result; the change sentence present, absent when the change is older than 3 days, absent when the change is within 7 days of `start`; timeline merge, sort, filter, older-service input.

**Verify:** `cd ui; node --test test/timeline.test.js test/findings.test.js` passes.

---

## Task D: integration

`ui/src/findings.js` (`FindingsPanel`), `diag.js`, `checks.js`, `index.html`, `style.css`, `package.json`, `src-tauri/src/lib.rs` (`.txt` export), docs. Then all tests and the dev app.
