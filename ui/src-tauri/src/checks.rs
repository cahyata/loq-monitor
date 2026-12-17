// LOQ Monitor | Windows checks: the diagnosis tools of Windows that the Diagnosis page can run
// Author: cahyata
// Copyright (c) 2026 cahyata
//
// The page sends only the id of a check. The commands are the fixed ones below, and none of them
// repairs or changes anything. A check that needs administrator rights runs in a second PowerShell
// that Windows asks the user about, and sends its answer back through a named pipe.
use std::os::windows::process::CommandExt;
use std::process::Command;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
/// Exit code of our scripts when the user says no to the administrator prompt.
const REFUSED: i32 = 3;

#[derive(Clone, Copy)]
enum Shows {
  /// The output of the tool, shown in the app.
  Text,
  /// An HTML report, opened in the browser. The app does not show it: it can name the computer and its parts.
  Report,
  /// A window of Windows itself.
  Window,
}

struct Check {
  id: &'static str,
  admin: bool,
  shows: Shows,
  script: &'static str,
}

const CHECKS: [Check; 15] = [
  Check {
    id: "battery",
    admin: false,
    shows: Shows::Report,
    script: r"
$f = Join-Path $env:TEMP ('loq-battery-' + [guid]::NewGuid().ToString('N') + '.html')
$said = loq-native { powercfg /batteryreport /output $f }
if (Test-Path $f) { Get-Content $f -Raw -Encoding UTF8; Remove-Item $f } else { $said }",
  },
  Check {
    id: "energy",
    admin: true,
    shows: Shows::Report,
    script: r"
$f = Join-Path $env:SystemRoot ('Temp\loq-energy-' + [guid]::NewGuid().ToString('N') + '.html')
$said = powercfg /energy /output $f /duration 60
if (Test-Path $f) { Get-Content $f -Raw -Encoding UTF8; Remove-Item $f } else { $said }",
  },
  Check {
    id: "sleep",
    admin: true,
    shows: Shows::Text,
    script: r"
'WHAT KEEPS THE LAPTOP AWAKE'
powercfg /requests
''
'WHAT WOKE IT LAST'
powercfg /lastwake
''
'TIMERS THAT CAN WAKE IT'
powercfg /waketimers",
  },
  Check {
    id: "drives",
    admin: false,
    shows: Shows::Text,
    script: r"
Get-PhysicalDisk |
  Select-Object FriendlyName, MediaType, HealthStatus, OperationalStatus, @{ n = 'SizeGB'; e = { [math]::Round($_.Size / 1GB) } } |
  Format-List",
  },
  Check {
    id: "chkdsk",
    admin: true,
    shows: Shows::Text,
    // Without a switch, chkdsk reads the drive and repairs nothing.
    script: r"chkdsk $env:SystemDrive | Where-Object { $_.Trim() -and $_ -notmatch 'Progress:|percent complete' }",
  },
  Check {
    id: "sfc",
    admin: true,
    shows: Shows::Text,
    // sfc writes UTF-16, which arrives with a zero after each letter.
    script: r"(sfc /verifyonly) -replace '\x00', '' | Where-Object { $_.Trim() -and $_ -notmatch '\d ?%' }",
  },
  Check {
    id: "dism",
    admin: true,
    shows: Shows::Text,
    script: r"DISM /Online /Cleanup-Image /ScanHealth | Where-Object { $_.Trim() -and $_ -notmatch '^\[' }",
  },
  Check {
    id: "updatespace",
    admin: true,
    shows: Shows::Text,
    script: r"DISM /Online /Cleanup-Image /AnalyzeComponentStore | Where-Object { $_.Trim() -and $_ -notmatch '^\[' }",
  },
  Check {
    id: "updates",
    admin: false,
    shows: Shows::Text,
    // Only these columns: Get-HotFix also knows which user installed each update.
    script: r"
Get-HotFix | Sort-Object InstalledOn -Descending | Select-Object -First 15 |
  Format-Table HotFixID, Description, @{ n = 'Installed'; e = { if ($_.InstalledOn) { $_.InstalledOn.ToString('yyyy-MM-dd') } } } -AutoSize",
  },
  Check {
    id: "antivirus",
    admin: false,
    shows: Shows::Text,
    script: r"
try { $d = Get-MpComputerStatus -ErrorAction Stop }
catch { 'Microsoft Defender did not answer. Another antivirus may be in charge.'; return }
function state($on) { if ($on) { 'on' } else { 'OFF' } }
function day($when) { if ($when) { $when.ToString('yyyy-MM-dd HH:mm') } else { 'never' } }
'Microsoft Defender antivirus: ' + (state $d.AntivirusEnabled)
'Real-time protection: ' + (state $d.RealTimeProtectionEnabled)
'Definitions updated: ' + (day $d.AntivirusSignatureLastUpdated)
'Last quick scan: ' + (day $d.QuickScanEndTime)
'Last full scan: ' + (day $d.FullScanEndTime)",
  },
  Check {
    id: "startup",
    admin: false,
    shows: Shows::Text,
    script: r"
$all = @(Get-CimInstance Win32_StartupCommand | Sort-Object Name, Command -Unique)
if ($all.Count) { $all | Format-List Name, Command } else { 'Windows lists no startup programs.' }",
  },
  Check {
    id: "drivers",
    admin: false,
    shows: Shows::Text,
    script: r"
$bad = @(Get-PnpDevice -PresentOnly | Where-Object { $_.Status -eq 'Error' -or $_.Status -eq 'Degraded' })
if ($bad.Count) { $bad | Select-Object Class, FriendlyName, Status, Problem | Format-List }
else { 'No connected device reports a problem.' }",
  },
  Check {
    id: "internet",
    admin: false,
    shows: Shows::Text,
    // The host Windows itself contacts to see whether there is internet.
    script: r"
$h = 'www.msftconnecttest.com'
try { $null = Resolve-DnsName $h -ErrorAction Stop; 'Looking up a name (DNS): OK' }
catch { 'Looking up a name (DNS): FAILED' }
if (Test-NetConnection $h -Port 80 -InformationLevel Quiet -WarningAction SilentlyContinue) { 'Reaching the internet: OK' }
else { 'Reaching the internet: FAILED' }",
  },
  Check {
    id: "wifi",
    admin: true,
    shows: Shows::Report,
    script: r"
$said = netsh wlan show wlanreport
if ($LASTEXITCODE -eq 0) { Get-Content (Join-Path $env:ProgramData 'Microsoft\Windows\WlanReport\wlan-report-latest.html') -Raw -Encoding UTF8 }
else { $said }",
  },
  Check {
    id: "memory",
    admin: false, // the tool asks for the rights itself
    shows: Shows::Window,
    script: r#"try { Start-Process "$env:SystemRoot\System32\mdsched.exe" -Verb RunAs -ErrorAction Stop } catch { exit 3 }"#,
  },
];

