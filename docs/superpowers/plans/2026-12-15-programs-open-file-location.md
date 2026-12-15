# Programs: open file location Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each row of the Programs page gets a button that opens Explorer with the program's file selected, and says how many folders the program runs from.

**Architecture:** The service adds `pids` (the process IDs of a program, biggest private memory first, at most 64) to each row of `processes.all`. A new Rust command `open_file_location(name, pids)` resolves the paths itself, so a path never reaches the service output or the page, opens the folder of the first match, and returns only the number of distinct folders. The page draws the button and a result line.

**Tech Stack:** C# (xUnit) service, Rust 2024 / Tauri 2 with the `windows` crate, plain JavaScript page tested with `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-15-programs-open-file-location-design.md`

## Global Constraints

- The app only reads hardware. Opening Explorer on a file is the only new action. Nothing is run.
- A path is never sent to the page, written to a log, an export or an error message. The Rust command returns a count, not a path.
- The service listens on `127.0.0.1` only and checks `Origin`. Do not touch either.
- The interface is plain HTML, CSS and JavaScript with no framework. Build DOM with `createElement` and `textContent`, never `innerHTML`.
- `ui/src/ds-tokens.css` is generated: do not edit it. Values it does not define go in `tokens.css`.
- Use the glossary terms: a row is a **Program**; a process is one part of a program. Source files start with a header comment: file role, author `cahyata`, copyright `(c) 2026 cahyata`.
- Commits: use the `/commit-craft` skill, Conventional Commits, plain English subject. **No AI attribution of any kind**: no `Co-Authored-By` trailer, no "Generated with" line. This overrides any default of the tool.
- Tests: `dotnet test SensorService.Tests`, `cd ui && npm test`, `cd ui/src-tauri && cargo test --lib`. A new JS test file must also be added to `ui/package.json`.
- The app is tested on the LOQ 83JC only. Do not write that another model works.
- The service names a program by its image name **without** `.exe` (for example `chrome`).

## Review Focus

- A program whose `pids` is an empty array or absent (older service) gets no button. Tested in Task 3.
- A name that runs from several folders is reported with the count, not as a plain success. Tested in Tasks 2 and 3.
- A process ID that Windows reused for a different program is skipped, never opened. Tested in Task 2.
- `C:\Windows\x.exe` and `c:\windows\y.exe` are one folder, not two. Tested in Task 2.
- A program with more than 64 processes sends 64 IDs, the biggest first, so the snapshot stays small. Tested in Task 1.
- The command failing (nothing resolvable, no desktop app) shows a message and never an unhandled rejection. Tested in Task 3.

---

### Task 1: The service sends process IDs

**Files:**
- Modify: `SensorService/Snapshot.cs:33` (`ProgramRow`)
- Modify: `SensorService/ProgramRanking.cs` (`Update`, `ListPrograms`)
- Test: `SensorService.Tests/ProgramRankingTests.cs`, `SensorService.Tests/ProcessInfoTests.cs`

**Interfaces:**
- Produces: `record ProgramRow(string Name, int Count, float Cpu, float MemMB, float Gpu, float? DiskMBs, double? NetPerSecond, int[]? Pids = null)`. JSON field `pids` (an array of integers, omitted when null). Only `processes.all` rows carry it.

- [ ] **Step 0: Commit the spec and this plan**

Commit both files with `/commit-craft` as `docs: design and plan for opening a program's file location`.

- [ ] **Step 1: Write the failing tests**

In `ProgramRankingTests.cs`:
- `The_program_list_gives_each_program_its_process_ids_biggest_memory_first`: first update (`wantAll: false`) with `chrome` pid 1 (10 MiB), `chrome#1` pid 2 (30 MiB), `chrome#2` pid 3 (20 MiB), `solo` pid 4; second update (`wantAll: true`) with later CPU counters. Assert the `chrome` row's `Pids` equals `[2, 3, 1]` and the `solo` row's equals `[4]`.
- `The_process_ids_of_a_program_stop_at_64`: 70 processes `worker`, `worker#1` … with pid `n` and private bytes `n * MiB`. Assert `Pids!.Length == 64`, `Pids[0] == 70`, `Pids[^1] == 7`.

In `ProcessInfoTests.cs`: `The_program_list_writes_pids`: serialize a `ProgramRow("chrome", 2, 1f, 10f, 0f, null, null, [7, 9])` inside a `ProcessInfo` like the neighbouring test and assert the JSON contains `"pids":[7,9]`. (The existing test for the `code` row already proves a null `Pids` is left out.)

- [ ] **Step 2: Run to verify they fail**

Run: `dotnet test SensorService.Tests --filter "FullyQualifiedName~ProgramRankingTests|FullyQualifiedName~ProcessInfoTests"`
Expected: the new tests fail to compile or fail (`Pids` does not exist).

- [ ] **Step 3: Implement**

Add the optional `int[]? Pids = null` parameter to `ProgramRow`. In `ProgramRanking.Update`, while `wantAll` is true, collect `(Pid, PrivateBytes)` per program name next to `byName`; pass it to `ListPrograms`, which sets `Pids` to the IDs ordered by bytes descending then pid ascending, `Take(MaxPids)` where `const int MaxPids = 64` sits next to `Top`. Collect nothing when `wantAll` is false.

