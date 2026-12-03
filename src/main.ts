import "./statusInit";
import { createBridge } from "./bridge";
import { FrameLoop } from "./loop";
import { PileRenderer } from "./snow/piles";
import { Canvas2DRenderer, createRenderer } from "./snow/renderer";
import { MAX_FLAKES, SnowSim } from "./snow/sim";
import { Yard } from "./snow/yard";
import { YardRenderer } from "./snow/yardRender";
import { Santa } from "./snow/santa";
import { SantaLayer } from "./snow/santaLayer";
import { PolarChase, PolarLayer } from "./snow/polar";
import { PlowLayer, SnowPlow } from "./snow/plow";
import { Troll } from "./snow/troll";
import { TrollLayer } from "./snow/trollRender";
import { Bunny } from "./snow/bunny";
import { BunnyLayer } from "./snow/bunnyRender";
import { DEFAULT_SETTINGS } from "./types";
import { logLine, report, reportError } from "./status";
import { checkForUpdate } from "./update";
import type { Layout, Power, Settings, Surfaces } from "./types";

const canvas = document.getElementById("snow") as HTMLCanvasElement;
const pileCanvas = document.getElementById("piles") as HTMLCanvasElement;
const objectCanvas = document.getElementById("objects") as HTMLCanvasElement;
const santaCanvas = document.getElementById("santa") as HTMLCanvasElement;
const critterCanvas = document.getElementById("critters") as HTMLCanvasElement;
const plowCanvas = document.getElementById("plow") as HTMLCanvasElement;
const trollCanvas = document.getElementById("troll") as HTMLCanvasElement;
const bunnyCanvas = document.getElementById("bunny") as HTMLCanvasElement;
const debugEl = document.getElementById("debug") as HTMLDivElement;

const bridge = createBridge();
const sim = new SnowSim();
const renderer = createRenderer(canvas, MAX_FLAKES);
report({ renderer: renderer.kind, fallback: renderer instanceof Canvas2DRenderer ? renderer.reason : undefined });
logLine("info", "snow", renderer instanceof Canvas2DRenderer ? `simple mode, graphics not available: ${renderer.reason}` : "snow window started (webgl2)");
const piles = new PileRenderer(pileCanvas);
const yard = new Yard(sim.ledges, (x, y, vx, vy, m, k) => sim.emitClump(x, y, vx, vy, m, k));
const yardRenderer = new YardRenderer(objectCanvas);
let hitKey = "";

/** Piles change slowly: redraw them at most this often unless something moved. */
const PILE_REDRAW_INTERVAL = 0.05;

let layout: Layout;
let surfaces: Surfaces = { windows: [], taskbars: [], icons: [] };
let settings: Settings = { ...DEFAULT_SETTINGS };
let power: Power = { paused: false, battery: false };
let debug = false;
let pileTimer = 0;

const now = () => performance.now() / 1000;

const santa = new Santa(sim.ledges, (x, y, vx, vy, m, k) => sim.emitClump(x, y, vx, vy, m, k), now());
const santaLayer = new SantaLayer(santaCanvas);
// Throw a snowball at Santa's sleigh to knock it out of the sky.
yard.hitTest = (x, y, r, vx) => santa.hitBySnowball(x, y, r, vx);
const polar = new PolarChase(sim.ledges, (x, y, vx, vy, m, k) => sim.emitClump(x, y, vx, vy, m, k), now());
const polarLayer = new PolarLayer(critterCanvas);
// Snowmen on the ground are obstacles the plow lifts its blade for.
const plow = new SnowPlow(
  sim.ledges,
  (x, y, vx, vy, m, k) => sim.emitClump(x, y, vx, vy, m, k),
  () => yard.stacks.map((s) => [s.balls[0].x - s.balls[0].r - 6 * s.balls[0].k, s.balls[0].x + s.balls[0].r + 6 * s.balls[0].k] as [number, number]),
  now(),
);
const plowLayer = new PlowLayer(plowCanvas);
// The troll (off by default). His stomp shakes the snow off the windows,
// topples every snowman, and gives the whole screen a jolt.
const troll = new Troll(now(), () => {
  sim.ledges.shakeWindows();
  yard.knockAll();
  document.body.animate(
    [{ transform: "translate(0, 0)" }, { transform: "translate(-6px, 4px)" }, { transform: "translate(5px, -3px)" }, { transform: "translate(-3px, 2px)" }, { transform: "translate(0, 0)" }],
    { duration: 420, easing: "ease-out" },
  );
  wake();
});
const trollLayer = new TrollLayer(trollCanvas);
// A snow hare hops along the ground snow now and then; his steps crunch.
const bunny = new Bunny(now(), sim.ledges);
const bunnyLayer = new BunnyLayer(bunnyCanvas);
/** If a flight comes due while it can't happen (fullscreen app, off), try again this soon. */
const SANTA_RETRY = 60;

