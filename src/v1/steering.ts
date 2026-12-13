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
/** The steers that joined a model cycle that Claude Code started on its own.
 *  No turn owns such a cycle, so the session keeps their uuids for a
 *  `session/cancel`, as `Turn.steeredEchoes` and `Turn.steeredUuids` do for a
 *  turn's steers. */
export class CycleSteers {
  /** Sent, and the echo has not come: Claude Code may still have it queued. */
  private readonly queued = new Set<string>();
  /** Echoed into the cycle that runs now. */
  private readonly taken = new Set<string>();

  sent(uuid: string): void {
    this.queued.add(uuid);
  }

  /** Claude Code took the steer `uuid` in. A uuid of another message does
   *  nothing. */
  echoed(uuid: string): void {
    if (this.queued.delete(uuid)) this.taken.add(uuid);
  }

  /** A result named the steer `uuid`, so its work is done, even when Claude
   *  Code never replayed it. A uuid of another message does nothing. */
  answered(uuid: string): void {
    this.queued.delete(uuid);
    this.taken.delete(uuid);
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
    return { queued, all };
  }
}
