// LOQ Monitor | Network speed test against Cloudflare's free edge endpoint
// Author: cahyata
// Copyright (c) 2026 cahyata
//
// Runs ping, download, and upload measurements on demand using speed.cloudflare.com.
// Download and upload run over several connections at once, because one connection
// often cannot fill a fast line. Reports speed, ping, jitter and the public IP.
use std::future::Future;
use std::sync::{
  atomic::{AtomicBool, AtomicU64, Ordering},
  Arc, Mutex,
};
use std::time::{Duration, Instant};
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};
use tokio::task::JoinSet;

const DOWNLOAD_URL: &str = "https://speed.cloudflare.com/__down?bytes=";
const UPLOAD_URL: &str = "https://speed.cloudflare.com/__up";
const META_URL: &str = "https://speed.cloudflare.com/meta";
const PING_PROBES: usize = 12;
const DOWNLOAD_CHUNK_BYTES: u64 = 25_000_000;
// Cloudflare limits an address that downloads a lot, so a run stays small.
const DOWNLOAD_MAX_BYTES: u64 = 200_000_000;
const DOWNLOAD_MAX_SECS: u64 = 15;
const UPLOAD_MIN_CHUNK_BYTES: usize = 250_000;
const UPLOAD_MAX_CHUNK_BYTES: usize = 8_000_000;
const UPLOAD_MAX_BYTES: u64 = 200_000_000;
const UPLOAD_MAX_SECS: u64 = 12;
const STREAMS: usize = 6;
// TCP speeds up over the first seconds, so they are left out of the average.
const RAMP_UP: Duration = Duration::from_secs(1);
const TICK: Duration = Duration::from_millis(180);

pub struct SpeedtestState {
  cancel: Mutex<Option<Arc<AtomicBool>>>,
}

pub fn new_state() -> SpeedtestState {
  SpeedtestState { cancel: Mutex::new(None) }
}

struct RunGuard<'a> {
  state: &'a Mutex<Option<Arc<AtomicBool>>>,
}

