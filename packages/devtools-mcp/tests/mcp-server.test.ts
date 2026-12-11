import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import Behavon, { crl, rl, term } from "behavon";
import type { Model, ModelInstance, Signal, Slot, SnapshotRootId } from "behavon";
import {
  connectInspectionBridge,
  getCauseTokenForSignal,
  runtimeInspector,
  prepareBridgeConnectUrl,
  withCauseToken,
  withInspectionReason,
} from "behavon/inspector";
import type { InspectionBridgeSocket } from "behavon/inspector";
import {
  createBehavonDevToolsMcpServer,
  createDevToolsSessionManager,
} from "../src/index.js";
import { findBehavonQueryEntry } from "./behavon-query-entry.js";

// Opens a socket only to the MCP host under test; the default UI host address is never dialed.
const mcpHostOnly = (mcpHostUrl: string) => {
  const expectedWireUrl = prepareBridgeConnectUrl(mcpHostUrl).connectUrl;
  return (url: string): InspectionBridgeSocket => {
    if (url !== expectedWireUrl) throw new Error("UI host is not running");
    return new WebSocket(url) as unknown as InspectionBridgeSocket;
  };
};

interface OrderPort {
  readonly cancel: Signal<readonly [orderId: string]>;
}
const orderPort = Behavon.createPort<OrderPort>({ cancel: Behavon.SignalType() });

interface InventoryPort {
  readonly restore: Slot<readonly [orderId: string]>;
}
const inventoryPort = Behavon.createPort<InventoryPort>({ restore: Behavon.SlotType() });

interface PaymentPort {
  readonly refund: Slot<readonly [orderId: string]>;
}
const paymentPort = Behavon.createPort<PaymentPort>({ refund: Behavon.SlotType() });

interface SummaryPort {
  readonly statusSnap: SnapshotRootId<string>;
}
const summaryPort = Behavon.createPort<SummaryPort>({ statusSnap: Behavon.SnapshotType() });

const txStates = Behavon.createId({
  refundTotal: Behavon.StateType<number>(),
});

async function flushMicrotasks(turns = 5): Promise<void> {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
}

async function waitForCondition(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error("Timed out waiting for condition");
    }
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
}

function parseToolJson<T = Record<string, unknown>>(result: Awaited<ReturnType<Client["callTool"]>>): T {
  expect(result.isError).not.toBe(true);
  const first = (result.content as ReadonlyArray<{ type: string; text?: string }>)[0];
  expect(first?.type).toBe("text");
  return JSON.parse(first?.text ?? "{}") as T;
}

