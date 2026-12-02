/**
 * Draws the winter troll on his own canvas: a huge head and shoulders rising
 * from the bottom edge, slate-blue skin with moss and a cap of snow, droopy
 * tufted ears, glowing amber eyes under a heavy brow that follow the cursor,
 * a big warty nose, an underbite with two tusks, an icicle beard, and two
 * clawed hands gripping the edge of the screen. Original design.
 */
import { BONK_HIT, BONK_LEN, type Troll, type TrollScene } from "./troll";

type G = CanvasRenderingContext2D;

// ------------------------------------------------------------ photo troll

/**
 * The troll's look, made in Google Flow (one picture per mood, same troll and
 * framing) on a magenta screen. The magenta is keyed out once on load. Until
 * the pictures are ready, or if they can't load, the drawn troll below is used.
 */
type Mood = "calm" | "roar" | "scared";
const PHOTO_FILES: Record<Mood, string> = {
  calm: "/troll/troll-calm-1.jpg",
  roar: "/troll/troll-roar-1.jpg",
  scared: "/troll/troll-scared-1.jpg",
};
/** Where the bottom of his fingers is in the pictures (fraction of the height): the edge he grips. */
const GRIP_LINE = 0.88;
const photos: Partial<Record<Mood, HTMLCanvasElement>> = {};
let photosRequested = false;

function loadPhotos(onReady: () => void): void {
  if (photosRequested) return;
  photosRequested = true;
  for (const mood of Object.keys(PHOTO_FILES) as Mood[]) {
    const img = new Image();
    img.src = PHOTO_FILES[mood];
    img.decode().then(() => { photos[mood] = keyMagenta(img); onReady(); }).catch(() => {});
  }
}

/** Turn the magenta screen transparent, softening and de-tinting the edges. */
function keyMagenta(img: HTMLImageElement): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, c.width, c.height);
  const d = data.data;
  const w = c.width;
  // His shoulders run off the sides of the picture: fade the outer edges so
  // they don't end in hard vertical lines.
  const FADE = 0.14;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], gr = d[i + 1], b = d[i + 2];
    const k = Math.min(r, b) - gr; // how magenta it is
    if (k > 90) { d[i + 3] = 0; continue; }
    if (k > 12) {
      d[i + 3] = Math.round(255 * (1 - (k - 12) / 78));
      d[i] = gr + (r - gr) * 0.25;
      d[i + 2] = gr + (b - gr) * 0.25;
    }
    const u = ((i >> 2) % w) / w;
    const edge = Math.min(u, 1 - u) / FADE;
    if (edge < 1) d[i + 3] = Math.round(d[i + 3] * edge * edge * (3 - 2 * edge));
  }
  g.putImageData(data, 0, 0);
  return c;
}

function moodFor(s: TrollScene): Mood {
  if (s.stage === "flee") return "scared";
  if (s.stage === "bonk") return s.stageT >= BONK_HIT ? "scared" : "calm";
  if (s.stage === "growl" && s.mouth > 0.3) return "roar";
  return "calm";
}

/**
 * Each mood resized once to the size he's drawn at (in canvas pixels), so a
 * frame is a plain copy instead of shrinking a 1024 px picture every time.
 */
const scaled = new Map<string, HTMLCanvasElement>();
function scaledPhoto(mood: Mood, px: number): HTMLCanvasElement | undefined {
  const src = photos[mood];
  if (!src) return undefined;
  const key = `${mood}:${px}`;
  let c = scaled.get(key);
  if (!c) {
    c = document.createElement("canvas");
    c.width = c.height = px;
    const g = c.getContext("2d")!;
    g.imageSmoothingQuality = "high";
    g.drawImage(src, 0, 0, px, px);
    for (const k of scaled.keys()) if (k.startsWith(`${mood}:`)) scaled.delete(k); // old sizes
    scaled.set(key, c);
  }
  return c;
}

