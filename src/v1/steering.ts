import { PromptRequest, RequestError } from "@agentclientprotocol/sdk/unstable";
import type { RequestedSteeringPriority } from "../steering-priority.js";

/** Custom (extension) request method a client uses to steer the turn that is
 *  currently running: the message is injected into the in-flight turn rather
 *  than queued as a separate `session/prompt`. Named `_session/steering` per the
 *  agreed ACP steering wire protocol; advertised to clients via the top-level
 *  `InitializeResponse._meta.steering.supported`. */
export const STEER_METHOD = "_session/steering";

// fixme: placeholder copy
/** Request-level steering options. `promptRequired` is opt-in so existing Hosts
 *  keep the established idle fallback behavior. `priority` picks how the steer
 *  reaches a running turn (see {@link RequestedSteeringPriority}). */
type SteerMeta = {
  [key: string]: unknown;
  steering?: {
    idleBehavior?: "promptRequired";
    /** Read through `requestedSteeringPriority`, which ignores other values. */
    priority?: RequestedSteeringPriority | (string & {});
    /** The client's id for the steer, which {@link STEER_CANCEL_METHOD} takes. */
    messageId?: string;
  };
};

// fixme: placeholder copy
/** Params of a {@link STEER_METHOD} request. Shaped like the relevant subset of
 *  a `PromptRequest` so the same `promptToClaude` conversion applies. */
export type SteerRequest = {
  sessionId: string;
  prompt: PromptRequest["prompt"];
  _meta?: SteerMeta | null;
};

/** Result of a {@link STEER_METHOD} request. The legacy `startedNewTurn` result
 *  remains the default idle behavior; `promptRequired` is returned only when the
 *  Host explicitly opts into the host-owned fallback in request `_meta`. */
export type SteerResponse =
  | { outcome: "injected" }
  | { outcome: "startedNewTurn" }
  | { outcome: "promptRequired"; reason: "noRunningTurn" };

/** Validate raw JSON-RPC params into a {@link SteerRequest}. Kept minimal — the
 *  content blocks are handed to `promptToClaude`, which tolerates unknown block
 *  types — but `sessionId` and a non-empty `prompt` array are required. */
export function parseSteerRequest(params: unknown): SteerRequest {
  if (!params || typeof params !== "object") {
    throw RequestError.invalidParams(undefined, "steer params must be an object");
  }
  const { sessionId, prompt, _meta } = params as Record<string, unknown>;
  if (typeof sessionId !== "string" || sessionId.length === 0) {
    throw RequestError.invalidParams(undefined, "steer params require a non-empty sessionId");
  }
  if (!Array.isArray(prompt) || prompt.length === 0) {
    throw RequestError.invalidParams(undefined, "steer params require a non-empty prompt array");
  }
  const steering =
    _meta && typeof _meta === "object" ? (_meta as Record<string, unknown>).steering : undefined;
  const idleBehavior =
    steering && typeof steering === "object"
      ? (steering as Record<string, unknown>).idleBehavior
      : undefined;
  if (idleBehavior !== undefined && idleBehavior !== "promptRequired") {
    throw RequestError.invalidParams(undefined, "unsupported steering idleBehavior");
  }
  return {
    sessionId,
    prompt: prompt as PromptRequest["prompt"],
    _meta: _meta as SteerMeta | null | undefined,
  };
}

// fixme: placeholder copy
/** Custom request method a client uses to take back a steer that Claude Code
 *  has not taken in yet. The steer is named by the `messageId` the client sent
 *  in `_meta.steering.messageId`. Advertised via
 *  `InitializeResponse._meta.steering.cancel`. */
export const STEER_CANCEL_METHOD = "_session/steering/cancel";

// fixme: placeholder copy
/** Params of a {@link STEER_CANCEL_METHOD} request. */
export type SteerCancelRequest = {
  sessionId: string;
  messageId: string;
};

