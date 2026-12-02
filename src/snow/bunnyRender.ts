/**
 * Draws the snow hare and his paw prints on their own canvas. Original
 * drawing: a brown hare with a pale belly, long ears and a white puff tail.
 */
import { PRINT_FADE_LIFE, type Bunny, type BunnyScene, type Print } from "./bunny";

type G = CanvasRenderingContext2D;

const FUR = "#a7825d";
const FUR_DARK = "#7d5d3f";
const FUR_LIGHT = "#c9a982";
const BELLY = "#efe4d3";
const EAR_IN = "#e8b4ae";
const EAR_TIP = "#3b2c20";
const EYE = "#231a14";
const NOSE = "#d98583";
const TAIL = "#fbf9f5";
const OUTLINE = "rgba(60, 42, 28, 0.55)";
/** Drawn a bit bigger than the hop distances assume, so he reads well. */
const SIZE = 1.3;

/**
 * The real look: photo-real hare pictures made in Google Flow on a magenta
 * screen (sitting, mid-hop, crouched after landing). Keyed and cropped once on
 * load; until they're ready (or if they fail) the drawn hare is used.
 */
type Pose = "sit" | "hop" | "crouch";
const PHOTO_FILES: Record<Pose, string> = {
  sit: "/bunny/hare-sit.jpg",
  hop: "/bunny/hare-hop.jpg",
  crouch: "/bunny/hare-crouch.jpg",
};
/** On-screen width of each pose (px @100%): the stretched hop is longest. */
const POSE_W: Record<Pose, number> = { sit: 72, hop: 100, crouch: 74 };
interface Photo { c: HTMLCanvasElement; aspect: number }
const photos: Partial<Record<Pose, Photo>> = {};
let photosRequested = false;
/** Pictures that finished loading, or failed. */
let photosSettled = 0;
const POSES = 3;

function loadPhotos(onReady: () => void): void {
  if (photosRequested) return;
  photosRequested = true;
  for (const pose of Object.keys(PHOTO_FILES) as Pose[]) {
    const img = new Image();
    img.src = PHOTO_FILES[pose];
    img.decode().then(() => {
      const c = keyAndCrop(img);
      if (c) photos[pose] = { c, aspect: c.height / c.width };
    }).catch(() => {}).finally(() => { photosSettled++; onReady(); });
  }
}