function santaAllowed(): boolean {
  return settings.santa && settings.enabled;
}

function polarAllowed(): boolean {
  return settings.polarChase && settings.enabled;
}

function trollAllowed(): boolean {
  return settings.troll && settings.enabled;
}

function bunnyAllowed(): boolean {
  return settings.bunny && settings.enabled && settings.snowOnTaskbar;
}

function plowAllowed(): boolean {
  return settings.plow && settings.enabled && settings.snowOnTaskbar;
}

/** Start rendering unless paused (fullscreen app / lock screen). */
function wake(): void {
  if (!power.paused) loop.wake();
}

function resize(): void {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(window.innerWidth * dpr));
  const h = Math.max(1, Math.round(window.innerHeight * dpr));
  // Sim works in layout (physical) px; the canvas may differ slightly if the
  // webview's DPI doesn't match the OS rect exactly.
  const s = layout.width > 0 ? w / layout.width : 1;
  renderer.resize(w, h, s);
  piles.resize(w, h, s);
  yardRenderer.resize(w, h, s);
  santaLayer.resize(w, h, s);
  santa.dirty = true;
  polarLayer.resize(w, h, s);
  polar.dirty = true;
  plowLayer.resize(w, h, s);
  trollLayer.resize(w, h, s);
  troll.dirty = true;
  bunnyLayer.resize(w, h, s);
  bunny.dirty = true;
  plow.dirty = true;
  yard.dirty = true;
  if (debug) drawMonitorOutlines();
  wake();
}

function applyLayout(l: Layout): void {
  layout = l;
  sim.setLayout(l);
  santa.setLayout(l);
  polar.setLayout(l);
  plow.setLayout(l);
  troll.setLayout(l);
  bunny.setLayout(l);
  yard.bounds = { w: l.width, h: l.height };
  sim.ledges.setLayout(l, surfaces, now());
  resize();
}

function applySurfaces(s: Surfaces): void {
  surfaces = s;
  sim.ledges.sync(s, now());
  santa.setSurfaces(s);
  polar.setSurfaces(s);
  plow.setSurfaces(s);
  wake();
}

/** 30 fps on battery and for light snow (slow flakes look the same), else 60. */
function updateFpsCap(): void {
  loop.fpsCap = power.battery || settings.intensity === "light" ? 30 : 60;
}

function applySettings(s: Settings): void {
  settings = s;
  sim.settings.enabled = s.enabled;
  sim.settings.intensity = s.intensity;
  sim.settings.wind = s.wind;
  sim.ledges.setOptions(
    { windows: s.snowOnWindows, ground: s.snowOnTaskbar, icons: s.snowOnIcons, icicles: s.icicles },
    now(),
  );
  yard.enabled = s.snowman && s.enabled && s.snowOnTaskbar;
  yard.throwing = s.snowballs;
  if (!santaAllowed()) santa.clear();
  if (!polarAllowed()) polar.clear();
  if (!plowAllowed()) plow.clear();
  troll.volume = typeof s.trollVolume === "number" ? s.trollVolume : 0.5;
  // A troll sent by hand finishes his visit even with the scheduled one off.
  if (!s.enabled) troll.clear();
  bunny.volume = typeof s.bunnyVolume === "number" ? s.bunnyVolume : 0.5;
  if (!s.enabled || !s.snowOnTaskbar) bunny.clear();
  updateFpsCap();
  wake();
}

