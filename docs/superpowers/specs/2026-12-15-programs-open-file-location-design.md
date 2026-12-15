# Programs: open file location

## Intent

The user sees a program on the Programs page they do not recognise and wants to see where it lives on disk. A button on each row opens Windows Explorer with the program's file selected.

## Goals

- Each program row has a button that opens the folder of its file in Explorer, with the file selected.
- A name that runs from more than one folder is not hidden: after the click the page says how many folders it found.

## Non-goals

- No path is shown, stored, logged, exported or sent to the page. Paths contain the user name, which the app does not read.
- No choice between several folders. One click opens one folder.
- No button for the top-10 fallback of an older service, because that list carries no process IDs.
- No change to any hardware or power setting, and nothing is run. Explorer only selects the file.

## Approaches

| Approach | Gets | Costs |
|---|---|---|
| A. One process ID per program, Rust resolves the path | Smallest change | A name that runs from two folders shows only one |
| B. All process IDs per program, Rust resolves the paths (chosen) | Can say how many folders a program runs from | A few hundred bytes more per snapshot, one more result to handle |
| C. The service resolves the path and sends it | Can read processes the app cannot | The path travels over the WebSocket and into the page; breaks the user-name rule |

B was chosen because the purpose is checking unknown programs, and a name that quietly runs from two folders is the case a single button would hide.

## Design

**Service.** `ProgramRow` (in `processes.all`) gains `pids`: the process IDs of the program, the one with the most private memory first, at most 64. `ProgramRanking` already knows the process of each name (`nameOfPid`), so it only has to keep them. The field is left out of the top-10 lists.

**Page.** `Programs.mergePrograms` carries `pids` into the row. A row with no `pids` gets no button. The button sits in the NAME cell, is reachable with the keyboard, and is named "Open file location of <name>". Rows are rebuilt every 3 s, so the click handler is attached once to the table body, and keyboard focus is put back on the same program's button after a repaint.

**Command.** `open_file_location(name, pids)` in Rust, named in `commands.js`:

1. For each process ID, open the process with `PROCESS_QUERY_LIMITED_INFORMATION` and read its image path (`QueryFullProcessImageNameW`). Skip any that fail.
2. Keep only paths whose file name, without a trailing `.exe`, equals `name`, ignoring case (the service names a program by its image name without `.exe`). This guards against a process ID that Windows has reused, and means the page cannot ask Explorer about an arbitrary file.
3. Group the kept paths by folder, ignoring case. Open the folder of the first path (the biggest process) with `explorer.exe /select,"<path>"`, built the same way as `reveal_file`.
4. Return the number of distinct folders to the page, never the path. An error message never contains a path.
5. If no path could be resolved, return an error.

The page shows the result as a line above the table, in the same place as the other messages: "Opened the folder of <name>." or, for several folders, "<name> runs from 3 folders. Opened the one of its biggest process." A failure says "Windows did not allow finding where <name> runs from."

**Not known until built.** Which processes Rust, running without administrator rights, cannot open (protected processes, some antivirus). They get the failure message, and the button stays. Check on the LOQ 83JC and record the finding in `docs/SENSORS.md`.

## Constraints

- `ui/src/rules.js` and `link.js` roles stay as they are. The page reads `pids` from the snapshot as it reads the other fields.
- DOM built with `createElement` and `textContent`. File headers on new source files.
- The new command needs the `windows` crate features `Win32_System_Threading` and `Win32_Foundation`. The crate is already in `Cargo.lock` at 0.62.2 through Tauri, so no new version is pulled in.
- A service built before this change sends no `pids`, so the buttons appear only after the service is rebuilt and the scheduled task is updated (`scripts\install-service.ps1`, Administrator).

## Tests

- `ProgramRankingTests`: `pids` are ordered by memory, capped at 64, and absent from the top-10 lists.
- `ui/test/programs.test.js`: `mergePrograms` keeps `pids`; a row without them has no button data. `ui/test/commands.test.js` covers the new command name.
- `cargo test --lib`: the name check and the folder grouping, with made-up paths. An `--ignored` test resolves the path of the test process itself through the real Windows call.

## Documentation

`CHANGELOG.md` under `[Unreleased]`. `docs/ARCHITECTURE.md`: the `pids` field of `processes.all` and the new command. `docs/SENSORS.md`: the processes the button cannot resolve. Check `README.md` for a feature list and the screenshot of the Programs page in `docs/images/`.

## Left to the builder

The look of the button, the 64 limit's exact place in the code, the wording of the messages above, and how the focus is restored after a repaint.
