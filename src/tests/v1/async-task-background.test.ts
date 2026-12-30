import { describe, expect, it, vi } from "vitest";
import {
  backgroundToolCall,
  parseAsyncTaskBackgroundRequest,
} from "../../v1/async-task-background.js";

describe("backgroundToolCall", () => {
  it.each([true, false])("answers what Claude Code did with the tool call (%s)", async (moved) => {
    const backgroundTasks = vi.fn(async () => moved);

    await expect(backgroundToolCall({ query: { backgroundTasks } }, "toolu_1")).resolves.toEqual({
      backgrounded: moved,
    });
    expect(backgroundTasks).toHaveBeenCalledWith("toolu_1");
  });

  it("moves nothing in a session that is not open", async () => {
    const backgroundTasks = vi.fn(async () => true);

    await expect(backgroundToolCall(undefined, "toolu_1")).resolves.toEqual({
      backgrounded: false,
    });
    await expect(
      backgroundToolCall({ queryClosed: true, query: { backgroundTasks } }, "toolu_1"),
    ).resolves.toEqual({ backgrounded: false });
    expect(backgroundTasks).not.toHaveBeenCalled();
  });

  it("says why Claude Code refused and what to do", async () => {
    const backgroundTasks = vi.fn(async () => {
      throw new Error("background tasks are disabled");
    });

    await expect(backgroundToolCall({ query: { backgroundTasks } }, "toolu_1")).rejects.toThrow(
      /background tasks are disabled.*unset it and restart the agent/,
    );
  });
});

describe("parseAsyncTaskBackgroundRequest", () => {
  it("reads the session and the tool call", () => {
    expect(parseAsyncTaskBackgroundRequest({ sessionId: " s ", toolCallId: "toolu_1" })).toEqual({
      sessionId: "s",
      toolCallId: "toolu_1",
    });
  });

  // Without a tool call the SDK would move every foreground task.
  it.each([null, [], {}, { sessionId: "s" }, { sessionId: "s", toolCallId: " " }])(
    "rejects %j",
    (params) => {
      expect(() => parseAsyncTaskBackgroundRequest(params)).toThrow("async task background params");
    },
  );
});