function applyPower(p: Power): void {
  power = p;
  report({ paused: p.paused });
  updateFpsCap();
  if (p.paused) loop.stop();
  else wake();
}

/** Tell Rust where the overlay should take the mouse; set the cursor shape. */
function syncInteraction(): void {
  const regions = yard.hitRegions().concat(santa.hitRegions(), polar.hitRegions(), troll.hitRegions(), bunny.hitRegions());
  const capture = yard.capturing;
  const key = JSON.stringify(regions) + capture;
  if (key !== hitKey) {
    hitKey = key;
    bridge.setHitRegions(regions, capture);
  }
  const cur = yard.cursorStyle || santa.cursorStyle || polar.cursorAt(yard.cursorX, yard.cursorY) || troll.cursorAt(yard.cursorX, yard.cursorY) || bunny.cursorAt(yard.cursorX, yard.cursorY);
  if (document.body.style.cursor !== cur) document.body.style.cursor = cur;
}

/** DOM event → layout (physical) px. */
function toLayout(e: PointerEvent): [number, number] {
  const f = layout.width / Math.max(1, window.innerWidth);
  return [e.clientX * f, e.clientY * f];
}

function installPointer(): void {
  // Capture phase, so in the browser preview we win over the fake windows.
  window.addEventListener(
    "pointerdown",
    (e) => {
      const [x, y] = toLayout(e);
      if (e.button === 2) {
        // Right-click a snowman: new outfit.
        yard.setCursor(x, y);
        if (yard.enabled && yard.restyle(x, y)) {
          e.preventDefault();
          e.stopPropagation();
          wake();
        }
        return;
      }
      if (e.button !== 0) return;
      if (troll.click(x, y)) {
        e.preventDefault();
        e.stopPropagation();
        wake();
        return;
      }
      if (bunny.click(x, y)) {
        e.preventDefault();
        e.stopPropagation();
        wake();
        return;
      }
      if (polar.click(x, y)) {
        e.preventDefault();
        e.stopPropagation();
        wake();
        return;
      }
      const gift = santa.giftAt(x, y);
      if (gift) {
        santa.open(gift);
        e.preventDefault();
        e.stopPropagation();
        syncInteraction();
        wake();
        return;
      }
      yard.setCursor(x, y);
      if (!yard.wants(x, y) || !yard.pointerDown(x, y)) return;
      e.preventDefault();
      e.stopPropagation();
      syncInteraction();
      wake();
    },
    { capture: true },
  );
  window.addEventListener(
    "pointermove",
    (e) => {
      if (!yard.capturing) return;
      const [x, y] = toLayout(e);
      yard.pointerMove(x, y);
      e.stopPropagation();
      wake();
    },
    { capture: true },
  );
  const up = (e: PointerEvent) => {
    if (!yard.capturing) return;
    const [x] = toLayout(e);
    yard.pointerUp(x);
    e.stopPropagation();
    syncInteraction();
    wake();
  };
  window.addEventListener("pointerup", up, { capture: true });
  // No browser context menu over the overlay (right-click restyles snowmen).
  window.addEventListener("contextmenu", (e) => {
    const [x, y] = toLayout(e as PointerEvent);
    if (yard.stackAt(x, y)) e.preventDefault();
  });
  window.addEventListener("pointercancel", up, { capture: true });
}

function drawMonitorOutlines(): void {
  document.querySelectorAll(".mon-outline").forEach((e) => e.remove());
  const dpr = window.devicePixelRatio || 1;
  for (const m of layout.monitors) {
    const d = document.createElement("div");
    d.className = "mon-outline";
    Object.assign(d.style, {
      left: `${m.rect.x / dpr}px`,
      top: `${m.rect.y / dpr}px`,
      width: `${m.rect.w / dpr}px`,
      height: `${m.rect.h / dpr}px`,
    });
    document.body.appendChild(d);
  }
}

let fpsFrames = 0;
let fpsTime = 0;
let pileDraws = 0;