- [ ] **Step 4: Run to verify they pass**

Run: `dotnet test SensorService.Tests`
Expected: all pass.

- [ ] **Step 5: Commit** with `/commit-craft`: `feat: send the process IDs of each program in the program list`.

---

### Task 2: The Rust command

**Files:**
- Create: `ui/src-tauri/src/location.rs`
- Modify: `ui/src-tauri/src/lib.rs` (add `mod location;`, and `location::open_file_location` in `generate_handler!` after `exports::reveal_file`)
- Modify: `ui/src-tauri/Cargo.toml` (dependency `windows = { version = "0.62", features = ["Win32_Foundation", "Win32_System_Threading"] }`; `Cargo.lock` already holds 0.62.2)
- Modify: `ui/src/commands.js` (add `"open_file_location"` to `COMMANDS`, after `"reveal_file"`; add the method below)
- Test: `ui/src-tauri/src/location.rs` (`#[cfg(test)]`), `ui/test/commands.test.js`

**Interfaces:**
- Produces (Rust): `#[tauri::command] pub fn open_file_location(name: String, pids: Vec<u32>) -> Result<usize, String>`. `Ok(n)` is the number of distinct folders, at least 1.
- Produces (JS): `commands.openFileLocation(name, pids)` calls `invoke("open_file_location", { name, pids })`.
- Internal: `fn pick(paths: &[PathBuf], name: &str) -> Option<(PathBuf, usize)>` and `fn image_path(pid: u32) -> Option<PathBuf>`.

- [ ] **Step 1: Write the failing tests**

In `location.rs`, `pick` with made-up paths (it never touches the disk):
- `pick_keeps_only_files_named_like_the_program`: `["C:\\A\\chrome.exe", "C:\\B\\other.exe"]`, name `"chrome"` returns `("C:\\A\\chrome.exe", 1)`.
- `pick_ignores_case_in_the_name_and_the_folder`: `["C:\\Windows\\X.exe", "c:\\windows\\x.EXE"]`, name `"x"` returns count `1`; with `["C:\\One\\x.exe", "C:\\Two\\x.exe"]` count `2` and the first path.
- `pick_returns_none_when_nothing_matches`: empty input and all-mismatching input both give `None` (a reused process ID).
- `pick_returns_the_first_match_so_the_biggest_process_wins`: three matching paths in three folders, the first path is returned.

In `ui/test/commands.test.js`, add the case `["openFileLocation", ["chrome", [4, 8]], "open_file_location", { name: "chrome", pids: [4, 8] }]`.

An `#[ignore]` test (like the ones in `checks.rs`): `resolves_the_path_of_this_process` asserts `image_path(std::process::id())` is `Some` and its file name is that of `std::env::current_exe()`.

- [ ] **Step 2: Run to verify they fail**

Run: `cd ui/src-tauri && cargo test --lib location` and `cd ui && node --test test/commands.test.js`
Expected: compile error (no `location` module) and a failing contract test.

- [ ] **Step 3: Implement `pick`**

Match rule: take the file name, strip a trailing `.exe` ignoring case, and compare with `name` after lower-casing both. Group by the lower-cased parent folder; return the first matching path and the number of distinct folders.

- [ ] **Step 4: Implement `image_path`**

`OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid)`, `QueryFullProcessImageNameW` into a buffer of 32 768 UTF-16 units, `CloseHandle` always, `None` on any failure. Confirm the 0.62 signatures with Context7 before writing, and keep the `unsafe` blocks small with a comment on why each is sound.

- [ ] **Step 5: Implement the command**

Take at most the first 64 `pids`, map them through `image_path`, call `pick`. On `None` return `Err("Windows did not allow finding where the program runs from".into())`. Otherwise start `explorer.exe` with `raw_arg(format!("/select,\"{}\"", path.display()))` exactly as `exports::reveal_file` does, map a spawn error to its text, and return `Ok(count)`. No message may contain the path. Register it in `lib.rs`, and add the method `openFileLocation: (name, pids) => call("open_file_location", { name, pids })` to `createCommands` and the name to `COMMANDS`.

- [ ] **Step 6: Run to verify they pass**

Run: `cd ui/src-tauri && cargo test --lib` then `cargo test --lib -- --ignored location`; `cd ui && node --test test/commands.test.js`
Expected: all pass, including the ignored test.

- [ ] **Step 7: Commit** with `/commit-craft`: `feat: add a command that opens the folder of a running program`.

---

### Task 3: The button and the result line

**Files:**
- Modify: `ui/src/programs.js` (pure part and page part)
- Modify: `ui/src/index.html:166` (new `<p class="note dim" id="progLoc" aria-live="polite"></p>` after `progMsg`)
- Modify: `ui/src/style.css` (rules next to the `.progtable` ones, line 651 and after)
- Test: `ui/test/programs.test.js`

