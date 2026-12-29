// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { EvaluationRecord, PerformanceProfile } from "behavon/inspector";
import { createDevToolsClientAdapter } from "../src/client/api/devtools-client.js";
import { DiagnosticsPanel } from "../src/client/components/DiagnosticsPanel.js";
import { ModelInspectorPanel } from "../src/client/components/ModelInspectorPanel.js";
import { CausalityGraphPanel } from "../src/client/components/CausalityGraphPanel.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function render(element: React.ReactElement): string {
  const container = document.createElement("div");
  const root = createRoot(container);
  act(() => root.render(element));
  const text = container.textContent ?? "";
  act(() => root.unmount());
  return text;
}

function freshClient(active = false) {
  const queries: string[] = [];
  const profile = {
    flush: { flushMs: {}, scheduleLatencyMs: {}, averageScheduledModels: 0 },
    transactions: { lockMs: {}, committed: 0, rolledBack: 0 },
    signals: [], effects: [], async: [],
    memo: [{ modelId: 7, modelName: "Counter", hookIndex: 1, recomputeCount: 1, commitCount: 2, hitRate: 0.5 }],
  } as unknown as PerformanceProfile;
  const recorded = { id: 8, name: "Counter", status: "disposed", createdAt: 1, evaluationCount: 2, commitCount: 2, scheduled: false, evaluating: false, hasTerminalError: false, discoveredBeforeAttach: false };
  const model = { ...recorded, status: "active", id: 8, input: undefined, output: 1, queuedInputCount: 0, hooks: [{ index: 0, kind: "state", value: 1, queuedCount: 0, locked: false }], ports: { endpoints: [], snapshots: [] }, observerModelIds: [] };
  const evaluation: EvaluationRecord = {
    operationId: 10, modelId: 8, modelName: "Counter", attempt: 1, timestamp: 1,
    causes: [{ kind: "state-update", operationId: 9, modelId: 8, hookIndex: 0, hookKind: "state" }],
    outcome: "commit", input: undefined,
  };
  const fetchImpl: typeof fetch = async (_url, init) => {
    if (init?.method === "GET") return Response.json({ ok: true, activeSessionId: "s1", sessions: [{ sessionId: "s1", runtimeId: "rt", kind: "live", connected: true, capabilities: ["hook-sites-v1", "perf-profile-v1"] }] });
    const { method, params } = JSON.parse(String(init?.body)) as { method: string; params: { modelId?: number } };
    queries.push(`${method}:${params.modelId ?? ""}`);
    const data: unknown = method === "listModels" ? { models: [], totalCount: 0 }
      : method === "getEvents" ? { events: [], drops: [] }
      : method === "getEvaluationHistory" ? { evaluations: [evaluation] }
      : method === "getPerformanceProfile" ? profile
      : method === "getDiagnosticsSummary" ? { generatedAt: 1, windowed: true, truncated: false, droppedEventCount: 0, totalEvaluations: 0, totalWastedCommits: 0, totalRetries: 0, totalErrors: 0, totalSignalInvocations: 0, slowModels: [], wastedModels: [], errorModels: [], retryModels: [], duplicateConnections: [], topSignals: [] }
      : method === "inspectModel" ? active ? { found: true, live: true, model } : { found: true, live: false, recorded }
      : method === "getHookSites" ? { found: true, modelId: params.modelId, names: params.modelId === 7 ? [null, "doubledMemo"] : ["myCount"] }
      : { models: [], relations: [] };
    return Response.json({ ok: true, result: { data } });
  };
  return { adapter: createDevToolsClientAdapter({ fetchImpl }), queries, profile, evaluation };
}

