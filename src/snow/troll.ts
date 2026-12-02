/**
 * The winter troll (off by default): now and then a big, grumpy troll rises
 * from the bottom of the primary monitor, gripping the edge with his hands,
 * growls, stomps so the snow shakes off the windows and snowmen topple, looks
 * around for a bit, then grumbles and sinks back down. Click him and he
 * yelps and ducks away.
 *
 * Sounds are made on the fly with WebAudio (no sound files): a low, rumbling
 * growl and a heavy thump. Volume comes from settings; 0 is silent.
 *
 * All positions are overlay layout (physical) px.
 */
import type { Layout, MonitorInfo, Rect } from "../types";

/** First visit a few minutes after start, then every 12-20 minutes. */
export const TROLL_FIRST = 240;
export const TROLL_INTERVAL = 12 * 60;
const TROLL_JITTER = 8 * 60;

type Stage = "rise" | "growl" | "look" | "sink" | "bonk" | "flee";

/** Click him: a little hammer (bolg'acha) swings in and bonks him on the head. */
export const BONK_HIT = 0.3; // s into the swing when it lands
export const BONK_LEN = 1.0; // s until he ducks away
/** Real recording: "Cartoon Bonk Head Hit", freesound.org/s/882289 (CC0); a made-up thud if missing. */
const BONK_FILE = "/troll/bonk.mp3";

/** Real recording: "Generic creature 2" by freesound.org/s/411757 (CC0). */
const ROAR_FILE = "/troll/troll-growl.mp3";
/** Skip the quiet lead-in of the recording. */
const ROAR_OFFSET = 0.25;
/** How long his mouth stays open: matches the loud part of the roar. */
const ROAR_LEN = 2.6;

export interface TrollScene {
  m: MonitorInfo;
  /** Centre x of the head, bottom of the screen (where he rises from), size. */
  x: number;
  bottom: number;
  size: number;
  stage: Stage;
  stageT: number;
  /** 0 = hidden below the edge, 1 = fully up. */
  up: number;
  mouth: number;
  blink: number;
  blinkIn: number;
  say: string;
  sayT: number;
  /** How far up he was when the hammer came (the bonk pushes him down a bit). */
  hitUp: number;
  /** Little puffs of frosty breath while growling. */
  breath: { x: number; y: number; vx: number; vy: number; r: number; life: number }[];
}

export class Troll {
  scene: TrollScene | null = null;
  nextAt: number;
  dirty = false;
  time = 0;
  volume = 0.5;
  cursorX = -1e6;
  cursorY = -1e6;
  private layout: Layout | null = null;
  private audio: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
  /** The recorded roar (decoded up front so the first visit has it too). */
  private roarBuf: AudioBuffer | null = null;
  private bonkBuf: AudioBuffer | null = null;
  private voice: { src: AudioBufferSourceNode; gain: GainNode } | null = null;

  /** Called when he stomps: shake the snow off, knock snowmen over. */
  constructor(now: number, private onStomp: () => void) {
    this.nextAt = now + TROLL_FIRST;
    void this.loadRoar();
    void this.loadBonk();
  }

