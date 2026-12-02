/**
 * Snowman building on the ground piles.
 *
 * - Rest the cursor on a thick ground pile for a moment ("arming"), then press
 *   and drag: a snowball forms, rolls along the pile and grows by taking snow
 *   from it (leaving a groove).
 * - Drag a loose ball (or the top ball of a stack) to carry it. Drop it onto a
 *   bigger ball to stack it; three stacked balls become a snowman.
 * - Click (no drag) a stack or ball to knock it over: it tips, then bursts
 *   into clumps that settle back into the piles.
 * - With "snowball fights" on, finished snowmen sometimes lob a snowball at
 *   the cursor.
 *
 * All coordinates are overlay-relative physical px. `k` is the monitor's DPI
 * scale at the ball's position.
 */
import type { Rect } from "../types";
import type { EmitClump, Ledge, LedgeSet } from "./ledges";

const R0 = 7; // starting radius, px @100%
const RMAX = 62;
/** Area gained per px rolled, per px of radius (before snow runs out). */
const GROW = 0.22;
const DWELL = 0.3; // s the cursor must rest on a pile before it's grabbable
const ARM_RANGE = 60; // px the cursor may wander before disarming
const MIN_GRAB_H = 5; // px of pile needed under the cursor
const GRAVITY = 1500; // px/s² for dropped balls
const THROW_GRAVITY = 900;
const KNOCK_TIME = 0.45;
const MAX_BALLS = 9;
const STACK_OVERLAP = 0.82; // fraction of the lower radius the next ball sits into
const SINK = 0.9; // a resting ball sits this fraction of r above the snow surface
const DRAG_THRESHOLD = 6;
/** A ball dropped from higher than this above where it lands shatters (px @100%). */
const BREAK_DROP = 150;
/** Hitting a screen edge faster than this shatters the ball (px/s @100%). */
const WALL_BREAK_SPEED = 260;
/** Released faster than this = thrown (keeps its momentum), px/s @100%. */
const FLING_SPEED = 120;
/** Seconds a shattered chunk lies on the snow before crumbling. */
const CHUNK_REST = 0.7;

export interface Ball {
  x: number;
  y: number;
  r: number;
  angle: number;
  k: number;
}

export type HatKind = "top" | "beanie" | "none";

/** How a snowman is dressed. Rolled at random; right-click re-rolls it. */
export interface Outfit {
  hat: HatKind;
  hatColor: string;
  /** Jaunty angle, radians. */
  hatTilt: number;
  /** Scarf color, or null for no scarf. */
  scarf: string | null;
  scarfStripe: string;
  /** Which side the scarf's tail hangs on. */
  scarfSide: number;
  nose: "carrot" | "coal";
  cheeks: boolean;
}

const PALETTE = ["#d6403a", "#2f7de1", "#2fa36b", "#f2b632", "#8e5cd9", "#e0688f", "#1f9aa8"];
const pick = <T,>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

export function randomOutfit(prev?: Outfit): Outfit {
  for (;;) {
    const scarf = Math.random() < 0.8 ? pick(PALETTE) : null;
    const o: Outfit = {
      hat: pick(["top", "top", "beanie", "beanie", "beanie", "none"] as const),
      hatColor: pick(PALETTE),
      hatTilt: (Math.random() - 0.5) * 0.35,
      scarf,
      scarfStripe: Math.random() < 0.5 ? "#f6f1e7" : pick(PALETTE),
      scarfSide: Math.random() < 0.5 ? -1 : 1,
      nose: Math.random() < 0.82 ? "carrot" : "coal",
      cheeks: Math.random() < 0.7,
    };
    // A re-roll should visibly change something.
    if (!prev || o.hat !== prev.hat || o.scarf !== prev.scarf) return o;
  }
}

/** A hat or scarf knocked loose, tumbling to the ground. */
export interface Debris {
  kind: "hat" | "scarf";
  outfit: Outfit;
  /** Size reference: the head's radius. */
  r: number;
  k: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  life: number;
}

export const DEBRIS_LIFE = 2.2;

export interface Stack {
  /** Bottom first. */
  balls: Ball[];
  ledgeId: string;
  /** balls[0].y relative to the ledge's edge, fixed when it landed. */
  offset: number;
  /** balls[0].x relative to the ledge's left end, so it rides along when a window moves. */
  xOff: number;
  /** Rolling speed along the ledge, relative to it (px/s): inertia when the window moves. */
  relV: number;
  /** The ledge's own sideways speed (smoothed) and x last frame. */
  ledgeV: number;
  lastLx: number;
  /** Knock-over animation: <0 = standing. */
  knockT: number;
  knockDir: number;
  tilt: number;
  /** Accessory pop-in, 0..1 (snowmen only). */
  accT: number;
  /** Which way the face (and nose) points: -1 left, 1 right. */
  face: number;
  /** Throw animation timer (s left) and side of the throwing arm. */
  throwT: number;
  throwSide: number;
  throwCooldown: number;
  outfit: Outfit;
  /** Where the eyes look, -1..1 each axis. */
  lookX: number;
  lookY: number;
  /** Seconds until the next blink, and how much of the current blink is left. */
  blinkIn: number;
  blinkT: number;
  /** 0..1, eased: how much he's reacting to the cursor being near (wave, smile). */
  hover: number;
  wavePhase: number;
}

