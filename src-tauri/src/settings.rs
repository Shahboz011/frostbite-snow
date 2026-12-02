//! User settings, persisted as JSON at
//! `%APPDATA%\app.frostbite.desktop\settings.json`.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Intensity {
    Light,
    #[default]
    Normal,
    Blizzard,
}

/// Every field has a default so older/partial files keep loading.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub enabled: bool,
    pub intensity: Intensity,
    /// -1 (strong, blowing left) … 1 (strong, blowing right).
    pub wind: f32,
    pub snow_on_windows: bool,
    pub snow_on_taskbar: bool,
    pub snow_on_icons: bool,
    pub snowman: bool,
    pub icicles: bool,
    pub snowballs: bool,
    pub launch_at_startup: bool,
    /// Show the bundled winter wallpaper (applied on first run; turning it off
    /// restores the user's own).
    pub winter_wallpaper: bool,
    /// Santa flies over every 10 minutes and drops gifts.
    pub santa: bool,
    /// The polar bear chases a penguin that stole its fish, every 12 minutes.
    pub polar_chase: bool,
    /// A bulldozer clears the taskbar snow every 10 minutes.
    pub plow: bool,
    /// A big grumpy troll rises from the bottom now and then, growls and
    /// stomps. Off by default: it makes noise.
    pub troll: bool,
    /// Troll sound volume, 0 (silent) … 1.
    pub troll_volume: f32,
    /// A snow hare hops along the taskbar snow now and then; his steps crunch.
    pub bunny: bool,
    /// Bunny step sound volume, 0 (silent) … 1.
    pub bunny_volume: f32,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            enabled: true,
            intensity: Intensity::Normal,
            wind: 0.0,
            snow_on_windows: true,
            snow_on_taskbar: true,
            snow_on_icons: true,
            snowman: true,
            icicles: true,
            snowballs: false,
            launch_at_startup: false,
            winter_wallpaper: true,
            santa: true,
            polar_chase: true,
            plow: true,
            troll: false,
            troll_volume: 0.5,
            bunny: true,
            bunny_volume: 0.5,
        }
    }
}

/// Wind menu positions (a "slider" in a tray menu): -3..=3 → -1..=1.
pub const WIND_STEPS: i32 = 3;

impl Settings {
    pub fn sanitize(mut self) -> Self {
        if !self.wind.is_finite() {
            self.wind = 0.0;
        }
        self.wind = self.wind.clamp(-1.0, 1.0);
        if !self.troll_volume.is_finite() {
            self.troll_volume = 0.5;
        }
        self.troll_volume = self.troll_volume.clamp(0.0, 1.0);
        if !self.bunny_volume.is_finite() {
            self.bunny_volume = 0.5;
        }
        self.bunny_volume = self.bunny_volume.clamp(0.0, 1.0);
        self
    }

    pub fn wind_step(&self) -> i32 {
        (self.wind * WIND_STEPS as f32).round() as i32
    }

    pub fn load(path: &Path) -> Self {
        std::fs::read_to_string(path)
            .ok()
            .and_then(|s| serde_json::from_str::<Settings>(&s).ok())
            .unwrap_or_default()
            .sanitize()
    }

    /// Write via a temp file + rename so a crash never leaves a half-written file.
    pub fn save(&self, path: &Path) -> std::io::Result<()> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let tmp = path.with_extension("json.tmp");
        std::fs::write(&tmp, serde_json::to_vec_pretty(self)?)?;
        std::fs::rename(tmp, path)
    }
}

pub fn path_in(dir: PathBuf) -> PathBuf {
    dir.join("settings.json")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn partial_file_uses_defaults() {
        let s: Settings = serde_json::from_str(r#"{"intensity":"blizzard","wind":5}"#).unwrap();
        let s = s.sanitize();
        assert_eq!(s.intensity, Intensity::Blizzard);
        assert_eq!(s.wind, 1.0);
        assert!(s.enabled && s.snow_on_windows);
    }

    #[test]
    fn roundtrip() {
        let dir = std::env::temp_dir().join(format!("frostbite-test-{}", std::process::id()));
        let p = path_in(dir.clone());
        let s = Settings { intensity: Intensity::Light, wind: -0.33, icicles: false, ..Default::default() };
        s.save(&p).unwrap();
        assert_eq!(Settings::load(&p), s);
        assert_eq!(Settings::load(&p).wind_step(), -1);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn troll_is_off_by_default_and_volume_is_clamped() {
        let s: Settings = serde_json::from_str(r#"{"trollVolume":3}"#).unwrap();
        let s = s.sanitize();
        assert!(!s.troll);
        assert_eq!(s.troll_volume, 1.0);
        assert!(!Settings::default().troll);
    }

    #[test]
    fn bunny_is_on_by_default_and_volume_is_clamped() {
        let s: Settings = serde_json::from_str(r#"{"bunnyVolume":-2}"#).unwrap();
        let s = s.sanitize();
        assert!(s.bunny);
        assert_eq!(s.bunny_volume, 0.0);
    }

    #[test]
    fn garbage_file_falls_back() {
        let dir = std::env::temp_dir().join(format!("frostbite-test-g{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let p = path_in(dir.clone());
        std::fs::write(&p, "not json").unwrap();
        assert_eq!(Settings::load(&p), Settings::default());
        let _ = std::fs::remove_dir_all(dir);
    }
}
