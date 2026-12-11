import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import Behavon from "behavon";
import type {
  CausalityGraph,
  InspectionEvent,
  ModelInspection,
  RecordedModelSummary,
  RelationshipGraph,
  SignalInvocationRecord,
  TransactionRecord,
} from "behavon/inspector";
import { CausalityGraphPanel } from "../src/client/components/CausalityGraphPanel.js";
import { RelationshipGraphPanel } from "../src/client/components/RelationshipGraphPanel.js";
import { SignalsTransactionsPanel } from "../src/client/components/SignalsTransactionsPanel.js";
import { InspectorApp } from "../src/client/App.js";
import { EditorButton, EditorContext } from "../src/client/components/EditorButton.js";
import type { DevToolsClientAdapter } from "../src/client/api/devtools-client.js";
import { classifyEventCategory, InspectorAppModel, summarizeEventLine } from "../src/client/models/inspector-model.js";
import type { RecentActivityOverlay } from "../src/client/models/recent-activity.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function renderIntoContainer(element: React.ReactElement): {
  container: HTMLDivElement;
  rerender: (next: React.ReactElement) => Promise<void>;
  unmount: () => Promise<void>;
} {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(element);
  });
  return {
    container,
    rerender: async (next) => {
      await act(async () => {
        root.render(next);
      });
    },
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

const RT = "rt-test";

describe("App editor navigation", () => {
  it("queries only clicked Models, preserves Hook slots and ignores stale responses", async () => {
    const location = { file: "src/model.ts", line: 12, column: 4 };
    const result = { found: true, modelId: 7, locations: [null, location] };
    const query = vi.fn().mockResolvedValue(result);
    const onOpenInEditor = vi.fn().mockResolvedValue(undefined);
    const editor = {
      adapter: { query } as unknown as DevToolsClientAdapter,
      sessionId: "s1", runtimeId: RT, onOpenInEditor,
    };
    const buttons = (sessionId: string) => (
      <EditorContext.Provider value={{ ...editor, sessionId }}>
        <EditorButton modelId={7} />
        <EditorButton modelId={7} hookIndex={0} />
        <EditorButton modelId={7} hookIndex={1} />
      </EditorContext.Provider>
    );
    const view = renderIntoContainer(<EditorButton modelId={7} />);
    try {
      expect(view.container.querySelector("button")).toBeNull();
      await view.rerender(buttons("s1"));
      expect(query).not.toHaveBeenCalled();
      const click = (index: number) => act(async () => {
        view.container.querySelectorAll("button")[index]!.click();
      });
      await click(0);
      expect(query).toHaveBeenCalledWith("s1", "getHookSites", { modelId: 7 });
      expect(onOpenInEditor).toHaveBeenCalledWith(location);
      await click(1);
      expect(view.container.querySelector('[role="alert"]')?.textContent).toContain("unavailable");
      await click(2);
      expect(onOpenInEditor).toHaveBeenCalledTimes(2);
      query.mockResolvedValueOnce({ found: true, modelId: 7, names: ["items"] });
      await click(0);
      const pending = Promise.withResolvers<typeof result>();
      query.mockReturnValueOnce(pending.promise);
      await click(2);
      await view.rerender(buttons("s2"));
      await act(async () => { pending.resolve(result); });
      expect(onOpenInEditor).toHaveBeenCalledTimes(2);
    } finally {
      await view.unmount();
    }
  });
});

const SAMPLE_MODELS: readonly RecordedModelSummary[] = [
  {
    id: 1,
    name: "OrderModel",
    status: "active",
    createdAt: 100,
    evaluationCount: 2,
    commitCount: 2,
    scheduled: false,
    evaluating: false,
    hasTerminalError: false,
    discoveredBeforeAttach: false,
  },
  {
    id: 2,
    name: "InventoryModel",
    status: "active",
    createdAt: 101,
    evaluationCount: 2,
    commitCount: 2,
    scheduled: false,
    evaluating: false,
    hasTerminalError: false,
    discoveredBeforeAttach: false,
  },
];

const EMPTY_ACTIVITY: RecentActivityOverlay = {
  hasPostMountActivity: false,
  waveOperationId: null,
  waveTriggerLabel: null,
  waveTimestamp: null,
  entryModelId: null,
  byModelId: {},
  lastKnownByModelId: {},
  activeConnectionIds: [],
  activeRuleInputKeys: [],
  activePortPairs: [],
  activeObservationPairs: [],
  activeSnapshotOwnerIds: [],
};

// A newer Behavon can send a type and an operation label this build does not know.
const unknownEvent = {
  runtimeId: RT, sequence: 5, timestamp: 1005, operationId: 12, type: "future-kind", modelId: 1, causes: [],
} as unknown as InspectionEvent;
const eventBase = { runtimeId: RT, timestamp: 1000, operationId: 20, modelId: 1, causes: [] } as const;

describe("event types added by rules and Listeners", () => {
  it.each(["offline", "live"] as const)("Timeline search and editor availability in a %s session", async (kind) => {
    const adapter: DevToolsClientAdapter = {
      importBrowserOfflineSession: () => { throw new Error("unused"); },
      closeSession: async () => {},
      query: (async () => ({})) as DevToolsClientAdapter["query"],
      fetchWorkspaceSnapshot: async () => ({
        sessions: [{ sessionId: "s1", kind, runtimeId: RT, connected: true, createdAt: 1, capabilities: ["hook-sites-v1"] }],
        activeSessionId: "s1",
        bridgeUrls: [],
        serverReachable: true,
        models: [],
        modelTotalCount: 0, modelStatusCounts: { active: 0, disposed: 0 },
        relationshipGraph: { models: [], relations: [] },
        events: [unknownEvent],
        drops: [],
        evaluations: [],
        signals: [],
        transactions: [],
      }),
      exportCurrentSession: async () => { throw new Error("unused"); },
    };
    const appModel = Behavon.createModel(InspectorAppModel, { adapter });
    const view = renderIntoContainer(<InspectorApp appModel={appModel} adapter={adapter} />);
    const settle = () => act(async () => { for (let i = 0; i < 4; i += 1) await Promise.resolve(); });
    try {
      await settle();
      appModel.setActiveTab("timeline");
      appModel.setTimelineSearch("kind");
      await settle();
      expect(view.container.querySelector('[data-testid="timeline-event-5"] .tl-summary')?.textContent).toBe("future-kind");
      await act(async () => {
        view.container.querySelector<HTMLElement>('[data-testid="timeline-event-5"]')!.click();
      });
      const editorButton = 'button[aria-label="Open Model #1 first available Hook in editor"]';
      expect(view.container.querySelector(editorButton)).toBeNull();
      await view.rerender(<InspectorApp appModel={appModel} adapter={adapter} onOpenInEditor={vi.fn()} />);
      expect(view.container.querySelector(editorButton) !== null).toBe(kind === "live");
      appModel.setTimelineSearch("absent");
      await settle();
      expect(view.container.querySelector('[data-testid="timeline-event-5"]')).toBeNull();
    } finally {
      await view.unmount();
      appModel.dispose();
    }
  });

  it("gives every rule and Listener event a category and a summary line", () => {
    const events: readonly InspectionEvent[] = [
      { ...eventBase, sequence: 1, type: "rule-facts-loaded", sourceModelId: 2, signal: "hit", inputs: ["failure"], facts: [
        { hookIndex: 1, rule: "recent", fact: "items", kind: "take", itemCount: 2, evictedCount: 1 },
      ] },
      { ...eventBase, sequence: 2, type: "rule-asked", hookIndex: 1, rule: "recent", arg: 1, matched: false, reason: "when-false" },
      { ...eventBase, sequence: 3, type: "rule-decided", hookIndex: 1, decision: "act", arg: 1, result: 2, evaluated: [
        { rule: "recent", matched: true },
      ], consumed: [{ rule: "recent", itemCount: 2 }] },
      { ...eventBase, sequence: 4, type: "rule-bindings-changed", hookIndex: 1, bindings: {}, clockChanged: true, resetFacts: [] },
      { ...eventBase, sequence: 5, type: "listener-delivered", callbackName: "onHit", connectionId: 3, sourceModelId: 2, signal: "hit", args: [] },
      { ...eventBase, sequence: 6, type: "listener-returned", callbackName: "onHit", connectionId: 3, durationMs: 1 },
      { ...eventBase, sequence: 7, type: "listener-thrown", callbackName: "onHit", connectionId: 3, durationMs: 1, error: "e" },
    ];
    expect(events.map((event) => classifyEventCategory(event))).toEqual([
      "rules", "rules", "rules", "rules", "signal-slot", "signal-slot", "signal-slot",
    ]);
    expect(events.map((event) => summarizeEventLine(event))).toEqual([
      "Model#1 rule Facts loaded from #2.hit: recent.items",
      "Model#1 useRules[1] ask recent → no match (when-false)",
      "Model#1 useRules[1] decide act → 1/1 matched, 2 consumed",
      "Model#1 useRules[1] bindings changed (0 Facts reset)",
      "Listener Model#1 onHit ← #2.hit",
      "Listener Model#1 onHit completed (1.00ms)",
      "Listener Model#1 onHit threw",
    ]);
    expect(classifyEventCategory(unknownEvent)).toBe("external");
  });
});

describe("Signal structure tab", () => {
  const detail = (id: number): ModelInspection => ({
    id, name: id === 1 ? "OrderModel" : "InventoryModel", status: "active", createdAt: 0, evaluationCount: 1, commitCount: 1,
    scheduled: false, evaluating: false, hasTerminalError: false, input: undefined, queuedInputCount: 0, output: undefined,
    hooks: id === 1
      ? [
          { index: 0, kind: "signal", name: "submit", callbackName: "submit", invocationCount: 0 },
          {
            index: 1, kind: "rules",
            signals: { failure: { sourceModelId: 1, signal: "submit" }, lock: null },
            rules: { recent: { facts: { hits: {
              kind: "take", input: "failure", count: 2, max: 5, within: null, itemCount: 3, items: [{ at: 12, value: "x" }],
            } } } },
            decisions: { act: ["recent"] },
            clock: { custom: false, last: 99 },
          },
        ]
      : [],
    ports: { endpoints: [], snapshots: [] }, observerModelIds: [],
  });
  const relations: RelationshipGraph["relations"] = [
    { kind: "connection", connectionId: 1, order: 1, ownerModelId: 1, sourceModelId: 1, signal: "submit", destinationModelId: 2, slot: "reserve", status: "active" },
    { kind: "listener", connectionId: 2, sourceModelId: 1, signal: "submit", listenerModelId: 2, hookIndex: 0, callbackName: "onSubmit", status: "active" },
    { kind: "rule-input", sourceModelId: 1, signal: "submit", ownerModelId: 1, hookIndex: 1, input: "failure" },
  ];
  const open = async (capabilities: readonly string[]) => {
    const requests: { readonly tab?: string; readonly selectedModelId?: number | null }[] = [];
    const adapter: DevToolsClientAdapter = {
      importBrowserOfflineSession: () => { throw new Error("unused"); },
      closeSession: async () => {},
      query: (async () => ({})) as DevToolsClientAdapter["query"],
      fetchWorkspaceSnapshot: async (req) => {
        requests.push(req);
        return {
          sessions: [{ sessionId: "s1", kind: "live", runtimeId: RT, connected: true, createdAt: 1, capabilities }],
          activeSessionId: "s1", bridgeUrls: [], serverReachable: true,
          models: SAMPLE_MODELS, modelTotalCount: 2, modelStatusCounts: { active: 2, disposed: 0 },
          relationshipGraph: { models: SAMPLE_MODELS, relations },
          events: [], drops: [], evaluations: [], signals: [], transactions: [],
          modelDetail: { found: true, live: true, model: detail(req.selectedModelId ?? 1) },
        };
      },
      exportCurrentSession: async () => { throw new Error("unused"); },
    };
    const appModel = Behavon.createModel(InspectorAppModel, { adapter });
    const view = renderIntoContainer(<InspectorApp appModel={appModel} adapter={adapter} />);
    const settle = () => act(async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve(); });
    await settle();
    return { view, appModel, requests, settle, close: async () => { await view.unmount(); appModel.dispose(); } };
  };
  const click = (element: Element | null) => act(async () => {
    element!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });

  it("shows slots, listeners and rule inputs of the selected Model, and a name tag selects its Model", async () => {
    const { view, appModel, requests, settle, close } = await open(["rules-v1"]);
    try {
      await click(view.container.querySelector('[data-testid="tab-signal-structure"]'));
      await settle();
      const svg = view.container.querySelector('[data-testid="signal-structure-svg"]')!;
      const text = svg.textContent ?? "";
      for (const part of ["submit", "0 calls", "Slot reserve", "Listener onSubmit", "failure", "off", "3 / 5", "act"]) {
        expect(text).toContain(part);
      }
      expect(view.container.querySelector('[data-testid="signal-structure-no-rules"]')).toBeNull();
      expect(view.container.querySelector('[data-testid="signal-structure-panel"]')?.textContent).toContain("last read: 99");

      await click(svg.querySelector('[data-model-tag="2"]'));
      await settle();
      const state = Behavon.getSnapshot(appModel.view)()!;
      expect(state.selectedModelId).toBe(2);
      expect(state.activeTab).toBe("signal-structure");
      expect(requests.at(-1)).toMatchObject({ tab: "signal-structure", selectedModelId: 2 });
    } finally {
      await close();
    }
  });

  it("says so when the session lacks rules-v1", async () => {
    const { view, appModel, settle, close } = await open([]);
    try {
      appModel.openSignalStructure(1);
      await settle();
      expect(view.container.querySelector('[data-testid="signal-structure-no-rules"]')?.textContent).toContain("does not export rule records");
    } finally {
      await close();
    }
  });

  it("opens from the selected Model in the relationship graph", async () => {
    const { view, appModel, settle, close } = await open(["rules-v1"]);
    try {
      appModel.setActiveTab("relationships");
      await settle();
      await click(view.container.querySelector('[data-testid="rel-open-signal-structure"]'));
      await settle();
      expect(Behavon.getSnapshot(appModel.view)()?.activeTab).toBe("signal-structure");
      expect(view.container.querySelector('[data-testid="signal-structure-svg"]')).not.toBeNull();
    } finally {
      await close();
    }
  });
});