describe("BUG-229 retained Hook names", () => {
  it.each(["live", "offline"] as const)("BUG-243: %s traces prioritize graph Hook names outside the event tail", async (kind) => {
    for (const direction of ["backward", "forward"] as const) {
      const fetched: number[] = [];
      const graph = {
        rootOperationId: 1, direction, edges: [], unobservedBoundaries: [],
        nodes: [{ operationId: 1, primaryType: "model-evaluated", modelId: 70, label: "old operation", timestamp: 1,
          events: [{ type: "state-updated", modelId: 72, hookIndex: 0, operationId: 1, timestamp: 1 }],
          causes: [{ kind: "state-update", operationId: 1, modelId: 71, hookIndex: 0, hookKind: "state" }],
          directCauseOperationIds: [], directEffectOperationIds: [] }],
      };
      const fetchImpl: typeof fetch = async (_url, init) => {
        if (init?.method === "GET") return Response.json({ ok: true, activeSessionId: "s", sessions: [{ sessionId: "s", runtimeId: "rt", kind, connected: true, capabilities: ["hook-sites-v1"] }] });
        const { method, params } = JSON.parse(String(init?.body));
        let data: unknown = { models: [], relations: [] };
        if (method === "listModels") data = { models: [], totalCount: 0 };
        if (method === "getEvents") data = { events: Array.from({ length: 400 }, (_, i) => ({ type: "state-updated", modelId: 100 + i, operationId: 100 + i, timestamp: 100 + i })), drops: [] };
        if (method === "traceBackward" || method === "traceForward") data = graph;
        if (method === "getHookSites") {
          fetched.push(params.modelId);
          data = { found: true, modelId: params.modelId, names: params.modelId === 71 ? ["originCounter"] : [] };
        }
        return Response.json({ ok: true, result: { data } });
      };
      const adapter = createDevToolsClientAdapter({ fetchImpl });
      const snapshot = await adapter.fetchWorkspaceSnapshot({ tab: "causality", includeDisposed: true, causalityTarget: { operationId: 1, direction } });
      expect(fetched.slice(0, 3)).toEqual([70, 72, 71]);
      expect(fetched).toHaveLength(32);
      expect(new Set(fetched).size).toBe(32);
      const text = render(<CausalityGraphPanel graph={snapshot.causalityGraph} hookNamesByModel={snapshot.hookNamesByModel} rootOperationId={1} direction={direction} viewMode="dag" timingCompressGaps={false} selectedOperationId={1} models={[]} evaluations={[]} signals={[]} events={[]} onTraceOperation={vi.fn()} onSelectNode={vi.fn()} onViewModeChange={vi.fn()} onTimingCompressGapsChange={vi.fn()} onSelectModel={vi.fn()} />);
      expect(text).toContain("state[0] (originCounter)");
      const unnamed = render(<CausalityGraphPanel graph={snapshot.causalityGraph} rootOperationId={1} direction={direction} viewMode="dag" timingCompressGaps={false} selectedOperationId={1} models={[]} evaluations={[]} signals={[]} events={[]} onTraceOperation={vi.fn()} onSelectNode={vi.fn()} onViewModeChange={vi.fn()} onTimingCompressGapsChange={vi.fn()} onSelectModel={vi.fn()} />);
      expect(unnamed).toContain("state[0]");
      expect(unnamed).not.toContain("originCounter");
      await adapter.fetchWorkspaceSnapshot({ tab: "causality", includeDisposed: true, causalityTarget: { operationId: 1, direction } });
      expect(fetched.filter((id) => id === 71)).toEqual([71]);
    }
  });
  it("shows a profile memo Hook name on direct Diagnostics entry with a fresh client", async () => {
    const { adapter, queries } = freshClient();
    const snapshot = await adapter.fetchWorkspaceSnapshot({ includeDisposed: true, tab: "diagnostics", diagnosticsDetail: true });
    const text = render(<DiagnosticsPanel summary={snapshot.diagnosticsSummary} performanceProfile={snapshot.performanceProfile} hookNamesByModel={snapshot.hookNamesByModel} onSelectModel={vi.fn()} onTraceOperation={vi.fn()} />);
    expect(text).toContain("doubledMemo");
    expect(queries).toContain("getHookSites:7");
  });

  it("shows a disposed Model's historical state Hook name with a fresh client", async () => {
    const { adapter, queries } = freshClient();
    const snapshot = await adapter.fetchWorkspaceSnapshot({ includeDisposed: true, tab: "inspector", selectedModelId: 8, evaluationHistory: true });
    const text = render(<ModelInspectorPanel detail={snapshot.modelDetail} evaluations={snapshot.evaluations} hookNamesByModel={snapshot.hookNamesByModel} onSelectModel={vi.fn()} onTraceOperation={vi.fn()} showHistory />);
    expect(text).toContain("state[0] (myCount)");
    expect(queries).toContain("getHookSites:8");
  });

  it("keeps the active Model Hook name visible as a control", async () => {
    const { adapter } = freshClient(true);
    const snapshot = await adapter.fetchWorkspaceSnapshot({ includeDisposed: true, tab: "inspector", selectedModelId: 8 });
    const text = render(<ModelInspectorPanel detail={snapshot.modelDetail} evaluations={[]} hookNamesByModel={snapshot.hookNamesByModel} onSelectModel={vi.fn()} onTraceOperation={vi.fn()} />);
    expect(text).toContain("myCount");
  });
});
