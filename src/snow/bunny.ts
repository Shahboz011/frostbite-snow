/**
 * A little snow hare hops along the ground snow now and then, from one edge of
 * a monitor to the other. Every landing crunches (real recorded snow steps)
 * and leaves a set of paw prints that slowly fill back in. Now and then he
 * sits, sniffs and twitches his ears; click him and he bolts.
 *
 * All positions are overlay layout (physical) px.
 */
import type { Layout, MonitorInfo, Rect } from "../types";
import { LedgeKind, type Ledge, type LedgeSet } from "./ledges";

/** First visit soon after start, then every 6-10 minutes. */
export const BUNNY_FIRST = 75;
export const BUNNY_INTERVAL = 6 * 60;
const BUNNY_JITTER = 4 * 60;

/** Real recordings: single snow crunches cut from freesound.org/s/773740 (CC0). */
const STEP_FILES = [1, 2, 3, 4, 5, 6].map((i) => `/bunny/snow-step-${i}.wav`);

const HOP_T = 0.4; // s per hop, walking
const HOP_LEN = 34; // px @100% per hop
const HOP_H = 13;
const BOLT_T = 0.27;
const BOLT_LEN = 64;
const BOLT_H = 20;
const PRINT_LIFE = 120; // s for prints to fill back in
const MAX_PRINTS = 140;

type Mode = "hop" | "sit" | "bolt";

export interface Print {
  ledgeId: string;
  x: number;
  y: number;
  k: number;
  dir: number;
  age: number;
}

export interface BunnyScene {
  m: MonitorInfo;
  ledgeId: string;
  k: number;
  x: number;
  /** Feet: on the snow surface, or in the air mid-hop. */
  y: number;
  dir: number;
  mode: Mode;
  modeT: number;
  /** Height above the snow right now (px). */
  lift: number;
  /** 0..1 through the current hop (0 = on the ground). */
  hop: number;
  /** Landing squash, 1 → 0. */
  squash: number;
  /** Sitting: nose wiggle, ear twitch, which way he looks. */
  sniff: number;
  ear: number;
  look: number;
  /** Hops left before the next sit. */
  hopsToSit: number;
  /** How long this sit lasts (s). */
  sitFor: number;
  say: string;
  sayT: number;
}

export class Bunny {
  scene: BunnyScene | null = null;
  prints: Print[] = [];
  nextAt: number;
  dirty = false;
  volume = 0.5;
  time = 0;
  cursorX = -1e6;
  cursorY = -1e6;
  private layout: Layout | null = null;
  private audio: AudioContext | null = null;
  private steps: AudioBuffer[] = [];
  private lastStep = -1;
  private printFade = 0;

  constructor(now: number, private ledges: LedgeSet) {
    this.nextAt = now + BUNNY_FIRST;
    void this.loadSteps();
  }

  private async loadSteps(): Promise<void> {
    const dec = new OfflineAudioContext(1, 1, 44100);
    for (const f of STEP_FILES) {
      try {
        const data = await fetch(f).then((r) => {
          if (!r.ok) throw new Error(`${r.status}`);
          return r.arrayBuffer();
        });
        this.steps.push(await dec.decodeAudioData(data));
      } catch (e) {
        console.warn("frostbite: bunny step sound didn't load", f, e);
      }
    }
  }

  setLayout(l: Layout): void {
    this.layout = l;
  }

  setCursor(x: number, y: number): void {
    this.cursorX = x;
    this.cursorY = y;
  }

  /** Needs frames: hopping, or prints still filling in. */
  get busy(): boolean {
    return !!this.scene || this.prints.length > 0;
  }

  clear(): void {
    if (this.scene || this.prints.length) this.dirty = true;
    this.scene = null;
    this.prints = [];
  }

  private ground(m: MonitorInfo): Ledge | undefined {
    let best: Ledge | undefined;
    for (const l of this.ledges.list) {
      if (l.kind !== LedgeKind.Ground) continue;
      if (l.x + l.width <= m.rect.x || l.x >= m.rect.x + m.rect.w) continue;
      if (!best || l.y > best.y) best = l;
    }
    return best;
  }

