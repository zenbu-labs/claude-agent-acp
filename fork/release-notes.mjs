// Writes the GitHub release notes for a stable fork release to stdout.
// Usage: node fork/release-notes.mjs <commit>
import { CONFIG, git, lines, readState } from "./lib.mjs";

const [sha] = process.argv.slice(2);
const state = readState();

const previousTag = lines(git("tag", "--merged", sha, "--sort=-v:refname", "--list", "v*")).find(
  (t) => !t.includes("-"),
);
const range = previousTag ? `${previousTag}..${sha}` : sha;
const forkCommits = lines(git("log", "--no-merges", "--format=%h %s", range)).filter(
  (l) => !/^\w+ sync[: ]/.test(l),
);
const previousUpstream = previousTag
  ? JSON.parse(git("show", `${previousTag}:fork/upstream.json`)).version
  : null;

// fixme: placeholder copy
const notes = [
  previousUpstream === state.version
    ? `Based on upstream v${state.version} (unchanged since ${previousTag}).`
    : `Based on upstream [v${state.version}](https://github.com/${CONFIG.upstream.repo}/releases/tag/v${state.version}).`,
  "",
  forkCommits.length
    ? "Fork changes since the last release:"
    : "No fork changes since the last release.",
  ...forkCommits.map((l) => `- ${l}`),
];
console.log(notes.join("\n"));
