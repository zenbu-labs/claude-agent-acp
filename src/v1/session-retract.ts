import { RequestError } from "@agentclientprotocol/sdk/unstable";
import { cursorMessageId } from "../session-cursors.js";

/**
 * Drops the newest user message from the conversation of a running Claude Code
 * process. Unlike `_session/rewind` it does not restart the process, so
 * background tasks keep running and still report to the session.
 */
export const SESSION_RETRACT_METHOD = "_session/retract";

/** Announced as `_meta.sessionRetract` of the `initialize` response. */
export const SESSION_RETRACT_CAPABILITY = { supported: true } as const;

/** `cursorId` is the session cursor before the user message to drop. */
export type SessionRetractRequest = { sessionId: string; cursorId: string };

export type SessionRetractResponse =
  | { retracted: true }
  /** The conversation is unchanged. `reason` is Claude Code's own, such as `unseen_later_turn`. */
  | { retracted: false; reason: string };

type ControlQuery = {
  request?(request: Record<string, unknown>): Promise<{
    response?: { rewound?: boolean; reason?: string; error?: string };
  }>;
};

export function parseSessionRetractRequest(value: unknown): SessionRetractRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw RequestError.invalidParams(undefined, "session retract params must be an object");
  }
  const { sessionId, cursorId } = value as Record<string, unknown>;
  if (typeof sessionId !== "string" || !sessionId || typeof cursorId !== "string" || !cursorId) {
    throw RequestError.invalidParams(
      undefined,
      "session retract params require a non-empty sessionId and cursorId",
    );
  }
  return { sessionId, cursorId };
}

/**
 * Claude Code decides whether the message can go: it refuses while a turn runs
 * and when a later turn exists, so a message that the client did not mean to
 * drop is never lost. `prepareRecord` runs before the cut, and the function it
 * returns runs after it, for the readers of the stored history.
 */
export async function retractMessage(
  session: { queryClosed?: boolean; query: object } | undefined,
  { sessionId, cursorId }: SessionRetractRequest,
  prepareRecord: () => Promise<() => Promise<void>>,
): Promise<SessionRetractResponse> {
  if (!session) throw RequestError.sessionNotFound(sessionId);
  const messageId = cursorMessageId(cursorId);
  if (!messageId) {
    throw RequestError.invalidParams(
      { cursorId },
      `"${cursorId}" is not a session cursor. Use a cursorId from a cursor_update of the session.`,
    );
  }
  if (session.queryClosed) return { retracted: false, reason: "session_ended" };
  // The SDK sends this control request but has no typed method for it.
  const query = session.query as ControlQuery;
  if (typeof query.request !== "function") return { retracted: false, reason: "unsupported" };
  try {
    const record = await prepareRecord();
    const { response } = await query.request({
      subtype: "rewind_conversation",
      target_message_uuid: messageId,
      last_seen_user_message_uuid: messageId,
      interrupt_if_running: false,
    });
    if (response?.rewound === true) {
      await record();
      return { retracted: true };
    }
    return { retracted: false, reason: response?.reason ?? response?.error ?? "refused" };
  } catch (error) {
    return { retracted: false, reason: error instanceof Error ? error.message : String(error) };
  }
}