  /** Snow surface under x on the bunny's ground (layout px). */
  private surfaceY(l: Ledge, x: number): number {
    const [c0, c1] = l.colRange(x - 3, x + 3);
    let h = 0;
    for (let c = c0; c < c1; c++) h = Math.max(h, l.h[c]);
    return l.y - h * 0.8; // paws sink in a little
  }

  /** Start a visit (scheduled, or "Send the bunny now"). */
  start(now: number): boolean {
    this.nextAt = now + BUNNY_INTERVAL + Math.random() * BUNNY_JITTER;
    if (this.scene) return false;
    const ms = this.layout?.monitors ?? [];
    if (!ms.length) return false;
    const m = ms[Math.floor(Math.random() * ms.length)];
    const l = this.ground(m);
    if (!l) return false;
    const k = m.scale;
    const dir = Math.random() < 0.5 ? 1 : -1;
    const x = dir > 0 ? m.rect.x - 40 * k : m.rect.x + m.rect.w + 40 * k;
    this.scene = {
      m, ledgeId: l.id, k, x, y: this.surfaceY(l, Math.min(Math.max(x, l.x), l.x + l.width - 1)), dir,
      mode: "hop", modeT: 0, hop: 0, lift: 0, squash: 0, sniff: 0, ear: 0, look: dir,
      hopsToSit: 5 + Math.floor(Math.random() * 6), sitFor: 2, say: "", sayT: 0,
    };
    this.dirty = true;
    return true;
  }

  update(dt: number): void {
    this.time += dt;
    this.updatePrints(dt);
    const s = this.scene;
    if (!s) return;
    const l = this.ledges.get(s.ledgeId);
    if (!l) {
      this.scene = null;
      this.dirty = true;
      return;
    }
    const k = s.k;
    s.modeT += dt;
    s.sayT = Math.max(0, s.sayT - dt);
    s.squash = Math.max(0, s.squash - dt * 6);
    const groundAt = (x: number) => this.surfaceY(l, Math.min(Math.max(x, l.x), l.x + l.width - 1));

    if (s.mode === "sit") {
      s.hop = 0;
      s.y = groundAt(s.x);
      s.lift = 0;
      s.sniff += dt * 22;
      s.ear = Math.max(0, s.ear - dt * 3);
      if (Math.random() < dt * 0.8) s.ear = 1;
      // Watches the cursor if it's nearby, else looks around now and then.
      const near = Math.abs(this.cursorX - s.x) < 260 * k && Math.abs(this.cursorY - s.y) < 200 * k;
      if (near) s.look = this.cursorX < s.x ? -1 : 1;
      else if (Math.random() < dt * 0.5) s.look = -s.look;
      // Cursor right on top of him: off he goes.
      if (Math.abs(this.cursorX - s.x) < 34 * k && Math.abs(this.cursorY - (s.y - 20 * k)) < 34 * k) this.bolt(this.cursorX < s.x ? 1 : -1);
      else if (s.modeT > s.sitFor) {
        s.mode = "hop";
        s.modeT = 0;
        s.look = s.dir;
        s.hopsToSit = 4 + Math.floor(Math.random() * 7);
      }
      this.dirty = true;
      return;
    }

    const bolt = s.mode === "bolt";
    const T = bolt ? BOLT_T : HOP_T;
    const len = (bolt ? BOLT_LEN : HOP_LEN) * k;
    const hh = (bolt ? BOLT_H : HOP_H) * k;
    const before = s.hop;
    s.hop += dt / T;
    // Airborne for the first 75% of the cycle, then a short pause on the snow.
    const air = Math.min(1, s.hop / 0.75);
    if (before < 0.75) s.x += (Math.min(s.hop, 0.75) - before) / 0.75 * len * s.dir;
    const gy = groundAt(s.x);
    s.lift = s.hop < 0.75 ? Math.sin(air * Math.PI) * hh : 0;
    s.y = gy - s.lift;
    if (before < 0.75 && s.hop >= 0.75) this.land(s, gy, bolt);
    if (s.hop >= 1) {
      s.hop = 0;
      if (!bolt) {
        s.hopsToSit--;
        if (s.hopsToSit <= 0 && this.onScreen(s, 80 * k)) {
          s.mode = "sit";
          s.modeT = 0;
          s.sitFor = 1.5 + Math.random() * 2.5;
        }
      }
    }
    const r = s.m.rect;
    if ((s.dir > 0 && s.x > r.x + r.w + 50 * k) || (s.dir < 0 && s.x < r.x - 50 * k)) this.scene = null;
    this.dirty = true;
  }

