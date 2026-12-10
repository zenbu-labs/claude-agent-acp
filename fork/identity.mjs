// Keeps a fresh GitHub Actions OIDC token in a file for Anthropic workload
// identity federation, so the sync agent needs no stored API key.
//
// Claude Code rereads ANTHROPIC_IDENTITY_TOKEN_FILE each time it exchanges the
// token for an Anthropic access token (shortly before the previous one
// expires). A GitHub token expires about 5 minutes after it is issued and can
// be exchanged only once, so one fetched at the start of the job would not last
// a long agent run. This rewrites the file every 30 seconds instead.
//
// Importing this module removes GitHub's token request credentials from
// process.env, so the checks and the agent (which run upstream code) cannot
// mint tokens of their own. Import it before anything spawns a process.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const requestUrl = process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
const requestToken = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
delete process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
delete process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;

const AUDIENCE = "https://api.anthropic.com";
const REFRESH_MS = 30_000;

// Returns the env for the agent: federation when a rule is configured and the
// job can request tokens, otherwise whatever credentials the environment has.
export async function agentAuthEnv() {
  const env = { ...process.env };
  // An empty variable still takes its place in the credential order and would
  // shadow federation, so drop unset secrets instead of passing "".
  for (const name of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_WORKSPACE_ID"]) {
    if (!env[name]) delete env[name];
  }
  if (!env.ANTHROPIC_FEDERATION_RULE_ID) return { env, stop() {} };
  if (!requestUrl || !requestToken) {
    // fixme: placeholder copy
    throw new Error(
      "ANTHROPIC_FEDERATION_RULE_ID is set but the job cannot request an OIDC token. Give the job `permissions: id-token: write`.",
    );
  }

  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "anthropic-wif-")), "token.jwt");
  async function refresh() {
    const url = `${requestUrl}&audience=${encodeURIComponent(AUDIENCE)}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${requestToken}` } });
    if (!res.ok) {
      // fixme: placeholder copy
      throw new Error(`GitHub OIDC token request failed: HTTP ${res.status}`);
    }
    const { value } = await res.json();
    fs.writeFileSync(`${file}.tmp`, value, { mode: 0o600 });
    fs.renameSync(`${file}.tmp`, file);
  }

  await refresh();
  const timer = setInterval(() => {
    refresh().catch((error) => console.error(`[identity] ${error.message}`));
  }, REFRESH_MS);
  timer.unref();

  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;
  env.ANTHROPIC_IDENTITY_TOKEN_FILE = file;
  console.log("[identity] Using workload identity federation.");
  return { env, stop: () => clearInterval(timer) };
}
