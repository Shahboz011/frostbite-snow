//! OS integration layer for Frostbite.
//!
//! Everything that talks to the operating system directly lives behind the
//! [`Platform`] trait so a macOS backend can be added later without touching
//! the app or the frontend. All coordinates are **physical pixels in virtual
//! screen space** (the same space `GetCursorPos` / `EnumDisplayMonitors` use on
//! a per-monitor-DPI-aware process).

use raw_window_handle::RawWindowHandle;
use serde::Serialize;

#[cfg(windows)]
mod windows;
#[cfg(not(windows))]
mod stub;

/// Axis-aligned rectangle in physical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

impl Rect {
    pub const fn new(x: i32, y: i32, w: i32, h: i32) -> Self {
        Self { x, y, w, h }
    }
    pub const fn right(&self) -> i32 {
        self.x + self.w
    }
    pub const fn bottom(&self) -> i32 {
        self.y + self.h
    }
    pub const fn contains(&self, p: Point) -> bool {
        p.x >= self.x && p.y >= self.y && p.x < self.right() && p.y < self.bottom()
    }
    pub fn union(&self, o: &Rect) -> Rect {
        let x = self.x.min(o.x);
        let y = self.y.min(o.y);
        Rect::new(x, y, self.right().max(o.right()) - x, self.bottom().max(o.bottom()) - y)
    }
    pub const fn offset(&self, dx: i32, dy: i32) -> Rect {
        Rect::new(self.x + dx, self.y + dy, self.w, self.h)
    }
}

/// A visible top-level window that snow can land on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct WindowSurface {
    /// Stable for the window's lifetime (the HWND on Windows).
    pub id: u64,
    /// Visible frame bounds (no invisible resize borders or drop shadow).
    pub rect: Rect,
}

/// Everything snow interacts with, in virtual-screen physical px.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize)]
pub struct Surfaces {
    /// Top of the z-order first.
    pub windows: Vec<WindowSurface>,
    pub taskbars: Vec<Rect>,
    /// Desktop icon image rects (behind every window).
    pub icons: Vec<Rect>,
}

impl Surfaces {
    pub fn offset(&self, dx: i32, dy: i32) -> Surfaces {
        Surfaces {
            windows: self
                .windows
                .iter()
                .map(|w| WindowSurface { id: w.id, rect: w.rect.offset(dx, dy) })
                .collect(),
            taskbars: self.taskbars.iter().map(|r| r.offset(dx, dy)).collect(),
            icons: self.icons.iter().map(|r| r.offset(dx, dy)).collect(),
        }
    }
}

/// Things that pause the snow or change its frame rate.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemState {
    /// A fullscreen app, game or presentation is in the foreground.
    pub fullscreen: bool,
    /// Lock screen (or UAC secure desktop) is showing.
    pub locked: bool,
    /// Running on battery or with battery saver on.
    pub on_battery: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
pub struct Point {
    pub x: i32,
    pub y: i32,
}

/// One physical display.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorInfo {
    /// Full monitor bounds.
    pub rect: Rect,
    /// Bounds minus taskbar / app bars.
    pub work: Rect,
    /// DPI scale (1.0 = 96 DPI).
    pub scale: f64,
    pub primary: bool,
}

/// An opaque, `Send`-able native window handle (HWND on Windows, NSView* on macOS).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct NativeHandle(pub isize);

impl NativeHandle {
    pub fn from_raw(raw: RawWindowHandle) -> Option<Self> {
        match raw {
            RawWindowHandle::Win32(h) => Some(Self(h.hwnd.get())),
            RawWindowHandle::AppKit(h) => Some(Self(h.ns_view.as_ptr() as isize)),
            _ => None,
        }
    }
}

#[derive(Debug)]
pub struct PlatformError(pub String);

impl std::fmt::Display for PlatformError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}
impl std::error::Error for PlatformError {}

pub type Result<T> = std::result::Result<T, PlatformError>;

/// The OS backend. Implementations must be cheap to call from a polling thread.
pub trait Platform: Send + Sync {
    fn name(&self) -> &'static str;

    /// All active monitors. Returning an empty list means "not supported here",
    /// and the app falls back to the windowing toolkit's monitor list.
    fn monitors(&self) -> Vec<MonitorInfo>;

    /// Cursor position in virtual-screen physical pixels, or `None` if
    /// unavailable (the app then falls back to the toolkit).
    fn cursor_pos(&self) -> Option<Point>;

    /// Turn a freshly created window into a snow overlay: hidden from the
    /// taskbar and Alt-Tab, never takes focus, excluded from Aero Peek, topmost.
    /// Safe to call repeatedly (the toolkit may rewrite extended styles when
    /// click-through is toggled, so the app re-applies after each toggle).
    fn prepare_overlay(&self, window: NativeHandle) -> Result<()>;

    /// Re-assert topmost z-order without activating. Called periodically so
    /// the overlay stays above the taskbar after the user clicks it.
    fn raise_overlay(&self, window: NativeHandle);

    /// Visible app windows (z-ordered, top first) and taskbar rects.
    /// Skips cloaked, minimized, tool and click-through windows, shell
    /// windows, and `own`. Called ~10 Hz, so it must stay cheap.
    fn surfaces(&self, own: Option<NativeHandle>) -> Surfaces;

    /// Fullscreen / lock / power. Called ~2 Hz.
    fn system_state(&self, own: Option<NativeHandle>) -> SystemState;

    /// Why the snow is paused, in words, for the log ("" if unknown). Only
    /// called when the pause starts.
    fn pause_reason(&self, _own: Option<NativeHandle>) -> String {
        String::new()
    }

    /// Show or hide the overlay without activating it. Returns false if the
    /// backend can't, and the app falls back to the toolkit.
    fn set_overlay_visible(&self, window: NativeHandle, visible: bool) -> bool;

    /// Launch-at-login state. `None` = not supported on this backend.
    fn autostart_enabled(&self) -> Option<bool>;
    fn set_autostart(&self, enable: bool) -> Result<()>;

    /// Desktop icon rects. `None` = couldn't read them (unsupported, explorer
    /// not running, access denied); the app then skips icon snow.
    /// Called ~1 Hz and only while icon snow is enabled.
    fn desktop_icons(&self) -> Option<Vec<Rect>>;

    /// Show `image` as the desktop wallpaper, remembering the user's own one.
    fn set_wallpaper(&self, image: &std::path::Path) -> Result<()>;
    /// Put the user's own wallpaper back (unless they changed it since).
    fn restore_wallpaper(&self) -> Result<()>;

    /// Started by the OS at sign-in ("Launch at startup"), not by the user.
    fn launched_at_login(&self) -> bool;
}

/// The backend for the current OS.
pub fn current() -> Box<dyn Platform> {
    #[cfg(windows)]
    {
        Box::new(windows::WindowsPlatform::new())
    }
    #[cfg(not(windows))]
    {
        Box::new(stub::StubPlatform)
    }
}