/** A piece of a shattered snowball. `pts` is its outline, unit radius. */
export interface Chunk {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  k: number;
  rot: number;
  vr: number;
  pts: number[];
  /** Time spent resting on the snow. */
  rest: number;
}

/** Snow squashed flat against a screen edge, fading out. */
export interface Splat {
  x: number;
  y: number;
  r: number;
  /** Which edge: -1 left, 1 right, 0 top. */
  side: number;
  t: number;
}

export interface Shot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  t: number;
  T: number;
  k: number;
}

interface Falling {
  ball: Ball;
  vx: number;
  vy: number;
  /** Height it was released at (for the shatter check). */
  y0: number;
  target: Stack | null;
}

interface Pending {
  stack: Stack;
  index: number;
  x0: number;
  y0: number;
}

export const THROW_ANIM = 0.5;

export class Yard {
  stacks: Stack[] = [];
  held: { ball: Ball; offY: number; tx: number; ty: number; rolling: boolean; vx: number; vy: number } | null = null;
  falling: Falling[] = [];
  shots: Shot[] = [];
  debris: Debris[] = [];
  chunks: Chunk[] = [];
  splats: Splat[] = [];
  /** Set by the app: does a flying ball at (x, y) hit something (and knock it down)? */
  hitTest: ((x: number, y: number, r: number, vx: number, vy: number) => boolean) | null = null;
  /** Overlay size, for screen-edge hits. */
  bounds = { w: Infinity, h: Infinity };

  /** Building allowed (snowman setting, snow on, taskbar snow on). */
  enabled = true;
  /** Snowball fights. */
  throwing = false;

  cursorX = -1e6;
  cursorY = -1e6;
  armed = false;
  armX = 0;
  armY = 0;
  armK = 1;
  /** Something visible changed since the last render. */
  dirty = true;

  private dwell = 0;
  private dwellX = 0;
  private dwellY = 0;
  private pending: Pending | null = null;


  constructor(
    private ledges: LedgeSet,
    private emit: EmitClump,
  ) {}

  setCursor(x: number, y: number): void {
    this.cursorX = x;
    this.cursorY = y;
  }

  get ballCount(): number {
    let n = this.falling.length + (this.held ? 1 : 0);
    for (const s of this.stacks) n += s.balls.length;
    return n;
  }

  /** Needs frames (animation or interaction in progress). */
  get busy(): boolean {
    if (
      this.held ||
      this.pending ||
      this.falling.length ||
      this.shots.length ||
      this.debris.length ||
      this.chunks.length ||
      this.splats.length ||
      this.dwell > 0
    )
      return true;
    for (const s of this.stacks) {
      if (s.knockT >= 0 || s.throwT > 0 || (s.balls.length === 3 && s.accT < 1)) return true;
      // A snowman is alive: he blinks, watches the cursor and waves.
      if (s.balls.length === 3) return true;
    }
    return false;
  }

  get cursorStyle(): string {
    if (this.held || this.pending) return "grabbing";
    if (this.stackAt(this.cursorX, this.cursorY)) return "grab";
    if (this.armed) return "grab";
    return "";
  }

  // --- geometry -------------------------------------------------------------

  /**
   * The snow surface at x at or below y: the top of a visible window, or the
   * ground. Snowballs roll, stand and land on window tops too.
   */
  private surface(x: number, y: number): { l: Ledge; top: number } | undefined {
    const s = this.ledges.surfaceBelow(x, y);
    return s ? { l: s.ledge, top: s.top } : undefined;
  }

  /** Cursor over a pile thick enough to grab? */
  private overPile(x: number, y: number): Ledge | undefined {
    const s = this.surface(x, y - 12);
    if (!s) return undefined;
    const k = s.l.scale;
    if (s.l.y - s.top < MIN_GRAB_H * k) return undefined;
    if (y < s.top - 4 * k || y > s.l.y + 3 * k) return undefined;
    return s.l;
  }

  stackAt(x: number, y: number): { stack: Stack; index: number } | undefined {
    for (let si = this.stacks.length - 1; si >= 0; si--) {
      const s = this.stacks[si];
      if (s.knockT >= 0) continue;
      for (let i = s.balls.length - 1; i >= 0; i--) {
        const b = s.balls[i];
        const dx = x - b.x;
        const dy = y - b.y;
        if (dx * dx + dy * dy <= b.r * b.r) return { stack: s, index: i };
      }
    }
    return undefined;
  }