// UTF-8 is what the app reads, but Windows tools write in the OEM code page. Remember that code page
// before changing it, and give the tools it back while their output is captured (`loq-native` below).
// Checks that need administrator rights run their tools in a fresh PowerShell, which already decodes
// with the OEM code page and sends its answer back through the UTF-8 pipe in ELEVATE.
const PRELUDE: &str = r"$ProgressPreference = 'SilentlyContinue'
$loqOem = [Console]::OutputEncoding
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
function loq-native([scriptblock]$tool) {
  $previous = [Console]::OutputEncoding
  try {
    [Console]::OutputEncoding = $loqOem
    $text = & $tool 2>&1 | Out-String -Width 4096
    $text -split '\r?\n'
  } finally {
    [Console]::OutputEncoding = $previous
  }
}";

/// Runs `__CHECK__` as administrator and writes its output. The pipe has a random name and only this
/// script reads it, so no file with the answer is left where another program could swap it.
const ELEVATE: &str = r"
$name = 'loqmonitor-' + [guid]::NewGuid().ToString('N')
$pipe = New-Object IO.Pipes.NamedPipeServerStream($name, 'In', 1, 'Byte', 'Asynchronous')
$inner = @'
$ProgressPreference = 'SilentlyContinue'
$out = try { & {
__CHECK__
} 2>&1 | Out-String -Width 4096 } catch { [string]$_ }
$c = New-Object IO.Pipes.NamedPipeClientStream('.', '__PIPE__', 'Out')
$c.Connect(10000)
$b = [Text.Encoding]::UTF8.GetBytes($out)
$c.Write($b, 0, $b.Length)
$c.Dispose()
'@.Replace('__PIPE__', $name)
$code = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($inner))
$exe = Join-Path $PSHOME 'powershell.exe'
try { $p = Start-Process $exe -Verb RunAs -WindowStyle Hidden -PassThru -ArgumentList '-NoProfile', '-NonInteractive', '-EncodedCommand', $code -ErrorAction Stop }
catch { exit 3 }
$wait = $pipe.WaitForConnectionAsync()
while (-not $wait.Wait(200)) {
  if ($p.HasExited -and -not $wait.Wait(1000)) { [Console]::Error.WriteLine('The check ended without an answer.'); exit 1 }
}
[Console]::Out.Write((New-Object IO.StreamReader($pipe, [Text.Encoding]::UTF8)).ReadToEnd())
$pipe.Dispose()";