const loop = new FrameLoop((dt) => {
  sim.update(dt);
  renderer.draw(sim.pool);

  yard.update(dt);
  if (yard.dirty) {
    yard.dirty = false;
    yardRenderer.render(yard);
    syncInteraction();
  }

  santa.update(dt);
  if (santa.dirty) {
    santa.dirty = false;
    santaLayer.render(santa);
    syncInteraction();
  }

  polar.update(dt);
  if (polar.dirty) {
    polar.dirty = false;
    polarLayer.render(polar);
    syncInteraction();
  }

  plow.update(dt);
  if (plow.dirty) {
    plow.dirty = false;
    plowLayer.render(plow);
  }

  // The troll and the bunny are extras: if one ever throws, send it away
  // instead of taking the snow down with it.
  try {
    troll.update(dt);
    if (troll.dirty) {
      troll.dirty = false;
      trollLayer.render(troll);
      syncInteraction();
    }
  } catch (e) {
    console.error("frostbite: troll failed", e);
    reportError(e, "troll");
    troll.clear();
  }

  try {
    bunny.update(dt);
    if (bunny.dirty) {
      bunny.dirty = false;
      bunnyLayer.render(bunny);
      syncInteraction();
    }
  } catch (e) {
    console.error("frostbite: bunny failed", e);
    reportError(e, "bunny");
    bunny.clear();
  }

  pileTimer += dt;
  if (sim.ledges.boxes.length > 0 || pileTimer >= PILE_REDRAW_INTERVAL) {
    pileTimer = 0;
    if (piles.render(sim.ledges)) pileDraws++;
  }

  if (debug) {
    fpsFrames++;
    fpsTime += dt;
    if (fpsTime >= 0.5) {
      const fps = fpsFrames / fpsTime;
      debugEl.textContent =
        `${renderer.kind}  ${fps.toFixed(0)} fps  cap ${loop.fpsCap}${power.battery ? " (battery)" : ""}\n` +
        `snow ${settings.enabled ? "on" : "off"}  flakes ${sim.pool.count}  ${settings.intensity}  wind ${sim.windNow.toFixed(0)} px/s\n` +
        `ledges ${sim.ledges.list.length}  pile redraws ${(pileDraws / fpsTime).toFixed(0)}/s\n` +
        `monitors ${layout.monitors.length}  ${layout.width}×${layout.height}
` +
        `santa ${santaAllowed() ? `in ${Math.max(0, santa.nextAt - now()).toFixed(0)} s` : "off"}  gifts ${santa.gifts.length}  chase ${polar.scene ? polar.scene.stage : polarAllowed() ? `in ${Math.max(0, polar.nextAt - now()).toFixed(0)} s` : "off"}  plow ${plow.run ? "driving" : plowAllowed() ? `in ${Math.max(0, plow.nextAt - now()).toFixed(0)} s` : "off"}` +
        (bridge.native ? "" : "\nkeys: S 1 2 3 ←→ W T O I N F X P B A M C D G H R");
      fpsFrames = 0;
      fpsTime = 0;
      pileDraws = 0;
    }
  }
  const more = !sim.idle || yard.busy || santa.busy || polar.busy || plow.busy || troll.busy || bunny.busy;
  if (!more && debug) debugEl.textContent += "\n(idle: render loop stopped)";
  return more;
});

