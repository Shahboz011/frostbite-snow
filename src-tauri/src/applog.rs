//! Frostbite's log file: `%APPDATA%\app.frostbite.desktop\frostbite.log`.
//!
//! Errors from Rust (panics included), errors from both windows' JavaScript,
//! and why the snow paused all land here, so a broken install can be
//! diagnosed from one file (Settings → "Open log").

use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;

static PATH: Mutex<Option<PathBuf>> = Mutex::new(None);

/// Past this size the log moves to `frostbite.old.log` at the next start.
const MAX_BYTES: u64 = 512 * 1024;

/// Open the log in `dir` and send panics to it. Call once, first thing.
pub fn init(dir: Option<PathBuf>) {
    let Some(dir) = dir else { return };
    let _ = std::fs::create_dir_all(&dir);
    let path = dir.join("frostbite.log");
    if std::fs::metadata(&path).map(|m| m.len() > MAX_BYTES).unwrap_or(false) {
        let _ = std::fs::rename(&path, dir.join("frostbite.old.log"));
    }
    if let Ok(mut p) = PATH.lock() {
        *p = Some(path);
    }
    let prev = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        write("PANIC", &info.to_string());
        prev(info);
    }));
}

pub fn path() -> Option<PathBuf> {
    PATH.lock().ok()?.clone()
}

/// Append one line (continuation lines indented). Never fails loudly.
pub fn write(level: &str, msg: &str) {
    let Some(path) = path() else { return };
    let line = format!("{} {level:<5} {}\n", now_utc(), msg.trim_end().replace('\n', "\n                          "));
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
        let _ = f.write_all(line.as_bytes());
    }
}

fn now_utc() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    format_utc(secs)
}

/// "YYYY-MM-DD HH:MM:SS UTC" (days → civil date: Howard Hinnant's algorithm).
fn format_utc(secs: i64) -> String {
    let (days, rem) = (secs.div_euclid(86_400), secs.rem_euclid(86_400));
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + if m <= 2 { 1 } else { 0 };
    format!("{y:04}-{m:02}-{d:02} {:02}:{:02}:{:02} UTC", rem / 3600, rem % 3600 / 60, rem % 60)
}

#[cfg(test)]
mod tests {
    use super::format_utc;

    #[test]
    fn formats_utc_dates() {
        assert_eq!(format_utc(0), "1970-01-01 00:00:00 UTC");
        assert_eq!(format_utc(951_782_400), "2000-02-29 00:00:00 UTC");
        assert_eq!(format_utc(1_796_321_300), "2026-12-03 18:08:20 UTC");
        assert_eq!(format_utc(4_107_542_399), "2100-02-28 23:59:59 UTC");
    }
}
