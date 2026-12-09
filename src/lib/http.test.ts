import { describe, expect, it, vi } from "vitest";
import { serverError } from "./http";

describe("serverError", () => {
  it("turns an ordinary error into a 500 without leaking its message", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = serverError(new Error("secret connection string"));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Internal server error" });
    log.mockRestore();
  });

  it("lets Next.js control-flow errors through (prerender bail-out)", () => {
    const interrupted = Object.assign(new Error("bail out"), { digest: "NEXT_PRERENDER_INTERRUPTED" });
    expect(() => serverError(interrupted)).toThrow(interrupted);
  });
});