/** The photo troll: rises from below until his hands grip the bottom edge of the screen. */
function drawPhotoTroll(g: G, s: TrollScene, time: number, canvasScale: number): boolean {
  const mood = photos[moodFor(s)] ? moodFor(s) : "calm";
  const size = s.size * 1.45;
  const img = scaledPhoto(mood, Math.max(16, Math.round(size * canvasScale)));
  if (!img) return false;
  const shake = s.stage === "growl" && s.mouth > 0.5 ? Math.sin(time * 70) * 3 * (s.size / 600) : 0;
  const top = s.bottom - size * GRIP_LINE * s.up;
  g.drawImage(img, s.x - size / 2 + shake, top, size, size);
  return true;
}

// --- the hammer (bolg'acha) ------------------------------------------------

/** A real hammer, made in Google Flow on a magenta screen; a drawn one until it's there. */
const HAMMER_FILE = "/troll/hammer.jpg";
let hammer: HTMLCanvasElement | null = null;
let hammerRequested = false;
function loadHammer(onReady: () => void): void {
  if (hammerRequested) return;
  hammerRequested = true;
  const img = new Image();
  img.src = HAMMER_FILE;
  img.decode().then(() => { hammer = keyAndCrop(img); onReady(); }).catch(() => {});
}

/** Magenta → transparent, then crop to what's left. */
function keyAndCrop(img: HTMLImageElement): HTMLCanvasElement | null {
  const w = img.naturalWidth, h = img.naturalHeight;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, w, h);
  const d = data.data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const r = d[i], gr = d[i + 1], b = d[i + 2];
    const k = Math.min(r, b) - gr;
    if (k > 70) { d[i + 3] = 0; continue; }
    if (k > 10) {
      d[i + 3] = Math.round(255 * (1 - (k - 10) / 60));
      const m = Math.min(r, b);
      d[i] = Math.max(gr, r - (m - gr) * 0.85);
      d[i + 2] = Math.max(gr * 0.8, b - (m - gr) * 1.1);
    }
    if (d[i + 3] > 40) {
      const x = p % w, y = (p / w) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return null;
  g.putImageData(data, 0, 0);
  const out = document.createElement("canvas");
  out.width = x1 - x0 + 1;
  out.height = y1 - y0 + 1;
  out.getContext("2d")!.drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

/** Top of his head (layout px), photo or drawn. */
function headTop(s: TrollScene, photo: boolean): number {
  if (!photo) return s.bottom - s.size * s.up;
  const size = s.size * 1.45;
  return s.bottom - size * GRIP_LINE * s.up + size * 0.07;
}

/**
 * The swing: in from the upper right, raised back, then down onto the top of
 * his head; it bounces up a little and fades away. Stars spin after the hit.
 */
function drawBonk(g: G, s: TrollScene, photo: boolean): void {
  const t = s.stageT;
  const k = s.size / 600;
  const hx = s.x, hy = headTop(s, photo);
  const len = 340 * k; // grip to hammer head
  // Grip: off to the upper right of his head.
  const px = hx + len * 0.78, py = hy - len * 0.32;
  // Angle (0 = hammer head straight up from the grip) that puts the head on target.
  const hit = Math.atan2(hx - px, -(hy - py));
  const raised = hit + 1.5;
  let a: number, alpha = 1;
  if (t < 0.18) { a = raised + 0.25 * (1 - t / 0.18); alpha = t / 0.18; }
  else if (t < BONK_HIT) { const u = (t - 0.18) / (BONK_HIT - 0.18); a = raised + (hit - raised) * u * u; }
  else { const u = t - BONK_HIT; a = hit + 0.35 * Math.sin(Math.min(1, u * 4) * Math.PI / 2) * Math.exp(-u * 2); alpha = t > 0.75 ? Math.max(0, 1 - (t - 0.75) / 0.25) : 1; }
  if (alpha <= 0) return;

  g.save();
  g.globalAlpha = alpha;
  g.translate(px, py);
  g.rotate(a);
  if (hammer) {
    // The picture: handle end at the grip, head at the far end.
    const h = len * 1.12, w = h * (hammer.width / hammer.height);
    g.imageSmoothingQuality = "high";
    g.drawImage(hammer, -w / 2, -h * 0.98, w, h);
  } else {
    // Drawn: wooden handle, steel head.
    g.fillStyle = "#b5773f";
    g.strokeStyle = "rgba(60, 35, 15, 0.8)";
    g.lineWidth = 2 * k;
    g.beginPath();
    g.roundRect(-9 * k, -len, 18 * k, len + 10 * k, 8 * k);
    g.fill();
    g.stroke();
    const grad = g.createLinearGradient(0, -len - 34 * k, 0, -len + 34 * k);
    grad.addColorStop(0, "#e6eaee");
    grad.addColorStop(0.5, "#9aa3ab");
    grad.addColorStop(1, "#5d656d");
    g.fillStyle = grad;
    g.beginPath();
    g.roundRect(-62 * k, -len - 26 * k, 124 * k, 52 * k, 10 * k);
    g.fill();
    g.stroke();
  }
  g.restore();

  // Little stars spinning round his head after the hit.
  if (t >= BONK_HIT) {
    const u = t - BONK_HIT;
    const fade = Math.min(1, (BONK_LEN - t) / 0.25);
    for (let i = 0; i < 5; i++) {
      const ang = u * 7 + (i * Math.PI * 2) / 5;
      const sx = hx + Math.cos(ang) * 120 * k;
      const sy = hy - 10 * k + Math.sin(ang) * 34 * k;
      g.save();
      g.globalAlpha = Math.max(0, fade) * (0.7 + 0.3 * Math.sin(ang));
      star(g, sx, sy, (13 + 4 * Math.sin(u * 20 + i)) * k);
      g.restore();
    }
    // The bonk flash.
    if (u < 0.15) {
      g.save();
      g.globalAlpha = 1 - u / 0.15;
      star(g, hx + 30 * k, hy - 5 * k, 46 * k * (0.6 + u * 3), 0.45, "#fff6c8");
      g.restore();
    }
  }
}

function star(g: G, x: number, y: number, r: number, inner = 0.42, fill = "#ffd84a"): void {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 ? r * inner : r;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
  g.fillStyle = fill;
  g.fill();
  g.lineWidth = 1.5;
  g.strokeStyle = "rgba(150, 95, 10, 0.8)";
  g.stroke();
}

const SKIN = "#6d7f8f";
const SKIN_DARK = "#475766";
const SKIN_LIGHT = "#93a6b5";
const MOSS = "#4f7a43";
const OUT = "#26313b";

export class TrollLayer {
  private ctx: G;
  private scale = 1;
  private had = false;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d", { alpha: true })!;
    loadPhotos(() => { this.had = true; });
    loadHammer(() => {});
  }

  resize(pxWidth: number, pxHeight: number, layoutToCanvas: number): void {
    this.canvas.width = pxWidth;
    this.canvas.height = pxHeight;
    this.scale = layoutToCanvas;
  }

  render(t: Troll): void {
    const s = t.scene;
    if (!s && !this.had) return;
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.had = !!s;
    if (!s) return;
    ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    // Only inside his monitor, and never below its bottom edge.
    ctx.save();
    ctx.beginPath();
    ctx.rect(s.m.rect.x, s.m.rect.y, s.m.rect.w, s.m.rect.h);
    ctx.clip();
    const photo = drawPhotoTroll(ctx, s, t.time, this.scale);
    if (!photo) drawTroll(ctx, s, t.time, t.cursorX, t.cursorY);
    ctx.restore();
    if (s.stage === "bonk") drawBonk(ctx, s, photo);
    for (const b of s.breath) {
      ctx.fillStyle = `rgba(235, 245, 255, ${0.35 * b.life})`;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
    }
    if (s.sayT > 0 && s.say) bubble(ctx, s.say, s.x + s.size * 0.32, s.bottom - s.size * s.up - s.size * 0.02, s.size / 600, Math.min(1, s.sayT * 3));
  }
}

