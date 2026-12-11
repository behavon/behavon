import { describe, expect, it } from "vitest";
import { createDevToolsClientAdapter } from "../src/client/api/devtools-client.js";

// REVIEW-151: a /api/query response that is not our JSON envelope must reject with the status code.
describe("query with a response that is not the JSON envelope", () => {
  const adapterReturning = (response: () => Response, onUnauthorized?: () => void) =>
    createDevToolsClientAdapter({ fetchImpl: async () => response(), ...(onUnauthorized ? { onUnauthorized } : {}) });

  const cases: ReadonlyArray<readonly [string, () => Response, number]> = [
    ["HTML 502", () => new Response("<html><body>Bad Gateway</body></html>", { status: 502, headers: { "Content-Type": "text/html" } }), 502],
    ["JSON without ok", () => Response.json({ hello: "world" }, { status: 500 }), 500],
    ["empty body", () => new Response("", { status: 503 }), 503],
    ["200 HTML", () => new Response("<!doctype html><html></html>", { status: 200, headers: { "Content-Type": "text/html" } }), 200],
  ];

  for (const [name, make, status] of cases) {
    it(`rejects with the status code for ${name}`, async () => {
      const error = await adapterReturning(make).query("s1", "listModels").then(
        () => undefined,
        (caught: unknown) => caught,
      );
      expect(error).toBeInstanceOf(Error);
      const message = (error as Error).message;
      expect(message.length).toBeGreaterThan(0);
      expect(message).toContain(`(${status})`);
      expect(message).not.toMatch(/<html|Bad Gateway|hello/);
    });
  }

  it("still calls onUnauthorized for a 401 that is not JSON", async () => {
    let unauthorized = 0;
    const adapter = adapterReturning(() => new Response("Unauthorized", { status: 401 }), () => { unauthorized++; });
    await expect(adapter.query("s1", "listModels")).rejects.toThrow(/\(401\)/);
    expect(unauthorized).toBe(1);
  });
});
