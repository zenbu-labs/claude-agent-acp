// Applies the next upstream commit to the fork as one commit.
//
// Run from a clean checkout of the fork's main with the upstream branch fetched
// to UPSTREAM_REF (default `upstream/main`). It never pushes. The commit it
// makes is a 3-way merge of BASE..TARGET onto HEAD, where BASE is the upstream
// commit recorded in fork/upstream.json. Upstream commits themselves never enter
// the fork's history, so nothing upstream wrote (issue links in commit bodies)
// is pushed to GitHub.
//
// Every upstream commit gets its own sync commit and its own agent review, which
// decides whether the fork's patches need a semantic merge with it. An upstream
// release commit (one that changes the package.json version) maps to exactly
// one sync commit, which the release workflow publishes.
//
// Env: UPSTREAM_REF, SYNC_SKIP_AGENT=1, SYNC_SKIP_CHECKS=1, SYNC_REPORT (path
// for a markdown report), GITHUB_OUTPUT.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import {
  REPO_ROOT,
  defang,
  git,
  isAncestor,
  isForkOwned,
  lines,
  parseVersion,
  readState,
  setOutput,
  versionAt,
  writeState,
} from "./lib.mjs";

const UPSTREAM_REF = process.env.UPSTREAM_REF || "upstream/main";
const CHECKS = [
  ["npm", "ci"],
  ["npm", "run", "format:check"],
  ["npm", "run", "lint"],
  ["npm", "run", "build"],
  ["npm", "run", "test:run"],
];
// The next upstream commit after BASE on the first-parent chain.
function pickTarget(base, head) {
  const [sha] = lines(git("rev-list", "--first-parent", "--reverse", `${base}..${head}`));
  const version = versionAt(sha);
  const release = version !== versionAt(base) && !parseVersion(version).pre;
  return { sha, version, release };
}

function runChecks() {
  if (process.env.SYNC_SKIP_CHECKS === "1") return null;
  for (const cmd of CHECKS) {
    console.log(`$ ${cmd.join(" ")}`);
    const r = spawnSync(cmd[0], cmd.slice(1), {
      cwd: REPO_ROOT,
      encoding: "utf8",
      maxBuffer: 1 << 28,
    });
    process.stdout.write(r.stdout ?? "");
    process.stderr.write(r.stderr ?? "");
    if (r.status !== 0) {
      const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
      return `$ ${cmd.join(" ")} (exit ${r.status})\n${out.slice(-12000)}`;
    }
  }
  return null;
}

function conflictedFiles() {
  return lines(git("diff", "--name-only", "--diff-filter=U"));
}

function hasConflictMarkers() {
  return spawnSync("git", ["diff", "--check", "HEAD"], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  }).stdout.includes("leftover conflict marker");
}