describe("behavon-devtools-mcp server (Live WebSocket Bridge + Offline JSON + Stdio CLI)", () => {
  it("inspects a live Behavon runtime over WebSocket, exports offline JSON, and replays full Causality DAG offline and via stdio CLI", async () => {
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "behavon-mcp-test-"));
    const exportedJsonPath = path.join(tempDir, "checkout-session.json");

    const sessionManager = createDevToolsSessionManager();
    const endpoint = await sessionManager.startBridge({ host: "127.0.0.1", port: 0 });
    const mcpInstance = createBehavonDevToolsMcpServer({ sessionManager });

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "behavon-test-agent", version: "1.0.0" });
    await Promise.all([
      mcpInstance.mcpServer.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    const OrderModel: Model<undefined, undefined, OrderPort> = () => {
      const cancel = Behavon.useCallback((_orderId: string) => undefined, []);
      Behavon.useSignal(orderPort, "cancel", cancel);
      Behavon.useExport(orderPort, "cancel");
      return undefined;
    };

    const InventoryModel: Model<number, number, InventoryPort> = (initial) => {
      const [stock, setStock] = Behavon.useState(initial);
      const restore = Behavon.useCallback((_orderId: string) => {
        setStock((prev) => prev + 1);
      }, [setStock]);
      Behavon.useSlot(inventoryPort, "restore", restore);
      return stock;
    };

    const PaymentModel: Model<undefined, number, PaymentPort> = () => {
      const [refundTotal] = Behavon.useLabelState(txStates.refundTotal, 0);
      const refund = Behavon.useCallback((_orderId: string) => {
        const tx = Behavon.createId();
        Behavon.transaction.start(tx, [txStates.refundTotal]);
        Behavon.transaction.run(tx, ({ get, set }) => {
          set(txStates.refundTotal, get(txStates.refundTotal) + 100);
        });
        Behavon.transaction.commit(tx);
      }, []);
      Behavon.useSlot(paymentPort, "refund", refund);
      return refundTotal;
    };

    interface SummaryDeps {
      readonly order: ModelInstance<undefined, undefined, OrderPort>;
      readonly inventory: ModelInstance<number, number, InventoryPort>;
      readonly payment: ModelInstance<undefined, number, PaymentPort>;
    }
    const SummaryModel: Model<SummaryDeps, string, SummaryPort> = (deps) => {
      const orderP = Behavon.usePort(deps.order);
      const invP = Behavon.usePort(deps.inventory);
      const payP = Behavon.usePort(deps.payment);
      Behavon.useConnect(orderP.cancel, invP.restore);
      Behavon.useConnect(orderP.cancel, payP.refund);

      const [stock] = Behavon.useModel(deps.inventory);
      const [refundTotal] = Behavon.useModel(deps.payment);
      const text = `stock=${stock},refund=${refundTotal}`;

      const snapId = Behavon.useExport(summaryPort, "statusSnap");
      const [, publish] = Behavon.useSnapshot(snapId);
      Behavon.useEffect(() => {
        publish(text);
      }, [publish, text]);

      return text;
    };

    let order: ModelInstance<undefined, undefined, OrderPort> | undefined;
    let inventory: ModelInstance<number, number, InventoryPort> | undefined;
    let payment: ModelInstance<undefined, number, PaymentPort> | undefined;
    let summary: ModelInstance<SummaryDeps, string, SummaryPort> | undefined;
    let bridge: ReturnType<typeof connectInspectionBridge> | undefined;

    try {
      // 1. Verify registered MCP tools & resources
      const toolsList = await client.listTools();
      const toolNames = toolsList.tools.map((t) => t.name);
      expect(toolNames).toEqual(
        expect.arrayContaining([
          "list_sessions",
          "select_session",
          "load_offline_session",
          "close_session",
          "list_models",
          "inspect_model",
          "get_relationship_graph",
          "get_timeline_events",
          "get_evaluation_reasons",
          "get_signals_and_transactions",
          "trace_causality",
          "control_recording",
          "export_session",
        ]),
      );

      // 2. Start Behavon models and connect live bridge client over WebSocket
      order = Behavon.createModel(OrderModel, undefined);
      inventory = Behavon.createModel(InventoryModel, 5);
      payment = Behavon.createModel(PaymentModel, undefined);
      summary = Behavon.createModel(SummaryModel, { order, inventory, payment });
      await flushMicrotasks();

      const orderId = runtimeInspector.getModelId(order) as number;
      const inventoryId = runtimeInspector.getModelId(inventory) as number;
      const paymentId = runtimeInspector.getModelId(payment) as number;
      const summaryId = runtimeInspector.getModelId(summary) as number;

      bridge = connectInspectionBridge({
        mcpHostUrl: endpoint.url,
        createSocket: mcpHostOnly(endpoint.url),
        sessionLabel: "checkout-live",
      });

      await waitForCondition(() => {
        const list = sessionManager.listSessions();
        return list.length === 1 && list[0]?.label === "checkout-live";
      });

      const sessionsRes = parseToolJson<{
        sessionCount: number;
        sessions: Array<{ sessionId: string; kind: string; label?: string }>;
      }>(await client.callTool({ name: "list_sessions", arguments: {} }));
      expect(sessionsRes.sessionCount).toBe(1);
      expect(sessionsRes.sessions[0]).toMatchObject({
        kind: "live",
        label: "checkout-live",
      });
      const liveSessionId = sessionsRes.sessions[0]!.sessionId;
      const status = async () => parseToolJson<{
        data: { recording: { revision: number; state: string; source: string } };
      }>(await client.callTool({ name: "get_recording_status", arguments: { sessionId: liveSessionId } }));
      const before = (await status()).data.recording;
      expect(before.state).toBe("off");
      expect(bridge.collector.connected).toBe(false);
      const start = { sessionId: liveSessionId, action: "start", expectedRevision: before.revision };
      await client.callTool({ name: "control_recording", arguments: start });
      expect((await status()).data.recording).toMatchObject({ state: "recording", source: "mcp" });
      expect(bridge.collector.connected).toBe(true);
      const stale = await client.callTool({ name: "control_recording", arguments: { ...start, action: "stop" } });
      expect(stale.isError).toBe(true);
      expect(bridge.collector.connected).toBe(true);

      const resourceRead = await client.readResource({ uri: "behavon://sessions" });
      expect(resourceRead.contents).toHaveLength(1);

      // Trigger domain action with optional business reason
      withInspectionReason("order-cancelled-by-buyer", () => {
        order?.cancel("ORD-777");
      });
      await flushMicrotasks();

      // 3. Query live models, deep hook inspection, relationship graph, signals/transactions, and causality DAG via MCP!
      const modelsRes = parseToolJson<{ data: { totalCount: number; models: Array<{ id: number; name: string }> } }>(
        await client.callTool({
          name: "list_models",
          arguments: { status: "active" },
        }),
      );
      expect(modelsRes.data.models.map((m) => m.id)).toEqual(
        expect.arrayContaining([orderId, inventoryId, paymentId, summaryId]),
      );

      const inspectSummaryRes = parseToolJson<{
        uiPath: string;
        data: { found: boolean; live: boolean; model: { id: number; output: string; hooks: Array<{ kind: string }> } };
      }>(
        await client.callTool({
          name: "inspect_model",
          arguments: { modelId: summaryId, maxDepth: 4 },
        }),
      );
      expect(inspectSummaryRes.data.found).toBe(true);
      const bridgeId = new URLSearchParams(inspectSummaryRes.uiPath.slice(1)).get("bridge");
      expect(bridgeId).toBeTruthy();
      const byBridge = await sessionManager.query("inspectModel", { modelId: summaryId }, "bridge:" + bridgeId);
      expect(byBridge.session.sessionId).toBe(liveSessionId);
      await expect(sessionManager.query("ping", {}, "bridge:unknown")).rejects.toThrow(/missing or ambiguous/);
      expect(inspectSummaryRes.data.live).toBe(true);
      expect(inspectSummaryRes.data.model.output).toBe("stock=6,refund=100");
      expect(inspectSummaryRes.data.model.hooks.some((h) => h.kind === "connect")).toBe(true);

      const graphRes = parseToolJson<{
        data: { relations: Array<{ kind: string; ownerModelId?: number; sourceModelId?: number; destinationModelId?: number }> };
      }>(
        await client.callTool({
          name: "get_relationship_graph",
          arguments: { modelId: summaryId },
        }),
      );
      expect(graphRes.data.relations.filter((r) => r.kind === "connection")).toHaveLength(2);

      const sigTxRes = parseToolJson<{
        signals: { signals: Array<{ operationId: number; signal: string; deliveries: unknown[] }> };
        transactions: { transactions: Array<{ status: string; committedChanges: Array<{ nextValue: number }> }> };
      }>(
        await client.callTool({
          name: "get_signals_and_transactions",
          arguments: { view: "both" },
        }),
      );
      const cancelSig = sigTxRes.signals.signals.find((s) => s.signal === "cancel")!;
      expect(cancelSig).toBeDefined();
      expect(cancelSig.deliveries).toHaveLength(2);
      expect(sigTxRes.transactions.transactions[0]?.status).toBe("committed");
      expect(sigTxRes.transactions.transactions[0]?.committedChanges[0]?.nextValue).toBe(100);

      const evalReasonsRes = parseToolJson<{
        data: { evaluations: Array<{ operationId: number; outcome: string; causes: Array<{ kind: string }> }> };
      }>(
        await client.callTool({
          name: "get_evaluation_reasons",
          arguments: { modelId: summaryId },
        }),
      );
      const latestSummaryEval = evalReasonsRes.data.evaluations[evalReasonsRes.data.evaluations.length - 1]!;
      expect(latestSummaryEval.outcome).toBe("commit");
      expect(latestSummaryEval.causes.map((c) => c.kind)).toEqual(["model-output", "model-output"]);

      const backwardTraceRes = parseToolJson<{
        data: { direction: string; nodes: Array<{ operationId: number }> };
      }>(
        await client.callTool({
          name: "trace_causality",
          arguments: {
            operationId: latestSummaryEval.operationId,
            direction: "backward",
          },
        }),
      );
      expect(backwardTraceRes.data.direction).toBe("backward");
      expect(backwardTraceRes.data.nodes.map((n) => n.operationId)).toContain(cancelSig.operationId);

      const forwardTraceRes = parseToolJson<{
        data: { direction: string; nodes: Array<{ operationId: number }> };
      }>(
        await client.callTool({
          name: "trace_causality",
          arguments: {
            operationId: cancelSig.operationId,
            direction: "forward",
          },
        }),
      );
      expect(forwardTraceRes.data.nodes.map((n) => n.operationId)).toContain(latestSummaryEval.operationId);

      // 4. Test pause/resume control over live bridge
      const pauseRes = parseToolJson<{ data: { paused: boolean } }>(
        await client.callTool({
          name: "control_recording",
          arguments: { sessionId: liveSessionId, action: "pause", expectedRevision: (await status()).data.recording.revision },
        }),
      );
      expect(pauseRes.data.paused).toBe(true);

      order.cancel("ORD-PAUSED");
      await flushMicrotasks();

      const resumeRes = parseToolJson<{ data: { paused: boolean; droppedEventCount: number } }>(
        await client.callTool({
          name: "control_recording",
          arguments: { sessionId: liveSessionId, action: "resume", expectedRevision: (await status()).data.recording.revision },
        }),
      );
      expect(resumeRes.data.paused).toBe(false);
      expect(resumeRes.data.droppedEventCount).toBeGreaterThan(0);

      // 5. Export live session to JSON file on disk
      const exportRes = parseToolJson<{ outputPath: string; eventCount: number; modelCount: number }>(
        await client.callTool({
          name: "export_session",
          arguments: { outputPath: exportedJsonPath },
        }),
      );
      expect(exportRes.outputPath).toBe(exportedJsonPath);
      expect(exportRes.eventCount).toBeGreaterThan(0);

      // Disconnect live app completely — from here only the offline exported JSON exists!
      bridge.close();
      bridge = undefined;
      await waitForCondition(() => sessionManager.listSessions().length === 0);

      // 6. Load Offline JSON Session and verify full parity (inspect_model hooks, relationship graph, trace_causality)
      const loadedOffline = parseToolJson<{ session: { sessionId: string; kind: string } }>(
        await client.callTool({
          name: "load_offline_session",
          arguments: { filePath: exportedJsonPath, label: "offline-dump" },
        }),
      );
      expect(loadedOffline.session.kind).toBe("offline");
      const offlineId = loadedOffline.session.sessionId;

      const offlineInspect = parseToolJson<{
        data: { found: boolean; live: boolean; model: { output: string } };
      }>(
        await client.callTool({
          name: "inspect_model",
          arguments: { sessionId: offlineId, modelId: summaryId },
        }),
      );
      expect(offlineInspect.data.found).toBe(true);
      expect(offlineInspect.data.model.output).toBe("stock=7,refund=200");

      const offlineTrace = parseToolJson<{
        data: { nodes: Array<{ operationId: number }> };
      }>(
        await client.callTool({
          name: "trace_causality",
          arguments: {
            sessionId: offlineId,
            operationId: latestSummaryEval.operationId,
            direction: "backward",
          },
        }),
      );
      expect(offlineTrace.data.nodes.map((n) => n.operationId)).toContain(cancelSig.operationId);

      // Recording control on an offline session returns an explicit MCP tool error
      const offlineControlAttempt = await client.callTool({
        name: "control_recording",
        arguments: { sessionId: offlineId, action: "pause" },
      });
      expect(offlineControlAttempt.isError).toBe(true);

      // 7. Test real compiled dist/cli.js over StdioClientTransport!
      const cliPath = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
      const stdioTransport = new StdioClientTransport({
        command: process.execPath,
        args: [cliPath, "--stdio", "--no-bridge", "--session", exportedJsonPath],
      });
      const stdioClient = new Client({ name: "stdio-e2e-client", version: "1.0.0" });
      await stdioClient.connect(stdioTransport);
      try {
        const stdioSessions = parseToolJson<{ sessionCount: number; sessions: Array<{ kind: string }> }>(
          await stdioClient.callTool({ name: "list_sessions", arguments: {} }),
        );
        expect(stdioSessions.sessionCount).toBe(1);
        expect(stdioSessions.sessions[0]?.kind).toBe("offline");

        const stdioTimeline = parseToolJson<{ data: { returnedCount: number; drops: Array<{ kind: string }> } }>(
          await stdioClient.callTool({
            name: "get_timeline_events",
            arguments: { limit: 10 },
          }),
        );
        expect(stdioTimeline.data.returnedCount).toBeGreaterThan(0);
        expect(stdioTimeline.data.drops.some((d) => d.kind === "paused")).toBe(true);
      } finally {
        await stdioClient.close();
      }
    } finally {
      bridge?.close();
      summary?.dispose();
      payment?.dispose();
      inventory?.dispose();
      order?.dispose();
      await client.close();
      await mcpInstance.close();
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("BUG-152: control_recording clear rejects a blank sessionId instead of clearing the active session", async () => {
    const sessionManager = createDevToolsSessionManager();
    const mcpInstance = createBehavonDevToolsMcpServer({ sessionManager });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "blank-clear-agent", version: "1.0.0" });
    await Promise.all([mcpInstance.mcpServer.connect(serverTransport), client.connect(clientTransport)]);
    const { createInspectionCollector } = await import("behavon/inspector");
    const collector = createInspectionCollector();
    try {
      const session = sessionManager.registerCollectorSession(collector, { label: "only" });
      const textOf = (result: Awaited<ReturnType<Client["callTool"]>>): string =>
        (result.content as ReadonlyArray<{ type: string; text?: string }>)[0]?.text ?? "";
      for (const sessionId of [undefined, " ", "\t", "\u3000"]) {
        const result = await client.callTool({
          name: "control_recording",
          arguments: { ...(sessionId === undefined ? {} : { sessionId }), action: "clear", confirmClear: true },
        });
        expect(result.isError).toBe(true);
        expect(textOf(result)).toContain("Clear requires an explicit sessionId and confirmClear: true");
      }
      const valid = await client.callTool({
        name: "control_recording",
        arguments: { sessionId: session.sessionId, action: "clear", confirmClear: true },
      });
      expect(textOf(valid)).not.toContain("Clear requires an explicit sessionId");
    } finally {
      await client.close();
      await mcpInstance.close();
    }
  });

  it("BUG-153: select_session reports a label that matches several sessions as ambiguous, not as missing", async () => {
    const sessionManager = createDevToolsSessionManager();
    const mcpInstance = createBehavonDevToolsMcpServer({ sessionManager });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "dup-label-agent", version: "1.0.0" });
    await Promise.all([
      mcpInstance.mcpServer.connect(serverTransport),
      client.connect(clientTransport),
    ]);
    const { createInspectionCollector } = await import("behavon/inspector");
    const collectorA = createInspectionCollector();
    const collectorB = createInspectionCollector();
    try {
      const first = sessionManager.registerCollectorSession(collectorA, { label: "dup" });
      const second = sessionManager.registerCollectorSession(collectorB, { label: "dup" });
      const textOf = (result: Awaited<ReturnType<Client["callTool"]>>): string =>
        (result.content as ReadonlyArray<{ type: string; text?: string }>)[0]?.text ?? "";

      const ambiguous = await client.callTool({ name: "select_session", arguments: { sessionId: "dup" } });
      expect(ambiguous.isError).toBe(true);
      expect(textOf(ambiguous)).toMatch(/ambiguous/);
      expect(textOf(ambiguous)).not.toMatch(/was not found/);
      expect(textOf(ambiguous)).toContain(first.sessionId);
      expect(textOf(ambiguous)).toContain(second.sessionId);

      const missing = await client.callTool({ name: "select_session", arguments: { sessionId: "no-such-session" } });
      expect(missing.isError).toBe(true);
      expect(textOf(missing)).toMatch(/Session 'no-such-session' was not found\. Available sessions: /);

      // The listed IDs are usable as they are.
      const selected = parseToolJson<{ selected: { sessionId: string } }>(
        await client.callTool({ name: "select_session", arguments: { sessionId: second.sessionId } }),
      );
      expect(selected.selected.sessionId).toBe(second.sessionId);
    } finally {
      await client.close();
      await mcpInstance.close();
    }
  });

  it("isolates multiple concurrent live and offline sessions and supports select_session and close_session", async () => {
    const sessionManager = createDevToolsSessionManager();
    const endpoint = await sessionManager.startBridge({ host: "127.0.0.1", port: 0 });
    const mcpInstance = createBehavonDevToolsMcpServer({ sessionManager });

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "multi-session-agent", version: "1.0.0" });
    await Promise.all([
      mcpInstance.mcpServer.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    const bridgeA = connectInspectionBridge({
      mcpHostUrl: endpoint.url,
      createSocket: mcpHostOnly(endpoint.url),
      runtimeId: "runtime-alpha",
      sessionLabel: "alpha-tab",
    });
    const bridgeB = connectInspectionBridge({
      mcpHostUrl: endpoint.url,
      createSocket: mcpHostOnly(endpoint.url),
      runtimeId: "runtime-beta",
      sessionLabel: "beta-tab",
    });

    try {
      await waitForCondition(
        () =>
          sessionManager.listSessions().some((s) => s.label === "alpha-tab") &&
          sessionManager.listSessions().some((s) => s.label === "beta-tab"),
      );

      const listRes = parseToolJson<{
        sessionCount: number;
        sessions: Array<{ sessionId: string; runtimeId: string; label?: string }>;
      }>(await client.callTool({ name: "list_sessions", arguments: {} }));
      expect(listRes.sessionCount).toBe(2);

      // Select alpha-tab by label and verify default queries target runtime-alpha
      const selectRes = parseToolJson<{ selected: { runtimeId: string; sessionId: string } }>(
        await client.callTool({
          name: "select_session",
          arguments: { sessionId: "alpha-tab" },
        }),
      );
      expect(selectRes.selected.runtimeId).toBe("runtime-alpha");

      const modelsFromDefault = parseToolJson<{ session: { runtimeId: string } }>(
        await client.callTool({ name: "list_models", arguments: {} }),
      );
      expect(modelsFromDefault.session.runtimeId).toBe("runtime-alpha");

      // Explicit sessionId override targets beta-tab without changing default
      const modelsFromBeta = parseToolJson<{ session: { runtimeId: string } }>(
        await client.callTool({ name: "list_models", arguments: { sessionId: "beta-tab" } }),
      );
      expect(modelsFromBeta.session.runtimeId).toBe("runtime-beta");

      // Close alpha session via MCP tool
      const closeRes = parseToolJson<{ closed: boolean }>(
        await client.callTool({
          name: "close_session",
          arguments: { sessionId: selectRes.selected.sessionId },
        }),
      );
      expect(closeRes.closed).toBe(true);
      expect(sessionManager.listSessions()).toHaveLength(1);
      expect(sessionManager.listSessions()[0]?.runtimeId).toBe("runtime-beta");
    } finally {
      bridgeA.close();
      bridgeB.close();
      await client.close();
      await mcpInstance.close();
    }
  });

  const optionalBehavonQueryEntry = findBehavonQueryEntry(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."),
  );

  it.skipIf(optionalBehavonQueryEntry === undefined)(
    "traces cross-library behavon-query causality over Live WebSocket Bridge via MCP tools",
    async () => {
    const behavonQueryEntry = optionalBehavonQueryEntry!;

    interface TodoItem {
      readonly id: number;
      readonly title: string;
      readonly done: boolean;
    }
    interface MinimalQuerySnapshot<Data> {
      readonly status: "idle" | "pending" | "fulfilled" | "rejected";
      readonly fetching: boolean;
      readonly data: Data | undefined;
      readonly error: unknown;
    }
    interface MinimalScopedApi {
      get<TRes>(url: string): Promise<TRes>;
      patch<TRes>(url: string, body?: unknown): Promise<TRes>;
    }
    interface MinimalQueryClient {
      mutate(type: object, variables: unknown, options?: { readonly signal?: object; readonly reason?: unknown }): Promise<unknown>;
      invalidate(type: object, params?: readonly unknown[], options?: { readonly reason?: unknown }): Promise<void>;
    }
    interface MinimalController {
      open(): unknown;
      abort(reason?: unknown): unknown;
      client(): MinimalQueryClient;
    }
    interface BehavonQueryModule {
      createQuery(def: {
        readonly name?: string;
        fn(ctx: { readonly api: MinimalScopedApi; readonly signal: object }, ...params: readonly unknown[]): unknown;
      }): object;
      createMutation(def: {
        readonly name?: string;
        fn(variables: any, ctx: { readonly api: MinimalScopedApi; readonly signal: object }): unknown;
      }): object;
      createQueryClient(def?: { readonly name?: string }): Parameters<typeof Behavon.useResource>[0];
      useQuery(api: unknown, type: object, params: readonly unknown[]): MinimalQuerySnapshot<readonly TodoItem[]>;
      getOriginName(origin: object): string | undefined;
    }

    const bq = (await import(pathToFileURL(behavonQueryEntry).href)) as BehavonQueryModule;

    const todosState: TodoItem[] = [{ id: 1, title: "Ship MCP DevTools", done: false }];
    const todosQuery = bq.createQuery({
      name: "todosQuery",
      fn: ({ api }) => api.get<readonly TodoItem[]>("/todos"),
    });
    const toggleTodo = bq.createMutation({
      name: "toggleTodo",
      fn: (vars: { readonly id: number; readonly done: boolean }, { api }) =>
        api.patch<TodoItem>(`/todos/${vars.id}`, { done: vars.done }),
    });
    expect(bq.getOriginName(todosQuery)).toBe("todosQuery");
    expect(bq.getOriginName(toggleTodo)).toBe("toggleTodo");

    const ApiClient = bq.createQueryClient({ name: "TodoApi" });

    interface TodoPort {
      readonly view: SnapshotRootId<MinimalQuerySnapshot<readonly TodoItem[]>>;
      readonly toggle: Signal<readonly [id: number, done: boolean]>;
    }
    const todoPort = Behavon.createPort<TodoPort>({
      view: Behavon.SnapshotType(),
      toggle: Behavon.SignalType(),
    });

    const fakeInput = {
      transport: async (req: { readonly method: string; readonly url: string; readonly body?: unknown }) => {
        if (req.method === "PATCH") {
          const parsed = JSON.parse(String(req.body ?? "{}")) as { done: boolean };
          todosState[0] = { ...todosState[0]!, done: parsed.done };
          return { status: 200, headers: {}, data: todosState[0] };
        }
        return { status: 200, headers: {}, data: [...todosState] };
      },
      getToken: () => "token-1",
      setToken: () => undefined,
    };

    const TodoBoardModel: Model<typeof fakeInput, MinimalQuerySnapshot<readonly TodoItem[]>, TodoPort> = (clientInput) => {
      const [, rawCtrl] = Behavon.useResource(ApiClient, clientInput);
      const api = rawCtrl as unknown as MinimalController;
      Behavon.useEffect(() => {
        api.open();
        return () => {
          api.abort();
        };
      }, [api]);

      const todos = bq.useQuery(api, todosQuery, []);

      const saver = Behavon.useFuture(async (vars: { readonly id: number; readonly done: boolean }, { signal }) => {
        const client = api.client();
        await client.mutate(toggleTodo, vars, { signal, reason: "toggle-item" });
        const token = getCauseTokenForSignal(signal);
        await withCauseToken(token, () =>
          client.invalidate(todosQuery, [], { reason: "todo-toggled" }));
      }, { concurrency: "serial" });

      const viewId = Behavon.useExport(todoPort, "view");
      const [, publish] = Behavon.useSnapshot(viewId);
      Behavon.useEffect(() => {
        publish(todos);
      }, [publish, todos]);

      const toggle = Behavon.useCallback((id: number, done: boolean) => {
        void saver.start({ id, done }).catch(() => undefined);
      }, [saver]);
      Behavon.useSignal(todoPort, "toggle", toggle);
      Behavon.useExport(todoPort, "toggle");

      return todos;
    };

    const sessionManager = createDevToolsSessionManager();
    const endpoint = await sessionManager.startBridge({ host: "127.0.0.1", port: 0 });
    const mcpInstance = createBehavonDevToolsMcpServer({ sessionManager });

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "behavon-query-mcp-agent", version: "1.0.0" });
    await Promise.all([
      mcpInstance.mcpServer.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    const bridge = connectInspectionBridge({
      recordingMode: "on-connect",
      mcpHostUrl: endpoint.url,
      createSocket: mcpHostOnly(endpoint.url),
      sessionLabel: "behavon-query-live",
    });
    let board: ModelInstance<typeof fakeInput, MinimalQuerySnapshot<readonly TodoItem[]>, TodoPort> | undefined;

    try {
      await waitForCondition(() =>
        sessionManager.listSessions().some((s) => s.label === "behavon-query-live"),
      );

      board = Behavon.createModel(TodoBoardModel, fakeInput);
      const boardId = runtimeInspector.getModelId(board) as number;
      await waitForCondition(() => Behavon.getSnapshot(board!.view)()?.data?.[0]?.done === false);

      board.toggle(1, true);
      await waitForCondition(() => Behavon.getSnapshot(board!.view)()?.data?.[0]?.done === true);
      await flushMicrotasks();

      // 1. Query behavon-query domain events via MCP `get_timeline_events` with `source: "behavon-query"`
      const timelineRes = parseToolJson<{
        data: {
          totalMatching: number;
          events: Array<{ type: string; source: string; eventKind: string; label: string }>;
        };
      }>(
        await client.callTool({
          name: "get_timeline_events",
          arguments: { source: "behavon-query", limit: 100 },
        }),
      );
      const timeline = timelineRes.data;
      expect(timeline.totalMatching).toBeGreaterThanOrEqual(8);
      expect(timeline.events.some((e) => e.label.includes("mutate toggleTodo → ok"))).toBe(true);
      expect(timeline.events.some((e) => e.label.includes("PATCH /todos/1 → 200 (toggleTodo)"))).toBe(true);
      expect(timeline.events.some((e) => e.label.includes("invalidate todosQuery[]"))).toBe(true);
      expect(timeline.events.some((e) => e.label.includes("GET /todos → 200 (todosQuery)"))).toBe(true);

      // 2. Query evaluation reasons & trace backward from final TodoBoardModel evaluation all the way to `toggle` Signal!
      const evalsRes = parseToolJson<{
        data: {
          evaluations: Array<{ operationId: number; output: MinimalQuerySnapshot<readonly TodoItem[]> }>;
        };
      }>(
        await client.callTool({
          name: "get_evaluation_reasons",
          arguments: { modelId: boardId, limit: 50 },
        }),
      );
      const doneTrueEval = evalsRes.data.evaluations.find((ev) => ev.output?.data?.[0]?.done === true);
      expect(doneTrueEval).toBeDefined();

      const backwardDagRes = parseToolJson<{
        data: {
          nodes: Array<{ operationId: number; label: string }>;
          unobservedBoundaries: unknown[];
        };
      }>(
        await client.callTool({
          name: "trace_causality",
          arguments: { operationId: doneTrueEval!.operationId, direction: "backward" },
        }),
      );
      const backwardDag = backwardDagRes.data;
      const dagLabels = backwardDag.nodes.map((n) => n.label);
      expect(dagLabels.some((l) => l.includes(".toggle (Signal)"))).toBe(true);
      expect(dagLabels.some((l) => l.includes("invalidate todosQuery[]"))).toBe(true);
      expect(dagLabels.some((l) => l.includes("GET /todos → 200 (todosQuery)"))).toBe(true);
      expect(dagLabels.some((l) => l.includes("todosQuery[] → fulfilled [invalidate(todo-toggled)]"))).toBe(true);
      expect(backwardDag.unobservedBoundaries).toHaveLength(0);
    } finally {
      bridge.close();
      board?.dispose();
      await client.close();
      await mcpInstance.close();
    }
  });

  it("exposes inspect_object_handle as read-only, splits evaluate_object_getter as non-readonly, and preserves active session on new bridge connections", async () => {
    const sessionManager = createDevToolsSessionManager();
    const mcpInstance = createBehavonDevToolsMcpServer({ sessionManager });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "behavon-test-client", version: "0.4.0" });

    let getterCalls = 0;
    const livePayload = {
      plain: "hello",
      get computed(): string {
        getterCalls += 1;
        return `computed-${getterCalls}`;
      },
    };
    const PayloadModel: Model<undefined, typeof livePayload> = () => livePayload;
    const modelInstance = Behavon.createModel(PayloadModel, undefined);

    let bridge1: ReturnType<typeof connectInspectionBridge> | undefined;
    let bridge2: ReturnType<typeof connectInspectionBridge> | undefined;

    try {
      const endpoint = await sessionManager.startBridge({ host: "127.0.0.1", port: 0 });
      await mcpInstance.mcpServer.connect(serverTransport);
      await client.connect(clientTransport);

      // 1. Verify tool annotations and schema separation (BUG-025)
      const toolsList = await client.listTools();
      const inspectHandleTool = toolsList.tools.find((t) => t.name === "inspect_object_handle");
      const evalGetterTool = toolsList.tools.find((t) => t.name === "evaluate_object_getter");
      expect(inspectHandleTool?.annotations?.readOnlyHint).toBe(true);
      expect((inspectHandleTool?.inputSchema?.properties as Record<string, unknown>)?.evaluateGetterKey).toBeUndefined();
      expect(evalGetterTool?.annotations?.readOnlyHint).toBe(false);
      expect(evalGetterTool?.annotations?.idempotentHint).toBe(false);

      // 2. Connect first live bridge session -> becomes active
      bridge1 = connectInspectionBridge({
        mcpHostUrl: endpoint.url,
        createSocket: mcpHostOnly(endpoint.url),
        sessionLabel: "first-runtime",
      });
      await waitForCondition(() => sessionManager.listSessions().some((s) => s.label === "first-runtime"));
      const firstSessionId = sessionManager.listSessions().find((s) => s.label === "first-runtime")!.sessionId;
      const models1 = parseToolJson<{ session: { sessionId: string } }>(
        await client.callTool({ name: "list_models", arguments: {} }),
      );
      expect(models1.session.sessionId).toBe(firstSessionId);

      // 3. Connect second live bridge session -> must NOT overwrite active session (REVIEW-029)
      bridge2 = connectInspectionBridge({
        mcpHostUrl: endpoint.url,
        createSocket: mcpHostOnly(endpoint.url),
        sessionLabel: "second-runtime",
      });
      await waitForCondition(() => sessionManager.listSessions().some((s) => s.label === "second-runtime"));
      const models2 = parseToolJson<{ session: { sessionId: string } }>(
        await client.callTool({ name: "list_models", arguments: {} }),
      );
      expect(models2.session.sessionId).toBe(firstSessionId);

      // 4. Inspect model to get objectId, call inspect_object_handle (getter NOT called), then evaluate_object_getter
      const modelId = runtimeInspector.getModelId(modelInstance)!;
      const modelRes = parseToolJson<{
        data: { model: { objectIds?: Record<string, number> } };
      }>(
        await client.callTool({
          name: "inspect_model",
          arguments: { modelId },
        }),
      );
      const rootObjectId = modelRes.data.model.objectIds?.output;
      expect(rootObjectId).toBeDefined();

      const handleRes = parseToolJson<{
        data: { found: boolean; entries: Array<{ key: string; isGetter?: boolean; value?: unknown }> };
      }>(
        await client.callTool({
          name: "inspect_object_handle",
          arguments: { objectId: rootObjectId! },
        }),
      );
      expect(handleRes.data.found).toBe(true);
      expect(getterCalls).toBe(0);
      expect(handleRes.data.entries.find((e) => e.key === "computed")?.isGetter).toBe(true);

      const getterRes = parseToolJson<{
        data: { found: boolean; getterEvaluation?: { key: string; ok: boolean; value: unknown } };
      }>(
        await client.callTool({
          name: "evaluate_object_getter",
          arguments: { objectId: rootObjectId!, getterKey: "computed" },
        }),
      );
      expect(getterRes.data.found).toBe(true);
      expect(getterRes.data.getterEvaluation).toEqual({ key: "computed", ok: true, value: "computed-1" });
      expect(getterCalls).toBe(1);
    } finally {
      bridge1?.close();
      bridge2?.close();
      modelInstance.dispose();
      await client.close();
      await mcpInstance.close();
    }
  });

  it("supports FEAT-008..012 and FEAT-016: includeDiff, path lookup, diagnostics summary, inspect_machine, prompts, and embedded docs resources", async () => {
    const sessionManager = createDevToolsSessionManager();
    const mcpInstance = createBehavonDevToolsMcpServer({ sessionManager });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "feat-test-client", version: "1.0.0" });
    await Promise.all([mcpInstance.mcpServer.connect(serverTransport), client.connect(clientTransport)]);

    interface CtrlPort {
      readonly bump: Signal<readonly []>;
    }
    const ctrlPort = Behavon.createPort<CtrlPort>({ bump: Behavon.SignalType() });
    let crlCalls = 0;
    const TestMachine = Behavon.createMachine({
      initial: term("ready"),
      rules: [
        rl("start", term("ready"), term("active")),
        crl("guarded", term("ready"), term("done"), () => {
          crlCalls += 1;
          return true;
        }),
      ],
    });

    const DemoModel: Model<undefined, { readonly n: number; readonly nested: { readonly tag: string } }, CtrlPort> = () => {
      const [n, setN] = Behavon.useState(0);
      // eslint-disable-next-line behavon-hooks/canonical-api -- test inspects machine hook metadata via inspector
      Behavon.useMachine(TestMachine, undefined);
      const bump = Behavon.useCallback(() => setN((v) => v + 1), [setN]);
      Behavon.useSignal(ctrlPort, "bump", bump);
      Behavon.useExport(ctrlPort, "bump");
      return { n, nested: { tag: `t${n}` } };
    };

    const { createInspectionCollector } = await import("behavon/inspector");
    const collector = createInspectionCollector();
    const instance = Behavon.createModel(DemoModel, undefined);
    try {
      const registered = sessionManager.registerCollectorSession(collector, { label: "feat-session" });
      sessionManager.setActiveSession(registered.sessionId);
      const modelId = runtimeInspector.getModelId(instance) as number;
      instance.bump();
      await flushMicrotasks();

      // 1. FEAT-008: get_evaluation_reasons with includeDiff
      const reasons = parseToolJson<{
        data: { evaluations: Array<{ outputDiff?: { changed?: boolean; entries?: Array<{ path: string }> } }> };
      }>(
        await client.callTool({
          name: "get_evaluation_reasons",
          arguments: { modelId, includeDiff: true },
        }),
      );
      const latest = reasons.data.evaluations[reasons.data.evaluations.length - 1];
      expect(latest?.outputDiff?.changed).toBe(true);
      expect(latest?.outputDiff?.entries?.some((e) => e.path === "output.n")).toBe(true);

      // 2. FEAT-009: inspect_model with path
      const pathRes = parseToolJson<{ uiPath: string; data: { pathFound: boolean; value: unknown } }>(
        await client.callTool({
          name: "inspect_model",
          arguments: { modelId, path: 'output["nested"].tag' },
        }),
      );
      expect(new URLSearchParams(pathRes.uiPath.slice(1)).get("field")).toBe("output.nested.tag");
      expect(pathRes.uiPath).not.toContain("t1");
      expect(pathRes.data.pathFound).toBe(true);
      expect(pathRes.data.value).toBe("t1");
      for (const [expected, outcome] of [["t1", "passed"], ["t2", "failed"], [null, "failed"]] as const) {
        const checked = parseToolJson(await client.callTool({
          name: "inspect_model", arguments: { sessionId: registered.sessionId, modelId, path: "output.nested.tag", expected },
        }));
        expect(checked).toMatchObject({ assertion: { expected, outcome, observedAt: expect.any(Number) } });
      }
      const missing = parseToolJson(await client.callTool({
        name: "inspect_model", arguments: { sessionId: registered.sessionId, modelId, path: "output.none", expected: null },
      }));
      expect(missing).toMatchObject({ assertion: { outcome: "unavailable" } });

      // 3. FEAT-010: get_diagnostics_summary
      const diag = parseToolJson<{ data: { windowed: boolean; totalEvaluations: number; slowModels: unknown[] } }>(
        await client.callTool({
          name: "get_diagnostics_summary",
          arguments: { limit: 10 },
        }),
      );
      expect(diag.data.windowed).toBe(true);
      expect(diag.data.totalEvaluations).toBeGreaterThanOrEqual(2);
      expect(diag.data.slowModels.length).toBeGreaterThan(0);

      // 4. FEAT-012: inspect_machine (without calling crl condition)
      const machineRes = parseToolJson<{
        data?: never;
        found: boolean;
        machines: Array<{ rules: Array<{ label: string }>; candidates: Array<{ ruleLabel: string; conditionEvaluated: boolean }> }>;
      }>(
        await client.callTool({
          name: "inspect_machine",
          arguments: { modelId },
        }),
      );
      expect(machineRes.found).toBe(true);
      expect(machineRes.machines).toHaveLength(1);
      expect(machineRes.machines[0]?.rules.map((r) => r.label)).toEqual(["start", "guarded"]);
      expect(machineRes.machines[0]?.candidates.every((c) => c.conditionEvaluated === false)).toBe(true);
      expect(crlCalls).toBe(0);

      // 5. FEAT-016: control_recording configure
      const cfg = parseToolJson<{ data: { maxEvents: number; maxDepth: number } }>(
        await client.callTool({
          name: "control_recording",
          arguments: { action: "configure", maxEvents: 100, maxDepth: 4 },
        }),
      );
      expect(cfg.data.maxEvents).toBe(100);
      expect(cfg.data.maxDepth).toBe(4);

      // 6. FEAT-011: Prompts, embedded Resources, and API/tool drift prevention
      const promptsList = await client.listPrompts();
      expect(promptsList.prompts.map((p) => p.name)).toEqual(
        expect.arrayContaining(["diagnose-error", "trace-unexpected-update", "audit-performance"]),
      );
      const promptRes = await client.getPrompt({ name: "diagnose-error", arguments: { modelId: String(modelId) } });
      expect(promptRes.messages[0]?.content.type).toBe("text");

      const tracePromptByOp = await client.getPrompt({
        name: "trace-unexpected-update",
        arguments: { sessionId: registered.sessionId, operationId: "42" },
      });
      expect(tracePromptByOp.messages[0]?.content.type).toBe("text");
      expect((tracePromptByOp.messages[0]?.content as { text: string }).text).toContain("operationId=42");
      expect((tracePromptByOp.messages[0]?.content as { text: string }).text).toContain(registered.sessionId);

      const tracePromptByModel = await client.getPrompt({
        name: "trace-unexpected-update",
        arguments: { modelId: String(modelId) },
      });
      expect(tracePromptByModel.messages[0]?.content.type).toBe("text");
      expect((tracePromptByModel.messages[0]?.content as { text: string }).text).toContain(`modelId=${modelId}`);

      const tracePromptDefault = await client.getPrompt({
        name: "trace-unexpected-update",
        arguments: {},
      });
      expect(tracePromptDefault.messages[0]?.content.type).toBe("text");
      expect((tracePromptDefault.messages[0]?.content as { text: string }).text).toContain("list_models");

      const auditPromptRes = await client.getPrompt({
        name: "audit-performance",
        arguments: { sessionId: registered.sessionId },
      });
      expect(auditPromptRes.messages[0]?.content.type).toBe("text");
      expect((auditPromptRes.messages[0]?.content as { text: string }).text).toContain("get_diagnostics_summary");
      expect((auditPromptRes.messages[0]?.content as { text: string }).text).toContain(registered.sessionId);

      const auditPromptDefault = await client.getPrompt({
        name: "audit-performance",
        arguments: {},
      });
      expect(auditPromptDefault.messages[0]?.content.type).toBe("text");
      expect((auditPromptDefault.messages[0]?.content as { text: string }).text).toContain("list_sessions");

      const resourcesList = await client.listResources();
      const uris = resourcesList.resources.map((r) => r.uri);
      expect(uris).toEqual(expect.arrayContaining(["behavon://docs/overview", "behavon://docs/hooks"]));

      const overviewRes = await client.readResource({ uri: "behavon://docs/overview" });
      const hooksRes = await client.readResource({ uri: "behavon://docs/hooks" });
      const overviewText = "text" in (overviewRes.contents[0] ?? {}) ? (overviewRes.contents[0] as { text: string }).text : "";
      const hooksText = "text" in (hooksRes.contents[0] ?? {}) ? (hooksRes.contents[0] as { text: string }).text : "";

      // Drift check: all Behavon hooks referenced in docs/hooks exist on Behavon
      const hookRefs = [...hooksText.matchAll(/`(use[A-Z][A-Za-z]+)`/g)].map((m) => m[1] as string);
      expect(hookRefs.length).toBeGreaterThan(10);
      for (const hookName of hookRefs) {
        // eslint-disable-next-line behavon-hooks/canonical-api -- drift check inspects Behavon facade keys
        expect(Object.prototype.hasOwnProperty.call(Behavon, hookName)).toBe(true);
      }

      // Drift check: all MCP tool names referenced in docs/overview exist in listTools()
      const listedTools = new Set((await client.listTools()).tools.map((t) => t.name));
      const toolRefs = [...overviewText.matchAll(/`([a-z]+_[a-z_]+)`/g)].map((m) => m[1] as string);
      expect(toolRefs.length).toBeGreaterThan(5);
      for (const toolName of toolRefs) {
        expect(listedTools.has(toolName)).toBe(true);
      }

      // 7. FEAT-013 & FEAT-019: dispatch_signal annotations, opt-out rejection, opt-in success, and uiPath deep links
      const dispatchToolMeta = (await client.listTools()).tools.find((t) => t.name === "dispatch_signal");
      expect(dispatchToolMeta?.annotations?.readOnlyHint).toBe(false);

      // Rejected when allowDispatch was not opted in
      const rejectedDispatch = await client.callTool({
        name: "dispatch_signal",
        arguments: { modelId, signal: "bump", args: [] },
      });
      expect(rejectedDispatch.isError).toBe(true);

      // Opt-in session with allowDispatch: true exposes capabilities and dispatches successfully
      const dispatchSession = sessionManager.registerCollectorSession(collector, {
        label: "dispatch-enabled",
        allowDispatch: true,
      });
      expect(dispatchSession.capabilities).toContain("dispatch-signal");

      const okDispatch = parseToolJson<{
        data: { ok: boolean; operationId?: number };
        uiPath?: string;
      }>(
        await client.callTool({
          name: "dispatch_signal",
          arguments: { sessionId: dispatchSession.sessionId, modelId, signal: "bump", args: [] },
        }),
      );
      expect(okDispatch.data.ok).toBe(true);
      expect(okDispatch.data.operationId).toBeTypeOf("number");
      expect(okDispatch.uiPath).toContain("tab=causality");
      expect(okDispatch.uiPath).toContain(`model=${modelId}`);
      expect(okDispatch.uiPath).toContain(`op=${okDispatch.data.operationId}`);

      await flushMicrotasks();

      // Verify uiPath on inspect_model (found & not found), get_evaluation_reasons, trace_causality, get_diagnostics_summary
      const inspectWithLink = parseToolJson<{ uiPath?: string }>(
        await client.callTool({ name: "inspect_model", arguments: { modelId } }),
      );
      expect(inspectWithLink.uiPath).toBe(`?tab=inspector&model=${modelId}`);

      const missingModel = parseToolJson<{ data: { found: boolean }; uiPath?: string }>(
        await client.callTool({ name: "inspect_model", arguments: { modelId: 999_999 } }),
      );
      expect(missingModel.data.found).toBe(false);
      expect(missingModel.uiPath).toBeUndefined();

      const traceWithLink = parseToolJson<{ uiPath?: string }>(
        await client.callTool({
          name: "trace_causality",
          arguments: { operationId: okDispatch.data.operationId!, direction: "forward" },
        }),
      );
      expect(traceWithLink.uiPath).toBe(
        `?tab=causality&model=${modelId}&op=${okDispatch.data.operationId}&dir=forward`,
      );

      const diagWithLink = parseToolJson<{ uiPath?: string }>(
        await client.callTool({ name: "get_diagnostics_summary", arguments: { limit: 5 } }),
      );
      expect(diagWithLink.uiPath).toBe("?tab=diagnostics");
    } finally {
      collector.disconnect();
      instance.dispose();
      await client.close();
      await mcpInstance.close();
    }
  });
});
