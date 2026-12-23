import type { Query, SDKControlGetContextUsageResponse } from "@anthropic-ai/claude-agent-sdk";
import { RequestError } from "@agentclientprotocol/sdk/unstable";

/** Reads what the context of a live session holds, and the window it compacts in. */
export const CONTEXT_USAGE_METHOD = "_session/context_usage";

/**
 * `summary` is answered by Claude Code locally. `full` counts each category
 * with the API, about 18 requests for a bare session.
 */
export type ContextUsageRequest = { sessionId: string; detail: "summary" | "full" };

export type ContextUsageResponse = { usage: SDKControlGetContextUsageResponse };

export function parseContextUsageRequest(value: unknown): ContextUsageRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw RequestError.invalidParams(undefined, "context usage params must be an object");
  }
  const { sessionId, detail = "summary" } = value as Record<string, unknown>;
  if (typeof sessionId !== "string" || !sessionId.trim()) {
    throw RequestError.invalidParams(
      undefined,
      "context usage params require a non-empty sessionId",
    );
  }
  if (detail !== "summary" && detail !== "full") {
    throw RequestError.invalidParams(undefined, 'context usage detail must be "summary" or "full"');
  }
  return { sessionId: sessionId.trim(), detail };
}

export async function readContextUsage(
  session: { query: Pick<Query, "getContextUsage"> } | undefined,
  { sessionId, detail }: ContextUsageRequest,
): Promise<ContextUsageResponse> {
  if (!session) {
    throw RequestError.invalidParams(
      undefined,
      `Session ${sessionId} is not open. Resume it, then ask for its context usage again.`,
    );
  }
  return { usage: await session.query.getContextUsage({ detail }) };
}