function drawTroll(g: G, s: TrollScene, time: number, cx: number, cy: number): void {
  // Unit space: 600 units = s.size; origin at the bottom-centre of his head.
  const k = s.size / 600;
  const top = s.bottom - s.size * s.up;
  const shake = s.stage === "growl" && s.mouth > 0.5 ? Math.sin(time * 70) * 3 : 0;
  g.save();
  g.translate(s.x + shake * k, top);
  g.scale(k, k);
  g.lineJoin = "round";
  g.lineCap = "round";
  g.lineWidth = 4;
  g.strokeStyle = OUT;

  // Shoulders, mostly below the edge.
  const body = g.createLinearGradient(0, 380, 0, 640);
  body.addColorStop(0, "#3f4a3a");
  body.addColorStop(1, "#262d24");
  g.fillStyle = body;
  g.beginPath();
  g.ellipse(0, 640, 330, 220, 0, Math.PI, 0);
  g.fill();
  g.stroke();
  // shaggy moss on the shoulders
  g.fillStyle = MOSS;
  for (let i = -6; i <= 6; i++) {
    g.beginPath();
    g.arc(i * 46, 448 + Math.abs(i) * 9 + (i % 2) * 6, 26, 0, Math.PI * 2);
    g.fill();
  }

  // Ears: droopy, pointed, with tufts.
  for (const side of [-1, 1]) {
    g.save();
    g.scale(side, 1);
    g.fillStyle = SKIN_DARK;
    g.beginPath();
    g.moveTo(170, 170);
    g.quadraticCurveTo(300, 150, 330, 250);
    g.quadraticCurveTo(260, 240, 190, 270);
    g.closePath();
    g.fill();
    g.stroke();
    g.strokeStyle = "#cfd8de";
    g.lineWidth = 3;
    for (let i = 0; i < 4; i++) {
      g.beginPath();
      g.moveTo(318 - i * 6, 246 - i * 3);
      g.lineTo(346 - i * 4, 262 + i * 5);
      g.stroke();
    }
    g.strokeStyle = OUT;
    g.lineWidth = 4;
    g.restore();
  }

  // Head: big, lumpy.
  const head = g.createRadialGradient(-60, 120, 40, 0, 230, 260);
  head.addColorStop(0, SKIN_LIGHT);
  head.addColorStop(0.55, SKIN);
  head.addColorStop(1, SKIN_DARK);
  g.fillStyle = head;
  g.beginPath();
  g.moveTo(-190, 420);
  g.bezierCurveTo(-230, 300, -220, 120, -140, 50);
  g.bezierCurveTo(-60, -10, 70, -12, 150, 48);
  g.bezierCurveTo(225, 120, 232, 300, 190, 420);
  g.closePath();
  g.fill();
  g.stroke();
  // Moss patches and a cap of snow on top.
  g.fillStyle = MOSS;
  for (const [mx, my, mr] of [[-120, 90, 34], [-70, 50, 30], [90, 60, 32], [140, 110, 26]]) {
    g.beginPath();
    g.arc(mx, my, mr, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = "#f4f8fb";
  g.beginPath();
  g.moveTo(-130, 52);
  g.bezierCurveTo(-90, -8, 90, -14, 132, 50);
  g.bezierCurveTo(100, 40, 80, 64, 50, 46);
  g.bezierCurveTo(20, 66, -10, 40, -40, 58);
  g.bezierCurveTo(-70, 70, -100, 48, -130, 52);
  g.fill();

  // Heavy brow and deep-set glowing eyes that follow the cursor.
  const look = Math.max(-1, Math.min(1, (cx - s.x) / (s.size * 1.2)));
  const lookY = Math.max(-1, Math.min(1, (cy - (top + s.size * 0.33)) / (s.size * 1.5)));
  for (const side of [-1, 1]) {
    const ex = side * 70, ey = 200;
    g.fillStyle = "#1b2128";
    g.beginPath();
    g.ellipse(ex, ey, 46, 32, 0, 0, Math.PI * 2);
    g.fill();
    if (s.blink > 0 || s.stage === "flee") {
      g.strokeStyle = "#f2b84b";
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(ex - 30, ey);
      g.lineTo(ex + 30, ey);
      g.stroke();
      g.strokeStyle = OUT;
      g.lineWidth = 4;
    } else {
      const glow = g.createRadialGradient(ex, ey, 2, ex, ey, 40);
      glow.addColorStop(0, "rgba(255, 210, 90, 0.95)");
      glow.addColorStop(0.5, "rgba(255, 160, 40, 0.75)");
      glow.addColorStop(1, "rgba(255, 140, 30, 0)");
      g.fillStyle = glow;
      g.beginPath();
      g.ellipse(ex, ey, 36, 24, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#1a0f08";
      g.beginPath();
      g.ellipse(ex + look * 14, ey + lookY * 8, 5, 15, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  // brow ridge, angrier while growling
  const frown = s.stage === "growl" ? 18 : s.stage === "flee" ? -16 : 8;
  g.fillStyle = SKIN_DARK;
  g.beginPath();
  g.moveTo(-140, 170 - frown * 0.2);
  g.quadraticCurveTo(-70, 140 - frown * 0.4, -10, 178 + frown);
  g.quadraticCurveTo(0, 186 + frown, 10, 178 + frown);
  g.quadraticCurveTo(70, 140 - frown * 0.4, 140, 170 - frown * 0.2);
  g.quadraticCurveTo(70, 160, 0, 190 + frown);
  g.quadraticCurveTo(-70, 160, -140, 170 - frown * 0.2);
  g.fill();
  g.stroke();

  // Mouth: a wide underbite with two tusks; opens while growling.
  const open = s.mouth;
  const my = 330;
  g.fillStyle = "#2a0d10";
  g.beginPath();
  g.moveTo(-110, my);
  g.quadraticCurveTo(0, my - 14 - open * 10, 110, my);
  g.quadraticCurveTo(0, my + 26 + open * 70, -110, my);
  g.fill();
  g.stroke();
  if (open > 0.2) {
    g.fillStyle = "#b1404c";
    g.beginPath();
    g.ellipse(0, my + 20 + open * 34, 50, 16 + open * 8, 0, 0, Math.PI * 2);
    g.fill();
  }
  // lower lip and tusks
  g.fillStyle = SKIN;
  g.beginPath();
  g.moveTo(-116, my + 2);
  g.quadraticCurveTo(0, my + 34 + open * 72, 116, my + 2);
  g.quadraticCurveTo(0, my + 54 + open * 72, -116, my + 2);
  g.fill();
  g.stroke();
  for (const side of [-1, 1]) {
    g.fillStyle = "#efe6cf";
    g.beginPath();
    g.moveTo(side * 70, my + 22 + open * 50);
    g.quadraticCurveTo(side * 64, my - 30, side * 82, my - 46 - open * 6);
    g.quadraticCurveTo(side * 92, my - 10, side * 92, my + 18 + open * 50);
    g.closePath();
    g.fill();
    g.stroke();
  }

  // Big warty nose over the mouth.
  const nose = g.createRadialGradient(-14, 250, 6, 0, 266, 62);
  nose.addColorStop(0, "#9aabba");
  nose.addColorStop(0.7, "#6f8090");
  nose.addColorStop(1, "#5a6876");
  g.fillStyle = nose;
  g.beginPath();
  g.moveTo(-22, 200);
  g.bezierCurveTo(-60, 240, -70, 300, -20, 306);
  g.quadraticCurveTo(0, 318, 20, 306);
  g.bezierCurveTo(70, 300, 60, 240, 22, 200);
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = "rgba(170, 90, 90, 0.35)";
  g.beginPath();
  g.ellipse(0, 286, 34, 18, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#55636f";
  for (const [wx, wy] of [[30, 252], [-36, 272], [12, 230]]) {
    g.beginPath();
    g.arc(wx, wy, 6, 0, Math.PI * 2);
    g.fill();
  }

  // Icicle beard hanging from the chin.
  for (let i = -5; i <= 5; i++) {
    const bx = i * 24;
    const len = 40 + ((i * 37) % 30 + 30) % 30 + (5 - Math.abs(i)) * 6;
    const by = 402 + Math.abs(i) * 2;
    const ig = g.createLinearGradient(0, by, 0, by + len);
    ig.addColorStop(0, "rgba(235, 248, 255, 0.95)");
    ig.addColorStop(1, "rgba(170, 215, 245, 0.6)");
    g.fillStyle = ig;
    g.beginPath();
    g.moveTo(bx - 10, by);
    g.lineTo(bx + 10, by);
    g.lineTo(bx + 1, by + len);
    g.closePath();
    g.fill();
  }

  g.restore();

  // Hands are drawn in screen space so they stay on the edge while the head rises.
  drawHands(g, s, k, time);
}

function drawHands(g: G, s: TrollScene, k: number, time: number): void {
  const grip = Math.min(1, s.up * 1.6);
  if (grip <= 0) return;
  for (const side of [-1, 1]) {
    g.save();
    // Palms just below the edge he grips; fingers and claws curl up over it.
    g.translate(s.x + side * s.size * 0.5, s.bottom - 75 * k);
    g.scale(side * k, k);
    // rise with the head at first, then hold the edge
    g.translate(0, (1 - grip) * 140);
    const squeeze = s.stage === "growl" ? Math.sin(time * 20) * 2 : 0;
    g.lineWidth = 4;
    g.strokeStyle = OUT;
    g.fillStyle = SKIN;
    // palm
    g.beginPath();
    g.ellipse(0, 30, 70, 46, 0, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    // three thick fingers curling over the edge, with dark claws
    for (let i = -1; i <= 1; i++) {
      const fx = i * 40;
      g.fillStyle = SKIN;
      g.beginPath();
      g.moveTo(fx - 17, 20);
      g.quadraticCurveTo(fx - 20, -34 + squeeze, fx, -42 + squeeze);
      g.quadraticCurveTo(fx + 20, -34 + squeeze, fx + 17, 20);
      g.closePath();
      g.fill();
      g.stroke();
      g.fillStyle = "#2b2420";
      g.beginPath();
      g.moveTo(fx - 8, -36 + squeeze);
      g.quadraticCurveTo(fx, -62 + squeeze, fx + 8, -36 + squeeze);
      g.closePath();
      g.fill();
    }
    // a bit of snow on his knuckles
    g.fillStyle = "rgba(244, 248, 251, 0.9)";
    g.beginPath();
    g.ellipse(0, -30, 54, 10, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
}

function bubble(g: G, text: string, x: number, y: number, k: number, alpha: number): void {
  g.save();
  g.globalAlpha = alpha;
  g.font = `bold ${Math.round(28 * k)}px "Segoe UI", sans-serif`;
  const w = g.measureText(text).width + 34 * k;
  const h = 46 * k;
  g.fillStyle = "rgba(255, 255, 255, 0.96)";
  g.strokeStyle = "rgba(40, 50, 60, 0.6)";
  g.lineWidth = 2;
  g.beginPath();
  g.roundRect(x, y - h, w, h, 18 * k);
  g.fill();
  g.stroke();
  g.beginPath();
  g.moveTo(x + 14 * k, y);
  g.lineTo(x + 32 * k, y);
  g.lineTo(x + 6 * k, y + 16 * k);
  g.closePath();
  g.fill();
  g.fillStyle = "#2c3640";
  g.textBaseline = "middle";
  g.fillText(text, x + 17 * k, y - h / 2 + 1);
  g.restore();
}
