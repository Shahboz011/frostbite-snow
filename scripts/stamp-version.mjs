// CI: give each build its own version, 0.1.<build number>, so the app can
// tell which build it is (Settings shows it, and the update check compares it
// with the newest test-build-<N> release). Run before building.
import { readFileSync, writeFileSync } from "node:fs";

const build = Number(process.argv[2]);
if (!Number.isInteger(build) || build <= 0) {
  console.error("usage: node scripts/stamp-version.mjs <build number>");
  process.exit(1);
}
const version = `0.1.${build}`;
for (const file of ["package.json", "src-tauri/tauri.conf.json"]) {
  const raw = readFileSync(file, "utf8");
  const json = JSON.parse(raw);
  json.version = version;
  const eol = raw.includes("\r\n") ? "\r\n" : "\n";
  writeFileSync(file, JSON.stringify(json, null, 2).replace(/\n/g, eol) + eol);
}
console.log(`version ${version}`);
