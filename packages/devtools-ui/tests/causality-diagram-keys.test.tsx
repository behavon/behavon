import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import type { CausalityGraph, InspectionEvent, RecordedModelSummary } from "behavon/inspector";
import { CausalityGraphPanel } from "../src/client/components/CausalityGraphPanel.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const RT = "rt-test";

function model(id: number, name: string): RecordedModelSummary {
  return {
    id,
    name,
    status: "active",
    createdAt: 100,
    evaluationCount: 1,
    commitCount: 1,
    scheduled: false,
    evaluating: false,
    hasTerminalError: false,
    discoveredBeforeAttach: false,
  };
}

const MODELS: readonly RecordedModelSummary[] = [model(1, "SourceModel"), model(2, "ConsumerModel")];

// One evaluation of Model#2 whose causes repeat a source: the store of the external source "lib"
// notified twice through the same Hook, and Model#1 appears twice as an observed output.
function buildGraph(): CausalityGraph {
  const descriptor = { source: "lib", externalId: "notify-1", label: "store notify" };
  const signal: InspectionEvent = {
    runtimeId: RT,
    sequence: 1,
    timestamp: 1000,
    operationId: 3,
    type: "signal-invoked",
    modelId: 1,
    signal: "changed",
    args: [],
    causes: [],
  };
  const external: InspectionEvent = {
    runtimeId: RT,
    sequence: 2,
    timestamp: 1001,
    operationId: 4,
    type: "external-operation",
    source: "lib",
    externalId: "notify-1",
    eventKind: "notify",
    label: "store notify",
    causes: [],
  };
  const evalStart: InspectionEvent = {
    runtimeId: RT,
    sequence: 3,
    timestamp: 1002,
    operationId: 8,
    type: "evaluation-started",
    modelId: 2,
    modelName: "ConsumerModel",
    attempt: 1,
    input: 0,
    causes: [
      { kind: "external-store", operationId: 4, modelId: 2, hookIndex: 0, externalSource: descriptor },
      { kind: "external-store", operationId: 4, modelId: 2, hookIndex: 0, externalSource: descriptor },
      { kind: "model-output", operationId: 3, sourceModelId: 1, previousOutput: 1, nextOutput: 2 },
      { kind: "model-output", operationId: 3, sourceModelId: 1, previousOutput: 2, nextOutput: 3 },
    ],
  };
  const evalEnd: InspectionEvent = {
    runtimeId: RT,
    sequence: 4,
    timestamp: 1003,
    operationId: 8,
    type: "evaluation-completed",
    modelId: 2,
    modelName: "ConsumerModel",
    attempt: 1,
    outcome: "commit",
    durationMs: 1,
    causes: [],
  };
  return {
    rootOperationId: 8,
    direction: "backward",
    nodes: [
      {
        operationId: 3,
        primaryType: "signal-invoked",
        label: "SourceModel#1.changed",
        modelId: 1,
        timestamp: 1000,
        causes: [],
        events: [signal],
        directCauseOperationIds: [],
        directEffectOperationIds: [8],
      },
      {
        operationId: 4,
        primaryType: "external-operation",
        label: "[lib] store notify",
        timestamp: 1001,
        causes: [],
        events: [external],
        directCauseOperationIds: [],
        directEffectOperationIds: [8],
      },
      {
        operationId: 8,
        primaryType: "evaluation-started",
        label: "ConsumerModel#2 eval",
        modelId: 2,
        timestamp: 1002,
        causes: evalStart.causes,
        events: [evalStart, evalEnd],
        directCauseOperationIds: [3, 4],
        directEffectOperationIds: [],
      },
    ],
    edges: [
      { fromOperationId: 4, toOperationId: 8, relation: "external-origin", causeKind: "external-store" },
      { fromOperationId: 4, toOperationId: 8, relation: "external-origin", causeKind: "external" },
    ],
    unobservedBoundaries: [],
  };
}

async function duplicateKeyErrors(viewMode: "sequence" | "timing"): Promise<{
  readonly errors: readonly string[];
  readonly container: HTMLDivElement;
  readonly unmount: () => Promise<void>;
}> {
  const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      <CausalityGraphPanel
        graph={buildGraph()}
        rootOperationId={8}
        direction="backward"
        viewMode={viewMode}
        timingCompressGaps
        selectedOperationId={null}
        models={MODELS}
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
  });
  const errors = errorSpy.mock.calls
    .map((call) => call.map((part) => String(part)).join(" "))
    .filter((text) => text.includes("same key"));
  errorSpy.mockRestore();
  return {
    errors,
    container,
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

describe("CausalityGraphPanel diagram element keys", () => {
  it("renders the Sequence diagram without a duplicate key warning when one evaluation has two causes from the same source", async () => {
    const view = await duplicateKeyErrors("sequence");
    try {
      expect(view.container.querySelectorAll('[data-testid="seq-msg-8"]').length).toBeGreaterThanOrEqual(4);
      expect(view.errors).toEqual([]);
    } finally {
      await view.unmount();
    }
  });

  it("renders the Timing diagram without a duplicate key warning when two edges join the same two operations", async () => {
    const view = await duplicateKeyErrors("timing");
    try {
      expect(view.container.querySelector('[data-testid="causality-timing-svg"]')).not.toBeNull();
      expect(view.errors).toEqual([]);
    } finally {
      await view.unmount();
    }
  });
});