fn script_of(check: &Check) -> String {
  let body = if check.admin { ELEVATE.replace("__CHECK__", check.script) } else { check.script.to_string() };
  format!("{PRELUDE}\n{body}")
}

/// Replaces the folder name after `\Users\`, so the user name does not show in the app.
fn hide_user(text: &str) -> String {
  const MARK: &str = r"\users\";
  let lower = text.to_ascii_lowercase(); // same byte positions as `text`
  let mut out = String::with_capacity(text.len());
  let mut done = 0;
  while let Some(found) = lower[done..].find(MARK) {
    let name = done + found + MARK.len();
    out.push_str(&text[done..name]);
    out.push_str("...");
    done = text[name..].find(['\\', '\r', '\n', '"']).map_or(text.len(), |n| name + n);
  }
  out.push_str(&text[done..]);
  out
}

/// What a Windows check decided, apart from running the tool that produced the answer.
#[derive(Debug, PartialEq, Eq)]
enum Outcome {
  /// Output to show in the app.
  Text(String),
  /// HTML to write to a file and open in the browser.
  OpenReport(String),
  /// A window of Windows itself, already open.
  Window,
  /// A message to show as an error.
  Err(String),
}

/// Decides what a check shows from its exit code and output. Pure, so it can be tested without
/// running the tools of Windows.
fn interpret(check: &Check, exit_code: Option<i32>, stdout: &str, stderr: &str) -> Outcome {
  if exit_code == Some(REFUSED) {
    return Outcome::Err("Windows did not get your permission, so nothing ran.".into());
  }
  let text = stdout.trim();
  let error = stderr.trim();
  match check.shows {
    Shows::Window if exit_code == Some(0) => Outcome::Window,
    Shows::Text if !text.is_empty() => Outcome::Text(hide_user(text)),
    Shows::Report if text.to_ascii_lowercase().contains("<html") => Outcome::OpenReport(text.into()),
    _ => {
      let why = if text.is_empty() { error } else { text };
      Outcome::Err(if why.is_empty() { "Windows gave no answer.".into() } else { hide_user(why) })
    }
  }
}

/// The reports the app opens itself in the browser. Their names can include the computer name, so
/// earlier ones must not pile up in TEMP. The battery and Wi-Fi tools name their own files differently
/// and remove them in the check script.
fn is_saved_report(name: &str) -> bool {
  name.starts_with("loq-monitor-") && name.ends_with("-report.html")
}