describe("CausalityGraphPanel", () => {
  const sigEvent: InspectionEvent = {
    runtimeId: RT,
    sequence: 1,
    timestamp: 1000,
    operationId: 10,
    type: "signal-invoked",
    modelId: 1,
    signal: "submit",
    args: [],
    causes: [],
  };
  const evalEvent: InspectionEvent = {
    runtimeId: RT,
    sequence: 2,
    timestamp: 1002,
    operationId: 11,
    parentOperationId: 10,
    type: "evaluation-started",
    modelId: 2,
    modelName: "InventoryModel",
    attempt: 1,
    input: 5,
    causes: [{ kind: "state-update", operationId: 10, modelId: 2, hookIndex: 0, hookKind: "state" }],
  };
  const sampleGraph: CausalityGraph = {
    rootOperationId: 11,
    direction: "backward",
    nodes: [
      {
        operationId: 10,
        primaryType: "signal-invoked",
        label: "OrderModel#1.submit",
        modelId: 1,
        timestamp: 1000,
        causes: [],
        events: [sigEvent],
        directCauseOperationIds: [],
        directEffectOperationIds: [11],
      },
      {
        operationId: 11,
        primaryType: "evaluation-started",
        label: "InventoryModel#2 eval",
        modelId: 2,
        timestamp: 1002,
        causes: evalEvent.causes,
        events: [evalEvent],
        directCauseOperationIds: [10],
        directEffectOperationIds: [],
      },
    ],
    edges: [{ fromOperationId: 10, toOperationId: 11, relation: "cause", causeKind: "state-update" }],
    unobservedBoundaries: [],
  };

  it("renders empty state when no graph is selected", async () => {
    const view = renderIntoContainer(
      <CausalityGraphPanel
        graph={undefined}
        rootOperationId={null}
        direction="backward"
        viewMode="dag"
        timingCompressGaps
        selectedOperationId={null}
        models={[]}
        evaluations={[]}
        signals={[]}
        events={[]}
        onTraceOperation={vi.fn()}
        onSelectNode={vi.fn()}
        onViewModeChange={vi.fn()}
        onTimingCompressGapsChange={vi.fn()}
        onSelectModel={vi.fn()}
      />,
    );
    try {
      expect(view.container.querySelector(".empty-panel")?.textContent).toContain("Causality DAG");
      expect(view.container.querySelector('[data-testid="causality-dag-svg"]')).toBeNull();
    } finally {
      await view.unmount();
    }
  });

  it("causality graph renders a node without a label", async () => {
    const external = {
      ...unknownEvent, operationId: 13, modelId: undefined,
      type: "external-operation", source: "db", externalId: "q", eventKind: "query", label: "select",
    } as unknown as InspectionEvent;
    const listener: InspectionEvent = {
      ...eventBase, sequence: 6, operationId: 14, parentOperationId: 12, type: "listener-delivered",
      modelId: 2, callbackName: "onHit", connectionId: 3, sourceModelId: 1, signal: "hit", args: [],
    };
    const nodes = [unknownEvent, external, listener].map((event) => ({
      operationId: event.operationId, primaryType: event.type, timestamp: event.timestamp, causes: [], events: [event],
      ...(event.modelId !== undefined ? { modelId: event.modelId } : {}),
      directCauseOperationIds: [], directEffectOperationIds: [],
    }));
    const graph = {
      rootOperationId: 12, direction: "forward", nodes, edges: [], unobservedBoundaries: [],
    } as unknown as CausalityGraph;
    for (const viewMode of ["dag", "sequence", "timing"] as const) {
      const view = renderIntoContainer(
        <CausalityGraphPanel
          graph={graph}
          rootOperationId={12}
          direction="forward"
          viewMode={viewMode}
          timingCompressGaps
          selectedOperationId={12}
          models={SAMPLE_MODELS}
          evaluations={[]}
          signals={[]}
          events={[unknownEvent, external, listener]}
          onTraceOperation={vi.fn()}
          onSelectNode={vi.fn()}
          onViewModeChange={vi.fn()}
          onTimingCompressGapsChange={vi.fn()}
          onSelectModel={vi.fn()}
        />,
      );
      try {
        expect(view.container.querySelector(".detail-headline")?.textContent).toBe("future-kind");
        if (viewMode !== "dag") expect(view.container.textContent).toContain("Listener onHit");
      } finally {
        await view.unmount();
      }
    }
  });

  it("renders DAG, Sequence, and Timing views and handles mode/node/direction interactions", async () => {
    const onTraceOperation = vi.fn();
    const onSelectNode = vi.fn();
    const onViewModeChange = vi.fn();
    const onTimingCompressGapsChange = vi.fn();
    const onSelectModel = vi.fn();

    const makeProps = (viewMode: "dag" | "sequence" | "timing") => ({
      graph: sampleGraph,
      rootOperationId: 11,
      direction: "backward" as const,
      viewMode,
      timingCompressGaps: true,
      selectedOperationId: 11,
      models: SAMPLE_MODELS,
      evaluations: [],
      signals: [],
      events: [sigEvent, evalEvent],
      onTraceOperation,
      onSelectNode,
      onViewModeChange,
      onTimingCompressGapsChange,
      onSelectModel,
    });

    const view = renderIntoContainer(<CausalityGraphPanel {...makeProps("dag")} />);
    try {
      expect(view.container.querySelector('[data-testid="causality-dag-svg"]')).not.toBeNull();
      const dagNode = view.container.querySelector('[data-testid="dag-node-10"]') as SVGGElement;
      expect(dagNode).not.toBeNull();
      act(() => {
        dagNode.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
      expect(onSelectNode).toHaveBeenCalledWith(10);

      const directionButtons = Array.from(view.container.querySelectorAll<HTMLButtonElement>("button.seg-btn"));
      const backwardBtn = directionButtons.find((b) => b.textContent?.includes("Backward — Why?"));
      const forwardBtn = directionButtons.find((b) => b.textContent?.includes("Forward — Impact"));
      expect(backwardBtn).toBeDefined();
      expect(forwardBtn).toBeDefined();
      act(() => {
        backwardBtn!.click();
      });
      expect(onTraceOperation).toHaveBeenLastCalledWith(11, "backward");
      act(() => {
        forwardBtn!.click();
      });
      expect(onTraceOperation).toHaveBeenLastCalledWith(11, "forward");

      // Switch to UML Sequence
      const seqBtn = view.container.querySelector('[data-testid="causality-mode-sequence"]') as HTMLButtonElement;
      act(() => {
        seqBtn.click();
      });
      expect(onViewModeChange).toHaveBeenCalledWith("sequence");

      await view.rerender(<CausalityGraphPanel {...makeProps("sequence")} />);
      expect(view.container.querySelector('[data-testid="causality-sequence-svg"]')).not.toBeNull();

      // Switch to UML Timing and toggle compress gaps
      await view.rerender(<CausalityGraphPanel {...makeProps("timing")} />);
      expect(view.container.querySelector('[data-testid="causality-timing-svg"]')).not.toBeNull();
      const compressCheckbox = view.container.querySelector('[data-testid="timing-compress-gaps"]') as HTMLInputElement;
      act(() => {
        compressCheckbox.click();
      });
      expect(onTimingCompressGapsChange).toHaveBeenCalledWith(false);
    } finally {
      await view.unmount();
    }
  });

  describe("REVIEW-132: operation chips outside the current trace re-trace instead of selecting", () => {
    // Node 10 is the root; node 11 has a cause (8) and an effect (12) that are not nodes of this graph.
    const partialGraph = (direction: "backward" | "forward"): CausalityGraph => ({
      ...sampleGraph,
      rootOperationId: 10,
      direction,
      nodes: [
        sampleGraph.nodes[0]!,
        { ...sampleGraph.nodes[1]!, directCauseOperationIds: [10, 8], directEffectOperationIds: [12] },
      ],
    });
    const renderPanel = (direction: "backward" | "forward", onTraceOperation: () => void, onSelectNode: () => void) =>
      renderIntoContainer(
        <CausalityGraphPanel
          graph={partialGraph(direction)}
          rootOperationId={10}
          direction={direction}
          viewMode="dag"
          timingCompressGaps
          selectedOperationId={11}
          models={SAMPLE_MODELS}
          evaluations={[]}
          signals={[]}
          events={[sigEvent, evalEvent]}
          onTraceOperation={onTraceOperation}
          onSelectNode={onSelectNode}
          onViewModeChange={vi.fn()}
          onTimingCompressGapsChange={vi.fn()}
          onSelectModel={vi.fn()}
        />,
      );
    const chip = (container: HTMLElement, text: string) =>
      Array.from(container.querySelectorAll<HTMLButtonElement>('[data-testid="causality-node-detail"] button.chip')).find(
        (b) => b.textContent?.startsWith(text),
      )!;

    it.each(["forward", "backward"] as const)(
      "%s: a cause chip outside the graph re-traces in the same direction",
      async (direction) => {
        const onTraceOperation = vi.fn();
        const onSelectNode = vi.fn();
        const view = renderPanel(direction, onTraceOperation, onSelectNode);
        try {
          const outside = chip(view.container, "← op #8");
          expect(outside.getAttribute("data-in-graph")).toBe("false");
          expect(outside.title).toContain("Not in the current trace");
          act(() => {
            outside.click();
          });
          expect(onTraceOperation).toHaveBeenCalledWith(8, direction);
          expect(onSelectNode).not.toHaveBeenCalled();
        } finally {
          await view.unmount();
        }
      },
    );

    it.each(["forward", "backward"] as const)(
      "%s: an effect chip outside the graph re-traces in the same direction",
      async (direction) => {
        const onTraceOperation = vi.fn();
        const onSelectNode = vi.fn();
        const view = renderPanel(direction, onTraceOperation, onSelectNode);
        try {
          act(() => {
            chip(view.container, "op #12").click();
          });
          expect(onTraceOperation).toHaveBeenCalledWith(12, direction);
          expect(onSelectNode).not.toHaveBeenCalled();
        } finally {
          await view.unmount();
        }
      },
    );

    it("a chip whose operation is in the graph only selects it", async () => {
      const onTraceOperation = vi.fn();
      const onSelectNode = vi.fn();
      const view = renderPanel("forward", onTraceOperation, onSelectNode);
      try {
        const inside = chip(view.container, "← op #10");
        expect(inside.getAttribute("data-in-graph")).toBe("true");
        act(() => {
          inside.click();
        });
        expect(onSelectNode).toHaveBeenCalledWith(10);
        expect(onTraceOperation).not.toHaveBeenCalled();
      } finally {
        await view.unmount();
      }
    });
  });
});

describe("RelationshipGraphPanel", () => {
  const sampleRelGraph: RelationshipGraph = {
    models: SAMPLE_MODELS,
    relations: [
      {
        kind: "connection",
        connectionId: 1,
        ownerModelId: 1,
        sourceModelId: 1,
        signal: "cancel",
        destinationModelId: 2,
        slot: "restore",
        order: 0,
        status: "active",
      },
    ],
  };

  it("renders empty state when graph has no models", async () => {
    const view = renderIntoContainer(
      <RelationshipGraphPanel
        graph={{ models: [], relations: [] }}
        selectedModelId={null}
        neighborhoodOnly={false}
        enabledKinds={["observation", "port-reference", "connection", "snapshot-channel", "external-store"]}
        showActivityOverlay
        recentActivity={EMPTY_ACTIVITY}
        onSelectModel={vi.fn()}
        onOpenInInspector={vi.fn()}
        onNeighborhoodOnlyChange={vi.fn()}
        onToggleKind={vi.fn()}
        onShowActivityOverlayChange={vi.fn()}
        onTraceOperation={vi.fn()}
      />,
    );
    try {
      expect(view.container.querySelector(".empty-panel")?.textContent).toContain("No live Models");
      expect(view.container.querySelector('[data-testid="relationship-graph-svg"]')).toBeNull();
    } finally {
      await view.unmount();
    }
  });

  it("renders populated relationship graph and triggers model selection, inspector open, and kind toggle", async () => {
    const onSelectModel = vi.fn();
    const onOpenInInspector = vi.fn();
    const onToggleKind = vi.fn();
    const onNeighborhoodOnlyChange = vi.fn();

    const view = renderIntoContainer(
      <RelationshipGraphPanel
        graph={sampleRelGraph}
        selectedModelId={1}
        neighborhoodOnly={false}
        enabledKinds={["observation", "port-reference", "connection", "snapshot-channel", "external-store"]}
        showActivityOverlay
        recentActivity={EMPTY_ACTIVITY}
        onSelectModel={onSelectModel}
        onOpenInInspector={onOpenInInspector}
        onNeighborhoodOnlyChange={onNeighborhoodOnlyChange}
        onToggleKind={onToggleKind}
        onShowActivityOverlayChange={vi.fn()}
        onTraceOperation={vi.fn()}
      />,
    );
    try {
      expect(view.container.querySelector('[data-testid="relationship-graph-svg"]')).not.toBeNull();
      expect(view.container.querySelector('[data-testid="rel-selected-activity"]')).not.toBeNull();

      const node2 = view.container.querySelector('[data-testid="rel-node-2"]') as SVGGElement;
      act(() => {
        node2.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
      expect(onSelectModel).toHaveBeenCalledWith(2);

      const inspectBtn = [...view.container.querySelectorAll("button")].find((b) =>
        b.textContent?.includes("Inspect Hooks & Ports"),
      );
      expect(inspectBtn).toBeDefined();
      act(() => {
        inspectBtn!.click();
      });
      expect(onOpenInInspector).toHaveBeenCalledWith(1);

      const filterBtn = view.container.querySelector(".filter-pills button") as HTMLButtonElement;
      act(() => {
        filterBtn.click();
      });
      expect(onToggleKind).toHaveBeenCalledWith("observation");
    } finally {
      await view.unmount();
    }
  });

  it("draws listener and rule-input edges with their own stroke, a filter entry each, and activity", async () => {
    const onToggleKind = vi.fn();
    const view = renderIntoContainer(
      <RelationshipGraphPanel
        graph={{
          models: SAMPLE_MODELS,
          relations: [
            { kind: "listener", connectionId: 7, sourceModelId: 1, signal: "hit", listenerModelId: 2, hookIndex: 0, callbackName: "onHit", status: "active" },
            { kind: "rule-input", sourceModelId: 1, signal: "hit", ownerModelId: 2, hookIndex: 1, input: "a" },
            { kind: "rule-input", sourceModelId: 1, signal: "hit", ownerModelId: 2, hookIndex: 1, input: "b" },
            { kind: "rule-input", sourceModelId: 2, signal: "own", ownerModelId: 2, hookIndex: 1, input: "c" },
          ],
        }}
        selectedModelId={null}
        neighborhoodOnly={false}
        enabledKinds={["listener", "rule-input"]}
        showActivityOverlay
        recentActivity={{ ...EMPTY_ACTIVITY, hasPostMountActivity: true, activeConnectionIds: [7], activeRuleInputKeys: ["1.hit->2:1:a"] }}
        onSelectModel={vi.fn()}
        onOpenInInspector={vi.fn()}
        onNeighborhoodOnlyChange={vi.fn()}
        onToggleKind={onToggleKind}
        onShowActivityOverlayChange={vi.fn()}
        onTraceOperation={vi.fn()}
      />,
    );
    try {
      const labels = [...view.container.querySelectorAll(".svg-edge-label")];
      expect(labels.map((l) => l.textContent)).toEqual(["hit", "hit → a", "hit → b", "own → c"]);
      const groups = labels.map((l) => l.parentElement!);
      expect(groups.map((g) => g.getAttribute("class"))).toEqual([
        "svg-edge-active", "svg-edge-active", "svg-edge-muted", "svg-edge-muted",
      ]);
      const paths = groups.map((g) => g.querySelector("path")!);
      const style = (p: Element) => [p.getAttribute("stroke"), p.getAttribute("stroke-dasharray")];
      expect(style(paths[0]!)).not.toEqual(style(paths[1]!));
      expect(style(paths[1]!)).toEqual(style(paths[2]!));
      expect(paths[0]!.getAttribute("stroke-dasharray")).not.toBeNull();
      expect(paths[1]!.getAttribute("stroke-dasharray")).not.toBeNull();

      const pills = [...view.container.querySelectorAll<HTMLButtonElement>(".filter-pills button")];
      for (const [text, kind] of [["useListen", "listener"], ["useRules", "rule-input"]] as const) {
        const pill = pills.find((b) => b.textContent!.includes(text))!;
        expect(pill.className).toContain("active");
        act(() => pill.click());
        expect(onToggleKind).toHaveBeenLastCalledWith(kind);
      }
    } finally {
      await view.unmount();
    }
  });

  it("FEAT-049 R4: scrolls to a Model selected outside the graph, not to one clicked in it", async () => {
    const width = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(300);
    const height = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(300);
    let select: (id: number | null) => void = () => {};
    const Host = () => {
      const [selected, setSelected] = useState<number | null>(2);
      select = setSelected;
      return (
        <RelationshipGraphPanel
          graph={sampleRelGraph}
          selectedModelId={selected}
          neighborhoodOnly={false}
          enabledKinds={["connection"]}
          showActivityOverlay
          recentActivity={EMPTY_ACTIVITY}
          onSelectModel={setSelected}
          onOpenInInspector={vi.fn()}
          onNeighborhoodOnlyChange={vi.fn()}
          onToggleKind={vi.fn()}
          onShowActivityOverlayChange={vi.fn()}
          onTraceOperation={vi.fn()}
        />
      );
    };
    const view = renderIntoContainer(<Host />);
    try {
      const canvas = view.container.querySelector(".graph-canvas-wrap")!;
      const shows = (id: number): boolean => {
        const x = Number(/translate\(([\d.]+)/.exec(view.container.querySelector(`[data-testid="rel-node-${id}"]`)!.getAttribute("transform")!)![1]);
        return canvas.scrollLeft <= x && x + 256 <= canvas.scrollLeft + 300;
      };
      expect([shows(1), shows(2)]).toEqual([false, true]);
      act(() => select(1));
      expect(shows(1)).toBe(true);
      const before = canvas.scrollLeft;
      act(() => view.container.querySelector('[data-testid="rel-node-2"]')!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
      expect(view.container.querySelector('[data-testid="rel-node-2"]')!.getAttribute("class")).toContain("svg-node-selected");
      expect(canvas.scrollLeft).toBe(before);
    } finally {
      await view.unmount();
      width.mockRestore();
      height.mockRestore();
    }
  });

  it("draws one dashed group box for a useModel observer with its targets and none without observation", async () => {
    const model = (id: number, name: string): RecordedModelSummary => ({ ...SAMPLE_MODELS[0]!, id, name });
    const models = [model(1, "A"), model(2, "B"), model(3, "C"), model(4, "Unrelated")];
    const renderGraph = (graph: RelationshipGraph) =>
      renderIntoContainer(
        <RelationshipGraphPanel
          graph={graph}
          selectedModelId={null}
          neighborhoodOnly={false}
          enabledKinds={["observation", "port-reference", "connection", "snapshot-channel", "external-store"]}
          showActivityOverlay
          recentActivity={EMPTY_ACTIVITY}
          onSelectModel={vi.fn()}
          onOpenInInspector={vi.fn()}
          onNeighborhoodOnlyChange={vi.fn()}
          onToggleKind={vi.fn()}
          onShowActivityOverlayChange={vi.fn()}
          onTraceOperation={vi.fn()}
        />,
      );

    const grouped = renderGraph({
      models,
      relations: [
        { kind: "observation", observerModelId: 1, targetModelId: 2, hookIndex: 0, relationStatus: "active" },
        { kind: "observation", observerModelId: 1, targetModelId: 3, hookIndex: 1, relationStatus: "active" },
      ],
    });
    try {
      const groups = grouped.container.querySelectorAll('[data-testid^="rel-group-"]');
      expect(groups).toHaveLength(1);
      expect(groups[0]!.querySelector("rect[stroke-dasharray]")).not.toBeNull();
    } finally {
      await grouped.unmount();
    }

    const ungrouped = renderGraph({ models, relations: [sampleRelGraph.relations[0]!] });
    try {
      expect(ungrouped.container.querySelectorAll('[data-testid^="rel-group-"]')).toHaveLength(0);
    } finally {
      await ungrouped.unmount();
    }
  });
});

describe("SignalsTransactionsPanel", () => {
  const sampleSignals: readonly SignalInvocationRecord[] = [
    {
      operationId: 50,
      modelId: 1,
      signal: "cancel",
      timestamp: 1000,
      args: ["ORD-99"],
      durationMs: 2,
      status: "completed",
      deliveries: [
        {
          kind: "listener",
          operationId: 52,
          modelId: 2,
          callbackName: "onCancel",
          connectionId: 2,
          args: ["ORD-99"],
          status: "completed",
          nestedSignals: [],
        },
        {
          kind: "slot",
          operationId: 51,
          modelId: 2,
          slot: "restore",
          delivery: "connected",
          connectionId: 1,
          args: ["ORD-99"],
          durationMs: 1,
          status: "completed",
          nestedSignals: [],
        },
      ],
      nestedSignals: [],
    },
  ];

  const sampleTransactions: readonly TransactionRecord[] = [
    {
      transactionKey: 7,
      operationId: 60,
      rootTransactionKey: 7,
      ownerModelId: 2,
      nested: false,
      timestamp: 2000,
      durationMs: 1.2,
      status: "committed",
      participantModelIds: [2],
      lockedStates: [{ modelId: 2, hookIndex: 0, stateIdPath: "refundTotal" }],
      stagedChanges: [],
      committedChanges: [
        { modelId: 2, hookIndex: 0, stateIdPath: "refundTotal", previousValue: 0, nextValue: 100 },
      ],
    },
  ];

  it("renders empty states for both signals and transactions sub-tabs", async () => {
    const view = renderIntoContainer(
      <SignalsTransactionsPanel
        subTab="signals"
        signals={[]}
        transactions={[]}
        onSubTabChange={vi.fn()}
        onSelectModel={vi.fn()}
        onTraceOperation={vi.fn()}
      />,
    );
    try {
      expect(view.container.querySelector(".empty-panel")?.textContent).toContain("No Signal invocations");
      await view.rerender(
        <SignalsTransactionsPanel
          subTab="transactions"
          signals={[]}
          transactions={[]}
          onSubTabChange={vi.fn()}
          onSelectModel={vi.fn()}
          onTraceOperation={vi.fn()}
        />,
      );
      expect(view.container.querySelector(".empty-panel")?.textContent).toContain("No Transactions");
    } finally {
      await view.unmount();
    }
  });

  it("renders populated signals and transactions and handles sub-tab, model select, and trace clicks", async () => {
    const onSubTabChange = vi.fn();
    const onSelectModel = vi.fn();
    const onTraceOperation = vi.fn();

    const view = renderIntoContainer(
      <SignalsTransactionsPanel
        subTab="signals"
        signals={sampleSignals}
        ruleFactLoads={[{
          ...eventBase, sequence: 9, operationId: 50, modelId: 3, type: "rule-facts-loaded", sourceModelId: 1, signal: "cancel",
          inputs: ["failure"], facts: [
            { hookIndex: 1, rule: "recent", fact: "hits", kind: "take", itemCount: 2, evictedCount: 1 },
            { hookIndex: 1, rule: "sum", fact: "total", kind: "fold" },
          ],
        }]}
        transactions={sampleTransactions}
        onSubTabChange={onSubTabChange}
        onSelectModel={onSelectModel}
        onTraceOperation={onTraceOperation}
      />,
    );
    try {
      expect(view.container.textContent).toContain(".cancel");
      expect(view.container.textContent).toContain(".restore");
      const loads = view.container.querySelector('[data-testid="rule-facts-9"]')?.textContent;
      expect(loads).toContain("Model #3");
      expect(loads).toContain("failure");
      expect(loads).toContain("recent.hits → 2 items (1 pushed out)");
      expect(loads).toContain("sum.total");

      const modelBtn = view.container.querySelector("button.chip-model") as HTMLButtonElement;
      act(() => {
        modelBtn.click();
      });
      expect(onSelectModel).toHaveBeenCalledWith(1);

      const traceBtn = view.container.querySelector("button.trace-btn") as HTMLButtonElement;
      act(() => {
        traceBtn.click();
      });
      expect(onTraceOperation).toHaveBeenCalledWith(50, "forward");

      const txTabBtn = [...view.container.querySelectorAll("button.seg-btn")].find((b) =>
        b.textContent?.includes("Transaction Inspector"),
      ) as HTMLButtonElement;
      act(() => {
        txTabBtn.click();
      });
      expect(onSubTabChange).toHaveBeenCalledWith("transactions");

      // Render transactions sub-tab
      await view.rerender(
        <SignalsTransactionsPanel
          subTab="transactions"
          signals={sampleSignals}
          transactions={sampleTransactions}
          onSubTabChange={onSubTabChange}
          onSelectModel={onSelectModel}
          onTraceOperation={onTraceOperation}
        />,
      );
      expect(view.container.querySelector('[data-testid="tx-card-7"]')).not.toBeNull();
      expect(view.container.textContent).toContain("refundTotal");

      const txTraceBtn = view.container.querySelector('[data-testid="tx-card-7"] button.trace-btn') as HTMLButtonElement;
      act(() => {
        txTraceBtn.click();
      });
      expect(onTraceOperation).toHaveBeenCalledWith(60, "forward");
    } finally {
      await view.unmount();
    }
  });
});
