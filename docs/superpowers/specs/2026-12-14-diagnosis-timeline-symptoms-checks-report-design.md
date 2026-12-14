# Diagnosis: more events, timeline, symptoms, check results and report

## Intent

The second half of the Diagnosis ideas. The findings summary says what is wrong. This adds what Windows logs that the app does not read, what changed before a problem, a way to start from a symptom, a plain answer from each check, and one file to hand to someone else.

## Constraints

- Read only. No new hardware or system changes.
- No serial numbers or user name in the app or the report. Device instance IDs are not read.
- The first findings spec stays valid: `2026-12-14-diagnosis-findings-flight-recorder-design.md`.

## Approaches

| Question | Chosen | Not chosen, and why |
|---|---|---|
| Driver installs | Folders of display driver packages in the Windows driver store | UserPnp events: the driver-install event is not logged on this laptop, and others carry device IDs |
| Check results | Judge the text in the app, only on a clear English match | Rewriting each check to return data: more risk in scripts that run as administrator |
| Report format | A text file in Downloads | HTML or PDF: harder to paste into a forum or an email |

## More events (service)

`EventHistory` adds these kinds, each Warning:

| kind | source | title | detail |
|---|---|---|---|
| `memory` | Resource-Exhaustion-Detector 2004 | Windows ran low on memory | the three programs using most, with GB |
| `service` | Service Control Manager 7031, 7034 | A Windows service stopped unexpectedly | service name, without the per-user suffix |
| `cpulimit` | Kernel-Processor-Power 37 | Firmware limited the processor speed | none |
| `update` | WindowsUpdateClient 20 | A Windows update failed to install | update title and error code |

The answer gains `changes[]` of `{ time, kind: "update"|"driver", title, detail }`: successful updates (WindowsUpdateClient 19) and display driver packages. Defender definition updates and Microsoft Store apps are left out of both updates and failures.

## In the app

- **Findings** cover the new kinds and the last check results that found a problem. A service finding needs 3 or more stops.
- **What changed first:** when a problem was first seen at most 3 days after a change, and the period holds at least 7 quiet days before that change, the finding says so. It is timing, not cause.
- **Symptoms:** a row of choices above the findings (All, Shuts down, Slow, Crashes, Too hot, Battery, Internet, Storage) filters the findings and offers the checks that fit.
- **Timeline:** a panel that merges problems, changes and heat history by time, repeats of one day on one row, with a filter.
- **Check results:** each check row shows Passed or Problem found and when. Only the verdict and one sentence are stored.
- **Report:** SAVE REPORT writes the laptop model, Windows and BIOS versions, findings, check verdicts and the last 30 days of the timeline to a `.txt` file.