/// Removes reports left by earlier runs. Called when the app starts and when a check starts; a report
/// opened by the browser is kept until then, because the browser has to finish opening it first. A
/// file that is still open cannot be removed on Windows, so failures are ignored on purpose.
pub(crate) fn clear_old_reports() {
  let Ok(entries) = std::fs::read_dir(std::env::temp_dir()) else { return };
  for entry in entries.flatten() {
    if is_saved_report(&entry.file_name().to_string_lossy()) {
      let _ = std::fs::remove_file(entry.path());
    }
  }
}

/// Runs a check and carries out its one side effect, if it has one.
fn run(check: &Check) -> Result<String, String> {
  clear_old_reports();
  let root = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into());
  let out = Command::new(format!(r"{root}\System32\WindowsPowerShell\v1.0\powershell.exe"))
    .args(["-NoProfile", "-NonInteractive", "-Command", &script_of(check)])
    // A PowerShell 7 parent leaves its own module folders here, which Windows PowerShell cannot load.
    .env_remove("PSModulePath")
    .creation_flags(CREATE_NO_WINDOW)
    .output()
    .map_err(|e| e.to_string())?;
  let stdout = String::from_utf8_lossy(&out.stdout);
  let stderr = String::from_utf8_lossy(&out.stderr);
  match interpret(check, out.status.code(), &stdout, &stderr) {
    Outcome::Text(text) => Ok(text),
    Outcome::Window => Ok("Windows Memory Diagnostic is open. Choose there when to restart.".into()),
    Outcome::Err(message) => Err(message),
    Outcome::OpenReport(html) => {
      let path = std::env::temp_dir().join(format!("loq-monitor-{}-report.html", check.id));
      std::fs::write(&path, html).map_err(|e| e.to_string())?;
      Command::new("explorer.exe").arg(&path).spawn().map_err(|e| e.to_string())?;
      Ok("The report is open in your browser.".into())
    }
  }
}

