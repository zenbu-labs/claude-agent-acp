import { describe, expect, it, vi } from "vitest";
import {
  interruptAutonomousTurn,
  liveTaskOfToolCall,
  parseAsyncTaskStopRequest,
} from "../../v1/async-task-stop.js";

function setup(interrupt: () => Promise<{ still_queued?: string[] } | undefined>) {
  const calls: string[] = [];
  const asyncTasks = {
    autonomousTurnInterrupting: () => calls.push("interrupting"),
    autonomousTurnInterruptFailed: () => calls.push("failed"),
  };
  const query = {
    interrupt: async () => {
      calls.push("interrupt");
      return interrupt();
    },
  };
  const logger = { log: vi.fn() };
  return { calls, asyncTasks, query, logger };
}

describe("interruptAutonomousTurn", () => {
  it("owes the aborted result before it interrupts", async () => {
    const { calls, asyncTasks, query, logger } = setup(async () => undefined);

    await interruptAutonomousTurn(query, asyncTasks, [], logger);

    expect(calls).toEqual(["interrupting", "interrupt"]);
  });

  it("rolls the debt back and rethrows when the interrupt fails", async () => {
    const error = new Error("boom");
    const { calls, asyncTasks, query, logger } = setup(async () => {
      throw error;
    });

    await expect(interruptAutonomousTurn(query, asyncTasks, [], logger)).rejects.toBe(error);
    expect(calls).toEqual(["interrupting", "interrupt", "failed"]);
  });

  it("logs the waiting prompts that the receipt does not list", async () => {
    const { asyncTasks, query, logger } = setup(async () => ({ still_queued: ["kept"] }));

    await interruptAutonomousTurn(
      query,
      asyncTasks,
      [{ promptUuid: "kept" }, { promptUuid: "lost" }],
      logger,
    );

    expect(logger.log).toHaveBeenCalledTimes(1);
    expect(logger.log.mock.calls[0][0]).toContain("Prompt lost is not in");
  });

  it("logs nothing without still_queued", async () => {
    const { asyncTasks, query, logger } = setup(async () => ({}));

    await interruptAutonomousTurn(query, asyncTasks, [{ promptUuid: "any" }], logger);

    expect(logger.log).not.toHaveBeenCalled();
  });
});

describe("parseAsyncTaskStopRequest", () => {
  it("takes an async task id or a tool call id, not both", () => {
    expect(parseAsyncTaskStopRequest({ sessionId: "s", asyncTaskId: " t " })).toEqual({
      sessionId: "s",
      asyncTaskId: "t",
    });
    expect(parseAsyncTaskStopRequest({ sessionId: "s", toolCallId: "c" })).toEqual({
      sessionId: "s",
      toolCallId: "c",
    });
    expect(() =>
      parseAsyncTaskStopRequest({ sessionId: "s", asyncTaskId: "t", toolCallId: "c" }),
    ).toThrow("either asyncTaskId or toolCallId");
    expect(() => parseAsyncTaskStopRequest({ sessionId: "s" })).toThrow(
      "non-empty asyncTaskId or toolCallId",
    );
  });
});

describe("liveTaskOfToolCall", () => {
  it("finds the live task of a tool call, never a subagent or an ended task", () => {
    const tasks = new Map([
      ["agent-1", { parentToolUseId: "toolu_agent", isSubagent: true }],
      ["ended-1", { parentToolUseId: "toolu_ended", isSubagent: false, endedPerLevel: "ended" }],
      ["mon-1", { parentToolUseId: "toolu_monitor", isSubagent: false }],
    ]);
    expect(liveTaskOfToolCall(tasks, "toolu_monitor")).toBe("mon-1");
    expect(liveTaskOfToolCall(tasks, "toolu_agent")).toBeUndefined();
    expect(liveTaskOfToolCall(tasks, "toolu_ended")).toBeUndefined();
    expect(liveTaskOfToolCall(tasks, "toolu_missing")).toBeUndefined();
  });
});