  /** Re-seat every ball of a standing stack on its ledge (ground or a window top). */
  private seat(s: Stack): boolean {
    const l = this.ledges.get(s.ledgeId);
    if (!l) return false;
    // Ride along when the window moves sideways.
    const bx = l.x + s.xOff;
    if (s.balls.length && s.balls[0].x !== bx) {
      s.balls[0].x = bx;
      this.dirty = true;
    }
    // On a window top: if that spot is now covered by another window, the
    // snowman can't stay there.
    if (s.balls.length && !this.ledges.visibleAt(l, bx)) return false;
    let y = l.y + s.offset;
    for (let i = 0; i < s.balls.length; i++) {
      const b = s.balls[i];
      if (i > 0) {
        const below = s.balls[i - 1];
        y = below.y - below.r * STACK_OVERLAP - b.r;
        b.x = below.x;
      }
      if (b.y !== y) {
        b.y = y;
        this.dirty = true;
      }
    }
    return true;
  }

  // --- snow transfer ----------------------------------------------------------

  /** Take up to `want` px² of snow from under x±halfW. Returns what was taken. */
  private take(l: Ledge, x: number, halfW: number, want: number, maxFrac: number): number {
    const [c0, c1] = l.colRange(x - halfW, x + halfW);
    let avail = 0;
    for (let c = c0; c < c1; c++) avail += l.h[c] * l.colW;
    if (avail <= 0) return 0;
    const got = Math.min(want, avail * maxFrac);
    const f = got / avail;
    for (let c = c0; c < c1; c++) l.h[c] -= l.h[c] * f;
    l.markDirty(c0, c1);
    l.active = true;
    return got;
  }

  // --- input ----------------------------------------------------------------

  /** True if the overlay should take a press at (x, y). */
  wants(x: number, y: number): boolean {
    if (!this.enabled) return false;
    return !!this.stackAt(x, y) || (this.armed && Math.abs(x - this.armX) < ARM_RANGE * this.armK * 1.2);
  }

  pointerDown(x: number, y: number): boolean {
    if (!this.enabled) return false;
    const hit = this.stackAt(x, y);
    if (hit) {
      this.pending = { stack: hit.stack, index: hit.index, x0: x, y0: y };
      this.dirty = true;
      return true;
    }
    if (!this.armed || this.ballCount >= MAX_BALLS) return false;
    return this.startBall(x, y);
  }

  /** Scoop a small ball out of the pile under x and start rolling it. */
  private startBall(x: number, y: number): boolean {
    const s = this.surface(x, this.armY - 12);
    if (!s) return false;
    const k = s.l.scale;
    const r0 = R0 * k;
    const got = this.take(s.l, x, r0 * 1.5, Math.PI * r0 * r0, 0.7);
    if (got < Math.PI * r0 * r0 * 0.5) return false; // not enough snow here
    const r = Math.sqrt(got / Math.PI);
    const ball: Ball = { x, y: s.top - r * SINK, r, angle: 0, k };
    this.held = { ball, offY: ball.y - y, tx: x, ty: y, rolling: true, vx: 0, vy: 0 };
    this.armed = false;
    this.dwell = 0;
    this.dirty = true;
    return true;
  }

  /** Right-click on a snowman: dress him differently. */
  restyle(x: number, y: number): boolean {
    const hit = this.stackAt(x, y);
    if (!hit || hit.stack.balls.length !== 3) return false;
    hit.stack.outfit = randomOutfit(hit.stack.outfit);
    hit.stack.accT = 0; // pop the new outfit in
    this.dirty = true;
    return true;
  }

  pointerMove(x: number, y: number): void {
    this.setCursor(x, y);
    const p = this.pending;
    if (p && Math.hypot(x - p.x0, y - p.y0) > DRAG_THRESHOLD) {
      this.pending = null;
      const s = p.stack;
      // Only the top ball can be lifted off a stack.
      const top = s.balls.length - 1;
      if (p.index === top && s.knockT < 0) {
        const ball = s.balls.pop()!;
        if (s.balls.length === 0) this.stacks.splice(this.stacks.indexOf(s), 1);
        else s.accT = 0;
        this.held = { ball, offY: ball.y - p.y0, tx: x, ty: y, rolling: false, vx: 0, vy: 0 };
      }
      this.dirty = true;
    }
    if (this.held) {
      this.held.tx = x;
      this.held.ty = y;
    }
  }

  pointerUp(x: number): void {
    if (this.pending) {
      const s = this.pending.stack;
      this.pending = null;
      this.knock(s, x < s.balls[0].x ? 1 : -1);
      return;
    }
    if (this.held) {
      const h = this.held;
      this.held = null;
      // Rolling along the pile = set it down; carried and flicked = thrown.
      const fling = !h.rolling && Math.hypot(h.vx, h.vy) > FLING_SPEED * h.ball.k;
      this.drop(h.ball, fling ? h.vx : 0, fling ? h.vy : 0);
    }
  }

  get capturing(): boolean {
    return !!(this.held || this.pending);
  }

