import type { HookCallbackMatcher } from "@anthropic-ai/claude-agent-sdk";
import type { ClientCapabilities, SessionUpdate } from "@agentclientprotocol/sdk/unstable";

const MAX_TOOL_CALLS = 1000;

// fixme: placeholder copy
/** The `_meta` key of the client capability, and of each `tool_call` whose start will be reported. */
export const TOOL_CALL_START = "tool_call_start";

// fixme: placeholder copy
/** Whether the client asked for an `in_progress` report when Claude Code starts a tool call. */
export function clientTakesToolCallStarts(
  capabilities: ClientCapabilities | null | undefined,
): boolean {
  return capabilities?._meta?.[TOOL_CALL_START] === true;
}

// fixme: placeholder copy
/**
 * The starts of a session's tool calls. The hook of a start can run before the
 * client was sent the tool call, or for a tool use that never gets one. A
 * start is then kept until {@link sent} asks for it. The oldest entries are
 * dropped.
 */
export class ToolCallStarts {
  private readonly open = new Set<string>();
  private readonly early = new Map<string, string>();

  // fixme: placeholder copy
  /** Whether the start of the tool call can be reported now. Keeps it if not. */
  started(toolCallId: string, toolName: string): boolean {
    if (this.open.has(toolCallId)) return true;
    this.early.set(toolCallId, toolName);
    dropOldest(this.early);
    return false;
  }

  // fixme: placeholder copy
  /** Records a tool call the client was sent. Gives the tool name of its start if that came first. */
  sent(toolCallId: string): string | undefined {
    this.open.add(toolCallId);
    dropOldest(this.open);
    const toolName = this.early.get(toolCallId);
    this.early.delete(toolCallId);
    return toolName;
  }

  // fixme: placeholder copy
  /** Whether the tool call started before the client was sent it. */
  cameEarly(toolCallId: string): boolean {
    return this.early.has(toolCallId);
  }

  ended(toolCallId: string): void {
    this.open.delete(toolCallId);
  }
}

function dropOldest(entries: Map<string, unknown> | Set<string>): void {
  if (entries.size <= MAX_TOOL_CALLS) return;
  const oldest = entries.keys().next().value;
  if (oldest !== undefined) entries.delete(oldest);
}

// fixme: placeholder copy
/** The report that Claude Code started a tool call. */
export function toolCallStarted(toolCallId: string, toolName: string) {
  return {
    sessionUpdate: "tool_call_update",
    toolCallId,
    status: "in_progress",
    _meta: { claudeCode: { toolName } },
  } satisfies SessionUpdate;
}

// fixme: placeholder copy
/**
 * The PreToolUse hook that reports each tool use to `started`. Claude Code
 * runs it when the tool's turn comes, so a tool use that waits for an earlier
 * one is not reported yet. It runs before Claude Code asks for permission, so
 * a tool use that the user then rejects is reported too. The hook makes no
 * decision.
 */
export function toolCallStartHook(
  started: (toolCallId: string, toolName: string) => Promise<void>,
): HookCallbackMatcher {
  return {
    hooks: [
      async (input, toolUseId) => {
        if (input.hook_event_name === "PreToolUse" && toolUseId) {
          await started(toolUseId, input.tool_name);
        }
        return { continue: true };
      },
    ],
  };
}
