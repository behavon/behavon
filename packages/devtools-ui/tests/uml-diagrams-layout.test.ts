import { describe, expect, it } from "vitest";
import type {
  CausalityGraph,
  InspectionEvent,
  RecordedModelSummary,
} from "behavon/inspector";
import {
  layoutCausalitySequence,
  layoutCausalityTiming,
} from "../src/client/layout/uml-diagrams-layout.js";

const RT = "rt-test";

const MODELS: readonly RecordedModelSummary[] = [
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

function buildSampleGraph(options?: { readonly includeGapMs?: number }): CausalityGraph {
  const gap = options?.includeGapMs ?? 2;
  const t0 = 1000;
  const sigStart: InspectionEvent = {
    runtimeId: RT,
    sequence: 1,
    timestamp: t0,
    operationId: 10,
    type: "signal-invoked",
    modelId: 1,
    signal: "cancel",
    args: ["ORD-1"],
    causes: [],
  };
  const slotStart: InspectionEvent = {
    runtimeId: RT,
    sequence: 2,
    timestamp: t0 + 1,
    operationId: 11,
    parentOperationId: 10,
    type: "slot-delivered",
    modelId: 2,
    slot: "restore",
    delivery: "connected",
    sourceModelId: 1,
    signal: "cancel",
    connectionId: 1,
    args: ["ORD-1"],
    causes: [{ kind: "signal-delivery", operationId: 10, sourceModelId: 1, signal: "cancel", connectionId: 1 }],
  };
  const stateEnq: InspectionEvent = {
    runtimeId: RT,
    sequence: 3,
    timestamp: t0 + 1.5,
    operationId: 12,
    parentOperationId: 11,
    type: "state-enqueued",
    modelId: 2,
    hookIndex: 0,
    hookKind: "state",
    payload: 6,
    disposition: "queued",
    causes: [],
  };
  const slotEnd: InspectionEvent = {
    runtimeId: RT,
    sequence: 4,
    timestamp: t0 + 2,
    operationId: 11,
    parentOperationId: 10,
    type: "slot-returned",
    modelId: 2,
    slot: "restore",
    delivery: "connected",
    durationMs: 1.0,
    causes: [],
  };
  const sigEnd: InspectionEvent = {
    runtimeId: RT,
    sequence: 5,
    timestamp: t0 + 2.5,
    operationId: 10,
    type: "signal-returned",
    modelId: 1,
    signal: "cancel",
    durationMs: 2.5,
    causes: [],
  };
  const evalStart: InspectionEvent = {
    runtimeId: RT,
    sequence: 6,
    timestamp: t0 + 2.5 + gap,
    operationId: 13,
    parentOperationId: 99,
    type: "evaluation-started",
    modelId: 2,
    modelName: "InventoryModel",
    attempt: 1,
    input: 5,
    causes: [{ kind: "state-update", operationId: 12, modelId: 2, hookIndex: 0, hookKind: "state" }],
  };
  const evalEnd: InspectionEvent = {
    runtimeId: RT,
    sequence: 7,
    timestamp: t0 + 3.5 + gap,
    operationId: 13,
    parentOperationId: 99,
    type: "evaluation-completed",
    modelId: 2,
    modelName: "InventoryModel",
    attempt: 1,
    outcome: "commit",
    durationMs: 1.0,
    causes: [],
  };
  const snapPub: InspectionEvent = {
    runtimeId: RT,
    sequence: 8,
    timestamp: t0 + 4 + gap,
    operationId: 14,
    parentOperationId: 13,
    type: "snapshot-published",
    modelId: 2,
    familyLabel: "inventory",
    path: "stock",
    previousValue: 5,
    value: 6,
    subscriberCount: 2,
    causes: [],
  };

  return {
    rootOperationId: 13,
    direction: "backward",
    nodes: [
      {
        operationId: 10,
        primaryType: "signal-invoked",
        label: "OrderModel#1.cancel",
        modelId: 1,
        timestamp: t0,
        causes: [],
        events: [sigStart, sigEnd],
        directCauseOperationIds: [],
        directEffectOperationIds: [11],
      },
      {
        operationId: 11,
        primaryType: "slot-delivered",
        label: "InventoryModel#2.restore",
        modelId: 2,
        timestamp: t0 + 1,
        causes: slotStart.causes,
        events: [slotStart, slotEnd],
        directCauseOperationIds: [10],
        directEffectOperationIds: [12],
      },
      {
        operationId: 12,
        primaryType: "state-enqueued",
        label: "InventoryModel#2 state[0]",
        modelId: 2,
        timestamp: t0 + 1.5,
        causes: [],
        events: [stateEnq],
        directCauseOperationIds: [11],
        directEffectOperationIds: [13],
      },
      {
        operationId: 13,
        primaryType: "evaluation-started",
        label: "InventoryModel#2 eval",
        modelId: 2,
        timestamp: t0 + 2.5 + gap,
        causes: evalStart.causes,
        events: [evalStart, evalEnd],
        directCauseOperationIds: [12],
        directEffectOperationIds: [14],
      },
      {
        operationId: 14,
        primaryType: "snapshot-published",
        label: "InventoryModel#2 publish stock",
        modelId: 2,
        timestamp: t0 + 4 + gap,
        causes: [],
        events: [snapPub],
        directCauseOperationIds: [13],
        directEffectOperationIds: [],
      },
    ],
    edges: [
      { fromOperationId: 10, toOperationId: 11, relation: "parent" },
      { fromOperationId: 11, toOperationId: 12, relation: "parent" },
      { fromOperationId: 12, toOperationId: 13, relation: "cause", causeKind: "state-update" },
      { fromOperationId: 13, toOperationId: 14, relation: "parent" },
    ],
    unobservedBoundaries: [],
  };
}

describe("layoutCausalitySequence", () => {
  it("returns empty layout for an empty graph or nodes without events", () => {
    const empty: CausalityGraph = {
      rootOperationId: 1,
      direction: "backward",
      nodes: [],
      edges: [],
      unobservedBoundaries: [],
    };
    const res = layoutCausalitySequence(empty, MODELS);
    expect(res.lifelines).toEqual([]);
    expect(res.messages).toEqual([]);
    expect(res.activations).toEqual([]);
    expect(res.width).toBe(680);
    expect(res.height).toBe(280);

    const noEvents: CausalityGraph = {
      ...empty,
      nodes: [
        {
          operationId: 1,
          primaryType: "signal-invoked",
          label: "Empty",
          modelId: 1,
          timestamp: 1000,
          causes: [],
          events: [],
          directCauseOperationIds: [],
          directEffectOperationIds: [],
        },
      ],
    };
    expect(layoutCausalitySequence(noEvents, MODELS).lifelines).toEqual([]);
  });

  it("lays out lifelines, sync/return/async messages, activations, notes, and flush dividers", () => {
    const graph = buildSampleGraph();
    const layout = layoutCausalitySequence(graph, MODELS);

    expect(layout.lifelines.map((l) => l.key)).toEqual(["ext:caller", "model:1", "model:2"]);
    expect(layout.activations.length).toBeGreaterThanOrEqual(3);
    expect(layout.messages.some((m) => m.style === "sync" && m.label.includes(".cancel"))).toBe(true);
    expect(layout.messages.some((m) => m.style === "sync" && m.label.includes("Slot .restore"))).toBe(true);
    expect(layout.messages.some((m) => m.style === "return")).toBe(true);
    expect(layout.messages.some((m) => m.style === "async" && m.label.includes("publish stock"))).toBe(true);
    expect(layout.notes.some((n) => n.category === "state")).toBe(true);
    expect(layout.dividers).toHaveLength(1);
    expect(layout.dividers[0]?.label).toBe("Microtask Scheduler Flush");
  });

  it("lays out the Sequence from event causes only, so an extra cyclic edge does not change it", () => {
    const base = buildSampleGraph();
    const cyclic: CausalityGraph = {
      ...base,
      edges: [
        ...base.edges,
        { fromOperationId: 13, toOperationId: 10, relation: "cause", causeKind: "signal-delivery" },
      ],
    };
    const layout = layoutCausalitySequence(cyclic, MODELS);
    expect(layout).toEqual(layoutCausalitySequence(base, MODELS));
    expect(layout.lifelines).toHaveLength(3);
  });

  it("prefixes signal messages with external unobserved boundary labels", () => {
    const base = buildSampleGraph();
    const withBoundary: CausalityGraph = {
      ...base,
      unobservedBoundaries: [
        {
          targetOperationId: 10,
          reason: "external",
          externalSource: { source: "dom", externalId: "click-1", label: "Cancel Button" },
        },
      ],
    };
    const layout = layoutCausalitySequence(withBoundary, MODELS);
    expect(layout.lifelines[0]?.key).toBe("ext:caller");
    expect(layout.messages.some((m) => m.label.startsWith("[Cancel Button] .cancel"))).toBe(true);
  });

  it("gives every cause message of one evaluation its own key when two causes share a source", () => {
    const base = buildSampleGraph();
    const extOp: InspectionEvent = {
      runtimeId: RT,
      sequence: 0,
      timestamp: 999,
      operationId: 4,
      type: "external-operation",
      source: "lib",
      externalId: "notify-1",
      eventKind: "notify",
      label: "store notify",
      causes: [],
    };
    const descriptor = { source: "lib", externalId: "notify-1", label: "store notify" };
    const graph: CausalityGraph = {
      ...base,
      nodes: [
        {
          operationId: 4,
          primaryType: "external-operation",
          label: "[lib] store notify",
          timestamp: 999,
          causes: [],
          events: [extOp],
          directCauseOperationIds: [],
          directEffectOperationIds: [13],
        },
        ...base.nodes.map((node) =>
          node.operationId !== 13
            ? node
            : {
                ...node,
                events: node.events.map((ev) =>
                  ev.type !== "evaluation-started"
                    ? ev
                    : {
                        ...ev,
                        causes: [
                          { kind: "external-store" as const, operationId: 4, modelId: 2, hookIndex: 0, externalSource: descriptor },
                          { kind: "external-store" as const, operationId: 4, modelId: 2, hookIndex: 0, externalSource: descriptor },
                          { kind: "external-store" as const, operationId: 4, modelId: 2, hookIndex: 1, externalSource: descriptor },
                          { kind: "model-output" as const, operationId: 10, sourceModelId: 1, previousOutput: 1, nextOutput: 2 },
                          { kind: "model-output" as const, operationId: 10, sourceModelId: 1, previousOutput: 2, nextOutput: 3 },
                        ],
                      },
                ),
              },
        ),
      ],
    };
    const layout = layoutCausalitySequence(graph, MODELS);
    const causeKeys = layout.messages.map((m) => m.key).filter((key) => key.startsWith("msg-cause:"));
    expect(causeKeys).toHaveLength(5);
    expect(new Set(layout.messages.map((m) => m.key)).size).toBe(layout.messages.length);
  });
});

describe("layoutCausalityTiming", () => {
  it("returns empty layout for an empty graph", () => {
    const empty: CausalityGraph = {
      rootOperationId: 1,
      direction: "backward",
      nodes: [],
      edges: [],
      unobservedBoundaries: [],
    };
    const res = layoutCausalityTiming(empty, MODELS);
    expect(res.tracks).toEqual([]);
    expect(res.arrows).toEqual([]);
    expect(res.ticks).toEqual([]);
    expect(res.totalDurationMs).toBe(0);
  });

  it("produces model tracks, digital step waveforms, cross-track arrows, and compresses idle gaps when enabled", () => {
    const graphWithGap = buildSampleGraph({ includeGapMs: 50 });

    const compressed = layoutCausalityTiming(graphWithGap, MODELS, { compressGaps: true });
    expect(compressed.tracks.map((t) => t.key)).toEqual(["model:1", "model:2"]);
    expect(compressed.gapBreaks).toHaveLength(1);
    expect(compressed.gapBreaks[0]!.skippedMs).toBeCloseTo(50, 1);
    expect(compressed.arrows.length).toBeGreaterThanOrEqual(1);
    expect(compressed.ticks.length).toBeGreaterThanOrEqual(2);
    for (const track of compressed.tracks) {
      expect(track.segments.length).toBeGreaterThan(0);
      expect(track.waveformPath).toMatch(/^M \S+ \S+ L /);
    }

    const linear = layoutCausalityTiming(graphWithGap, MODELS, { compressGaps: false });
    expect(linear.gapBreaks).toEqual([]);
    expect(linear.totalDurationMs).toBeGreaterThan(50);
  });

  it("gives two arrows between the same two operations different keys when their cause kinds differ", () => {
    const base = buildSampleGraph();
    const graph: CausalityGraph = {
      ...base,
      edges: [
        ...base.edges,
        { fromOperationId: 10, toOperationId: 13, relation: "external-origin", causeKind: "external-store" },
        { fromOperationId: 10, toOperationId: 13, relation: "external-origin", causeKind: "external" },
      ],
    };
    const layout = layoutCausalityTiming(graph, MODELS);
    expect(layout.arrows.filter((a) => a.fromOperationId === 10 && a.toOperationId === 13)).toHaveLength(2);
    expect(new Set(layout.arrows.map((a) => a.key)).size).toBe(layout.arrows.length);
  });

  it("handles cyclic graphs and unobserved boundaries cleanly", () => {
    const base = buildSampleGraph();
    const cyclicWithBoundary: CausalityGraph = {
      ...base,
      edges: [
        ...base.edges,
        { fromOperationId: 13, toOperationId: 10, relation: "cause", causeKind: "signal-delivery" },
      ],
      unobservedBoundaries: [
        { targetOperationId: 10, reason: "evicted", referencedOperationId: 1 },
      ],
    };
    const layout = layoutCausalityTiming(cyclicWithBoundary, MODELS);
    expect(layout.tracks).toHaveLength(2);
    expect(layout.arrows.length).toBeGreaterThanOrEqual(2);
    expect(Number.isFinite(layout.width)).toBe(true);
    expect(Number.isFinite(layout.height)).toBe(true);
  });
});
