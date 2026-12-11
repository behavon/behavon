import { describe, expect, it, vi } from "vitest";
import { createDevToolsClientAdapter } from "../src/client/api/devtools-client.js";

function setup(viewDefaults: unknown, supported = true) {
  const session = {
    sessionId: "live-1",
    runtimeId: "runtime-1",
    status: { bridgeId: "bridge-1" },
    kind: "live",
    capabilities: supported ? ["view-defaults-v1"] : [],
  };
  const requestDefaults = vi.fn(() => viewDefaults);
  const adapter = createDevToolsClientAdapter({
    fetchImpl: async (_url, init) => {
      if (init?.method === "GET") {
        return Response.json({ ok: true, sessions: [session], activeSessionId: session.sessionId });
      }
      const { method } = JSON.parse(String(init?.body));
      const data = method === "getViewDefaults"
        ? { viewDefaults: requestDefaults() }
        : { models: [], totalCount: 0 };
      return Response.json({ ok: true, result: { session, data } });
    },
  });
  return { session, requestDefaults, snapshot: () => adapter.fetchWorkspaceSnapshot({ includeDisposed: false }) };
}

describe("Workspace view defaults", () => {
  it("shares concurrent and repeated requests and refreshes on runtime replacement", async () => {
    const defaults = { watch: [{ model: "Cart", path: "output.total" }] };
    const { session, requestDefaults, snapshot } = setup(defaults);
    const snapshots = await Promise.all([snapshot(), snapshot()]);
    expect(snapshots[0]?.viewDefaults).toEqual(defaults);
    expect(snapshots[1]?.viewDefaults).toEqual(defaults);
    await snapshot();
    expect(requestDefaults).toHaveBeenCalledTimes(1);
    session.runtimeId = "runtime-2";
    await snapshot();
    expect(requestDefaults).toHaveBeenCalledTimes(2);
    session.status.bridgeId = "bridge-2";
    requestDefaults.mockReturnValue({ watch: [{ model: "Cart", path: "output.price" }] });
    expect((await snapshot()).viewDefaults?.watch?.[0]?.path).toBe("output.price");
    expect(requestDefaults).toHaveBeenCalledTimes(3);
  });

  it("skips unsupported sessions and caches invalid or failed responses as null", async () => {
    const unsupported = setup(null, false);
    expect((await unsupported.snapshot()).viewDefaults).toBeNull();
    expect(unsupported.requestDefaults).not.toHaveBeenCalled();
    for (const payload of [{ watch: [null] }, { watchSignal: { model: "Cart", signal: 1 } }, null]) {
      const { snapshot, requestDefaults } = setup(payload);
      if (payload === null) requestDefaults.mockImplementation(() => { throw new Error("Disconnected"); });
      expect((await snapshot()).viewDefaults).toBeNull();
      expect((await snapshot()).viewDefaults).toBeNull();
      expect(requestDefaults).toHaveBeenCalledTimes(1);
    }
  });
});
