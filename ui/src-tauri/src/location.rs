// LOQ Monitor | Location: opening the folder of a running program in Explorer
// Author: cahyata
// Copyright (c) 2026 cahyata
//
// The service names a program by its image name without ".exe" and sends the process IDs it runs under.
// Only the count of distinct folders leaves this module: paths contain the user name and stay inside it.
use std::collections::HashSet;
use std::path::PathBuf;

/// The most process IDs considered for one program, as sent by the service.
const MAX_PIDS: usize = 64;

/// The image path of one matching program and the number of distinct folders it runs from. The first match is kept,
/// because the service sends the biggest process first. Nothing here reads the disk or calls Windows.
fn pick(paths: &[PathBuf], name: &str) -> Option<(PathBuf, usize)> {
  let wanted = name.to_lowercase();
  let mut first = None;
  let mut folders = HashSet::new();
  for path in paths {
    // A path without a file name or a parent is not an image path.
    let (Some(file), Some(parent)) = (path.file_name(), path.parent()) else { continue };
    let file = file.to_string_lossy().to_lowercase();
    // The service leaves out ".exe", in any case; a stale process ID can point at a different image.
    if file.strip_suffix(".exe").unwrap_or(&file) != wanted {
      continue;
    }
    if first.is_none() {
      first = Some(path.clone());
    }
    folders.insert(parent.to_string_lossy().to_lowercase());
  }
  first.map(|path| (path, folders.len()))
}

/// The image path of a running process, or `None` when Windows does not allow reading it (a protected process, or
/// one that ended between the snapshot and this call).
fn image_path(pid: u32) -> Option<PathBuf> {
  use windows::Win32::Foundation::CloseHandle;
  use windows::Win32::System::Threading::{
    OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
  };
  use windows::core::PWSTR;

  // SAFETY: OpenProcess is an unsafe extern call; the handle it returns is closed on every path below.
  let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }.ok()?;
  let mut buffer = vec![0u16; 32_768];
  let mut size = buffer.len() as u32;
  // SAFETY: `buffer` stays live and writable for the call, and `size` is its exact length in UTF-16 units;
  // PWSTR points only into that buffer, which the API fills with a null-terminated image path.
  let queried = unsafe { QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR::from_raw(buffer.as_mut_ptr()), &mut size) };
  // SAFETY: `process` came from OpenProcess and is closed exactly once, whether the query worked or not.
  let closed = unsafe { CloseHandle(process) };
  queried.ok()?;
  closed.ok()?;
  let written = (size as usize).min(buffer.len());
  String::from_utf16(&buffer[..written]).ok().map(PathBuf::from)
}

/// Opens the folder of a running program in Explorer, with its file selected, and returns the number of distinct
/// folders the program runs from (at least one). The path is never returned, logged or put in an error message.
#[tauri::command]
pub fn open_file_location(name: String, pids: Vec<u32>) -> Result<usize, String> {
  use std::os::windows::process::CommandExt;
  let paths: Vec<PathBuf> = pids.into_iter().take(MAX_PIDS).filter_map(image_path).collect();
  let Some((path, count)) = pick(&paths, &name) else {
    return Err("Windows did not allow finding where the program runs from".into());
  };
  std::process::Command::new("explorer.exe")
    .raw_arg(format!("/select,\"{}\"", path.display()))
    .spawn()
    .map(|_| count)
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
  use super::*;

  /// Turns string slices into paths. The paths are made up; `pick` never touches the disk.
  fn paths(values: &[&str]) -> Vec<PathBuf> {
    values.iter().map(PathBuf::from).collect()
  }

  #[test]
  fn pick_keeps_only_files_named_like_the_program() {
    let paths = paths(&["C:\\A\\chrome.exe", "C:\\B\\other.exe"]);
    let (path, count) = pick(&paths, "chrome").unwrap();
    assert_eq!(path, PathBuf::from("C:\\A\\chrome.exe"));
    assert_eq!(count, 1);
  }

  #[test]
  fn pick_ignores_case_in_the_name_and_the_folder() {
    let same = paths(&["C:\\Windows\\X.exe", "c:\\windows\\x.EXE"]);
    let (_, count) = pick(&same, "x").unwrap();
    assert_eq!(count, 1);

    let two = paths(&["C:\\One\\x.exe", "C:\\Two\\x.exe"]);
    let (path, count) = pick(&two, "x").unwrap();
    assert_eq!(path, PathBuf::from("C:\\One\\x.exe"));
    assert_eq!(count, 2);
  }

  #[test]
  fn pick_returns_none_when_nothing_matches() {
    assert!(pick(&[], "chrome").is_none());
    let other = paths(&["C:\\A\\other.exe", "C:\\B\\another.exe"]);
    assert!(pick(&other, "chrome").is_none());
  }

  #[test]
  fn pick_returns_the_first_match_so_the_biggest_process_wins() {
    let paths = paths(&["C:\\A\\x.exe", "C:\\B\\x.exe", "C:\\C\\x.exe"]);
    let (path, count) = pick(&paths, "x").unwrap();
    assert_eq!(path, PathBuf::from("C:\\A\\x.exe"));
    assert_eq!(count, 3);
  }

  /// Calls the real Windows API, so it is not part of a normal test run: `cargo test -- --ignored location`.
  #[test]
  #[ignore]
  fn resolves_the_path_of_this_process() {
    let from_api = image_path(std::process::id()).expect("this process has an image path");
    let from_std = std::env::current_exe().expect("this process has an executable");
    assert_eq!(from_api.file_name(), from_std.file_name());
  }
}
