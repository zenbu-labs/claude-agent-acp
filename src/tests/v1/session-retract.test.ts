import { describe, expect, it, vi } from "vitest";
import { parseSessionRetractRequest, retractMessage } from "../../v1/session-retract.js";

const params = { sessionId: "s", cursorId: "before:u1" };
const noRecord = async () => async () => {};

describe("retractMessage", () => {
  it("drops the message in the running process, only when it is the newest one", async () => {
    const request = vi.fn(async () => ({ response: { rewound: true } }));

    await expect(retractMessage({ query: { request } }, params, noRecord)).resolves.toEqual({
      retracted: true,
    });
    expect(request).toHaveBeenCalledWith({
      subtype: "rewind_conversation",
      target_message_uuid: "u1",
      last_seen_user_message_uuid: "u1",
      interrupt_if_running: false,
    });
  });

  it("records the cut for the stored history only after Claude Code made it", async () => {
    const calls: string[] = [];
    const prepare = async () => {
      calls.push("prepare");
      return async () => void calls.push("record");
    };
    const answering = (rewound: boolean) => ({
      query: {
        request: async () => {
          calls.push("cut");
          return { response: { rewound } };
        },
      },
    });

    await retractMessage(answering(true), params, prepare);
    expect(calls).toEqual(["prepare", "cut", "record"]);
    calls.length = 0;
    await retractMessage(answering(false), params, prepare);
    expect(calls).toEqual(["prepare", "cut"]);
  });

  it("passes on why Claude Code refused", async () => {
    const request = async () => ({ response: { rewound: false, reason: "unseen_later_turn" } });

    await expect(retractMessage({ query: { request } }, params, noRecord)).resolves.toEqual({
      retracted: false,
      reason: "unseen_later_turn",
    });
  });

  it("reports a failed request as not retracted", async () => {
    const request = async () => {
      throw new Error("unknown subtype");
    };

    await expect(retractMessage({ query: { request } }, params, noRecord)).resolves.toEqual({
      retracted: false,
      reason: "unknown subtype",
    });
  });

  it("changes nothing in a session whose process ended, or without the control request", async () => {
    const request = vi.fn();

    await expect(
      retractMessage({ queryClosed: true, query: { request } }, params, noRecord),
    ).resolves.toEqual({ retracted: false, reason: "session_ended" });
    await expect(retractMessage({ query: {} }, params, noRecord)).resolves.toEqual({
      retracted: false,
      reason: "unsupported",
    });
    expect(request).not.toHaveBeenCalled();
  });

  it("rejects an unknown session and an id that is no cursor", async () => {
    await expect(retractMessage(undefined, params, noRecord)).rejects.toMatchObject({
      code: -32002,
    });
    await expect(
      retractMessage({ query: {} }, { sessionId: "s", cursorId: "u1" }, noRecord),
    ).rejects.toMatchObject({ code: -32602 });
  });
});

describe("parseSessionRetractRequest", () => {
  it("reads the session and the cursor", () => {
    expect(parseSessionRetractRequest(params)).toEqual(params);
  });

  it.each([null, [], {}, { sessionId: "s" }, { sessionId: "s", cursorId: "" }])(
    "rejects %j",
    (value) => {
      expect(() => parseSessionRetractRequest(value)).toThrow("session retract params");
    },
  );
});