  private async loadBonk(): Promise<void> {
    try {
      const r = await fetch(BONK_FILE);
      if (!r.ok) return; // not added yet: the made-up thud is used
      this.bonkBuf = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await r.arrayBuffer());
    } catch {
      /* the made-up thud is used */
    }
  }

  private async loadRoar(): Promise<void> {
    try {
      const data = await fetch(ROAR_FILE).then((r) => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.arrayBuffer();
      });
      // An AudioBuffer works in any context, so decode without waking audio.
      this.roarBuf = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(data);
    } catch (e) {
      console.warn("frostbite: troll roar didn't load, using the made-up growl", e);
    }
  }

  setLayout(l: Layout): void {
    this.layout = l;
  }

  setCursor(x: number, y: number): void {
    this.cursorX = x;
    this.cursorY = y;
    if (this.scene) this.dirty = true;
  }

  get busy(): boolean {
    return !!this.scene;
  }

  clear(): void {
    if (this.scene) this.dirty = true;
    this.hush();
    this.scene = null;
  }

  private primary(): MonitorInfo | undefined {
    const ms = this.layout?.monitors ?? [];
    return ms.find((m) => m.primary) ?? ms[0];
  }

  /** Rise now (scheduled, or "Send the troll now"). */
  start(now: number): boolean {
    this.nextAt = now + TROLL_INTERVAL + Math.random() * TROLL_JITTER;
    const m = this.primary();
    if (!m || this.scene) return false;
    const size = Math.min(m.rect.w * 0.42, m.rect.h * 0.62, 620 * m.scale);
    const margin = size * 0.6;
    const x = m.rect.x + margin + Math.random() * Math.max(1, m.rect.w - margin * 2);
    this.scene = {
      m, x, bottom: m.rect.y + m.rect.h, size,
      stage: "rise", stageT: 0, up: 0, mouth: 0, blink: 0, blinkIn: 1.5,
      say: "", sayT: 0, hitUp: 0, breath: [],
    };
    this.dirty = true;
    return true;
  }

  private set(stage: Stage): void {
    if (!this.scene) return;
    this.scene.stage = stage;
    this.scene.stageT = 0;
  }

  update(dt: number): void {
    this.time += dt;
    const s = this.scene;
    if (!s) return;
    s.stageT += dt;
    s.sayT = Math.max(0, s.sayT - dt);
    s.blinkIn -= dt;
    if (s.blinkIn < 0) { s.blink = 0.14; s.blinkIn = 2 + Math.random() * 3; }
    s.blink = Math.max(0, s.blink - dt);
    const t = s.stageT;
    switch (s.stage) {
      case "rise":
        s.up = easeOut(Math.min(1, t / 1.6));
        if (t >= 1.6) this.set("growl");
        break;
      case "growl":
        if (t - dt <= 0 && t > 0) { this.growl(); s.say = "GRRRAAWR!"; s.sayT = ROAR_LEN; }
        s.mouth = t < ROAR_LEN ? Math.min(1, t / 0.25) * (0.85 + 0.15 * Math.sin(t * 40)) : Math.max(0, 1 - (t - ROAR_LEN) * 4);
        if (t - dt < 0.55 && t >= 0.55) { this.thump(); this.onStomp(); }
        if (t < ROAR_LEN && Math.random() < dt * 30) {
          const k = s.size / 600;
          s.breath.push({ x: s.x + (Math.random() - 0.5) * 60 * k, y: this.mouthY(s), vx: (Math.random() - 0.5) * 120 * k, vy: -(40 + Math.random() * 60) * k, r: (10 + Math.random() * 14) * k, life: 1 });
        }
        if (t >= ROAR_LEN + 0.4) this.set("look");
        break;
      case "look":
        s.mouth = 0;
        if (t > 2.6) { this.set("sink"); s.say = "Hmph."; s.sayT = 1.2; }
        break;
      case "sink":
        s.up = 1 - easeIn(Math.min(1, t / 1.4));
        if (t >= 1.4) this.scene = null;
        break;
      case "bonk": {
        s.mouth = 0;
        if (t - dt < BONK_HIT && t >= BONK_HIT) {
          this.bonk();
          s.say = "Ow!";
          s.sayT = 1;
        }
        // Knocked down a little by the hit, then he bobs back.
        const dip = t > BONK_HIT ? 0.07 * Math.exp(-(t - BONK_HIT) * 5) * Math.cos((t - BONK_HIT) * 18) : 0;
        s.up = Math.max(0, s.hitUp * (1 - Math.max(0, dip)));
        if (t >= BONK_LEN) { this.set("flee"); this.yelp(); }
        break;
      }
      case "flee":
        s.mouth = 0.4;
        s.up = Math.max(0, s.up - dt * 2.6);
        if (s.up <= 0) this.scene = null;
        break;
    }
    for (let i = s.breath.length - 1; i >= 0; i--) {
      const b = s.breath[i];
      b.life -= dt * 0.9;
      if (b.life <= 0) { s.breath.splice(i, 1); continue; }
      b.x += b.vx * dt; b.y += b.vy * dt; b.r += 14 * dt;
    }
    // While he just stands there looking around, nothing on screen changes:
    // only redraw for movement, breath puffs, a speech bubble, or blinking.
    if (s.stage !== "look" || s.breath.length > 0 || s.sayT > 0 || s.blink > 0 || s.stageT < 0.1) this.dirty = true;
  }

  // --- interaction -----------------------------------------------------------

  private headRect(s: TrollScene): Rect {
    const w = s.size * 0.62, h = s.size * 0.72;
    const top = s.bottom - s.size * s.up;
    return { x: Math.floor(s.x - w / 2), y: Math.floor(top), w: Math.ceil(w), h: Math.ceil(Math.min(h, s.bottom - top)) };
  }

  /** Click on the troll: he yelps and ducks out of sight. */
  click(x: number, y: number): boolean {
    const s = this.scene;
    if (!s || s.stage === "flee" || s.stage === "bonk" || s.up < 0.3) return false;
    const r = this.headRect(s);
    if (x < r.x || x > r.x + r.w || y < r.y || y > r.y + r.h) return false;
    // Here comes the hammer.
    s.say = "";
    s.sayT = 0;
    s.breath.length = 0;
    s.hitUp = s.up;
    this.set("bonk");
    this.hush();
    return true;
  }

  hitRegions(): Rect[] {
    const s = this.scene;
    return s && s.stage !== "flee" && s.stage !== "bonk" && s.up > 0.3 ? [this.headRect(s)] : [];
  }

  cursorAt(x: number, y: number): string {
    const s = this.scene;
    if (!s || s.up < 0.3 || s.stage === "bonk" || s.stage === "flee") return "";
    const r = this.headRect(s);
    return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h ? "pointer" : "";
  }

  mouthY(s: TrollScene): number {
    return s.bottom - s.size * s.up + s.size * 0.5;
  }

  // --- sound -----------------------------------------------------------------

  private ctx(): AudioContext | null {
    if (this.volume <= 0) return null;
    try {
      this.audio ??= new AudioContext();
      if (this.audio.state === "suspended") void this.audio.resume();
      return this.audio;
    } catch {
      return null;
    }
  }

  /** Cut the roar short (he was clicked, or the troll was switched off). */
  private hush(fade = 0.15): void {
    const ac = this.audio, vc = this.voice;
    this.voice = null;
    if (!ac || !vc) return;
    const t = ac.currentTime;
    vc.gain.gain.cancelScheduledValues(t);
    vc.gain.gain.setValueAtTime(vc.gain.gain.value, t);
    vc.gain.gain.linearRampToValueAtTime(0, t + fade);
    try { vc.src.stop(t + fade + 0.02); } catch { /* already stopped */ }
  }

  /** His roar: the real recording, or a made-up growl if it didn't load. */
  private growl(): void {
    const ac = this.ctx();
    if (!ac) return;
    if (this.roarBuf) {
      this.hush(0.05);
      const src = ac.createBufferSource();
      src.buffer = this.roarBuf;
      const gain = ac.createGain();
      gain.gain.value = Math.min(1.5, this.volume * 1.6);
      src.connect(gain).connect(ac.destination);
      src.onended = () => { if (this.voice?.src === src) this.voice = null; };
      src.start(ac.currentTime, ROAR_OFFSET);
      this.voice = { src, gain };
      return;
    }
    this.synthGrowl(ac);
  }

  /** A deep, rumbling growl: a wobbling low sawtooth plus breathy noise. */
  private synthGrowl(ac: AudioContext): void {
    const t = ac.currentTime, v = this.volume, len = 1.6;
    const out = ac.createGain();
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(0.55 * v, t + 0.12);
    out.gain.linearRampToValueAtTime(0.45 * v, t + len - 0.4);
    out.gain.linearRampToValueAtTime(0, t + len);
    out.connect(ac.destination);

    const lp = ac.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 520;
    lp.connect(out);
    const osc = ac.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(78, t);
    osc.frequency.linearRampToValueAtTime(56, t + len);
    const wob = ac.createOscillator();
    wob.frequency.value = 24;
    const wobAmt = ac.createGain();
    wobAmt.gain.value = 14;
    wob.connect(wobAmt).connect(osc.frequency);
    osc.connect(lp);

    const noise = ac.createBufferSource();
    if (!this.noiseBuf || this.noiseBuf.sampleRate !== ac.sampleRate) {
      // Made once and reused, so the growl doesn't hitch the frame it starts on.
      this.noiseBuf = ac.createBuffer(1, Math.ceil(ac.sampleRate * len), ac.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    noise.buffer = this.noiseBuf;
    const bp = ac.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 380;
    bp.Q.value = 0.9;
    const ng = ac.createGain();
    ng.gain.value = 0.5;
    noise.connect(bp).connect(ng).connect(out);

    for (const n of [osc, wob, noise]) { n.start(t); n.stop(t + len + 0.05); }
  }

  /** The hammer landing on his head. */
  private bonk(): void {
    const ac = this.ctx();
    if (!ac) return;
    const t = ac.currentTime;
    if (this.bonkBuf) {
      const src = ac.createBufferSource();
      src.buffer = this.bonkBuf;
      const g = ac.createGain();
      g.gain.value = Math.min(1.5, this.volume * 1.6);
      src.connect(g).connect(ac.destination);
      src.start(t);
      return;
    }
    // Made-up: a hollow knock with a quick pitch drop.
    const g = ac.createGain();
    g.gain.setValueAtTime(0.9 * this.volume, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    g.connect(ac.destination);
    const o = ac.createOscillator();
    o.type = "triangle";
    o.frequency.setValueAtTime(420, t);
    o.frequency.exponentialRampToValueAtTime(140, t + 0.12);
    o.connect(g);
    o.start(t);
    o.stop(t + 0.32);
  }

  /** The stomp: a heavy, low thud. */
  private thump(): void {
    const ac = this.ctx();
    if (!ac) return;
    const t = ac.currentTime;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.9 * this.volume, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    g.connect(ac.destination);
    const o = ac.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(95, t);
    o.frequency.exponentialRampToValueAtTime(32, t + 0.4);
    o.connect(g);
    o.start(t);
    o.stop(t + 0.5);
  }

  /** A surprised little yelp, sliding up. */
  private yelp(): void {
    const ac = this.ctx();
    if (!ac) return;
    const t = ac.currentTime;
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.35 * this.volume, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    g.connect(ac.destination);
    const o = ac.createOscillator();
    o.type = "triangle";
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(520, t + 0.2);
    o.connect(g);
    o.start(t);
    o.stop(t + 0.4);
  }
}

const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);
const easeIn = (x: number) => x * x * x;
