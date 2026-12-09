// Shared helpers for the fork tooling (sync, versioning, release notes).
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const FORK_DIR = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.dirname(FORK_DIR);
export const STATE_PATH = path.join(FORK_DIR, "upstream.json");

// Per-repository settings: upstream repo and branch, npm package, check commands.
export const CONFIG = JSON.parse(fs.readFileSync(path.join(FORK_DIR, "config.json"), "utf8"));

// Paths the fork owns outright. Upstream changes to them are never synced, and
// the sync commit may not change them (except the state file).
export function isForkOwned(file) {
  return file.startsWith(".github/") || file.startsWith("fork/");
}

export function git(...args) {
  return execFileSync("git", args, { cwd: REPO_ROOT, encoding: "utf8", maxBuffer: 1 << 28 }).trim();
}

export function gitOk(...args) {
  return spawnSync("git", args, { cwd: REPO_ROOT, stdio: "ignore" }).status === 0;
}

export function isAncestor(a, b) {
  return gitOk("merge-base", "--is-ancestor", a, b);
}

export function lines(text) {
  return text.split("\n").filter(Boolean);
}

export function readState() {
  return JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
}

export function writeState(state) {
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 2) + "\n");
}

export function versionAt(rev) {
  return JSON.parse(git("show", `${rev}:package.json`)).version;
}

export function parseVersion(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-(.+))?$/.exec(v);
  if (!m) {
    // fixme: placeholder copy
    throw new Error(`Not a semver version: ${v}`);
  }
  return { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] ?? null };
}

// Upstream text copied into our commits and releases must not link back to
// upstream: `#123` would point at our own issue 123, and `owner/repo#123` or an
// issue URL would add a "referenced this" entry to someone else's timeline.
export function defang(text) {
  return text
    .replace(/https?:\/\/github\.com\//g, "github[.]com/")
    .replace(/\b([\w.-]+\/[\w.-]+)#(\d+)\b/g, "$1 PR $2")
    .replace(/(^|[^\w&])#(\d+)\b/g, "$1upstream PR $2");
}

export function setOutput(name, value) {
  const line = `${name}=${value}\n`;
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, line);
  process.stdout.write(`output ${line}`);
}
