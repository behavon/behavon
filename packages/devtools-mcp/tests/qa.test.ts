import { expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import Behavon from "behavon";
import {
  connectInspectionBridge,
  createInspectionCollector,
  prepareBridgeConnectUrl,
  recordQaMarker,
  runtimeInspector,
  type InspectionBridgeSocket,
  type QaStep,
} from "behavon/inspector";
import { createBehavonDevToolsMcpServer, createDevToolsSessionManager } from "../src/index.js";
import { checkQaTarget, compareQaStep, evaluateQaRegression } from "../src/qa.js";

function sample(runId: string, extra = false) {
  const step: QaStep = { scenarioId: "checkout", inputVersion: "1", runId, stepId: "cancel", attempt: 1 };
  const c = createInspectionCollector();
  try {
    recordQaMarker(step, "begin");
    if (extra) recordQaMarker({ ...step, stepId: "refund" }, "begin");
    recordQaMarker(step, "passed");
    return { session: JSON.parse(JSON.stringify(c.exportSession())) as ReturnType<typeof c.exportSession>, step };
  } finally {
    c.disconnect();
  }
}

it("matches retries by scenario and step across runs, detecting order differences and missing coverage", () => {
  const a = sample("one"), b = sample("two"), c = sample("three", true);
  expect(compareQaStep(a, b)).toMatchObject({ comparable: true, sameEventTypes: true });
  const state = { key: "order", path: "output.stock", value: 5 };
  expect(compareQaStep({ ...a, state }, { ...b, state: { ...state, value: 4 } })).toMatchObject({ state: "different" });
  expect(compareQaStep({ ...a, state }, b)).toMatchObject({ state: "unavailable" });
  expect(compareQaStep(b, c)).toMatchObject({ comparable: true, sameEventTypes: false });
  expect(compareQaStep(a, { ...b, step: { ...b.step, attempt: 2 } }).comparable).toBe(false);
  expect(compareQaStep(a, { ...b, session: { ...b.session, recordingIntervals: [] } }).comparable).toBe(false);
  expect(compareQaStep(a, { ...b, session: { ...b.session, events: b.session.events.slice(1) } }).comparable).toBe(false);
});

it("never infers approval, silently learns a failure, or treats a missing required check as success", () => {
  const baseline = { approvedId: "fixture", conditions: "QA/linux/demo", minimumSamples: 3, p95Ms: 12, toleranceMs: 1 };
  const samples = [11, 12, 13];
  const key = baseline.conditions;
  expect(evaluateQaRegression(["passed"], samples, key, baseline).performance).toBe("passed");
  expect(evaluateQaRegression(["passed"], [11, 12, 14], key, baseline).performance).toBe("regression");
  expect(evaluateQaRegression(["failed"], samples, key, baseline).functional).toBe("failed");
  expect(evaluateQaRegression([], samples, key, baseline).functional).toBe("unavailable");
  expect(evaluateQaRegression(["passed", "timeout"], samples, key, baseline).functional).toBe("unavailable");
  expect(evaluateQaRegression(["passed"], samples, key).performance).toBe("unavailable");
  expect(evaluateQaRegression(["passed"], samples, "other", baseline).performance).toBe("unavailable");
  expect(evaluateQaRegression(["passed"], [12], key, baseline).performance).toBe("unavailable");
});

it("uses only inspect_model, keeps a rejected query unavailable, and refuses an implicit session", async () => {
  const target = { sessionId: "bridge:demo", modelId: 1, path: "output.stock", expected: 5 };
  let calls = 0;
  const client = { callTool: async (request: { name: string }) => {
    ++calls;
    expect(request.name).toBe("inspect_model");
    return { isError: true, content: [] };
  } };
  expect(await checkQaTarget(client, target, async () => 5)).toMatchObject({ outcome: "unavailable", reason: "query-rejected" });
  await expect(checkQaTarget(client, { ...target, sessionId: "" }, async () => 5)).rejects.toThrow();
  expect(calls).toBe(1);
});

it("preserves disposal and rejects an answer for a different field", async () => {
  const target = { sessionId: "bridge:demo", modelId: 1, path: "output.stock", expected: 5 };
  const run = (payload: unknown) => checkQaTarget({ callTool: async () => ({
    content: [{ type: "text" as const, text: JSON.stringify(payload) }],
  }) }, target, async () => 5);
  expect(await run({ data: { modelId: 1 }, assertion: { expected: 5, outcome: "unavailable", reason: "disposed" } }))
    .toMatchObject({ outcome: "unavailable", reason: "disposed" });
  expect(await run({ data: { modelId: 1, path: target.path, value: 5 },
    assertion: { expected: 5, outcome: "passed", reason: "observed" },
    uiPath: "?bridge=demo&model=1&field=output.other" }))
    .toMatchObject({ outcome: "unavailable", reason: "location-unconfirmed" });
});

it("REVIEW-097 & REVIEW-100: normalizes whitespace in checkQaTarget and verifies end-to-end against a real BehavonDevToolsMcpServer + live bridge", async () => {
  const sessionManager = createDevToolsSessionManager();
  const mcp = createBehavonDevToolsMcpServer({ sessionManager });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "qa-e2e", version: "1.0.0" });

  const endpoint = await sessionManager.startBridge({ host: "127.0.0.1", port: 0 });
  const expectedWireUrl = prepareBridgeConnectUrl(endpoint.url).connectUrl;
  const StockModel = () => {
    const [stock] = Behavon.useState(5);
    return { stock };
  };
  const liveModel = Behavon.createModel(StockModel, undefined);
  const modelId = runtimeInspector.getModelId(liveModel)!;

  const bridge = connectInspectionBridge({
    mcpHostUrl: endpoint.url,
    uiHostUrl: undefined,
    sessionLabel: "qa-live-app",
    createSocket: (url) => {
      if (url !== expectedWireUrl) throw new Error("UI disabled");
      return new WebSocket(url) as unknown as InspectionBridgeSocket;
    },
  });

  try {
    await mcp.mcpServer.connect(serverTransport);
    await client.connect(clientTransport);

    for (let i = 0; i < 100 && !sessionManager.listSessions().some((s) => s.status?.bridgeId); i += 1) {
      await new Promise((r) => setTimeout(r, 20));
    }
    const bridgeId = sessionManager.listSessions()[0]!.status!.bridgeId!;

    // Surrounded by leading/trailing whitespace on both sessionId and path -> must normalize and pass!
    const passed = await checkQaTarget(
      client,
      { sessionId: `  bridge:${bridgeId}  `, modelId, path: "  output.stock  ", expected: 5 },
      async () => 5,
    );
    expect(passed).toMatchObject({ outcome: "passed", screen: "passed", model: "passed", actual: 5 });

    // Mismatched expectation -> fails cleanly
    const failed = await checkQaTarget(
      client,
      { sessionId: `bridge:${bridgeId}`, modelId, path: "output.stock", expected: 9 },
      async () => 9,
    );
    expect(failed).toMatchObject({ outcome: "failed", screen: "passed", model: "failed", actual: 5 });
  } finally {
    bridge.close();
    liveModel.dispose();
    await client.close().catch(() => {});
    await mcp.close();
  }
});