  // --- actions --------------------------------------------------------------

  private drop(b: Ball, vx = 0, vy = 0): void {
    let target: Stack | null = null;
    const thrown = vx !== 0 || vy !== 0;
    for (const s of thrown ? [] : this.stacks) {
      if (s.knockT >= 0 || s.balls.length >= 3) continue;
      const t = s.balls[s.balls.length - 1];
      if (Math.abs(b.x - t.x) < t.r * 0.75 && b.r < t.r * 0.97 && b.y < t.y) {
        target = s;
        break;
      }
    }
    if (!target && !thrown) {
      // Don't drop into another stack's footprint: slide off to its side.
      for (const s of this.stacks) {
        const base = s.balls[0];
        const gap = base.r + b.r + 2 * b.k;
        if (Math.abs(b.x - base.x) < gap) b.x = base.x + (b.x < base.x ? -gap : gap);
      }
    }
    this.falling.push({ ball: b, vx, vy, y0: b.y, target });
    this.dirty = true;
  }

  knock(s: Stack, dir: number): void {
    if (s.knockT >= 0) return;
    s.knockT = 0;
    s.knockDir = dir;
    this.dirty = true;
  }

  /** Ball positions after the stack's tilt (pivot: where the base touches the ground). */
  tilted(s: Stack, b: Ball): [number, number] {
    const base = s.balls[0];
    const px = base.x;
    const py = base.y + base.r;
    const c = Math.cos(s.tilt);
    const sn = Math.sin(s.tilt);
    const dx = b.x - px;
    const dy = b.y - py;
    return [px + dx * c - dy * sn, py + dx * sn + dy * c];
  }