/// Runs one check and returns what to show. Async, because some checks take several minutes.
#[tauri::command]
pub async fn run_check(id: String) -> Result<String, String> {
  let check = CHECKS.iter().find(|c| c.id == id).ok_or("there is no check with that name")?;
  tauri::async_runtime::spawn_blocking(move || run(check)).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn hides_the_user_folder() {
    assert_eq!(hide_user(r"C:\Users\someone\AppData\a.exe"), r"C:\Users\...\AppData\a.exe");
    assert_eq!(hide_user("\\USERS\\a b\r\nnext \\Users\\x\\y"), "\\USERS\\...\r\nnext \\Users\\...\\y");
    assert_eq!(hide_user("nothing here"), "nothing here");
  }

  #[test]
  fn only_our_saved_reports_are_cleaned_up() {
    assert!(is_saved_report("loq-monitor-battery-report.html"));
    assert!(is_saved_report("loq-monitor-wifi-report.html"));
    assert!(!is_saved_report("loq-battery-0a1b.html")); // removed by the check itself
    assert!(!is_saved_report("wlan-report-latest.html"));
    assert!(!is_saved_report("loq-monitor-report.txt"));
  }

  #[test]
  fn native_tool_output_is_decoded_with_the_oem_code_page() {
    assert!(PRELUDE.contains("loq-native"));
    let battery = CHECKS.iter().find(|c| c.id == "battery").unwrap();
    assert!(battery.script.contains("loq-native { powercfg"));
    // Elevated checks run their tools in a child whose console encoding is still the OEM one.
    let elevated = CHECKS.iter().find(|c| c.id == "sleep").unwrap();
    assert!(!elevated.script.contains("loq-native"));
  }

  fn check_with(shows: Shows) -> Check {
    Check { id: "x", admin: false, shows, script: "" }
  }

  #[test]
  fn refuses_when_permission_was_denied() {
    let outcome = interpret(&check_with(Shows::Text), Some(REFUSED), "some output", "");
    assert_eq!(outcome, Outcome::Err("Windows did not get your permission, so nothing ran.".into()));
  }

  #[test]
  fn shows_text_from_stdout() {
    let outcome = interpret(&check_with(Shows::Text), Some(0), " battery ok \n", "a warning");
    assert_eq!(outcome, Outcome::Text("battery ok".into()));
  }

  #[test]
  fn empty_output_is_an_error() {
    let outcome = interpret(&check_with(Shows::Text), Some(0), " \n\t ", "  ");
    assert_eq!(outcome, Outcome::Err("Windows gave no answer.".into()));
  }

  #[test]
  fn uses_stderr_when_stdout_is_empty() {
    let outcome = interpret(&check_with(Shows::Text), Some(1), "", " the tool failed \r\n");
    assert_eq!(outcome, Outcome::Err("the tool failed".into()));
  }

  #[test]
  fn opens_an_html_report() {
    let outcome = interpret(&check_with(Shows::Report), Some(0), "\n<html><body>report</body></html>\n", "");
    assert_eq!(outcome, Outcome::OpenReport("<html><body>report</body></html>".into()));
  }

  #[test]
  fn a_failed_check_shows_the_error() {
    let outcome = interpret(&check_with(Shows::Report), Some(1), "", "powercfg failed");
    assert_eq!(outcome, Outcome::Err("powercfg failed".into()));
  }

  #[test]
  fn hides_the_user_folder_in_text_and_errors() {
    let text = interpret(&check_with(Shows::Text), Some(0), r"found C:\Users\someone\a.exe", "");
    assert_eq!(text, Outcome::Text(r"found C:\Users\...\a.exe".into()));
    let error = interpret(&check_with(Shows::Text), Some(1), "", r"failed in C:\Users\someone\AppData");
    assert_eq!(error, Outcome::Err(r"failed in C:\Users\...\AppData".into()));
  }

  #[test]
  fn opens_a_window_of_windows() {
    let outcome = interpret(&check_with(Shows::Window), Some(0), "", "");
    assert_eq!(outcome, Outcome::Window);
    let failed = interpret(&check_with(Shows::Window), Some(1), "", "could not open");
    assert_eq!(failed, Outcome::Err("could not open".into()));
  }

  #[test]
  fn only_admin_checks_are_elevated() {
    for c in &CHECKS {
      assert_eq!(script_of(c).contains("NamedPipeServerStream"), c.admin, "{}", c.id);
      // A line starting with '@ would end the text that holds the check inside ELEVATE.
      assert!(!c.script.lines().any(|l| l.starts_with("'@")), "{}", c.id);
    }
  }

  /// Runs the real tools, so it is not part of a normal test run: `cargo test -- --ignored --nocapture`.
  #[test]
  #[ignore]
  fn checks_without_admin_answer() {
    for id in ["drives", "updates", "antivirus", "startup", "drivers", "internet"] {
      let check = CHECKS.iter().find(|c| c.id == id).unwrap();
      let answer = run(check);
      println!("--- {id}\n{answer:?}");
      assert!(answer.is_ok(), "{id}");
    }
  }

  /// The pipe between the two PowerShells, without the administrator prompt.
  #[test]
  #[ignore]
  fn the_pipe_carries_the_answer() {
    let script = script_of(&Check { id: "x", admin: true, shows: Shows::Text, script: "'first line'\ncmd /c echo second line" })
      .replace("-Verb RunAs ", "");
    let out = Command::new("powershell.exe").args(["-NoProfile", "-NonInteractive", "-Command", &script]).env_remove("PSModulePath").output().unwrap();
    let text = String::from_utf8_lossy(&out.stdout);
    println!("{text}\n{}", String::from_utf8_lossy(&out.stderr));
    assert!(text.contains("first line") && text.contains("second line"));
  }
}