impl Drop for RunGuard<'_> {
  fn drop(&mut self) {
    if let Ok(mut guard) = self.state.lock() {
      *guard = None;
    }
  }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeedtestProgress {
  pub phase: String,
  pub progress_pct: u8,
  pub ping_ms: Option<f64>,
  pub jitter_ms: Option<f64>,
  pub download_mbps: Option<f64>,
  pub upload_mbps: Option<f64>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeedtestResult {
  pub ping_ms: f64,
  pub jitter_ms: f64,
  pub download_mbps: f64,
  pub upload_mbps: f64,
  pub public_ip: Option<String>,
  pub server: &'static str,
}

fn mbps(bytes: u64, elapsed: Duration) -> f64 {
  let secs = elapsed.as_secs_f64();
  if secs <= 0.0 {
    0.0
  } else {
    (bytes as f64 * 8.0) / (secs * 1_000_000.0)
  }
}

/// The speed since the ramp-up sample, or over the whole run if it ended too soon
/// after that sample to average anything.
fn steady_mbps(bytes: u64, elapsed: Duration, ramp: Option<(u64, Duration)>) -> f64 {
  match ramp {
    Some((ramp_bytes, ramp_elapsed))
      if bytes > ramp_bytes && elapsed >= ramp_elapsed + Duration::from_secs(1) =>
    {
      mbps(bytes - ramp_bytes, elapsed - ramp_elapsed)
    }
    _ => mbps(bytes, elapsed),
  }
}

/// Sizes each POST to the line: bytes count only when a request completes, so a
/// request must not be so big that a slow line never finishes one.
fn next_upload_chunk(size: usize, took: Duration) -> usize {
  if took < Duration::from_millis(500) {
    (size * 2).min(UPLOAD_MAX_CHUNK_BYTES)
  } else if took > Duration::from_secs(2) {
    (size / 2).max(UPLOAD_MIN_CHUNK_BYTES)
  } else {
    size
  }
}

/// Cloudflare answers 429 with the seconds to wait in `Retry-After`.
fn limit_message(retry_after: Option<&str>) -> String {
  match retry_after.and_then(|v| v.trim().parse::<u64>().ok()) {
    Some(secs) => {
      let minutes = secs.div_ceil(60).max(1);
      let plural = if minutes == 1 { "" } else { "s" };
      format!("Cloudflare has limited your connection. Try again in {minutes} minute{plural}.")
    }
    None => "Cloudflare has limited your connection. Try again later.".into(),
  }
}

fn accept(step: &str, response: reqwest::Response) -> Result<reqwest::Response, String> {
  if response.status() == reqwest::StatusCode::TOO_MANY_REQUESTS {
    let retry_after = response.headers().get("retry-after").and_then(|v| v.to_str().ok());
    return Err(limit_message(retry_after));
  }
  response.error_for_status().map_err(|e| format!("{step} failed: {e}"))
}

fn calc_ping_stats(samples: &[f64]) -> (f64, f64) {
  if samples.is_empty() {
    return (0.0, 0.0);
  }
  let mut sorted = samples.to_vec();
  sorted.sort_by(|a, b| a.total_cmp(b));
  let mid = sorted.len() / 2;
  let median = if sorted.len() % 2 == 1 {
    sorted[mid]
  } else {
    (sorted[mid - 1] + sorted[mid]) / 2.0
  };
  let jitter = if samples.len() < 2 {
    0.0
  } else {
    let sum: f64 = samples.windows(2).map(|w| (w[1] - w[0]).abs()).sum();
    sum / (samples.len() - 1) as f64
  };
  (median, jitter)
}

fn check_cancelled(cancel: &AtomicBool) -> Result<(), String> {
  if cancel.load(Ordering::Relaxed) {
    Err("Speed test cancelled.".into())
  } else {
    Ok(())
  }
}

/// Waits for `work`, but gives up within `CANCEL_POLL` of the user pressing Cancel instead of waiting out the
/// client timeout. Dropping the request future closes its connection. (tokio's `select!` needs the `macros`
/// feature, which this crate does not enable.)
async fn until_cancelled<T>(cancel: &AtomicBool, work: impl Future<Output = T>) -> Result<T, String> {
  const CANCEL_POLL: Duration = Duration::from_millis(100);
  let mut work = Box::pin(work);
  loop {
    check_cancelled(cancel)?;
    if let Ok(done) = tokio::time::timeout(CANCEL_POLL, &mut work).await {
      return Ok(done);
    }
  }
}

fn emit_progress(app: &AppHandle, progress: SpeedtestProgress) {
  let _ = app.emit("speedtest-progress", progress);
}

async fn download_stream(client: reqwest::Client, total: Arc<AtomicU64>) -> Result<(), String> {
  let url = format!("{DOWNLOAD_URL}{DOWNLOAD_CHUNK_BYTES}");
  loop {
    let mut resp = client
      .get(&url)
      .send()
      .await
      .map_err(|e| format!("Download test failed: {e}"))
      .and_then(|r| accept("Download test", r))?;
    while let Some(chunk) = resp
      .chunk()
      .await
      .map_err(|e| format!("Download stream failed: {e}"))?
    {
      total.fetch_add(chunk.len() as u64, Ordering::Relaxed);
    }
  }
}

async fn upload_stream(client: reqwest::Client, total: Arc<AtomicU64>) -> Result<(), String> {
  let mut size = UPLOAD_MIN_CHUNK_BYTES;
  loop {
    let start = Instant::now();
    client
      .post(UPLOAD_URL)
      .body(vec![0u8; size])
      .send()
      .await
      .map_err(|e| format!("Upload test failed: {e}"))
      .and_then(|r| accept("Upload test", r))?;
    total.fetch_add(size as u64, Ordering::Relaxed);
    size = next_upload_chunk(size, start.elapsed());
  }
}

/// Runs `STREAMS` copies of a transfer until the time or byte cap, and returns the
/// speed of all of them together. A stream that fails leaves the others running;
/// the phase fails only when none is left. Returning drops the set, which stops
/// every stream.
async fn measure<F, Fut>(
  cancel: &AtomicBool,
  client: &reqwest::Client,
  stream: F,
  max_bytes: u64,
  max_secs: u64,
  mut on_tick: impl FnMut(f64, f64),
) -> Result<f64, String>
where
  F: Fn(reqwest::Client, Arc<AtomicU64>) -> Fut,
  Fut: Future<Output = Result<(), String>> + Send + 'static,
{
  check_cancelled(cancel)?;
  let total = Arc::new(AtomicU64::new(0));
  let mut streams = JoinSet::new();
  for _ in 0..STREAMS {
    streams.spawn(stream(client.clone(), total.clone()));
  }

  let start = Instant::now();
  let max_time = Duration::from_secs(max_secs);
  let mut ramp = None;
  let mut failure = String::from("Speed test transfer stopped.");
  loop {
    tokio::time::sleep(TICK).await;
    check_cancelled(cancel)?;
    while let Some(done) = streams.try_join_next() {
      match done {
        Ok(Err(e)) => failure = e,
        Err(e) => failure = e.to_string(),
        Ok(Ok(())) => {}
      }
    }
    if streams.is_empty() {
      return Err(failure);
    }

    let bytes = total.load(Ordering::Relaxed);
    let elapsed = start.elapsed();
    if ramp.is_none() && elapsed >= RAMP_UP {
      ramp = Some((bytes, elapsed));
    }
    let speed = steady_mbps(bytes, elapsed, ramp);
    if bytes >= max_bytes || elapsed >= max_time {
      return Ok(speed);
    }
    let byte_frac = bytes as f64 / max_bytes as f64;
    let time_frac = elapsed.as_secs_f64() / max_time.as_secs_f64();
    on_tick(byte_frac.max(time_frac).min(1.0), speed);
  }
}

#[tauri::command]
pub fn cancel_speedtest(state: State<'_, SpeedtestState>) {
  if let Ok(guard) = state.cancel.lock() {
    if let Some(flag) = guard.as_ref() {
      flag.store(true, Ordering::Relaxed);
    }
  }
}

#[tauri::command]
pub async fn run_speedtest(
  app: AppHandle,
  state: State<'_, SpeedtestState>,
) -> Result<SpeedtestResult, String> {
  let cancel = {
    let mut guard = state.cancel.lock().map_err(|_| "Speed test state unavailable.")?;
    if guard.is_some() {
      return Err("A speed test is already running.".into());
    }
    let flag = Arc::new(AtomicBool::new(false));
    *guard = Some(flag.clone());
    flag
  };
  let _guard = RunGuard { state: &state.cancel };

  let client = reqwest::Client::builder()
    .user_agent("LOQ-Monitor")
    .connect_timeout(Duration::from_secs(10))
    .timeout(Duration::from_secs(30))
    .build()
    .map_err(|e| format!("Could not start HTTP client: {e}"))?;

  // 1. Latency & jitter (1 warmup + PING_PROBES measurements)
  emit_progress(
    &app,
    SpeedtestProgress {
      phase: "ping".into(),
      progress_pct: 2,
      ping_ms: None,
      jitter_ms: None,
      download_mbps: None,
      upload_mbps: None,
    },
  );

  let ping_url = format!("{DOWNLOAD_URL}0");
  let warmup = until_cancelled(&cancel, client.get(&ping_url).send())
    .await?
    .map_err(|e| format!("Could not reach speed test server: {e}"))
    .and_then(|r| accept("Reaching the speed test server", r))?;

  let mut public_ip = warmup
    .headers()
    .get("cf-meta-ip")
    .and_then(|v| v.to_str().ok())
    .map(|s| s.trim().to_string())
    .filter(|s| !s.is_empty());

  if public_ip.is_none() {
    if let Ok(Ok(meta_resp)) = until_cancelled(&cancel, client.get(META_URL).send()).await {
      if let Ok(Ok(text)) = until_cancelled(&cancel, meta_resp.text()).await {
        if let Ok(json) = serde_json::from_str::<serde_json::Value>(&text) {
          public_ip = json["clientIp"]
            .as_str()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        }
      }
    }
  }

  let mut samples = Vec::with_capacity(PING_PROBES);
  for i in 0..PING_PROBES {
    check_cancelled(&cancel)?;
    let t0 = Instant::now();
    until_cancelled(&cancel, client.get(&ping_url).send())
      .await?
      .map_err(|e| format!("Ping probe failed: {e}"))
      .and_then(|r| accept("Ping probe", r))?;
    samples.push(t0.elapsed().as_secs_f64() * 1000.0);
    let (ping_ms, jitter_ms) = calc_ping_stats(&samples);
    let pct = 5 + ((i + 1) * 15 / PING_PROBES) as u8;
    emit_progress(
      &app,
      SpeedtestProgress {
        phase: "ping".into(),
        progress_pct: pct,
        ping_ms: Some(ping_ms),
        jitter_ms: Some(jitter_ms),
        download_mbps: None,
        upload_mbps: None,
      },
    );
  }
  let (ping_ms, jitter_ms) = calc_ping_stats(&samples);

  // 2. Download test
  let download_mbps = measure(
    &cancel,
    &client,
    download_stream,
    DOWNLOAD_MAX_BYTES,
    DOWNLOAD_MAX_SECS,
    |frac, speed| {
      emit_progress(
        &app,
        SpeedtestProgress {
          phase: "download".into(),
          progress_pct: 20 + (frac * 40.0) as u8,
          ping_ms: Some(ping_ms),
          jitter_ms: Some(jitter_ms),
          download_mbps: Some(speed),
          upload_mbps: None,
        },
      );
    },
  )
  .await?;
  emit_progress(
    &app,
    SpeedtestProgress {
      phase: "download".into(),
      progress_pct: 60,
      ping_ms: Some(ping_ms),
      jitter_ms: Some(jitter_ms),
      download_mbps: Some(download_mbps),
      upload_mbps: None,
    },
  );

  // 3. Upload test
  let upload_mbps = measure(
    &cancel,
    &client,
    upload_stream,
    UPLOAD_MAX_BYTES,
    UPLOAD_MAX_SECS,
    |frac, speed| {
      emit_progress(
        &app,
        SpeedtestProgress {
          phase: "upload".into(),
          progress_pct: 60 + (frac * 38.0) as u8,
          ping_ms: Some(ping_ms),
          jitter_ms: Some(jitter_ms),
          download_mbps: Some(download_mbps),
          upload_mbps: Some(speed),
        },
      );
    },
  )
  .await?;

  Ok(SpeedtestResult {
    ping_ms,
    jitter_ms,
    download_mbps,
    upload_mbps,
    public_ip,
    server: "Cloudflare",
  })
}

#[cfg(test)]
mod tests {
  use super::*;

  fn block_on<T>(f: impl Future<Output = T>) -> T {
    tokio::runtime::Builder::new_current_thread().enable_time().build().unwrap().block_on(f)
  }

  #[test]
  fn cancel_interrupts_a_request_that_never_answers() {
    let cancel = Arc::new(AtomicBool::new(false));
    let flag = cancel.clone();
    std::thread::spawn(move || {
      std::thread::sleep(Duration::from_millis(150));
      flag.store(true, Ordering::Relaxed);
    });
    let started = Instant::now();
    let result = block_on(until_cancelled(&cancel, std::future::pending::<()>()));
    assert_eq!(result, Err("Speed test cancelled.".to_string()));
    assert!(started.elapsed() < Duration::from_secs(2));
  }

  #[test]
  fn a_finished_request_passes_through() {
    let cancel = AtomicBool::new(false);
    assert_eq!(block_on(until_cancelled(&cancel, async { 7 })), Ok(7));
  }

  #[test]
  fn mbps_calculates_megabits_per_second() {
    assert_eq!(mbps(12_500_000, Duration::from_secs(1)), 100.0);
    assert_eq!(mbps(0, Duration::from_secs(2)), 0.0);
    assert_eq!(mbps(1_000_000, Duration::ZERO), 0.0);
  }

  #[test]
  fn steady_speed_leaves_out_the_ramp_up() {
    let ramp = Some((5_000_000, Duration::from_secs(2)));
    assert_eq!(steady_mbps(55_000_000, Duration::from_secs(6), ramp), 100.0);
    assert_eq!(steady_mbps(12_500_000, Duration::from_secs(1), None), 100.0);
    // Ended right after the ramp-up sample: nothing to average yet.
    assert_eq!(steady_mbps(25_000_000, Duration::from_secs(2), ramp), 100.0);
  }

  #[test]
  fn upload_chunk_follows_the_line_speed() {
    let fast = Duration::from_millis(100);
    let slow = Duration::from_secs(3);
    assert_eq!(next_upload_chunk(1_000_000, fast), 2_000_000);
    assert_eq!(next_upload_chunk(1_000_000, Duration::from_secs(1)), 1_000_000);
    assert_eq!(next_upload_chunk(1_000_000, slow), 500_000);
    assert_eq!(next_upload_chunk(UPLOAD_MAX_CHUNK_BYTES, fast), UPLOAD_MAX_CHUNK_BYTES);
    assert_eq!(next_upload_chunk(UPLOAD_MIN_CHUNK_BYTES, slow), UPLOAD_MIN_CHUNK_BYTES);
  }

  #[test]
  fn rate_limit_says_how_long_to_wait() {
    assert!(limit_message(Some("3591")).ends_with("Try again in 60 minutes."));
    assert!(limit_message(Some("20")).ends_with("Try again in 1 minute."));
    assert!(limit_message(None).ends_with("Try again later."));
  }

  #[test]
  fn ping_stats_computes_median_and_jitter() {
    let (ping, jitter) = calc_ping_stats(&[10.0, 14.0, 12.0, 20.0, 12.0]);
    assert_eq!(ping, 12.0);
    // diffs: |14-10|=4, |12-14|=2, |20-12|=8, |12-20|=8 -> avg = 22/4 = 5.5
    assert!((jitter - 5.5).abs() < 1e-9);
  }

  #[test]
  fn ping_stats_handles_empty_and_single() {
    assert_eq!(calc_ping_stats(&[]), (0.0, 0.0));
    assert_eq!(calc_ping_stats(&[15.5]), (15.5, 0.0));
  }
}