  private onScreen(s: BunnyScene, margin: number): boolean {
    return s.x > s.m.rect.x + margin && s.x < s.m.rect.x + s.m.rect.w - margin;
  }

  private land(s: BunnyScene, gy: number, bolt: boolean): void {
    s.squash = 1;
    if (this.onScreen(s, 0)) {
      this.prints.push({ ledgeId: s.ledgeId, x: s.x, y: gy, k: s.k, dir: s.dir, age: 0 });
      if (this.prints.length > MAX_PRINTS) this.prints.shift();
      this.step(bolt);
    }
  }

  private bolt(dir: number): void {
    const s = this.scene;
    if (!s || s.mode === "bolt") return;
    s.mode = "bolt";
    s.modeT = 0;
    s.dir = dir;
    s.look = dir;
    s.hop = 0;
    s.say = "!";
    s.sayT = 0.8;
    this.dirty = true;
  }

  private updatePrints(dt: number): void {
    if (!this.prints.length) return;
    for (const p of this.prints) p.age += dt;
    const n = this.prints.length;
    // Gone when they have filled in, or the snow under them was cleared (plow, shake).
    this.prints = this.prints.filter((p) => {
      if (p.age >= PRINT_LIFE) return false;
      const l = this.ledges.get(p.ledgeId);
      return !!l && l.y - this.surfaceY(l, p.x) > 2 * p.k;
    });
    if (this.prints.length !== n) this.dirty = true;
    // Redraw the slow fade about twice a second.
    this.printFade += dt;
    if (this.printFade > 0.5) {
      this.printFade = 0;
      this.dirty = true;
    }
  }

  // --- interaction -----------------------------------------------------------

  private bodyRect(s: BunnyScene): Rect {
    const k = s.k;
    return { x: Math.floor(s.x - 40 * k), y: Math.floor(s.y - 72 * k), w: Math.ceil(80 * k), h: Math.ceil(76 * k) };
  }

  click(x: number, y: number): boolean {
    const s = this.scene;
    if (!s || s.mode === "bolt") return false;
    const r = this.bodyRect(s);
    if (x < r.x || x > r.x + r.w || y < r.y || y > r.y + r.h) return false;
    this.bolt(x < s.x ? 1 : -1);
    return true;
  }

  hitRegions(): Rect[] {
    const s = this.scene;
    return s && s.mode !== "bolt" ? [this.bodyRect(s)] : [];
  }

  cursorAt(x: number, y: number): string {
    const s = this.scene;
    if (!s || s.mode === "bolt") return "";
    const r = this.bodyRect(s);
    return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h ? "pointer" : "";
  }

  // --- sound -----------------------------------------------------------------

  private step(bolt: boolean): void {
    if (this.volume <= 0 || !this.steps.length) return;
    try {
      this.audio ??= new AudioContext();
      if (this.audio.state === "suspended") void this.audio.resume();
    } catch {
      return;
    }
    const ac = this.audio;
    let i = Math.floor(Math.random() * this.steps.length);
    if (i === this.lastStep) i = (i + 1) % this.steps.length;
    this.lastStep = i;
    const src = ac.createBufferSource();
    src.buffer = this.steps[i];
    // Small light paws: a touch higher and softer than a person's step.
    src.playbackRate.value = (bolt ? 1.35 : 1.2) + Math.random() * 0.2;
    const g = ac.createGain();
    g.gain.value = this.volume * (bolt ? 0.75 : 0.55) * (0.85 + Math.random() * 0.3);
    src.connect(g).connect(ac.destination);
    src.start();
  }
}

export const PRINT_FADE_LIFE = PRINT_LIFE;
