# Performance

Measurements and decisions for CPU use. Numbers are percent of one core on the test machine (Lenovo LOQ 83JC, 16 threads), measured over 20 s, dev build, overlay visible.

## Current state

| Part | CPU |
|---|---|
| App window and its WebView2 processes, any tab, visual effects on | 4 to 9 % |
| Overlay page | under 0.5 % |
| SensorService on the Overview | about 4.5 % |
| SensorService with the Insights tab open | about 8 % (program scan 2.2 points, the rest of the tick 3.5) |
| SensorService | 4 to 5 % |

## Method

- **App:** CPU time of `app.exe` plus its WebView2 child processes, sampled twice 20 s apart. Page profile and layout counts come from the DevTools protocol (`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`, development only).
- **Service:** CPU time of `SensorService.exe`, three samples of 20 s per build, builds alternated. Time per section comes from temporary timing code that is not kept in the repository.

## Log of changes

| Idea | Before, after | Verdict | Why |
|---|---|---|---|
| Animate the meter and per-thread bars with `transform` instead of `width` and `height` | Overview 40 to 44 %, then 26 to 31 % | kept | Layout runs fell from 736 to 30 in 10 s. |
| Remove the 0.4 s transitions on those bars | 26 to 31 %, then 3.7 to 8.3 % | kept | The data changes once a second. Animating 19 bars for 40 % of every second kept the GPU process busy. |
| Read each Lenovo value once per tick, reuse the call parameters, refresh power mode and ACPI zones every 3 s and battery power every 2 s | One tick 260 ms, then 159 ms; WMI calls per second 11, then about 5 | kept | The WMI calls mostly wait on the embedded controller, so CPU did not move (4.2 to 4.8 %, then 3.9 to 7.7 %, inside the noise). The tick is shorter and the controller is polled less. |
| Skip layout work on the overlay page | 0.03 s of main thread in 10 s | not done | Nothing to gain. |
| Stop the blink on a hot temperature chip | 3 % | not done | The blink is the alert. |
| Refresh drives every 3 to 5 s | about 0.9 % | not done | Slower disk readings for a small gain. |
| Update the GPU less often | | not done | About 12 ms of CPU per tick, and temperatures need one second. |
| Replace the CSS blink of a hot temperature chip with a class that flips twice a second | Overview 14 to 16 %, then 6.4 % | kept | Any running CSS animation makes the browser produce frames at 60 Hz even when nothing changes. One chip cost about 6 points. |
| Replace the 60 Hz CSS animation of the moving grid with a timer that steps it ten times a second, and stop it on battery | Visual effects on: about 50 %, then 4 to 9 % | kept | The default setting had the window using half a core while it had focus. The grid also stops with no focus, hidden, effects off or reduced motion. |
| `will-change: opacity` on the blinking chip | 15.8 and 14.0 %, against 15.1 % | not done | Inside the noise. |
| Hide the scanline overlay | about 2.5 points | not done | It is part of the look, and the cost is small once the grid is stepped. |
| Ask only for GPU engines with a nonzero running total in the program scan | Insights service CPU 8.9 to 13.6 % (average 10.7), then 6.6 to 8.8 % (average 7.8), in two alternating pairs | kept | The query returned 717 rows and 6 times the work for 91 useful rows. |
| Scan programs every 4 s instead of 3 s | about 0.5 points | not done | Not measurable against the noise, and the list gets staler. |
| Time of the Insights page itself | 0.19 s of main thread in 10 s | not done | Nothing to gain. |

## Waiting time

How long a page waits for the service, in milliseconds on the test machine. Measured with a timing program, not kept in the repository, that compiles the service sources and runs each read three times, non-elevated. Through the installed service the numbers were higher (System 1.7 s, Event Log 3 to 4 s).

| Idea | Before, after | Verdict | Why |
|---|---|---|---|
| Run the 16 Event Log reads of the Diagnosis page at the same time, and map their rows afterwards in the usual order | 1,150 ms, then 190 to 220 ms | kept | Each read waits about 65 ms on the Event Log service, even when it finds nothing. Mapping after the reads keeps the answer the same. |
| Take each driver store folder's creation time from the directory listing | 104 ms, then 58 ms | kept | The old code asked for the time of about 1,000 folders one call at a time. |
| Read the System page parts at the same time | 900 ms, then 700 ms | kept | One part, the network adapters, took 770 ms of it. |
| Read adapter names and link speeds from `MSFT_NetAdapter` instead of `Win32_NetworkAdapter` | System page 700 ms, then 160 to 180 ms | kept | `Win32_NetworkAdapter` takes about 630 ms with or without a filter; `MSFT_NetAdapter` lists the same adapters with the same speeds in about 65 ms. |
| Read the System page once when the service starts | first open 160 ms, then 0 | kept | The facts do not change while the service runs, and the read happens while nothing waits for it. |
| Read GPU engine counters straight from the performance counters instead of WMI | 40 to 80 ms a program scan, then 2 to 4 ms | kept | Same instance names, values and timestamps. The first read takes about a second while Windows loads the counter set, so the service does it in the background at start. |
| Run the Lenovo readings and the LHM update of a tick at the same time | | not done | The tick runs once a second either way, so it would only make readings about 0.1 s fresher, and it can only be measured as administrator. |