/** Magenta → transparent (soft, de-tinted edges), then crop to the hare. */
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
    const k = Math.min(r, b) - gr; // how magenta it is
    if (k > 70) { d[i + 3] = 0; continue; }
    if (k > 10) {
      d[i + 3] = Math.round(255 * (1 - (k - 10) / 60));
      // Pull the pink spill back toward the fur's own brown.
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

/** Draws the photo hare. Returns false if the pictures aren't ready. */
function drawPhotoBunny(g: G, s: BunnyScene): boolean {
  const air = s.hop > 0 && s.hop < 0.75 ? s.hop / 0.75 : 0;
  const pose: Pose = s.mode === "sit" ? "sit" : air > 0.08 && air < 0.92 ? "hop" : "crouch";
  const ph = photos[pose] ?? photos.crouch ?? photos.sit ?? photos.hop;
  if (!ph) return false;
  const k = s.k;
  const w = POSE_W[pose] * k;
  const h = w * ph.aspect;
  const face = s.mode === "sit" ? s.look : s.dir;
  // Nose up on takeoff, down on landing.
  const tilt = pose === "hop" ? (0.5 - air) * 0.35 : 0;
  // Sitting: a slow breath; landing: a little squash.
  const breath = s.mode === "sit" ? Math.sin(s.sniff * 0.12) * 0.012 : 0;
  const sq = s.squash * 0.08;

  // Soft shadow on the snow (stays down while he's in the air).
  g.save();
  g.globalAlpha = 0.2 * (1 - Math.min(1, s.lift / (30 * k)) * 0.6);
  g.fillStyle = "#3a5272";
  g.beginPath();
  g.ellipse(s.x, s.y + s.lift + 1.5 * k, w * 0.42, 3.2 * k, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();

  g.save();
  g.translate(s.x, s.y + 2 * k); // paws sink into the snow a touch
  g.scale(face, 1);
  g.rotate(-tilt);
  g.scale(1 + sq, 1 - sq + breath);
  g.imageSmoothingQuality = "high";
  g.drawImage(ph.c, -w / 2, -h, w, h);
  g.restore();
  return true;
}

export class BunnyLayer {
  private ctx: G;
  private scale = 1;
  /** Redraw once the pictures are ready (set on the first render). */
  private onPhotos: (() => void) | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d", { alpha: true })!;
    // Start loading right away, so his first hop is already the real hare.
    loadPhotos(() => this.onPhotos?.());
  }

  resize(pxWidth: number, pxHeight: number, layoutToCanvas: number): void {
    this.canvas.width = pxWidth;
    this.canvas.height = pxHeight;
    this.scale = layoutToCanvas;
  }

  render(b: Bunny): void {
    this.onPhotos ??= () => { b.dirty = true; };
    const g = this.ctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    for (const p of b.prints) drawPrint(g, p);
    const s = b.scene;
    if (!s) return;
    // The drawn hare only if no picture could load at all.
    if (!drawPhotoBunny(g, s) && photosSettled >= POSES) drawBunny(g, s);
    if (s.sayT > 0 && s.say) {
      const k = s.k;
      g.save();
      g.globalAlpha = Math.min(1, s.sayT * 3);
      g.font = `bold ${Math.round(20 * k)}px "Segoe UI", system-ui, sans-serif`;
      g.textAlign = "center";
      g.lineWidth = 4 * k;
      g.strokeStyle = "rgba(255,255,255,0.95)";
      g.fillStyle = "#c23b2f";
      g.strokeText(s.say, s.x, s.y - 84 * s.k);
      g.fillText(s.say, s.x, s.y - 84 * s.k);
      g.restore();
    }
  }
}

/** Hare tracks: two long hind feet side by side ahead, two small fore paws behind. */
function drawPrint(g: G, p: Print): void {
  const fade = 1 - p.age / PRINT_FADE_LIFE;
  if (fade <= 0) return;
  const k = p.k * SIZE;
  g.save();
  g.globalAlpha = Math.min(1, fade * 1.4) * 0.85;
  g.translate(p.x, p.y + 1.5 * p.k);
  g.scale(p.dir, 1);
  // Seen from the side the prints are flattened ovals dented into the snow top.
  const dent = (x: number, rx: number, ry: number) => {
    g.beginPath();
    g.ellipse(x, 0, rx, ry, 0, 0, Math.PI * 2);
    g.fill();
  };
  g.fillStyle = "rgba(120, 145, 185, 0.55)";
  dent(6 * k, 5.5 * k, 1.5 * k); // hind feet (overlapping, so one long dent)
  dent(12 * k, 4.5 * k, 1.3 * k);
  dent(-6 * k, 2.2 * k, 1.1 * k); // fore paws
  dent(-10.5 * k, 2 * k, 1 * k);
  g.fillStyle = "rgba(255, 255, 255, 0.7)";
  g.fillRect(-14 * k, 1.1 * k, 32 * k, 0.8 * k); // bright lip on the near edge
  g.restore();
}

function ell(g: G, x: number, y: number, rx: number, ry: number, rot: number, fill: string, stroke = true): void {
  g.beginPath();
  g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  g.fillStyle = fill;
  g.fill();
  if (stroke) g.stroke();
}

export function drawBunny(g: G, s: BunnyScene): void {
  const k = s.k * SIZE;
  const sitting = s.mode === "sit";
  // Hop phase: 0..0.75 airborne, then a moment crouched on the snow.
  const air = s.hop > 0 && s.hop < 0.75 ? s.hop / 0.75 : 0;
  const stretch = air > 0 ? Math.sin(air * Math.PI) : 0;
  // Nose up on takeoff, down on landing.
  const tilt = air > 0 ? (0.5 - air) * 0.55 : 0;
  const squash = s.squash;
  const face = sitting ? s.look : s.dir;

  g.save();
  g.translate(s.x, s.y);
  g.scale(face, 1);
  g.scale(1 + squash * 0.12, 1 - squash * 0.14);
  g.lineWidth = 1.1 * s.k;
  g.strokeStyle = OUTLINE;
  g.lineJoin = "round";

  // Soft shadow on the snow (stays on the ground while he's in the air).
  g.save();
  g.globalAlpha = 0.18 * (1 - stretch * 0.6);
  g.fillStyle = "#3a5272";
  g.beginPath();
  g.ellipse(0, s.lift + 1.5 * s.k, 18 * k * (1 - stretch * 0.3), 3 * k, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();

  g.rotate(-tilt);

  // Hind leg: tucked under when sitting / landing, kicked back in the air.
  const kick = stretch;
  g.save();
  g.translate(-7 * k, -9 * k);
  g.rotate(0.15 + kick * 0.9);
  ell(g, 0, 0, 9 * k, 7.5 * k, 0, FUR_DARK); // thigh
  ell(g, -2 * k + kick * -7 * k, 7.5 * k + kick * 2 * k, 10 * k, 2.8 * k, -kick * 0.4, FUR_DARK); // long foot
  g.restore();

  // Body.
  const bodyLen = 17 + stretch * 4;
  const bodyH = sitting ? 13.5 : 12 - stretch * 1.5;
  ell(g, -1 * k, -15 * k, bodyLen * k, bodyH * k, sitting ? -0.35 : -0.08, FUR);
  // Belly.
  g.save();
  g.beginPath();
  g.ellipse(-1 * k, -15 * k, bodyLen * k, bodyH * k, sitting ? -0.35 : -0.08, 0, Math.PI * 2);
  g.clip();
  ell(g, 3 * k, -6 * k, 14 * k, 7 * k, -0.1, BELLY, false);
  g.restore();
  // Back highlight.
  g.save();
  g.globalAlpha = 0.5;
  ell(g, -3 * k, -22 * k, 10 * k, 3.5 * k, -0.15, FUR_LIGHT, false);
  g.restore();

  // Tail.
  ell(g, -18 * k, -18 * k + stretch * -2 * k, 5.2 * k, 4.8 * k, 0, TAIL);

  // Fore legs: reach forward in the air, straight down when sitting.
  g.save();
  g.translate(10 * k, -6 * k);
  g.rotate(sitting ? 0.05 : -0.3 - stretch * 0.9);
  ell(g, 0, 3 * k, 2.6 * k, 6 * k, 0, FUR);
  ell(g, 1.2 * k, 8.4 * k, 3.6 * k, 1.8 * k, 0, FUR_LIGHT);
  g.restore();

  // Head.
  const hx = sitting ? 13 * k : 15 * k;
  const hy = sitting ? -31 * k : -26 * k;
  g.save();
  g.translate(hx, hy);
  // Ears: back over the shoulders in the air, up and twitching when sitting.
  const earUp = sitting ? -1.25 + Math.sin(s.ear * 9) * 0.15 * s.ear : -0.75 - stretch * 0.35;
  for (const [off, shade] of [[-1.5, 0.12], [1.5, 0]] as const) {
    g.save();
    g.translate(-3 * k + off * k, -5 * k);
    g.rotate(earUp + off * 0.06);
    ell(g, 0, -10 * k, 3.6 * k, 11 * k, 0, shade ? FUR_DARK : FUR);
    if (!shade) ell(g, 0.3 * k, -10 * k, 1.8 * k, 8.5 * k, 0, EAR_IN, false);
    // Dark tips, like a real hare.
    g.save();
    g.beginPath();
    g.ellipse(0, -10 * k, 3.6 * k, 11 * k, 0, 0, Math.PI * 2);
    g.clip();
    ell(g, 0, -20 * k, 4 * k, 3.4 * k, 0, EAR_TIP, false);
    g.restore();
    g.restore();
  }
  ell(g, 0, 0, 9 * k, 7.8 * k, 0.15, FUR); // head
  ell(g, 5.5 * k, 2.5 * k, 4.6 * k, 3.6 * k, 0.2, FUR_LIGHT, false); // muzzle
  // Eye with a highlight.
  ell(g, 2.6 * k, -1.8 * k, 1.9 * k, 2.1 * k, 0, EYE, false);
  ell(g, 3.2 * k, -2.5 * k, 0.6 * k, 0.6 * k, 0, "#ffffff", false);
  // Nose (wiggles when he sniffs).
  const wig = sitting ? Math.sin(s.sniff) * 0.5 * k : 0;
  ell(g, 9.2 * k, 1.2 * k + wig, 1.4 * k, 1.1 * k, 0, NOSE, false);
  // Whiskers.
  g.beginPath();
  g.moveTo(8 * k, 2.6 * k + wig);
  g.lineTo(14 * k, 1.4 * k + wig);
  g.moveTo(8 * k, 3.1 * k + wig);
  g.lineTo(14 * k, 3.6 * k + wig);
  g.strokeStyle = "rgba(255,255,255,0.65)";
  g.lineWidth = 0.6 * s.k;
  g.stroke();
  g.restore();

  g.restore();
}
