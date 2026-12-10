<!-- fixme: placeholder copy -->

# Fork tooling

This repository is an upstream project plus our own patches, published to npm under our own name. `config.json` names the upstream repo and branch, the npm package, and the checks a sync must pass. Everything here runs in GitHub Actions. Nothing runs on any other server.

The same `fork/` directory and `zenbu-*` workflows run in every Zenbu fork (`zenbu-labs/claude-agent-acp`, `zenbu-labs/codex-acp`). Only `config.json` and `upstream.json` differ, so change the tooling in one fork and copy it to the others.

## What the fork owns

- `.github/`: our workflows. Upstream's changes to `.github/` are never synced. Upstream's publishing, dependency-update and secret-dependent workflows are removed.
- `fork/`: this tooling, plus `upstream.json`, which records the last upstream commit synced into main.

Everything else is upstream's code, plus whatever our merged PRs change.

## Sync (`.github/workflows/zenbu-sync.yml`)

Every 15 minutes the sync workflow fetches upstream `main`. It takes the next upstream commit and applies it to our main as one commit, using a real 3-way merge (`fork/sync.mjs`):

1. The Claude Agent SDK (`fork/agent.mjs`) reviews every upstream commit against our patches. It decides whether a semantic merge is needed and does it, so the tree ends up identical to our patches rebased onto that upstream commit. Each sync commit records the decision in a `Semantic-Merge: yes|no` trailer.
2. The checks in `config.json` must pass. If they fail, the agent gets one more try with the failure output.
3. The push job checks that the commit doesn't touch `.github/` or `fork/`, then pushes it to main and dispatches the next commit's sync. An upstream release commit gets its own sync commit, which the release workflow publishes.

Upstream commits never enter our history. Each sync commit is our own, with upstream's subjects in the body and their `#123` references rewritten. Pushing upstream's commits would have added "referenced this" entries to every issue and PR their commit messages link to.

When a sync can't finish, the agent's attempt goes to the `sync-blocked` branch and a `sync-blocked` issue is opened. Scheduled syncs pause while that issue is open. Fix main, or push the resolved sync commit yourself, then close the issue.

To sync by hand: `git fetch <upstream remote> main && UPSTREAM_REF=<remote>/main node fork/sync.mjs`. Set `SYNC_SKIP_AGENT=1` to resolve conflicts yourself.

## Releases (`.github/workflows/zenbu-release.yml`)

`package.json` on main keeps upstream's name and version. The release job renames and versions only the tarball. Upstream `X.Y.Z` maps to our `X.Y.(Z*100 + n)`:

| Event                                                    | Our version         | dist-tag |
| -------------------------------------------------------- | ------------------- | -------- |
| Upstream releases 0.115.2 (the sync pushes its commit)   | 0.115.200           | latest   |
| We release ahead of upstream (run Release with `stable`) | 0.115.201           | latest   |
| Any other push to main                                   | 0.115.201-preview.N | preview  |

Publishing uses npm trusted publishing (OIDC). No npm token is stored.

## Settings

- Sync agent credentials, preferably through workload identity federation (no stored key). Set repository variables `ANTHROPIC_FEDERATION_RULE_ID` (`fdrl_...`) and `ANTHROPIC_ORGANIZATION_ID`, plus `ANTHROPIC_WORKSPACE_ID` if the rule covers more than one workspace. The sync job requests a GitHub OIDC token for audience `https://api.anthropic.com` and refreshes it every 30 seconds (`identity.mjs`). Match the rule on the repo's subject for `main` and claim `job_workflow_ref: zenbu-labs/<repo>/.github/workflows/zenbu-sync.yml@refs/heads/main`. These repos use GitHub's immutable subject format, which includes numeric IDs (`repo:zenbu-labs@276775852/<repo>@<repo id>:ref:refs/heads/main`); `gh api repos/zenbu-labs/<repo>/actions/oidc/customization/sub` prints the prefix. The Console's Workload identity → Authentication events page shows the claims of a rejected token. Without a rule, the job falls back to the `ANTHROPIC_API_KEY` secret.
- Variables (optional): `SYNC_MODEL` (default `claude-opus-5-5`), `SYNC_MAX_BUDGET_USD` per agent run (default 20).