async function start(): Promise<void> {
  // The page can load before the app has measured the screens and read the
  // settings (seen on a fast PC: "0x0, 0 monitor(s)" and no snow, for good).
  // Ask again until the screens are known.
  let boot = await bridge.boot();
  let tries = 0;
  while (boot.layout.monitors.length === 0 && tries < 80) {
    tries++;
    await new Promise((r) => setTimeout(r, 250));
    boot = await bridge.boot();
  }
  if (tries > 0) {
    logLine("info", "snow", boot.layout.monitors.length ? `screens known after ${tries} retries` : "screens still unknown after 20 s");
  }
  debug = boot.debug;
  debugEl.style.display = debug ? "block" : "none";
  surfaces = boot.surfaces;
  power = boot.power;
  applyLayout(boot.layout);
  applySettings(boot.settings);
  logLine(
    "info",
    "snow",
    `running: ${boot.layout.width}x${boot.layout.height}, ${boot.layout.monitors.length} monitor(s), ${renderer.kind}, ${boot.power.paused ? "paused" : "not paused"}, snow ${boot.settings.enabled ? "on" : "off"}`,
  );
  if (debug) {
    // Console access for tuning and perf checks.
    Object.assign(window, { __frostbite: { sim, renderer, piles, yard, yardRenderer, santa, polar, plow, troll, bunny, loop, layout: () => layout } });
  }

  // Tell Settings the snow window is alive (and how it is drawing).
  report({ paused: power.paused });
  setInterval(() => report({ paused: power.paused }), 5000);
  // "New update available": shortly after start, then every 3 hours.
  const version = boot.version ?? "";
  const check = () => void checkForUpdate(version, (b) => bridge.notifyUpdate(b));
  setTimeout(check, bridge.native ? 30_000 : 1000);
  setInterval(check, 3 * 3600_000);

  bridge.onLayout(applyLayout);
  bridge.onSurfaces(applySurfaces);
  bridge.onSettings(applySettings);
  bridge.onPower(applyPower);
  bridge.onShake(() => {
    sim.ledges.shakeAll();
    yard.clear();
    wake();
  });
  bridge.onSantaNow(() => {
    if (santaAllowed() && santa.launch(now())) wake();
  });
  bridge.onPolarNow(() => {
    if (polarAllowed() && polar.start(now())) wake();
  });
  bridge.onPlowNow(() => {
    if (plowAllowed() && plow.start(now())) wake();
  });
  bridge.onTrollNow(() => {
    // Asked for by hand: comes even when the scheduled troll is off.
    if (settings.enabled && troll.start(now())) wake();
  });
  bridge.onBunnyNow(() => {
    // Asked for by hand: comes even when the scheduled bunny is off.
    if (settings.enabled && settings.snowOnTaskbar && bunny.start(now())) wake();
  });
  bridge.onCursor((c) => {
    sim.setCursor(c);
    yard.setCursor(c.x, c.y);
    santa.setCursor(c.x, c.y);
    troll.setCursor(c.x, c.y);
    bunny.setCursor(c.x, c.y);
    if (troll.scene || bunny.scene) wake();
    if (yard.enabled || santa.gifts.length) wake();
  });
  installPointer();
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) loop.stop();
    else wake();
  });
  applyPower(power);

  // Santa's schedule. A 5 s check costs nothing and survives the render loop
  // sleeping while the scene is idle.
  setInterval(() => {
    const t = now();
    if (t < santa.nextAt) return;
    if (santaAllowed() && !power.paused && !document.hidden && santa.launch(t)) wake();
    else santa.nextAt = t + SANTA_RETRY;
  }, 5000);
  setInterval(() => {
    const t = now();
    if (t < polar.nextAt) return;
    // Never at the same time as Santa's flight.
    if (polarAllowed() && !power.paused && !document.hidden && !santa.flight && polar.start(t)) wake();
    else polar.nextAt = t + SANTA_RETRY;
  }, 5000);
  setInterval(() => {
    const t = now();
    if (t < plow.nextAt) return;
    // Not while the polar bear and penguin are on the taskbar.
    if (plowAllowed() && !power.paused && !document.hidden && !polar.scene && plow.start(t)) wake();
    else plow.nextAt = t + SANTA_RETRY;
  }, 5000);
  setInterval(() => {
    const t = now();
    if (t < troll.nextAt) return;
    // Only when switched on, and never over Santa or the polar chase.
    if (trollAllowed() && !power.paused && !document.hidden && !santa.flight && !polar.scene && troll.start(t)) wake();
    else troll.nextAt = t + SANTA_RETRY;
  }, 5000);
  setInterval(() => {
    const t = now();
    if (t < bunny.nextAt) return;
    // Not while the plow or the polar chase is on the taskbar.
    if (bunnyAllowed() && !power.paused && !document.hidden && !plow.run && !polar.scene && bunny.start(t)) wake();
    else bunny.nextAt = t + SANTA_RETRY;
  }, 5000);
}

void start();
