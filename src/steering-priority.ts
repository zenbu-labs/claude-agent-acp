// fixme: placeholder copy
/** The priority a client may ask a steer to be delivered at, in
 *  `_meta.steering.priority`. `now` aborts the running generation, as a steer
 *  without one does. `next` waits for Claude Code's next tool boundary, where it
 *  takes in every `next` message in the order they came. */
export type RequestedSteeringPriority = "now" | "next";

// fixme: placeholder copy
/** Reads `_meta.steering.priority`. Any value other than `"now"` or `"next"`
 *  counts as absent, so a request that sent one before this key existed keeps
 *  its old behavior. */
export function requestedSteeringPriority(meta: unknown): RequestedSteeringPriority | undefined {
  const steering =
    meta && typeof meta === "object" ? (meta as Record<string, unknown>).steering : undefined;
  const priority =
    steering && typeof steering === "object"
      ? (steering as Record<string, unknown>).priority
      : undefined;
  return priority === "now" || priority === "next" ? priority : undefined;
}

// fixme: placeholder copy
/** An open permission or elicitation must settle before Claude Code takes in a
 *  steer, so it gets `later` whatever the client asked for. Otherwise the
 *  client's priority, or `now` when it asked for none. */
export function steeringPriority(
  hasOpenRequests: boolean,
  requested: RequestedSteeringPriority = "now",
): "later" | RequestedSteeringPriority {
  return hasOpenRequests ? "later" : requested;
}