async function main() {
  if (git("status", "--porcelain")) {
    // fixme: placeholder copy
    throw new Error("The working tree has changes. Run the sync from a clean checkout.");
  }

  const state = readState();
  const base = state.commit;
  const head = git("rev-parse", UPSTREAM_REF);
  const ourHead = git("rev-parse", "HEAD");

  if (head === base || isAncestor(head, base)) {
    console.log(`Up to date with upstream ${base.slice(0, 7)}.`);
    setOutput("changed", "false");
    return;
  }
  if (!isAncestor(base, head)) {
    // fixme: placeholder copy
    throw new Error(
      `Upstream ${UPSTREAM_REF} (${head}) does not contain the last synced commit ${base}. Its history was rewritten; sync by hand.`,
    );
  }

  const target = pickTarget(base, head);
  const forkPatchFiles = lines(git("diff", "--name-only", base, ourHead)).filter(
    (f) => !isForkOwned(f),
  );
  console.log(
    `Syncing upstream ${base.slice(0, 7)}..${target.sha.slice(0, 7)} (${target.version}${target.release ? ", release" : ""})`,
  );

  // A commit with TARGET's tree on top of BASE, so cherry-picking it does a
  // 3-way merge of exactly BASE..TARGET into HEAD.
  const synthetic = git("commit-tree", `${target.sha}^{tree}`, "-p", base, "-m", "upstream");
  const pick = spawnSync("git", ["cherry-pick", "--no-commit", synthetic], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
  if (pick.status !== 0) console.log(pick.stdout + pick.stderr);
  spawnSync("git", ["cherry-pick", "--quit"], { cwd: REPO_ROOT });
  spawnSync("git", ["update-ref", "-d", "CHERRY_PICK_HEAD"], { cwd: REPO_ROOT });

  // The fork owns these; drop whatever upstream did to them.
  git("restore", "--source=HEAD", "--staged", "--worktree", "--", ".github", "fork");

  writeState({ ...state, commit: target.sha, version: target.version });

  const conflicts = conflictedFiles();
  let agentSummary = "";
  let blocked = null;
  let agentRuns = 0;
  let semanticMerge = false;
  const skipAgent = process.env.SYNC_SKIP_AGENT === "1";

  async function agent(checkFailure) {
    agentRuns++;
    const { runSyncAgent } = await import("./agent.mjs");
    const r = await runSyncAgent({
      base,
      target: target.sha,
      ourHead,
      conflicts: conflictedFiles(),
      forkPatchFiles,
      checkFailure,
    });
    semanticMerge ||= r.semanticMerge === true;
    agentSummary = [agentSummary, r.summary].filter(Boolean).join("\n\n");
    if (r.status !== "resolved") blocked = r.summary;
    // The agent may not change what the fork tooling owns.
    git("restore", "--source=HEAD", "--staged", "--worktree", "--", ".github", "fork");
    writeState({ ...state, commit: target.sha, version: target.version });
  }

  if (!skipAgent) {
    await agent(null);
  } else if (conflicts.length) {
    // fixme: placeholder copy
    blocked = `${conflicts.length} conflicted files and SYNC_SKIP_AGENT is set.`;
  }

  if (!blocked) {
    let failure = runChecks();
    if (failure && !skipAgent && agentRuns < 2) {
      await agent(failure);
      if (!blocked) failure = runChecks();
    }
    if (failure) blocked ??= `Checks fail after the sync:\n\n${failure.slice(-4000)}`;
  }
  if (!blocked && (conflictedFiles().length || hasConflictMarkers())) {
    // fixme: placeholder copy
    blocked = "Conflict markers are left in the tree.";
  }

  const upstreamLog = lines(
    git("log", "--first-parent", "--format=- %s", `${base}..${target.sha}`),
  ).map(defang);
  const subject = blocked
    ? `sync (blocked): upstream ${target.sha.slice(0, 7)}`
    : `sync: upstream ${target.sha.slice(0, 7)}${target.release ? ` (v${target.version})` : ""}`;
  // fixme: placeholder copy
  const body = [
    `Applies upstream ${base.slice(0, 7)}..${target.sha.slice(0, 7)}:`,
    "",
    ...upstreamLog,
    agentSummary ? `\nSync agent:\n${defang(agentSummary)}` : "",
    blocked ? `\nBlocked:\n${defang(blocked)}` : "",
    "",
    `Upstream-Commit: ${target.sha}`,
    `Upstream-Version: ${target.version}`,
    `Semantic-Merge: ${semanticMerge ? "yes" : "no"}`,
  ].join("\n");

  git("add", "-A");
  git("commit", "--no-verify", "-m", subject, "-m", body);

  if (process.env.SYNC_REPORT) {
    // fixme: placeholder copy
    const report = [
      blocked ? "The upstream sync is blocked." : "The upstream sync succeeded.",
      "",
      `Upstream range: \`${base.slice(0, 7)}..${target.sha.slice(0, 7)}\` (${target.version})`,
      agentSummary ? `\n### Sync agent\n\n${defang(agentSummary)}` : "",
      blocked ? `\n### Why it stopped\n\n\`\`\`\n${blocked.slice(-6000)}\n\`\`\`` : "",
    ].join("\n");
    fs.writeFileSync(process.env.SYNC_REPORT, report);
  }

  setOutput("changed", "true");
  setOutput("status", blocked ? "blocked" : "ok");
  setOutput("release", String(target.release && !blocked));
  setOutput("upstream_sha", target.sha);
  setOutput("upstream_version", target.version);
  setOutput("remaining", String(target.sha !== head));
  setOutput("base_sha", ourHead);
}

await main();
