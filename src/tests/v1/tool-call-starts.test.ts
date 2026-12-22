import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { ClientCapabilities } from "@agentclientprotocol/sdk/unstable";
import {
  assistant,
  assistantTurn,
  PROFILES,
  result,
  runScenario,
  type Scenario,
  system,
  toolCall,
  toolResult,
} from "../acp-scenarios/harness.js";

vi.mock("@anthropic-ai/claude-agent-sdk", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@anthropic-ai/claude-agent-sdk")>();
  const harness = await import("../acp-scenarios/harness.js");
  return {
    ...actual,
    query: harness.mockedQuery,
    getSessionMessages: harness.mockedSessionMessages,
  };
});

let configDir: string;

beforeAll(() => {
  configDir = fs.mkdtempSync(path.join(os.tmpdir(), "acp-tool-call-starts-"));
  vi.stubEnv("CLAUDE_CONFIG_DIR", configDir);
  vi.stubEnv("CLAUDE_CODE_EXECUTABLE", "/usr/bin/false");
});

afterAll(() => {
  vi.unstubAllEnvs();
  fs.rmSync(configDir, { recursive: true, force: true });
});

const takesStarts: ClientCapabilities = { _meta: { tool_call_start: true } };
const bash = { id: "toolu_bash", name: "Bash", input: { command: "touch a && sleep 5" } };
const read = { id: "toolu_read", name: "Read", input: { file_path: "/etc/hosts" } };

/** The `tool:status` of every report with a status, in order, with `+start` on a marked call. */
async function statuses(
  turn: Scenario["turns"][number],
  capabilities: ClientCapabilities = takesStarts,
) {
  const { ClaudeAcpAgent } = await import("../../v1/acp-agent.js");
  const run = await runScenario(ClaudeAcpAgent, PROFILES.plain, {
    name: "tool call starts",
    capabilities,
    turns: [turn],
  });
  return run.raw.flatMap(({ kind, payload }) => {
    if (kind !== "sessionUpdate") return [];
    const { sessionId, update } = payload as { sessionId: string; update: any };
    if (!update.toolCallId || !update.status) return [];
    const session = sessionId === run.sessionId ? "" : `${sessionId}/`;
    const marked = update._meta?.tool_call_start === true ? "+start" : "";
    return [`${session}${update.toolCallId}:${update.status}${marked}`];
  });
}

describe("tool call starts", () => {
  const queued: Scenario["turns"][number] = async function* (ctx) {
    yield* assistantTurn("msg_1", [
      { type: "tool_use", ...bash },
      { type: "tool_use", ...read },
    ]);
    await ctx.preToolUse(bash.id, bash.name, bash.input);
    yield toolResult(bash.id, "");
    await ctx.preToolUse(read.id, read.name, read.input);
    yield toolResult(read.id, "localhost");
    yield result();
  };

  it("reports a call that waits for an earlier one only once its own turn comes", async () => {
    expect(await statuses(queued)).toEqual([
      "toolu_bash:pending+start",
      "toolu_read:pending+start",
      "toolu_bash:in_progress",
      "toolu_bash:completed",
      "toolu_read:in_progress",
      "toolu_read:completed",
    ]);
  });

  it("reports no start to a client that does not take them", async () => {
    expect(await statuses(queued, {})).toEqual([
      "toolu_bash:pending",
      "toolu_read:pending",
      "toolu_bash:completed",
      "toolu_read:completed",
    ]);
  });

  it("reports a start that came before its tool call right after the tool call", async () => {
    const reported = await statuses(async function* (ctx) {
      await ctx.preToolUse(bash.id, bash.name, bash.input);
      yield* assistantTurn("msg_1", [{ type: "tool_use", ...bash }]);
      yield toolResult(bash.id, "");
      yield result();
    });
    expect(reported).toEqual([
      "toolu_bash:pending+start",
      "toolu_bash:in_progress",
      "toolu_bash:completed",
    ]);
  });

  it("reports the start of a call that a permission request sent first", async () => {
    const reported = await statuses(async function* (ctx) {
      await ctx.preToolUse(bash.id, bash.name, bash.input);
      await ctx.canUseTool(bash.name, bash.input, bash.id);
      yield* assistantTurn("msg_1", [{ type: "tool_use", ...bash }]);
      yield toolResult(bash.id, "");
      yield result();
    });
    expect(reported).toEqual([
      "toolu_bash:pending+start",
      "toolu_bash:in_progress",
      "toolu_bash:completed",
    ]);
  });

  it("marks no server tool, whose start Claude Code does not tell", async () => {
    const id = "srvtoolu_1";
    const reported = await statuses(async function* () {
      yield assistant("msg_1", [
        { type: "server_tool_use", id, name: "advisor", input: {} },
        {
          type: "advisor_tool_result",
          tool_use_id: id,
          content: { type: "advisor_result", text: "Check the queue." },
        },
      ]);
      yield result();
    });
    expect(reported).toEqual([`${id}:pending`, `${id}:completed`]);
  });

  it("reports a subagent's start in its child session and none for the hidden Agent call", async () => {
    const parent = "toolu_agent";
    const launch = { description: "Look", prompt: "Look", subagent_type: "Explore" };
    const reported = await statuses(
      async function* (ctx) {
        yield* assistantTurn("msg_1", [
          { type: "tool_use", id: parent, name: "Agent", input: launch },
        ]);
        await ctx.preToolUse(parent, "Agent", launch);
        yield system("task_started", {
          task_id: "agent_1",
          task_type: "local_agent",
          description: "Look",
          subagent_type: "Explore",
          prompt: "Look",
          tool_use_id: parent,
        });
        yield* toolCall(ctx, read, { parent, content: "localhost" });
        yield toolResult(parent, [{ type: "text", text: "Done" }]);
        yield result();
      },
      { ...takesStarts, subagents: {} },
    );
    expect(reported).toEqual([
      "agent_1/toolu_read:pending+start",
      "agent_1/toolu_read:in_progress",
      "agent_1/toolu_read:completed",
    ]);
  });

  it("marks no hidden SendMessage call that is first sent when it ends", async () => {
    const message = { id: "toolu_send", name: "SendMessage", input: { to: "gone", message: "Hi" } };
    const reported = await statuses(
      async function* (ctx) {
        yield* assistantTurn("msg_1", [{ type: "tool_use", ...message }]);
        await ctx.preToolUse(message.id, message.name, message.input);
        yield toolResult(message.id, "No agent named gone", { isError: true });
        yield result();
      },
      { ...takesStarts, subagents: {} },
    );
    expect(reported).toEqual(["toolu_send:failed"]);
  });
});
