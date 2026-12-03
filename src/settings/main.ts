/**
 * Settings window. Every change goes to Rust (`update_settings`), which saves
 * it, updates the tray and tells the overlay; we re-render from the
 * `frostbite://settings` broadcast so tray changes show up here too.
 *
 * In a plain browser (vite dev) it runs against an in-memory mock.
 */
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { DEFAULT_SETTINGS, type Intensity, type Settings } from "../types";
import { STATUS_KEY, describeStatus, installErrorLogging, readStatus } from "../status";
import { UPDATE_KEY, pendingUpdate } from "../update";

interface SettingsView {
  settings: Settings;
  autostartSupported: boolean;
  version: string;
}

type BoolKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

interface Toggle {
  key: BoolKey;
  section: "settle" | "fun" | "desktop";
  name: string;
  desc?: string;
  /** Extra control at the end of the row. */
  action?: { id: string; label: string };
}

const TOGGLES: Toggle[] = [
  { key: "snowOnWindows", section: "settle", name: "Windows", desc: "Snow piles up on top of open windows" },
  { key: "snowOnTaskbar", section: "settle", name: "Taskbar", desc: "Snow builds up along the bottom of the screen" },
  { key: "snowOnIcons", section: "settle", name: "Desktop icons" },
  { key: "icicles", section: "settle", name: "Icicles", desc: "Hang from snowy ledges" },
  { key: "snowman", section: "fun", name: "Snowman", desc: "Hold the mouse on taskbar snow and drag to roll a snowball" },
  { key: "snowballs", section: "fun", name: "Snowball fights", desc: "Snowmen throw snowballs at each other" },
  {
    key: "santa",
    section: "fun",
    name: "Santa",
    desc: "Flies by every 10 minutes and drops gifts. Click a gift to open it.",
    action: { id: "santaNow", label: "Send now" },
  },
  {
    key: "polarChase",
    section: "fun",
    name: "Fish thief",
    desc: "Every 12 minutes a penguin steals a polar bear's fish and the chase is on. Click the bear to trip it.",
    action: { id: "polarNow", label: "Play now" },
  },
  {
    key: "plow",
    section: "fun",
    name: "Snow plow",
    desc: "Every 10 minutes a bulldozer clears the snow off the taskbar (it drives around snowmen).",
    action: { id: "plowNow", label: "Send now" },
  },
  {
    key: "troll",
    section: "fun",
    name: "Troll",
    desc: "Now and then a big grumpy troll rises from the bottom of the screen, growls and stomps the snow off. Click him to scare him away. Off by default.",
    action: { id: "trollNow", label: "Send now" },
  },
  {
    key: "bunny",
    section: "fun",
    name: "Snow bunny",
    desc: "Now and then a little hare hops along the taskbar snow, leaving paw prints. Every hop crunches. Click him and he bolts.",
    action: { id: "bunnyNow", label: "Send now" },
  },
  { key: "winterWallpaper", section: "desktop", name: "Winter wallpaper", desc: "Turn off to get your own wallpaper back" },
  { key: "launchAtStartup", section: "desktop", name: "Launch at startup", desc: "Start Frostbite when you sign in" },
];

const WIND_LABELS: Record<string, string> = {
  "-3": "Strong, to the left",
  "-2": "Moderate, to the left",
  "-1": "Light, to the left",
  "0": "Calm",
  "1": "Light, to the right",
  "2": "Moderate, to the right",
  "3": "Strong, to the right",
};

const native = "__TAURI_INTERNALS__" in window;
installErrorLogging("settings");
let settings: Settings = { ...DEFAULT_SETTINGS };