**Interfaces:**
- Consumes: `commands.openFileLocation(name, pids): Promise<number>` and `commands.available` (Task 2), `row.pids` from the service (Task 1).
- Produces (in the `Programs` module, exported): `canOpenLocation(row, available): boolean`, `locationMessage(name, folders): string`, `locationFailure(name): string`, `openLocation(row, commands, say): Promise<void>`.

- [ ] **Step 1: Write the failing tests**

In `ui/test/programs.test.js`:
- `mergePrograms carries pids of a full list and leaves the key out for the top-10 fallback`: an `all` row with `pids: [3, 1]` keeps `pids: [3, 1]`; an `all` row without it has no `pids` key; the existing fallback assertions stay unchanged.
- `canOpenLocation needs the desktop app and at least one process id`: `true` for `{ pids: [1] }` with `available` true; `false` with `available` false, with `pids: []`, with no `pids`.
- `locationMessage names one folder or says how many`: `locationMessage("chrome", 1) === "Opened the folder of chrome."`; `locationMessage("helper", 3) === "helper runs from 3 folders. Opened the one of its biggest process."`.
- `locationFailure` returns `"Windows did not allow finding where chrome runs from."` for `"chrome"`.
- `openLocation says the result and never throws`: with a fake `commands` resolving `2`, `say` receives the 2-folder message and the fake saw `("a", [1, 2])`; with one that rejects (a string), `say` receives the failure message and the returned promise resolves.

- [ ] **Step 2: Run to verify they fail**

Run: `cd ui && node --test test/programs.test.js`
Expected: the new tests fail (functions missing).

- [ ] **Step 3: Implement the pure part**

In the `Programs` IIFE: in the `all` branch of `mergePrograms` add `pids` only when the service sent an array (`...(Array.isArray(r.pids) ? { pids: r.pids } : {})`); add the four functions with the exact texts above and export them.

- [ ] **Step 4: Run to verify they pass**

Run: `cd ui && node --test test/programs.test.js`
Expected: PASS.

- [ ] **Step 5: Draw the button**

In the page part (`App` also gives `commands`, as in `care.js`): the NAME cell stays a `span.pname` but holds the text (still truncating with an ellipsis) and, when `canOpenLocation(r, commands.available)`, a `button.locbtn` of type button with `aria-label` "Open file location of <name>" and `title` "Open file location". Look: small, always visible, dim until hover or focus, hit area at least 24 px like the sort buttons, no new grid column. One click listener on `body` (rows are rebuilt every 3 s) finds the button with `closest`, looks the row up by `dataset.program` in the rows of the last `paint`, and calls `openLocation(row, commands, (t) => { $("progLoc").textContent = t; })`. Before `body.replaceChildren(...)` remember whether the focused element is a `locbtn` and which program it belongs to, and focus that program's new button afterwards. `hide()` clears `progLoc`.

- [ ] **Step 6: Run the whole UI suite**

Run: `cd ui && npm test`
Expected: all pass.

- [ ] **Step 7: Commit** with `/commit-craft`: `feat: add an open file location button to each program on the Programs page`.

---

### Task 4: Documentation and a check in the real app

**Files:**
- Modify: `CHANGELOG.md` (`[Unreleased]` > `### Added`), `docs/ARCHITECTURE.md` (the `processes.all` field list near the `programs-on` rows and the Programs paragraph: add `pids` and the command), `docs/SENSORS.md` (what the button cannot resolve, from Step 3), `README.md` line 63 if it needs the new action
- Check: `docs/images/` screenshot of the Programs page

- [ ] **Step 1: Write the docs**

CHANGELOG entry, plain English: "**PROGRAMS** has an *Open file location* button on each row. It opens Explorer with the program's file selected, and says so when the program runs from more than one folder. It needs the new sensor service." `ARCHITECTURE.md`: `pids` in `processes.all` and `open_file_location` in the Rust commands, with the sentence that the path stays in Rust.

- [ ] **Step 2: Run the real app**

Follow `docs/ARCHITECTURE.md#build-and-run`. Build the service into `SensorService\out2`, copy it over the installed one as that section says, and ask the user to run `scripts\install-service.ps1` in an Administrator PowerShell, because a normal shell cannot elevate. Then, from `ui/`, run `node dev-server.mjs`, run `cargo build` in `ui\src-tauri`, quit any installed `LOQ Monitor`, and launch `ui\src-tauri\target\debug\app.exe` with the desktop launcher (`cua-driver` `launch_app`). Do not launch `npm run dev` from a headless shell. Say that restarting the app clears the readings it keeps for the CSV export.

- [ ] **Step 3: Try it**

On the Programs page: click the button on a normal program (Explorer opens with the file selected), on `svchost` (one folder, `System32`), and on `System` or `Registry` (no path: the failure line appears and the page still works). Note any program Rust cannot resolve and write it in `docs/SENSORS.md`. If the screenshot in `docs/images/` is out of date, say so to the user instead of recreating it.

- [ ] **Step 4: Full test run, then commit**

Run all three test commands from the Global Constraints. Expected: all pass. Commit with `/commit-craft`: `docs: describe the open file location button`.