// fixme: placeholder copy
/** Result of a {@link STEER_CANCEL_METHOD} request. `cancelled` is false when
 *  Claude Code already took the steer in, or the adapter does not know it. */
export type SteerCancelResponse = { cancelled: boolean };

// fixme: placeholder copy
/** The client's id for a steer, from `_meta.steering.messageId`. */
export function steerMessageId(meta: SteerRequest["_meta"]): string | undefined {
  const id = meta?.steering?.messageId;
  return typeof id === "string" && id.length > 0 ? id : undefined;
}

// fixme: placeholder copy
/** Validate raw JSON-RPC params into a {@link SteerCancelRequest}. */
export function parseSteerCancelRequest(params: unknown): SteerCancelRequest {
  if (!params || typeof params !== "object") {
    throw RequestError.invalidParams(undefined, "steer cancel params must be an object");
  }
  const { sessionId, messageId } = params as Record<string, unknown>;
  if (typeof sessionId !== "string" || sessionId.length === 0) {
    throw RequestError.invalidParams(
      undefined,
      "steer cancel params require a non-empty sessionId",
    );
  }
  if (typeof messageId !== "string" || messageId.length === 0) {
    throw RequestError.invalidParams(
      undefined,
      "steer cancel params require a non-empty messageId",
    );
  }
  return { sessionId, messageId };
}

// fixme: placeholder copy
/** The steers that joined a model cycle that Claude Code started on its own.
 *  No turn owns such a cycle, so the session keeps their uuids for a
 *  `session/cancel`, as `Turn.steeredEchoes` and `Turn.steeredUuids` do for a
 *  turn's steers. */
export class CycleSteers {
  /** Sent, and the echo has not come: Claude Code may still have it queued. */
  private readonly queued = new Set<string>();
  /** Echoed into the cycle that runs now. */
  private readonly taken = new Set<string>();
  /** The client's id of each steer, to its uuid. */
  private readonly ids = new Map<string, string>();

  sent(uuid: string, messageId?: string): void {
    this.queued.add(uuid);
    if (messageId) this.ids.set(messageId, uuid);
  }

  // fixme: placeholder copy
  /** The uuid of the steer the client calls `messageId`, while Claude Code may
   *  still have it queued. */
  queuedUuid(messageId: string): string | undefined {
    const uuid = this.ids.get(messageId);
    return uuid !== undefined && this.queued.has(uuid) ? uuid : undefined;
  }

  // fixme: placeholder copy
  /** Claude Code dropped the steer `uuid` from its queue for the client. */
  withdrawn(uuid: string): void {
    this.queued.delete(uuid);
    this.forget(uuid);
  }

  private forget(uuid: string): void {
    for (const [id, each] of this.ids) if (each === uuid) this.ids.delete(id);
  }

  /** Claude Code took the steer `uuid` in. A uuid of another message does
   *  nothing. */
  echoed(uuid: string): void {
    if (this.queued.delete(uuid)) this.taken.add(uuid);
    this.forget(uuid);
  }

  /** A result named the steer `uuid`, so its work is done, even when Claude
   *  Code never replayed it. A uuid of another message does nothing. */
  answered(uuid: string): void {
    this.queued.delete(uuid);
    this.taken.delete(uuid);
    this.forget(uuid);
  }

  /** The cycle ended, and with it the work for the steers it took in. A steer
   *  that Claude Code still has queued runs after the cycle, so it stays. */
  cycleEnded(): void {
    this.taken.clear();
  }

  /** Forget every steer for a `session/cancel`. `queued` are the ones to drop
   *  from Claude Code's queue, `all` the ones whose work the cancel stops. */
  cancelled(): { queued: string[]; all: string[] } {
    const queued = [...this.queued];
    const all = [...queued, ...this.taken];
    this.queued.clear();
    this.taken.clear();
    this.ids.clear();
    return { queued, all };
  }
}