  private burstBall(x: number, y: number, r: number, k: number, dir: number): void {
    const n = Math.max(8, Math.min(48, Math.round(r / (1.2 * k))));
    const mass = (Math.PI * r * r * 0.45) / n;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = Math.sqrt(Math.random()) * r * 0.8;
      const sp = (40 + Math.random() * 90) * k;
      this.emit(x + Math.cos(a) * d, y + Math.sin(a) * d, Math.cos(a) * sp + dir * 60 * k, Math.sin(a) * sp - 40 * k, mass, k);
    }
  }

  private burstStack(s: Stack): void {
    if (s.balls.length === 3 && s.accT > 0.5) this.dropClothes(s);
    for (const b of s.balls) {
      const [x, y] = this.tilted(s, b);
      this.burstBall(x, y, b.r, b.k, s.knockDir);
    }
    this.stacks.splice(this.stacks.indexOf(s), 1);
    this.dirty = true;
  }

  /** Hat and scarf fly off as he topples. */
  private dropClothes(s: Stack): void {
    const top = s.balls[2];
    const k = top.k;
    const dir = s.knockDir;
    const [hx, hy] = this.tilted(s, { ...top, y: top.y - top.r * 0.75 });
    const [nx, ny] = this.tilted(s, { ...top, y: top.y + top.r * 0.85 });
    const fly = (kind: "hat" | "scarf", x: number, y: number, up: number) =>
      this.debris.push({
        kind,
        outfit: s.outfit,
        r: top.r,
        k,
        x,
        y,
        vx: dir * (120 + Math.random() * 120) * k,
        vy: -up * k,
        rot: s.tilt,
        vr: dir * (4 + Math.random() * 5),
        life: DEBRIS_LIFE,
      });
    if (s.outfit.hat !== "none") fly("hat", hx, hy, 260 + Math.random() * 120);
    if (s.outfit.scarf) fly("scarf", nx, ny, 140 + Math.random() * 80);
  }

  /** Remove everything as falling snow (settings off, shake). */
  clear(): void {
    for (const s of [...this.stacks]) this.burstStack(s);
    for (const f of this.falling) this.burstBall(f.ball.x, f.ball.y, f.ball.r, f.ball.k, 0);
    if (this.held) this.burstBall(this.held.ball.x, this.held.ball.y, this.held.ball.r, this.held.ball.k, 0);
    this.falling = [];
    this.chunks = [];
    this.splats = [];
    this.held = null;
    this.pending = null;
    this.shots = [];
    this.debris = [];
    this.armed = false;
    this.dwell = 0;
    this.dirty = true;
  }

  /** A big stomp nearby: every standing snowball and snowman topples over. */
  knockAll(): void {
    for (const s of this.stacks) {
      if (s.knockT >= 0) continue;
      s.knockT = 0;
      s.knockDir = Math.random() < 0.5 ? -1 : 1;
    }
    this.dirty = true;
  }

  // --- simulation -----------------------------------------------------------

  /**
   * Inertia on a moving window: the ball keeps its own momentum, so when the
   * window speeds up or stops it rolls the other way along the top (snow
   * friction slows it down). Rolled past an end, a single ball falls off and a
   * snowman topples. Returns true when the stack left its ledge.
   */
  private slide(s: Stack, dt: number): boolean {
    const l = this.ledges.get(s.ledgeId);
    if (!l || dt <= 0 || !s.balls.length) return false;
    const b0 = s.balls[0];
    const k = b0.k;
    // The window's speed, smoothed: window moves arrive in steps.
    const rawV = (l.x - s.lastLx) / dt;
    s.lastLx = l.x;
    const prevV = s.ledgeV;
    s.ledgeV += (rawV - s.ledgeV) * Math.min(1, dt * 10);
    const accel = (s.ledgeV - prevV) / dt;
    // A rolling ball resists being sped up: it lags behind, relative to the window.
    // Snowmen are heavier and sit deeper in the snow, so they slide less.
    const heavy = s.balls.length > 1;
    s.relV -= accel * (heavy ? 0.35 : 0.7) * dt;
    s.relV *= Math.exp(-dt * (heavy ? 3.2 : 1.6));
    if (Math.abs(s.relV) < 2 * k && Math.abs(accel) < 5 * k) s.relV = 0;
    if (s.relV === 0) return false;
    s.xOff += s.relV * dt;
    for (const b of s.balls) b.angle += (s.relV * dt) / b.r;
    this.dirty = true;

    // A snowman jerked hard enough tips over the way it's sliding.
    if (heavy && Math.abs(s.relV) > 220 * k) {
      s.knockT = 0;
      s.knockDir = s.relV > 0 ? 1 : -1;
      return true;
    }
    // Past either end of the window: off it goes.
    if (s.xOff < 0 || s.xOff >= l.width) {
      if (heavy) {
        s.knockT = 0;
        s.knockDir = s.relV > 0 ? 1 : -1;
        return true;
      }
      b0.x = l.x + s.xOff;
      this.stacks.splice(this.stacks.indexOf(s), 1);
      this.falling.push({ ball: b0, vx: s.ledgeV + s.relV, vy: -20 * k, y0: b0.y, target: null });
      return true;
    }
    return false;
  }

  update(dt: number): void {
    if (!this.enabled && (this.stacks.length || this.held || this.falling.length)) this.clear();

    for (const s of [...this.stacks]) {
      if (s.knockT >= 0) {
        s.knockT += dt;
        const u = Math.min(1, s.knockT / KNOCK_TIME);
        s.tilt = s.knockDir * 1.45 * u * u;
        this.dirty = true;
        if (u >= 1) this.burstStack(s);
        continue;
      }
      if (this.slide(s, dt)) continue; // rolled off a moving window
      if (!this.seat(s)) {
        this.burstStack(s); // its ground vanished (monitor or taskbar change)
        continue;
      }
      if (s.balls.length === 3) {
        if (s.accT < 1) {
          s.accT = Math.min(1, s.accT + dt * 2.5);
          this.dirty = true;
        }
        const top = s.balls[2];
        const face = this.cursorX < top.x ? -1 : 1;
        if (face !== s.face) {
          s.face = face;
          this.dirty = true;
        }
        this.animateLife(s, dt);
        if (s.throwT > 0) {
          s.throwT = Math.max(0, s.throwT - dt);
          this.dirty = true;
        }
        if (this.throwing) this.maybeThrow(s, dt);
      }
    }

    this.updateDebris(dt);
    this.updateChunks(dt);
    this.updateHeld(dt);
    this.updateFalling(dt);
    this.updateShots(dt);
    this.updateArming(dt);
  }

  /** Eyes follow the cursor, he blinks, and waves when you come close. */
  private animateLife(s: Stack, dt: number): void {
    const top = s.balls[2];
    const r = top.r;
    const dx = this.cursorX - top.x;
    const dy = this.cursorY - top.y;
    const d = Math.hypot(dx, dy) || 1;
    // Full deflection once the cursor is a few head-widths away.
    const reach = Math.min(1, d / (r * 4));
    const lx = (dx / d) * reach;
    const ly = (dy / d) * reach;
    if (Math.abs(lx - s.lookX) > 0.04 || Math.abs(ly - s.lookY) > 0.04) {
      s.lookX = lx;
      s.lookY = ly;
      this.dirty = true;
    }

    if (s.blinkT > 0) {
      s.blinkT -= dt;
      if (s.blinkT <= 0) this.dirty = true;
    } else {
      s.blinkIn -= dt;
      if (s.blinkIn <= 0) {
        s.blinkT = 0.13;
        // Now and then a quick double blink.
        s.blinkIn = Math.random() < 0.15 ? 0.25 : 2.5 + Math.random() * 4;
        this.dirty = true;
      }
    }

    // "Near" = within a couple of head-widths of the snowman's outline.
    const base = s.balls[0];
    const near =
      Math.abs(this.cursorX - base.x) < base.r + r * 3 &&
      this.cursorY > top.y - r * 4 &&
      this.cursorY < base.y + base.r + r;
    const target = near ? 1 : 0;
    const next = s.hover + (target - s.hover) * Math.min(1, dt * 5);
    if (Math.abs(next - s.hover) > 0.002 || (next > 0.02 && next < 0.98)) this.dirty = true;
    s.hover = Math.abs(next - target) < 0.002 ? target : next;
    if (s.hover > 0.02) {
      s.wavePhase += dt * 9;
      this.dirty = true;
    }
  }

  private updateDebris(dt: number): void {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      d.vy += GRAVITY * 0.55 * d.k * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.rot += d.vr * dt;
      const s = this.surface(d.x, d.y - d.vy * dt - d.r);
      if (s && d.y > s.top - d.r * 0.15 && d.vy > 0) {
        // Bounce once, then settle and slide to a stop.
        d.y = s.top - d.r * 0.15;
        d.vy = Math.abs(d.vy) > 120 * d.k ? -d.vy * 0.3 : 0;
        d.vx *= 0.55;
        d.vr *= 0.4;
      }
      this.dirty = true;
      if (d.life <= 0) this.debris.splice(i, 1);
    }
  }

  private updateArming(dt: number): void {
    if (!this.enabled || this.held || this.pending || this.ballCount >= MAX_BALLS) {
      if (this.armed) this.dirty = true;
      this.armed = false;
      this.dwell = 0;
      return;
    }
    const x = this.cursorX;
    const y = this.cursorY;
    const pile = this.stackAt(x, y) ? undefined : this.overPile(x, y);
    if (this.armed) {
      if (!pile || Math.abs(x - this.armX) > ARM_RANGE * this.armK) {
        this.armed = false;
        this.dwell = 0;
        this.dirty = true;
      }
      return;
    }
    if (!pile) {
      this.dwell = 0;
      return;
    }
    const k = pile.scale;
    if (Math.abs(x - this.dwellX) + Math.abs(y - this.dwellY) > 12 * k) {
      this.dwellX = x;
      this.dwellY = y;
      this.dwell = 0;
    }
    this.dwell += dt;
    if (this.dwell >= DWELL) {
      this.armed = true;
      this.armX = x;
      this.armY = y;
      this.armK = k;
      this.dwell = 0;
      this.dirty = true;
    }
  }

  private updateHeld(dt: number): void {
    const h = this.held;
    if (!h) return;
    const b = h.ball;
    // Track how fast it's being carried, for throwing on release.
    if (dt > 0) {
      const ivx = (h.tx - b.x) / dt;
      const ivy = (h.ty + h.offY - b.y) / dt;
      h.vx += (ivx - h.vx) * 0.5;
      h.vy += (ivy - h.vy) * 0.5;
    }
    const nx = h.tx;
    // The surface under the ball: a window top it's rolling along, or below it.
    const s = this.surface(nx, b.y + b.r * SINK - 6 * b.k);
    const want = h.ty + h.offY;
    const rest = s ? s.top - b.r * SINK : Infinity;
    const dx = nx - b.x;
    const ny = Math.min(want, rest);
    h.rolling = !!s && want >= rest - 1;
    if (h.rolling && s && dx !== 0) {
      b.angle += dx / b.r;
      const got = this.take(s.l, nx, b.r * 0.6, Math.abs(dx) * b.r * GROW, 0.6);
      if (got > 0) b.r = Math.min(RMAX * b.k, Math.sqrt(b.r * b.r + got / Math.PI));
    }
    if (nx !== b.x || ny !== b.y) this.dirty = true;
    b.x = nx;
    b.y = ny;
  }

  private updateFalling(dt: number): void {
    for (let i = this.falling.length - 1; i >= 0; i--) {
      const f = this.falling[i];
      const b = f.ball;
      if (f.target && (f.target.knockT >= 0 || !this.stacks.includes(f.target) || f.target.balls.length >= 3)) {
        f.target = null;
      }
      f.vy += GRAVITY * b.k * dt;
      f.vx -= f.vx * 0.25 * dt;
      const prevBottom = b.y + b.r * SINK;
      b.x += f.vx * dt;
      b.y += f.vy * dt;
      b.angle += (f.vx * dt) / b.r;
      this.dirty = true;
      if (this.hitEdge(f)) {
        this.falling.splice(i, 1);
        continue;
      }
      // A thrown ball can knock something out of the sky (Santa's sleigh).
      if (!f.target && this.hitTest && this.hitTest(b.x, b.y, b.r, f.vx, f.vy)) {
        this.shatter(b, f.vx * 0.3, -Math.abs(f.vy) * 0.2, Infinity);
        this.falling.splice(i, 1);
        continue;
      }
      if (f.target) {
        const t = f.target.balls[f.target.balls.length - 1];
        b.x += (t.x - b.x) * Math.min(1, dt * 14);
        const land = t.y - t.r * STACK_OVERLAP - b.r;
        if (b.y >= land) {
          b.x = t.x;
          b.y = land;
          f.target.balls.push(b);
          if (f.target.balls.length === 3) f.target.accT = 0;
          this.falling.splice(i, 1);
        }
        continue;
      }
      // Land on the first snow surface below where the ball was: a window top or the ground.
      const s = this.surface(b.x, prevBottom - 2 * b.k);
      if (!s) {
        this.burstBall(b.x, b.y, b.r, b.k, 0);
        this.falling.splice(i, 1);
        continue;
      }
      const rest = s.top - b.r * SINK;
      if (b.y >= rest) {
        b.y = rest;
        // Dropped from high up, or thrown down hard: it breaks apart.
        const speed = Math.hypot(f.vx, f.vy);
        if (rest - f.y0 > BREAK_DROP * b.k || speed > Math.sqrt(2 * GRAVITY * BREAK_DROP) * b.k * 1.15) {
          this.shatter(b, f.vx, f.vy, s.top);
          this.falling.splice(i, 1);
          continue;
        }
        this.stacks.push({
          balls: [b],
          ledgeId: s.l.id,
          offset: rest - s.l.y,
          xOff: b.x - s.l.x,
          relV: 0,
          ledgeV: 0,
          lastLx: s.l.x,
          knockT: -1,
          knockDir: 1,
          tilt: 0,
          accT: 0,
          face: 1,
          throwT: 0,
          throwSide: 1,
          throwCooldown: 3 + Math.random() * 4,
          outfit: randomOutfit(),
          lookX: 0,
          lookY: 0,
          blinkIn: 1 + Math.random() * 3,
          blinkT: 0,
          hover: 0,
          wavePhase: 0,
        });
        this.falling.splice(i, 1);
      }
    }
  }

  /** Screen edges: a fast hit splats and shatters; a slow one just bumps. */
  private hitEdge(f: Falling): boolean {
    const b = f.ball;
    const k = b.k;
    let side = 0;
    let speed = 0;
    if (b.x - b.r < 0 && f.vx < 0) {
      side = -1;
      speed = -f.vx;
      b.x = b.r;
    } else if (b.x + b.r > this.bounds.w && f.vx > 0) {
      side = 1;
      speed = f.vx;
      b.x = this.bounds.w - b.r;
    } else if (b.y - b.r < 0 && f.vy < 0) {
      side = 0;
      speed = -f.vy;
      b.y = b.r;
    } else {
      return false;
    }
    if (speed < WALL_BREAK_SPEED * k) {
      if (side === 0) f.vy = -f.vy * 0.25;
      else f.vx = -f.vx * 0.3;
      return false;
    }
    const ex = side === 0 ? b.x : side < 0 ? 0 : this.bounds.w;
    const ey = side === 0 ? 0 : b.y;
    this.splats.push({ x: ex, y: ey, r: b.r, side, t: 0 });
    // Bits fly back off the edge.
    this.shatter(b, side === 0 ? f.vx * 0.4 : -side * speed * 0.35, side === 0 ? speed * 0.25 : f.vy * 0.4, Infinity);
    return true;
  }

  /** Break a ball into chunks plus a puff of loose snow. */
  private shatter(b: Ball, vx: number, vy: number, groundTop: number): void {
    const k = b.k;
    const dir = Math.sign(vx);
    // Fine snow: half the ball goes back to the piles straight away.
    const n = Math.max(10, Math.min(56, Math.round(b.r / (1.0 * k))));
    const mass = (Math.PI * b.r * b.r * 0.5) / n;
    for (let i = 0; i < n; i++) {
      const a = -Math.PI * Math.random();
      const sp = (60 + Math.random() * 160) * k;
      this.emit(
        b.x + (Math.random() - 0.5) * b.r,
        Math.min(b.y, groundTop - 2 * k) - Math.random() * b.r * 0.5,
        Math.cos(a) * sp + vx * 0.25,
        Math.sin(a) * sp - 30 * k + Math.min(0, vy) * 0.1,
        mass,
        k,
      );
    }
    // Chunks: a few irregular lumps that tumble, bounce and crumble.
    const m = 3 + Math.min(5, Math.round(b.r / (8 * k)));
    for (let i = 0; i < m; i++) {
      const r = b.r * (0.22 + Math.random() * 0.2);
      const pts: number[] = [];
      const v = 6 + Math.floor(Math.random() * 3);
      for (let j = 0; j < v; j++) pts.push(0.7 + Math.random() * 0.45);
      const a = -Math.PI * (0.1 + 0.8 * Math.random());
      const sp = (90 + Math.random() * 200) * k;
      this.chunks.push({
        x: b.x + (Math.random() - 0.5) * b.r * 0.8,
        y: Math.min(b.y, groundTop - r) - Math.random() * b.r * 0.4,
        vx: Math.cos(a) * sp + dir * 70 * k + vx * 0.2,
        vy: Math.sin(a) * sp,
        r,
        k,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 14,
        pts,
        rest: 0,
      });
    }
    this.dirty = true;
  }

  private updateChunks(dt: number): void {
    for (let i = this.chunks.length - 1; i >= 0; i--) {
      const c = this.chunks[i];
      this.dirty = true;
      if (c.rest > 0) {
        c.rest += dt;
        if (c.rest > CHUNK_REST) {
          this.burstBall(c.x, c.y, c.r, c.k, 0);
          this.chunks.splice(i, 1);
        }
        continue;
      }
      c.vy += GRAVITY * 0.8 * c.k * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.rot += c.vr * dt;
      if (c.x < c.r || c.x > this.bounds.w - c.r) {
        c.x = Math.max(c.r, Math.min(this.bounds.w - c.r, c.x));
        c.vx = -c.vx * 0.35;
      }
      const s = this.surface(c.x, c.y - c.vy * dt - c.r);
      const floor = s ? s.top - c.r * 0.6 : this.bounds.h + c.r * 3;
      if (c.y >= floor && c.vy > 0) {
        c.y = floor;
        if (c.vy > 160 * c.k) {
          c.vy = -c.vy * 0.28;
          c.vx *= 0.6;
          c.vr *= 0.5;
        } else {
          c.vy = 0;
          c.vx = 0;
          c.rest = dt;
        }
      }
      if (c.y > this.bounds.h + c.r * 2) this.chunks.splice(i, 1);
    }
    for (let i = this.splats.length - 1; i >= 0; i--) {
      this.splats[i].t += dt;
      this.dirty = true;
      if (this.splats[i].t > 1.6) this.splats.splice(i, 1);
    }
  }

  /** Where the snowman's arm on `side` ends (also the throw origin). */
  armTip(s: Stack, side: number, raise: number): [number, number] {
    const m = s.balls[1];
    const len = m.r * 1.35;
    const a = (25 + 50 * raise) * (Math.PI / 180);
    const sx = m.x + side * m.r * 0.85;
    const sy = m.y - m.r * 0.3;
    return [sx + side * Math.cos(a) * len, sy - Math.sin(a) * len];
  }

  private maybeThrow(s: Stack, dt: number): void {
    s.throwCooldown -= dt;
    if (s.throwCooldown > 0) return;
    s.throwCooldown = 7 + Math.random() * 9;
    const k = s.balls[0].k;
    const side = this.cursorX < s.balls[1].x ? -1 : 1;
    const [x, y] = this.armTip(s, side, 1);
    const dx = this.cursorX - x;
    const dy = this.cursorY - y;
    const dist = Math.hypot(dx, dy);
    if (dist < 80 * k || dist > 1500 * k) return;
    const T = Math.max(0.45, Math.min(1.3, dist / (650 * k)));
    const g = THROW_GRAVITY * k;
    this.shots.push({ x, y, vx: dx / T, vy: dy / T - 0.5 * g * T, r: 5 * k, t: 0, T, k });
    s.throwT = THROW_ANIM;
    s.throwSide = side;
  }

  private updateShots(dt: number): void {
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const p = this.shots[i];
      p.t += dt;
      p.vy += THROW_GRAVITY * p.k * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      this.dirty = true;
      const s = this.surface(p.x, p.y - p.vy * dt - p.r);
      const hitGround = s ? p.y + p.r >= s.top : false;
      if (p.t >= p.T || hitGround) {
        // Splat: a little puff of clumps that settle as snow.
        for (let j = 0; j < 10; j++) {
          const a = Math.random() * Math.PI * 2;
          const sp = (50 + Math.random() * 110) * p.k;
          this.emit(p.x, p.y, Math.cos(a) * sp, Math.sin(a) * sp - 60 * p.k, (Math.PI * p.r * p.r) / 14, p.k);
        }
        this.shots.splice(i, 1);
      }
    }
  }

  // --- click-through regions ------------------------------------------------

  /** Regions where the overlay must take the mouse. */
  hitRegions(): Rect[] {
    const out: Rect[] = [];
    if (!this.enabled) return out;
    for (const s of this.stacks) {
      if (s.knockT >= 0) continue;
      let x0 = Infinity;
      let x1 = -Infinity;
      let y0 = Infinity;
      let y1 = -Infinity;
      for (const b of s.balls) {
        x0 = Math.min(x0, b.x - b.r);
        x1 = Math.max(x1, b.x + b.r);
        y0 = Math.min(y0, b.y - b.r);
        y1 = Math.max(y1, b.y + b.r);
      }
      out.push({ x: Math.floor(x0), y: Math.floor(y0), w: Math.ceil(x1 - x0), h: Math.ceil(y1 - y0) });
    }
    if (this.armed) {
      const s = this.surface(this.armX, this.armY - 12);
      if (s) {
        const k = this.armK;
        const w = ARM_RANGE * k * 2.4;
        const top = Math.min(s.top, this.armY) - 14 * k;
        out.push({ x: Math.floor(this.armX - w / 2), y: Math.floor(top), w: Math.ceil(w), h: Math.ceil(s.l.y + 4 * k - top) });
      }
    }
    return out;
  }
}