const api = {
  async load(): Promise<SettingsView> {
    if (native) return invoke<SettingsView>("get_settings");
    return { settings: { ...DEFAULT_SETTINGS }, autostartSupported: true, version: new URLSearchParams(location.search).get("version") ?? "dev" };
  },
  save(s: Settings): void {
    if (native) void invoke("update_settings", { settings: s });
  },
  openLog(): void {
    if (native) void invoke("open_log");
    else console.log("[mock] open log");
  },
  openDownload(): void {
    if (native) void invoke("open_download");
    else window.open("https://github.com/Shahboz011/frostbite-snow/releases/latest");
  },
  call(cmd: "send_santa" | "send_polar" | "send_plow" | "send_troll" | "send_bunny" | "shake_snow" | "quit_app"): void {
    if (native) void invoke(cmd);
    else console.log(`[mock] ${cmd}`);
  },
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function buildRows(autostartSupported: boolean): void {
  for (const t of TOGGLES) {
    if (t.key === "launchAtStartup" && !autostartSupported) continue;
    const row = document.createElement("div");
    row.className = "row";
    const label = document.createElement("div");
    label.className = "label";
    const name = document.createElement("div");
    name.className = "name";
    name.textContent = t.name;
    label.append(name);
    if (t.desc) {
      const d = document.createElement("div");
      d.className = "desc";
      d.textContent = t.desc;
      label.append(d);
    }
    row.append(label);
    if (t.action) {
      const b = document.createElement("button");
      b.className = "btn";
      b.id = t.action.id;
      b.textContent = t.action.label;
      row.append(b);
    }
    const sw = document.createElement("label");
    sw.className = "switch";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.id = `t-${t.key}`;
    input.setAttribute("aria-label", t.name);
    input.addEventListener("change", () => change({ [t.key]: input.checked }));
    sw.append(input, document.createElement("span"));
    row.append(sw);
    $(t.section).append(row);
    if (t.key === "troll") $(t.section).append(volumeRow("trollVolume", "Troll volume"));
    if (t.key === "bunny") $(t.section).append(volumeRow("bunnyVolume", "Bunny steps volume"));
  }
}

/** Volume slider for a sound setting (0 = silent). */
function volumeRow(key: "trollVolume" | "bunnyVolume", title: string): HTMLElement {
  const row = document.createElement("div");
  row.className = "row";
  const label = document.createElement("div");
  label.className = "label";
  const name = document.createElement("div");
  name.className = "name";
  name.textContent = title;
  const d = document.createElement("div");
  d.className = "desc";
  d.id = `${key}Value`;
  label.append(name, d);
  const range = document.createElement("input");
  range.type = "range";
  range.id = key;
  range.min = "0";
  range.max = "100";
  range.step = "5";
  range.setAttribute("aria-label", title);
  // Sliders are full width by default, which squeezed the label on top of it.
  range.style.flex = "0 0 48%";
  range.style.width = "48%";
  range.addEventListener("input", () => change({ [key]: Number(range.value) / 100 }));
  row.append(label, range);
  return row;
}

function change(patch: Partial<Settings>): void {
  settings = { ...settings, ...patch };
  render();
  api.save(settings);
}

/** The snow window's real state (it reports through localStorage). */
const openedAt = Date.now();
let overlayStarted: boolean | null = null;

function renderStatus(): void {
  const el = $("status");
  const { text, warn } = describeStatus(readStatus(), settings.enabled, Date.now(), overlayStarted, Date.now() - openedAt < 15_000);
  el.textContent = (warn ? "⚠ " : "") + text;
  el.title = text;
  el.classList.toggle("warn", warn);
}
addEventListener("storage", (e) => {
  if (e.key === STATUS_KEY) renderStatus();
});
/** Ask the app whether the snow window's page is running, then redraw. */
function pollStatus(): void {
  if (native) {
    invoke<boolean>("overlay_started")
      .then((v) => (overlayStarted = v))
      .catch(() => {})
      .finally(renderStatus);
  } else {
    renderStatus();
  }
}
pollStatus();
setInterval(pollStatus, 3000);

function render(): void {
  const s = settings;
  $<HTMLInputElement>("enabled").checked = s.enabled;
  renderStatus();
  for (const b of $("intensity").querySelectorAll<HTMLButtonElement>("button")) {
    const on = b.dataset.v === s.intensity;
    b.classList.toggle("on", on);
    b.setAttribute("aria-checked", String(on));
  }
  const step = Math.round(s.wind * 3);
  $<HTMLInputElement>("wind").value = String(step);
  $("windValue").textContent = WIND_LABELS[String(step)] ?? "Calm";
  for (const t of TOGGLES) {
    const el = document.getElementById(`t-${t.key}`) as HTMLInputElement | null;
    if (el) el.checked = s[t.key];
  }
  // Snow-dependent sections look inactive while snow is off.
  for (const id of ["snowfall", "settle", "fun"]) $(id).classList.toggle("dim", !s.enabled);
  const santaNow = document.getElementById("santaNow") as HTMLButtonElement | null;
  if (santaNow) santaNow.disabled = !(s.santa && s.enabled);
  const polarNow = document.getElementById("polarNow") as HTMLButtonElement | null;
  if (polarNow) polarNow.disabled = !(s.polarChase && s.enabled);
  const plowNow = document.getElementById("plowNow") as HTMLButtonElement | null;
  if (plowNow) plowNow.disabled = !(s.plow && s.enabled && s.snowOnTaskbar);
  const trollNow = document.getElementById("trollNow") as HTMLButtonElement | null;
  // Sending by hand works even with the scheduled visits off.
  if (trollNow) trollNow.disabled = !s.enabled;
  const bunnyNow = document.getElementById("bunnyNow") as HTMLButtonElement | null;
  if (bunnyNow) bunnyNow.disabled = !(s.enabled && s.snowOnTaskbar);
  for (const key of ["trollVolume", "bunnyVolume"] as const) {
    const vol = document.getElementById(key) as HTMLInputElement | null;
    if (!vol) continue;
    const pct = Math.round((s[key] ?? 0.5) * 100);
    vol.value = String(pct);
    vol.disabled = key === "trollVolume" ? !s.troll : !s.bunny;
    $(`${key}Value`).textContent = pct === 0 ? "Silent" : `${pct}%`;
  }
}

/** A few slow flakes drifting across the header. */
function heroFlakes(): void {
  const c = $<HTMLCanvasElement>("flakes");
  const ctx = c.getContext("2d")!;
  const flakes = Array.from({ length: 40 }, () => ({ x: Math.random(), y: Math.random(), r: 0.6 + Math.random() * 1.6, v: 0.02 + Math.random() * 0.04, p: Math.random() * 6 }));
  let last = performance.now();
  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (c.width !== Math.round(w * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "rgba(255, 255, 255, 0.75)";
    for (const f of flakes) {
      if (settings.enabled) {
        f.y += f.v * dt * 3;
        f.p += dt;
      }
      if (f.y > 1.05) {
        f.y = -0.05;
        f.x = Math.random();
      }
      ctx.beginPath();
      ctx.arc((f.x + Math.sin(f.p) * 0.01) * w, f.y * h, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

async function start(): Promise<void> {
  const view = await api.load();
  settings = view.settings;
  buildRows(view.autostartSupported);
  $("version").textContent = `Frostbite ${view.version}`;
  // "Update available" banner, filled in by the overlay's update check.
  const showUpdate = () => {
    const build = pendingUpdate(view.version);
    $("update").classList.toggle("hidden", build === null);
    if (build !== null) $("updateText").textContent = `Update available: build ${build} (you have ${view.version})`;
  };
  showUpdate();
  addEventListener("storage", (e) => {
    if (e.key === UPDATE_KEY) showUpdate();
  });
  $("download").addEventListener("click", () => api.openDownload());

  $<HTMLInputElement>("enabled").addEventListener("change", (e) => change({ enabled: (e.target as HTMLInputElement).checked }));
  for (const b of $("intensity").querySelectorAll<HTMLButtonElement>("button")) {
    b.addEventListener("click", () => change({ intensity: b.dataset.v as Intensity }));
  }
  $<HTMLInputElement>("wind").addEventListener("input", (e) => change({ wind: Number((e.target as HTMLInputElement).value) / 3 }));
  $("santaNow")?.addEventListener("click", () => api.call("send_santa"));
  $("polarNow")?.addEventListener("click", () => api.call("send_polar"));
  $("plowNow")?.addEventListener("click", () => api.call("send_plow"));
  $("trollNow")?.addEventListener("click", () => api.call("send_troll"));
  $("bunnyNow")?.addEventListener("click", () => api.call("send_bunny"));
  $("shake").addEventListener("click", () => api.call("shake_snow"));
  $("quit").addEventListener("click", () => api.call("quit_app"));
  $("openLog").addEventListener("click", () => api.openLog());

  if (native) {
    void listen<Settings>("frostbite://settings", (e) => {
      settings = e.payload;
      render();
    });
  }
  render();
  heroFlakes();
}

void start();
