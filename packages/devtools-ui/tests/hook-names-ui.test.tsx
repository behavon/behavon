// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import type {
  InspectionEvent,
  ModelInspection,
  RelationshipGraph,
  TransactionRecord,
} from "behavon/inspector";
import { ModelInspectorPanel } from "../src/client/components/ModelInspectorPanel.js";
import { TimelinePanel } from "../src/client/components/TimelinePanel.js";
import { SignalsTransactionsPanel } from "../src/client/components/SignalsTransactionsPanel.js";
import { RelationshipGraphPanel } from "../src/client/components/RelationshipGraphPanel.js";
import { describeExecutionCause } from "../src/client/components/ValueTreeView.js";
import { deriveRecentActivity } from "../src/client/models/recent-activity.js";
import type { HookNamesByModel } from "../src/client/models/hook-names.js";

function render(element: React.ReactElement): { container: HTMLDivElement; unmount: () => void } {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(element);
  });
  return {
    container,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

describe("FEAT-051: UI Hook variable name display alongside indices", () => {
  const hookNamesByModel: HookNamesByModel = {
    1: ["items", "first.count", null],
  };

  it("ModelInspectorPanel displays variable names alongside [index] and omits badge when null", () => {
    const model: ModelInspection = {
      id: 1,
      name: "CartModel",
      status: "active",
      createdAt: 0,
      evaluationCount: 1,
      commitCount: 1,
      scheduled: false,
      evaluating: false,
      hasTerminalError: false,
      input: undefined,
      queuedInputCount: 0,
      output: null,
      hooks: [
        { index: 0, kind: "state", value: [], queuedCount: 0, locked: false },
        { index: 1, kind: "state", value: 42, queuedCount: 0, locked: false },
        { index: 2, kind: "effect", dependencies: [], hasActiveCleanup: false, executionCount: 1 },
      ],
      ports: { endpoints: [], snapshots: [] },
      observerModelIds: [],
    };

    const { container, unmount } = render(
      <ModelInspectorPanel
        detail={{ found: true, live: true, model }}
        hookNamesByModel={hookNamesByModel}
        evaluations={[]}
        onSelectModel={vi.fn()}
        onTraceOperation={vi.fn()}
      />,
    );
    try {
      expect(container.querySelector('[data-testid="hook-name-0"]')?.textContent).toBe("items");
      expect(container.querySelector('[data-testid="hook-name-1"]')?.textContent).toBe("first.count");
      expect(container.querySelector('[data-testid="hook-name-2"]')).toBeNull();
      expect(container.querySelector('[data-testid="hook-item-0"]')?.textContent).toContain("[0]");
      expect(container.querySelector('[data-testid="hook-item-0"]')?.textContent).toContain("useState");
    } finally {
      unmount();
    }
  });

  it("TimelinePanel, SignalsTransactionsPanel, RelationshipGraphPanel, and describeExecutionCause include Hook names and fall back cleanly", () => {
    const cause = {
      kind: "state-update" as const,
      operationId: 10,
      modelId: 1,
      hookIndex: 0,
      hookKind: "state" as const,
    };
    expect(describeExecutionCause(cause, hookNamesByModel)).toBe("state[0] (items)");
    expect(describeExecutionCause(cause)).toBe("state[0]");

    const events: readonly InspectionEvent[] = [
      {
        sequence: 1,
        timestamp: 100,
        runtimeId: "rt-1",
        operationId: 10,
        modelId: 1,
        causes: [cause],
        type: "state-enqueued",
        hookIndex: 0,
        hookKind: "state",
        payload: [],
        disposition: "queued",
      },
    ];

    const tl = render(
      <TimelinePanel
        events={events}
        drops={[]}
        hookNamesByModel={hookNamesByModel}
        category="all"
        sourceFilter=""
        search=""
        onlySelectedModel={false}
        selectedModelId={1}
        selectedSequence={1}
        onCategoryChange={vi.fn()}
        onSourceFilterChange={vi.fn()}
        onSearchChange={vi.fn()}
        onOnlySelectedModelChange={vi.fn()}
        onSelectEvent={vi.fn()}
        onSelectModel={vi.fn()}
        onTraceOperation={vi.fn()}
      />,
    );
    try {
      expect(tl.container.textContent).toContain("state[0] (items)");
    } finally {
      tl.unmount();
    }

    const transactions: readonly TransactionRecord[] = [
      {
        transactionKey: 1,
        rootTransactionKey: 1,
        ownerModelId: 1,
        operationId: 20,
        status: "committed",
        nested: false,
        timestamp: 10,
        lockedStates: [{ modelId: 1, hookIndex: 0 }],
        stagedChanges: [],
        committedChanges: [{ modelId: 1, hookIndex: 0, previousValue: 0, nextValue: 1 }],
        participantModelIds: [1],
      },
    ];
    const txView = render(
      <SignalsTransactionsPanel
        subTab="transactions"
        signals={[]}
        transactions={transactions}
        hookNamesByModel={hookNamesByModel}
        onSubTabChange={vi.fn()}
        onSelectModel={vi.fn()}
        onTraceOperation={vi.fn()}
      />,
    );
    try {
      expect(txView.container.textContent).toContain("Model#1[0] (items)");
    } finally {
      txView.unmount();
    }

    const graph: RelationshipGraph = {
      models: [
        {
          id: 1,
          name: "CartModel",
          status: "active",
          createdAt: 0,
          evaluationCount: 1,
          commitCount: 1,
          scheduled: false,
          evaluating: false,
          hasTerminalError: false,
        },
      ],
      relations: [
        {
          kind: "external-store",
          consumerModelId: 1,
          hookIndex: 1,
          subscribed: true,
        },
      ],
    };
    const relView = render(
      <RelationshipGraphPanel
        graph={graph}
        hookNamesByModel={hookNamesByModel}
        selectedModelId={1}
        neighborhoodOnly={false}
        enabledKinds={["external-store"]}
        showActivityOverlay={false}
        recentActivity={deriveRecentActivity([], [], hookNamesByModel)}
        onSelectModel={vi.fn()}
        onOpenInInspector={vi.fn()}
        onNeighborhoodOnlyChange={vi.fn()}
        onToggleKind={vi.fn()}
        onShowActivityOverlayChange={vi.fn()}
        onTraceOperation={vi.fn()}
      />,
    );
    try {
      expect(relView.container.textContent).toContain("useSyncExternalStore[1] (first.count)");
    } finally {
      relView.unmount();
    }
  });
});
