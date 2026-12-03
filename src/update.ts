/**
 * "New update available": the overlay (always running) asks GitHub for the
 * newest test build now and then. CI stamps each build as version
 * 0.1.<build number> and publishes it as release test-build-<build number>,
 * so comparing the two numbers is enough. Settings reads the result from the
 * shared localStorage and shows a Download button.
 */
export const UPDATE_KEY = "frostbite.update";
const NOTIFIED_KEY = "frostbite.updateNotified";
const LATEST = "https://api.github.com/repos/Shahboz011/frostbite-snow/releases/latest";

/** Build number from a stamped version (0.1.<build>); 0 for local builds. */
export function buildOf(version: string): number {
  const m = /^\d+\.\d+\.(\d+)$/.exec(version.trim());
  return m ? Number(m[1]) : 0;
}

/** Ask GitHub; remember a newer build and notify once per build. */
export async function checkForUpdate(version: string, notify: (build: number) => void): Promise<void> {
  const current = buildOf(version);
  // 0.1.0 is an unstamped local build: nothing to compare with.
  if (current <= 0) return;
  let latest = 0;
  try {
    const r = await fetch(LATEST, { headers: { Accept: "application/vnd.github+json" } });
    if (!r.ok) return;
    const tag = String(((await r.json()) as { tag_name?: string }).tag_name ?? "");
    const m = /^test-build-(\d+)$/.exec(tag);
    if (!m) return;
    latest = Number(m[1]);
  } catch {
    return; // offline, GitHub down, rate limited: try again later
  }
  try {
    if (latest > current) {
      localStorage.setItem(UPDATE_KEY, JSON.stringify({ build: latest }));
      if (localStorage.getItem(NOTIFIED_KEY) !== String(latest)) {
        localStorage.setItem(NOTIFIED_KEY, String(latest));
        notify(latest);
      }
    } else {
      localStorage.removeItem(UPDATE_KEY);
    }
  } catch {
    // storage blocked: no banner then
  }
}

/** The newer build Settings should offer, if any. */
export function pendingUpdate(version: string): number | null {
  try {
    const raw = localStorage.getItem(UPDATE_KEY);
    const build = raw ? Number((JSON.parse(raw) as { build?: number }).build) : 0;
    return build > buildOf(version) && buildOf(version) > 0 ? build : null;
  } catch {
    return null;
  }
}
