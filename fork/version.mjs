// Picks the npm version for a fork release.
//
// The fork's package.json keeps upstream's version, so syncs never conflict on
// it. A published version encodes it: upstream X.Y.Z maps to X.Y.(Z*100 + n),
// where n counts the fork's own releases on top of that upstream release.
//   upstream 0.115.1           -> 0.115.100
//   fork release after that    -> 0.115.101
//   upstream 0.115.2           -> 0.115.200
//   upstream 0.116.0           -> 0.116.0
// Previews are <next stable>-preview.<k>.
//
// Usage: node fork/version.mjs <package-name> <upstream|stable|preview>
//   upstream: the mirror of an upstream release, n = 0. Prints nothing when it
//             is already published, so a re-run publishes nothing.
//   stable:   a fork release ahead of upstream, the next n.
//   preview:  a preview of the next stable.
import { execFileSync } from "node:child_process";
import { parseVersion, readState } from "./lib.mjs";

const [name, channel] = process.argv.slice(2);

function published() {
  try {
    return JSON.parse(
      execFileSync("npm", ["view", name, "versions", "--json"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }),
    );
  } catch (error) {
    if (String(error.stderr).includes("E404")) return [];
    throw error;
  }
}

const upstream = parseVersion(readState().version);
const floor = upstream.patch * 100;
const versions = [published()].flat().map(parseVersion);
const ours = versions.filter(
  (v) =>
    v.major === upstream.major &&
    v.minor === upstream.minor &&
    v.patch >= floor &&
    v.patch < floor + 100,
);
const stables = ours.filter((v) => !v.pre).map((v) => v.patch - floor);
const next = stables.length ? Math.max(...stables) + 1 : 0;
if (next > 99) {
  // fixme: placeholder copy
  throw new Error(
    `100 fork releases on top of upstream ${readState().version}; the version scheme has no room for more.`,
  );
}
const stable = (n) => `${upstream.major}.${upstream.minor}.${floor + n}`;

if (channel === "upstream") {
  if (!stables.includes(0)) console.log(stable(0));
} else if (channel === "stable") {
  console.log(stable(next));
} else if (channel === "preview") {
  const prefix = `${stable(next)}-preview.`;
  const ks = [published()]
    .flat()
    .filter((v) => v.startsWith(prefix))
    .map((v) => Number(v.slice(prefix.length)))
    .filter(Number.isInteger);
  console.log(`${prefix}${ks.length ? Math.max(...ks) + 1 : 1}`);
} else {
  // fixme: placeholder copy
  throw new Error("Usage: node fork/version.mjs <package-name> <upstream|stable|preview>");
}
