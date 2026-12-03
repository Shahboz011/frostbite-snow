use frostbite_platform::{Rect, Surfaces};
use serde::Serialize;
use tauri::{AppHandle, Emitter, State, Wry};

use crate::{layout::Layout, settings::Settings, state::Power, AppState};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Boot {
    layout: Layout,
    surfaces: Surfaces,
    settings: Settings,
    power: Power,
    debug: bool,
    platform: &'static str,
    /// 0.1.<build number> in CI builds; the update check compares it.
    version: String,
}

/// Everything the frontend needs to start.
#[tauri::command]
pub fn boot(app: AppHandle<Wry>, state: State<'_, AppState>) -> Boot {
    if !state.overlay_booted.swap(true, std::sync::atomic::Ordering::SeqCst) {
        crate::applog::write("INFO", "snow window page is running (asked for start data)");
    }
    Boot {
        layout: state.layout.lock().unwrap().clone(),
        surfaces: state.surfaces.lock().unwrap().clone(),
        settings: state.settings.lock().unwrap().clone(),
        power: *state.power.lock().unwrap(),
        debug: state.debug,
        platform: state.platform.name(),
        version: app.package_info().version.to_string(),
    }
}

/// The newest release; the update notification and Settings' Download button lead here.
const RELEASES_URL: &str = "https://github.com/Shahboz011/frostbite-snow/releases/latest";

/// The overlay found a newer build on GitHub: tell the user once.
#[tauri::command]
pub fn notify_update(app: AppHandle<Wry>, build: u32) {
    use tauri_plugin_notification::NotificationExt;
    let _ = app
        .notification()
        .builder()
        .title("Frostbite update available")
        .body(format!("Build {build} is ready. Click the snowflake in the tray, then Download."))
        .show();
}

/// Has the snow window's page started? (Settings warns when it hasn't.)
#[tauri::command]
pub fn overlay_started(state: State<'_, AppState>) -> bool {
    state.overlay_booted.load(std::sync::atomic::Ordering::SeqCst)
}

/// A line for the log file from one of the windows (errors, startup notes).
#[tauri::command]
pub fn log_line(level: String, source: String, message: String) {
    let level = if level == "error" { "ERROR" } else { "INFO" };
    let source: String = source.chars().take(40).collect();
    let message: String = message.chars().take(2000).collect();
    crate::applog::write(level, &format!("[{source}] {message}"));
}

/// Settings → "Open log": show the log file in Notepad.
#[tauri::command]
pub fn open_log() {
    let Some(path) = crate::applog::path() else { return };
    if !path.exists() {
        crate::applog::write("INFO", "log opened (nothing logged yet)");
    }
    #[cfg(windows)]
    {
        let _ = std::process::Command::new("notepad.exe").arg(&path).spawn();
    }
}

/// Open the newest release page in the default browser.
#[tauri::command]
pub fn open_download() {
    #[cfg(windows)]
    {
        let _ = std::process::Command::new("explorer").arg(RELEASES_URL).spawn();
    }
}

#[derive(serde::Deserialize)]
pub struct RectIn {
    x: i32,
    y: i32,
    w: i32,
    h: i32,
}

/// What the Settings window shows.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsView {
    settings: Settings,
    /// "Launch at startup" works on this platform.
    autostart_supported: bool,
    version: String,
}

#[tauri::command]
pub fn get_settings(app: AppHandle<Wry>, state: State<'_, AppState>) -> SettingsView {
    SettingsView {
        settings: state.settings.lock().unwrap().clone(),
        autostart_supported: state.platform.autostart_enabled().is_some(),
        version: app.package_info().version.to_string(),
    }
}

/// The Settings window changed something.
#[tauri::command]
pub fn update_settings(app: AppHandle<Wry>, settings: Settings) {
    crate::apply_settings(&app, settings.sanitize());
}

#[tauri::command]
pub fn send_santa(app: AppHandle<Wry>) {
    let _ = app.emit_to(crate::OVERLAY_LABEL, "frostbite://santa", ());
}

#[tauri::command]
pub fn send_polar(app: AppHandle<Wry>) {
    let _ = app.emit_to(crate::OVERLAY_LABEL, "frostbite://polar", ());
}

#[tauri::command]
pub fn send_plow(app: AppHandle<Wry>) {
    let _ = app.emit_to(crate::OVERLAY_LABEL, "frostbite://plow", ());
}

#[tauri::command]
pub fn send_troll(app: AppHandle<Wry>) {
    let _ = app.emit_to(crate::OVERLAY_LABEL, "frostbite://troll", ());
}

#[tauri::command]
pub fn send_bunny(app: AppHandle<Wry>) {
    let _ = app.emit_to(crate::OVERLAY_LABEL, "frostbite://bunny", ());
}

#[tauri::command]
pub fn shake_snow(app: AppHandle<Wry>) {
    let _ = app.emit_to(crate::OVERLAY_LABEL, "frostbite://shake", ());
}

#[tauri::command]
pub fn quit_app(app: AppHandle<Wry>) {
    app.exit(0);
}

/// Overlay-relative regions that should receive the mouse (snowman, a pile
/// being dug). `capture` keeps the mouse during a drag.
#[tauri::command]
pub fn set_hit_regions(state: State<'_, AppState>, regions: Vec<RectIn>, capture: bool) {
    let mut hit = state.hit.lock().unwrap();
    hit.regions = regions
        .into_iter()
        .map(|r| Rect::new(r.x, r.y, r.w, r.h))
        .collect();
    hit.capture = capture;
}
