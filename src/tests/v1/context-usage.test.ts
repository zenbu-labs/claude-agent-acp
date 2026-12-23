import { describe, expect, it, vi } from "vitest";
import { parseContextUsageRequest, readContextUsage } from "../../v1/context-usage.js";

describe("parseContextUsageRequest", () => {
  it("defaults to the summary, which costs no API requests", () => {
    expect(parseContextUsageRequest({ sessionId: " s1 " })).toEqual({
      sessionId: "s1",
      detail: "summary",
    });
  });

  it("takes the full detail", () => {
    expect(parseContextUsageRequest({ sessionId: "s1", detail: "full" }).detail).toBe("full");
  });

  it.each([null, [], {}, { sessionId: "" }, { sessionId: "s1", detail: "all" }])(
    "rejects %j",
    (value) => {
      expect(() => parseContextUsageRequest(value)).toThrow();
    },
  );
});

describe("readContextUsage", () => {
  it("asks the session's own query and returns its answer unchanged", async () => {
    const usage = { totalTokens: 374_200, rawMaxTokens: 400_000 };
    const getContextUsage = vi.fn(async () => usage);

    const response = await readContextUsage(
      { query: { getContextUsage } as never },
      {
        sessionId: "s1",
        detail: "full",
      },
    );

    expect(getContextUsage).toHaveBeenCalledWith({ detail: "full" });
    expect(response).toEqual({ usage });
  });

  it("rejects a session that is not open", async () => {
    await expect(
      readContextUsage(undefined, { sessionId: "s1", detail: "summary" }),
    ).rejects.toThrow(/s1 is not open/);
  });
});
