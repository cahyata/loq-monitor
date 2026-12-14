// LOQ Monitor | Exports: saving CSV readings and text reports in Downloads, and revealing them there
// Author: cahyata
// Copyright (c) 2026 cahyata
//
// The one save command serves both kinds of export. The allowed extensions live in one constant,
// so the save and the reveal checks cannot drift apart.
use std::path::Path;
use tauri::{AppHandle, Manager};

/// Extensions the app writes and will reveal: CSV readings and text reports.
const EXPORT_EXTENSIONS: [&str; 2] = ["csv", "txt"];

/// The stem and extension of an export name (CSV readings or a text report), or `None` when the name is not allowed.
fn export_parts(name: &str) -> Option<(&str, &str)> {
  let (stem, ext) = name.rsplit_once('.')?;
  let allowed = !stem.is_empty() && stem.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
  (allowed && EXPORT_EXTENSIONS.contains(&ext)).then_some((stem, ext))
}

/// The file name of an export attempt. The first one has no number, the others are numbered.
fn numbered_name(stem: &str, ext: &str, n: usize) -> String {
  if n == 1 { format!("{stem}.{ext}") } else { format!("{stem}-{n}.{ext}") }
}

/// Saves a CSV export or a text report in the Downloads folder and returns its path. An existing file is never overwritten.
/// Async, so writing a large file does not stall the window.
#[tauri::command]
pub async fn save_file(app: AppHandle, name: String, content: String) -> Result<String, String> {
  use std::io::Write;
  let (stem, ext) = export_parts(&name).ok_or("that file name is not allowed")?;
  let dir = app.path().download_dir().map_err(|e| e.to_string())?;
  for n in 1..100 {
    let path = dir.join(numbered_name(stem, ext, n));
    match std::fs::OpenOptions::new().write(true).create_new(true).open(&path) {
      Ok(mut f) => {
        f.write_all(content.as_bytes()).map_err(|e| e.to_string())?;
        return Ok(path.to_string_lossy().into_owned());
      }
      Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
      Err(e) => return Err(e.to_string()),
    }
  }
  Err("there are too many files with that name".into())
}

/// Whether a path is an export (CSV or text) directly in the given folder. The command checks that it exists.
fn revealable(file: &Path, dir: &Path) -> bool {
  file.parent() == Some(dir)
    && file.extension().and_then(|e| e.to_str()).is_some_and(|e| EXPORT_EXTENSIONS.contains(&e))
}

/// Opens the Downloads folder with an exported file selected. Only an export file in that folder is accepted.
#[tauri::command]
pub fn reveal_file(app: AppHandle, path: String) -> Result<(), String> {
  use std::os::windows::process::CommandExt;
  let dir = app.path().download_dir().map_err(|e| e.to_string())?;
  let file = Path::new(&path);
  if !revealable(file, dir.as_path()) || !file.is_file() {
    return Err("the file is not there any more".into());
  }
  std::process::Command::new("explorer.exe")
    .raw_arg(format!("/select,\"{}\"", file.display()))
    .spawn()
    .map(|_| ())
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn csv_names_and_numbering() {
    assert_eq!(export_parts("export.csv"), Some(("export", "csv")));
    assert_eq!(export_parts("my-file_1.csv"), Some(("my-file_1", "csv")));
    assert_eq!(export_parts("..\\x.csv"), None);
    assert_eq!(export_parts("a/b.csv"), None);
    assert_eq!(export_parts(".csv"), None);
    assert_eq!(export_parts("x.txt"), Some(("x", "txt")));
    assert_eq!(export_parts("x.exe"), None);
    assert_eq!(export_parts("x"), None);
    assert_eq!(export_parts("x.CSV"), None);
    assert_eq!(export_parts("é.csv"), None);
    assert_eq!(export_parts("日本.csv"), None);
    assert_eq!(numbered_name("export", "csv", 1), "export.csv");
    assert_eq!(numbered_name("export", "csv", 2), "export-2.csv");
    assert_eq!(numbered_name("export", "csv", 99), "export-99.csv");
  }

  #[test]
  fn allowed_exports_directly_in_the_folder_can_be_revealed() {
    let dir = Path::new("downloads");
    assert!(revealable(&dir.join("export.csv"), dir));
    assert!(!revealable(&dir.join("sub").join("export.csv"), dir));
    assert!(!revealable(&Path::new("elsewhere").join("export.csv"), dir));
    assert!(!revealable(&dir.join("..").join("export.csv"), dir));
    assert!(revealable(&dir.join("report.txt"), dir));
    assert!(!revealable(&dir.join("export.exe"), dir));
  }
}
