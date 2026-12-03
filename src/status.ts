/**
 * What the snow window is really doing, for the Settings window to show.
 * Both windows share the app's localStorage (same origin), so the overlay
 * writes here and Settings reads it; a `storage` event tells Settings at once.
 */
import { invoke } from "@tauri-apps/api/core";

export const STATUS_KEY = "frostbite.status";

const native = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
let logged = 0;

/** A line in the log file (Settings → "Open log"). At most 200 per window. */
export function logLine(level: "error" | "info", source: string, message: string): void {
  if (!native || logged >= 200) return;
  logged++;
  invoke("log_line", { level, source, message }).catch(() => {});
}

function describeError(e: unknown): string {
  if (e instanceof Error) {
    const stack = (e.stack ?? "").split("\n").slice(1, 5).map((l) => l.trim()).join(" | ");
    return `${e.name}: ${e.message}${stack ? `  at ${stack}` : ""}`;
  }
  return String(e);
}

export interface SnowStatus {
  /** When the overlay page started (ms since epoch). */
  started: number;
  /** Last report (ms since epoch); the overlay reports every few seconds. */
  at: number;
  /** "webgl2" or "canvas2d" (simple mode, no usable graphics). */
  renderer?: string;
  /** Why simple mode was needed. */
  fallback?: string;
  /** Snow paused because a full-screen app is in front. */
  paused?: boolean;
  /** Last error and when it happened. */
  error?: string;
  errorAt?: number;
}

let current: SnowStatus = { started: Date.now(), at: Date.now() };

export function report(patch: Partial<SnowStatus>): void {
  current = { ...current, ...patch, at: Date.now() };
  try {
    localStorage.setItem(STATUS_KEY, JSON.stringify(current));
  } catch {
    // storage full or blocked: nothing to show then
  }
}

export function reportError(e: unknown, source = "snow"): void {
  const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  report({ error: msg.slice(0, 240), errorAt: Date.now() });
  logLine("error", source, describeError(e));
}

/** Settings window: errors go to the log only (the status is the overlay's). */
export function installErrorLogging(source: string): void {
  addEventListener("error", (ev) => logLine("error", source, describeError(ev.error ?? ev.message)));
  addEventListener("unhandledrejection", (ev) => logLine("error", source, describeError(ev.reason)));
}

/** Call first thing in the overlay, before anything that could throw. */
export function installErrorReporting(): void {
  report({ started: Date.now(), error: undefined, errorAt: undefined });
  addEventListener("error", (ev) => reportError(ev.error ?? ev.message));
  addEventListener("unhandledrejection", (ev) => reportError(ev.reason));
}

export function readStatus(): SnowStatus | null {
  try {
    const raw = localStorage.getItem(STATUS_KEY);
    return raw ? (JSON.parse(raw) as SnowStatus) : null;
  } catch {
    return null;
  }
}

/**
 * One line for the Settings window. `warn` marks a problem.
 * `overlayStarted`: what the app itself says (null = unknown, browser mock).
 * Without it, a status left in storage by the previous run could pass for
 * a running snow window right after a restart.
 */
export function describeStatus(
  s: SnowStatus | null,
  enabled: boolean,
  now = Date.now(),
  overlayStarted: boolean | null = null,
  justOpened = false,
): { text: string; warn: boolean } {
  if (!enabled) return { text: "Snow is paused", warn: false };
  if (overlayStarted === false) {
    return justOpened
      ? { text: "Snow window is starting…", warn: false }
      : { text: "Snow window hasn't started (see Open log)", warn: true };
  }
  if (!s) return { text: "Snow window hasn't started", warn: true };
  if (s.error && s.errorAt && s.errorAt >= s.started) return { text: `Snow error: ${s.error}`, warn: true };
  const stale = now - s.at > 70_000;
  if (s.paused) return { text: "Snow is paused while a full-screen app is open", warn: false };
  if (stale) return { text: "Snow window isn't responding", warn: true };
  if (s.renderer === "canvas2d") {
    return { text: `Snow is falling in simple mode (graphics not available${s.fallback ? `: ${s.fallback}` : ""})`, warn: false };
  }
  return { text: "Snow is falling on your desktop", warn: false };
}
