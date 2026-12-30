import { RequestError } from "@agentclientprotocol/sdk/unstable";

/** Moves one running foreground command to the background without ending its turn. */
export const ASYNC_TASK_BACKGROUND_METHOD = "_session/async_task/background";

/** Announced as `_meta.asyncTasks` of the `initialize` response. */
export const ASYNC_TASK_BACKGROUND_CAPABILITY = { background: true } as const;

/** Names the command by the tool call that waits on it. */
export type AsyncTaskBackgroundRequest = { sessionId: string; toolCallId: string };

export type AsyncTaskBackgroundResponse = {
  /** `false` when the tool call waits on no command, for example because it ended. */
  backgrounded: boolean;
};

export function parseAsyncTaskBackgroundRequest(value: unknown): AsyncTaskBackgroundRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw RequestError.invalidParams(undefined, "async task background params must be an object");
  }
  const params = value as Record<string, unknown>;
  const sessionId = typeof params.sessionId === "string" ? params.sessionId.trim() : "";
  const toolCallId = typeof params.toolCallId === "string" ? params.toolCallId.trim() : "";
  if (!sessionId || !toolCallId) {
    throw RequestError.invalidParams(
      undefined,
      "async task background params require a non-empty sessionId and toolCallId",
    );
  }
  return { sessionId, toolCallId };
}

/**
 * Claude Code answers the tool call at once with a result that tells the model
 * that the user moved the command to the background, and reports the command's
 * end as a task notification.
 */
export async function backgroundToolCall(
  session:
    | {
        queryClosed?: boolean;
        query: { backgroundTasks(toolUseId?: string): Promise<boolean> };
      }
    | undefined,
  toolCallId: string,
): Promise<AsyncTaskBackgroundResponse> {
  if (!session || session.queryClosed) return { backgrounded: false };
  try {
    return { backgrounded: await session.query.backgroundTasks(toolCallId) };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw RequestError.internalError(
      undefined,
      `Claude Code could not move the command to the background: ${reason}. If CLAUDE_CODE_DISABLE_BACKGROUND_TASKS is set, unset it and restart the agent.`,
    );
  }
}
