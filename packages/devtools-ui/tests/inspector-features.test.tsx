// @vitest-environment jsdom
import { createRoot } from "react-dom/client";
import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  DiagnosticsSummary,
  DispatchSignalResult,
  ModelInspection,
  RecordedModelSummary,
  SignalInvocationRecord,
  ValueHistoryResult,
} from "behavon/inspector";
import { DiagnosticsPanel } from "../src/client/components/DiagnosticsPanel.js";
import { ModelInspectorPanel } from "../src/client/components/ModelInspectorPanel.js";
import { TimelinePanel } from "../src/client/components/TimelinePanel.js";
import type { WatchHistoryQuery } from "../src/client/components/WatchHistory.js";
import { WatchHistory } from "../src/client/components/WatchHistory.js";
import { layoutSessionTimeline } from "../src/client/layout/session-timeline-layout.js";
import { collectSearchMatchPaths } from "../src/client/components/ValueTreeView.js";

let mountedRoot: ReturnType<typeof createRoot> | null = null;
let mountedContainer: HTMLDivElement | null = null;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
  if (mountedRoot !== null) {
    act(() => {
      mountedRoot!.unmount();
    });
    mountedRoot = null;
  }
  if (mountedContainer !== null) {
    mountedContainer.remove();
    mountedContainer = null;
  }
});

function mount(element: React.ReactElement): HTMLDivElement {
  const container = document.createElement("div");
  document.body.appendChild(container);
  mountedContainer = container;
  mountedRoot = createRoot(container);
  act(() => {
    mountedRoot!.render(element);
  });
  return container;
}

describe("DevTools UI FEAT-008..016", () => {
  it("BUG-245: session changes reset diff and drawers while polls retain diff", async () => {
    const dispatch = Promise.withResolvers<DispatchSignalResult>();
    const render = (session: string, count: number) => <ModelInspectorPanel
      historySessionId={session}
      detail={{ found: true, live: true, model: {
        id: 1, name: "Counter", status: "active", createdAt: 1, evaluationCount: count, commitCount: count,
        scheduled: false, evaluating: false, hasTerminalError: false, input: null, queuedInputCount: 0,
        output: { count }, objectIds: { output: 1 }, hooks: [],
        ports: { endpoints: [{ name: "go", signalRegistrations: 1, slotRegistrations: 0, exported: true }], snapshots: [] }, observerModelIds: [],
      } }} evaluations={[]} onSelectModel={() => {}} onTraceOperation={() => {}}
      canDispatch onDispatchSignal={() => dispatch.promise}
      onInspectObject={async () => { throw new Error("old session error"); }} />;
    const container = mount(render("A", 1));
    act(() => mountedRoot!.render(render("A", 2)));
    expect(container.querySelector('[data-testid="toggle-diff-btn"]')?.textContent).toContain("Diff (1)");
    await act(async () => container.querySelector<HTMLButtonElement>('[data-testid="live-handle-1"]')!.click());
    expect(container.textContent).toContain("old session error");
    await act(async () => container.querySelector<HTMLButtonElement>('[data-testid="dispatch-row-go"] button')!.click());
    expect(container.textContent).toContain("Dispatching…");
    act(() => mountedRoot!.render(render("B", 3)));
    expect(container.querySelector('[data-testid="toggle-diff-btn"]')?.textContent).toContain("Diff (0)");
    expect(container.textContent).not.toContain("old session error");
    await act(async () => dispatch.resolve({ ok: true, modelId: 1, signal: "go", operationId: 99 }));
    expect(container.textContent).not.toContain("Trace Impact");
    expect(container.textContent).not.toContain("Dispatching…");
    act(() => mountedRoot!.render(render("B", 4)));
    act(() => mountedRoot!.render(render("B", 4)));
    expect(container.querySelector('[data-testid="toggle-diff-btn"]')?.textContent).toContain("Diff (1)");
    act(() => mountedRoot!.render(render("A", 2)));
    expect(container.querySelector('[data-testid="toggle-diff-btn"]')?.textContent).toContain("Diff (0)");
  });

  it("REVIEW-205: replaces history pages without skipping change 201 and resets the range on Apply", async () => {
    const query: WatchHistoryQuery = async ({ fromSequence = 1 }) => ({
      modelId: 1, modelName: "Account", path: "output.balance",
      rows: Array.from({ length: fromSequence === 1 ? 200 : fromSequence === 201 ? 1 : 0 }, (_, i) => ({
        sequence: fromSequence + i, operationId: fromSequence + i, timestamp: i, evaluationOperationId: fromSequence + i,
        previous: i, value: i + 1, status: "value" as const,
      })),
      matchingRowCount: fromSequence === 1 ? 201 : fromSequence === 201 ? 1 : 0,
      truncated: fromSequence === 1, undecidedCommitCount: 0,
      scanned: { commitCount: 201, firstSequence: fromSequence, lastSequence: 201 },
      completeness: { complete: true, drops: [], recordingIntervals: [], valuesCaptured: true, offline: false },
    });
    const container = mount(<WatchHistory modelId={1} path="output.balance" query={query} onTraceOperation={() => {}} />);
    const click = async (label: string) => {
      const button = [...container.querySelectorAll("button")].find((b) => b.textContent === label);
      expect(button, label).toBeDefined();
      await act(async () => button!.click());
    };
    await click("History");
    expect(container.querySelectorAll("tbody tr")).toHaveLength(200);
    await click("Next page");
    expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(container.querySelector("tbody")?.textContent).toContain("#201");
    expect(container.textContent).toContain("oldest · sequences 201–201");
    expect([...container.querySelectorAll("button")].find((b) => b.textContent === "Next page")?.disabled).toBe(true);
    await click("First page");
    await click("Next page");
    await click("Apply");
    expect(container.querySelectorAll("tbody tr")).toHaveLength(200);
  });

  it("REVIEW-205: ignores reversed responses, keeps the condition on the next page and handles an empty end", async () => {
    const response = (sequence?: number, truncated = false): ValueHistoryResult => ({
      modelId: 1, modelName: "Account", path: "output.balance",
      rows: sequence === undefined ? [] : [{ sequence, operationId: sequence, timestamp: 1, evaluationOperationId: sequence, previous: 0, value: sequence, status: "value" }],
      matchingRowCount: truncated ? 201 : sequence === undefined ? 0 : 1, truncated, undecidedCommitCount: 0,
      scanned: { commitCount: 201 },
      completeness: { complete: false, drops: [], recordingIntervals: [], valuesCaptured: true, offline: false },
    });
    const old = Promise.withResolvers<ValueHistoryResult>();
    const current = Promise.withResolvers<ValueHistoryResult>();
    let calls = 0;
    const query: WatchHistoryQuery = async (options) => {
      if (++calls === 1) return old.promise;
      if (calls === 2) return current.promise;
      // A wrong cursor or lost condition would return the original page again.
      return options.fromSequence === 201 && options.where?.value === 0 ? response() : response(200, true);
    };
    const container = mount(<WatchHistory modelId={1} path="output.balance" query={query} onTraceOperation={() => {}} />);
    await act(async () => container.querySelector<HTMLButtonElement>("button")!.click());
    container.querySelector("select")!.value = ">";
    container.querySelector("input")!.value = "0";
    await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    await act(async () => current.resolve(response(200, true)));
    await act(async () => old.resolve(response(1)));
    expect(container.querySelector("tbody")?.textContent).toContain("#200");
    expect(container.querySelector("tbody")?.textContent).not.toContain("#1");
    await act(async () => [...container.querySelectorAll("button")].find((b) => b.textContent === "Next page")!.click());
    expect(container.querySelectorAll("tbody tr")).toHaveLength(0);
    expect(container.textContent).toContain("Incomplete recording");
    expect([...container.querySelectorAll("button")].find((b) => b.textContent === "Next page")?.disabled).toBe(true);
  });

  it("BUG-245/REVIEW-205: a late history page cannot replace the new session's history", async () => {
    const old = Promise.withResolvers<ValueHistoryResult>();
    const result = (sequence: number): ValueHistoryResult => ({
      modelId: 1, modelName: "Account", path: "output.balance",
      rows: [{ sequence, operationId: sequence, timestamp: 1, evaluationOperationId: sequence, previous: 0, value: sequence, status: "value" }],
      matchingRowCount: 1, truncated: false, undecidedCommitCount: 0, scanned: { commitCount: 1 },
      completeness: { complete: true, drops: [], recordingIntervals: [], valuesCaptured: true, offline: false },
    });
    const render = (session: string) => <ModelInspectorPanel historySessionId={session}
      detail={{ found: true, live: true, model: {
        id: 1, name: "Account", status: "active", createdAt: 1, evaluationCount: 1, commitCount: 1,
        scheduled: false, evaluating: false, hasTerminalError: false, input: null, queuedInputCount: 0,
        output: { balance: 0 }, hooks: [], ports: { endpoints: [], snapshots: [] }, observerModelIds: [],
      } }} evaluations={[]} watchedPaths={["output.balance"]} onToggleWatch={() => {}}
      onValueHistory={session === "A" ? () => old.promise : async () => result(201)}
      onSelectModel={() => {}} onTraceOperation={() => {}} />;
    const container = mount(render("A"));
    const open = () => act(async () => [...container.querySelectorAll("button")].find((b) => b.textContent === "History")!.click());
    await open();
    act(() => mountedRoot!.render(render("B")));
    expect(container.querySelector(".watch-history")).toBeNull();
    await open();
    await act(async () => old.resolve(result(1)));
    expect(container.querySelector("tbody")?.textContent).toContain("#201");
    expect(container.querySelector("tbody")?.textContent).not.toContain("#1");
  });

  it("FEAT-055: Watch history queries on demand, reports undecided commits and traces the first match", async () => {
    const model: ModelInspection = {
      id: 1, name: "Account", status: "active", createdAt: 100, evaluationCount: 2, commitCount: 2,
      scheduled: false, evaluating: false, hasTerminalError: false, input: null, queuedInputCount: 0,
      output: { balance: -20 }, hooks: [], ports: { endpoints: [], snapshots: [] }, observerModelIds: [],
    };
    const result = {
      modelId: 1, modelName: "Account", path: "output.balance",
      rows: [{ sequence: 4, operationId: 9, previous: 40, value: -20, status: "value" }],
      matchingRowCount: 1, truncated: false, undecidedCommitCount: 1,
      scanned: { commitCount: 2 }, completeness: { complete: true, valuesCaptured: true },
    };
    const query = vi.fn().mockResolvedValue(result);
    const trace = vi.fn();
    const container = mount(
      <ModelInspectorPanel
        detail={{ found: true, live: true, model }}
        evaluations={[]}
        watchedPaths={["output.balance"]}
        onToggleWatch={vi.fn()}
        onValueHistory={query}
        onSelectModel={vi.fn()}
        onTraceOperation={trace}
      />,
    );
    expect(query).not.toHaveBeenCalled();
    const button = [...container.querySelectorAll("button")].find((item) => item.textContent === "History")!;
    await act(async () => button.click());
    expect(query).toHaveBeenCalledWith({ modelId: 1, path: "output.balance" });
    const history = container.querySelector(".watch-history")!;
    expect(history.querySelector("tbody")?.textContent).toContain("40-20");
    history.querySelector("select")!.value = "<";
    history.querySelector("input")!.value = "-30";
    const apply = history.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    await act(async () => apply.click());
    expect(query).toHaveBeenLastCalledWith({ modelId: 1, path: "output.balance", where: { op: "<", value: -30 } });
    expect(history.textContent).toContain("Undecided commits 1");
    expect(history.textContent).toContain("Match unknown");
    history.querySelector("input")!.value = "0";
    query.mockResolvedValueOnce({ ...result, firstMatch: { sequence: 4, operationId: 9, value: -20 } });
    await act(async () => apply.click());
    act(() => history.querySelector<HTMLButtonElement>("p button")!.click());
    expect(trace).toHaveBeenCalledWith(9, "backward");
    history.querySelector("input")!.value = "{}";
    await act(async () => apply.click());
    expect(query).toHaveBeenCalledTimes(3);
    expect(history.querySelector('[role="alert"]')).not.toBeNull();
  });

  describe("REVIEW-196: Watch history conclusions", () => {
    const phrases = ["No match", "Match unknown", "Incomplete recording", "Values not captured"];
    const response = (completeness: Partial<ValueHistoryResult["completeness"]> = {}): ValueHistoryResult => ({
      modelId: 1, modelName: "Account", path: "output.balance",
      rows: [], matchingRowCount: 0, truncated: false, undecidedCommitCount: 0,
      scanned: { commitCount: 2, firstSequence: 1, lastSequence: 4 },
      completeness: {
        complete: true, drops: [], recordingIntervals: [], valuesCaptured: true, offline: false, ...completeness,
      },
    });

    async function openHistory(query: WatchHistoryQuery) {
      const container = mount(
        <ModelInspectorPanel
          detail={{
            found: true, live: true, model: {
              id: 1, name: "Account", status: "active", createdAt: 100, evaluationCount: 2, commitCount: 2,
              scheduled: false, evaluating: false, hasTerminalError: false, input: null, queuedInputCount: 0,
              output: { balance: 20 }, hooks: [], ports: { endpoints: [], snapshots: [] }, observerModelIds: [],
            },
          }}
          evaluations={[]}
          watchedPaths={["output.balance"]}
          onToggleWatch={vi.fn()}
          onValueHistory={query}
          onSelectModel={vi.fn()}
          onTraceOperation={vi.fn()}
        />,
      );
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === "History")!;
      await act(async () => button.click());
      const history = container.querySelector(".watch-history")!;
      history.querySelector("select")!.value = "<";
      history.querySelector("input")!.value = "0";
      return {
        history,
        apply: () => act(async () => history.querySelector<HTMLButtonElement>('button[type="submit"]')!.click()),
        shown: () => phrases.filter((phrase) => history.textContent!.includes(phrase)),
      };
    }

    it("separates no match from recording gaps", async () => {
      const query = vi.fn<WatchHistoryQuery>().mockResolvedValue(response());
      const { apply, shown } = await openHistory(query);
      for (const [completeness, expected] of [
        [{}, ["No match"]],
        [{ complete: false }, ["Match unknown", "Incomplete recording"]],
        [{ complete: false, valuesCaptured: false }, ["Match unknown", "Incomplete recording", "Values not captured"]],
        [{}, ["No match"]],
      ] as const) {
        query.mockResolvedValueOnce(response(completeness));
        await apply();
        expect(shown()).toEqual(expected);
      }
    });

    it("drops the previous conclusion while loading and after a failure", async () => {
      const query = vi.fn<WatchHistoryQuery>().mockResolvedValue(response());
      const { history, apply, shown } = await openHistory(query);
      await apply();
      expect(shown()).toEqual(["No match"]);
      const pending = Promise.withResolvers<ValueHistoryResult>();
      query.mockReturnValueOnce(pending.promise);
      await apply();
      expect(history.querySelector('[role="status"]')).not.toBeNull();
      expect(shown()).toEqual([]);
      await act(async () => pending.reject(new Error("bridge closed")));
      expect(history.querySelector('[role="status"]')).toBeNull();
      expect(history.querySelector('[role="alert"]')?.textContent).toBe("bridge closed");
      expect(shown()).toEqual([]);
    });

    it("keeps an observed match next to the incomplete recording notice", async () => {
      const query = vi.fn<WatchHistoryQuery>().mockResolvedValue({
        ...response({ complete: false }), firstMatch: { sequence: 4, operationId: 9, value: -20 },
      });
      const { history, apply, shown } = await openHistory(query);
      await apply();
      expect(history.textContent).toContain("First observed match #4 -20");
      expect(shown()).toEqual(["Incomplete recording"]);
    });
  });

  it("FEAT-014: layoutSessionTimeline handles open-ended, pre-attach, left-clamped, and 0ms lifetimes", () => {
    const models: RecordedModelSummary[] = [
      {
        id: 1,
        name: "PreAttachModel",
        status: "active",
        createdAt: 50,
        evaluationCount: 1,
        commitCount: 1,
        scheduled: false,
        evaluating: false,
        hasTerminalError: false,
        discoveredBeforeAttach: true,
      },
      {
        id: 2,
        name: "InstantDisposed",
        status: "disposed",
        createdAt: 150,
        disposedAt: 150,
        lifetimeMs: 0,
        evaluationCount: 1,
        commitCount: 1,
        scheduled: false,
        evaluating: false,
        hasTerminalError: false,
        discoveredBeforeAttach: false,
      },
      {
        id: 3,
        name: "EarlierCreated",
        status: "disposed",
        createdAt: 10,
        disposedAt: 180,
        lifetimeMs: 170,
        evaluationCount: 2,
        commitCount: 2,
        scheduled: false,
        evaluating: false,
        hasTerminalError: false,
        discoveredBeforeAttach: false,
      },
    ];
    const signals: SignalInvocationRecord[] = [
      {
        operationId: 9,
        modelId: 1,
        signal: "tick",
        timestamp: 160,
        args: [1],
        status: "completed",
        durationMs: 0.4,
        deliveries: [],
        nestedSignals: [],
      },
    ];

    const layout = layoutSessionTimeline({
      models,
      watchedSignals: signals,
      windowStartMs: 100,
      windowEndMs: 200,
      width: 600,
    });

    const pre = layout.lifecycleBars.find((b) => b.modelId === 1)!;
    expect(pre.openEnded).toBe(true);
    expect(pre.preAttach).toBe(true);
    expect(pre.clippedLeft).toBe(true);
    expect(pre.x).toBe(layout.plotLeft);
    expect(Number.isNaN(pre.width)).toBe(false);

    const instant = layout.lifecycleBars.find((b) => b.modelId === 2)!;
    expect(instant.openEnded).toBe(false);
    expect(instant.width).toBeGreaterThanOrEqual(4);

    const earlier = layout.lifecycleBars.find((b) => b.modelId === 3)!;
    expect(earlier.clippedLeft).toBe(true);
    expect(earlier.x).toBe(layout.plotLeft);

    expect(layout.signalMarkers).toHaveLength(1);
    expect(layout.signalMarkers[0]?.x).toBeGreaterThan(layout.plotLeft);
  });

  it("FEAT-008, FEAT-009, FEAT-012: ModelInspectorPanel preserves diff across polls, supports data search/watch, and renders machine rules", () => {
    const baseModel = (count: number, commitCount: number): ModelInspection => ({
      id: 1,
      name: "DemoModel",
      status: "active",
      createdAt: 100,
      evaluationCount: commitCount,
      commitCount,
      scheduled: false,
      evaluating: false,
      hasTerminalError: false,
      input: { mode: "a" },
      queuedInputCount: 0,
      output: { count, deep: { needleKey: "findMeValue" } },
      hooks: [
        { index: 0, kind: "state", value: { nestedCount: count }, queuedCount: 0, locked: false },
        {
          index: 1,
          kind: "machine",
          machineName: "orderFlow",
          term: "idle",
          ruleCount: 2,
          moduleNames: [],
          traceEnabled: false,
          rules: [
            { label: "go", lhs: "idle", rhs: "running", conditional: false },
            { label: "guarded", lhs: "idle", rhs: "done", conditional: true },
          ],
          candidates: [
            { ruleLabel: "go", path: [], bindings: {}, conditional: false, conditionEvaluated: false },
            { ruleLabel: "guarded", path: [], bindings: {}, conditional: true, conditionEvaluated: false },
          ],
          candidatesTruncated: false,
        },
      ],
      ports: { endpoints: [], snapshots: [] },
      observerModelIds: [],
    });

    const container = mount(
      <ModelInspectorPanel
        detail={{ found: true, live: true, model: baseModel(1, 1) }}
        evaluations={[]}
        onSelectModel={() => {}}
        onTraceOperation={() => {}}
      />,
    );

    // Advance commitCount -> diff detected
    act(() => {
      mountedRoot!.render(
        <ModelInspectorPanel
          detail={{ found: true, live: true, model: baseModel(2, 2) }}
          evaluations={[]}
          onSelectModel={() => {}}
          onTraceOperation={() => {}}
        />,
      );
    });
    expect(container.querySelector('[data-testid="toggle-diff-btn"]')?.textContent).toContain("Diff (2)");

    // Simulate 1.5s poll with new object reference but SAME commitCount -> diff must persist!
    act(() => {
      mountedRoot!.render(
        <ModelInspectorPanel
          detail={{ found: true, live: true, model: baseModel(2, 2) }}
          evaluations={[]}
          onSelectModel={() => {}}
          onTraceOperation={() => {}}
        />,
      );
    });
    expect(container.querySelector('[data-testid="toggle-diff-btn"]')?.textContent).toContain("Diff (2)");

    // Data Search auto-expands and finds deep value
    const searchInput = container.querySelector<HTMLInputElement>('input[aria-label="Search model data"]')!;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(searchInput, "findMeValue");
      searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.querySelector('[data-testid="data-search-count"]')?.textContent).toContain("1 matches");

    // Watch pin button adds path to Watch Expressions panel
    const watchBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Watch output.count"]');
    expect(watchBtn).not.toBeNull();
    act(() => {
      watchBtn!.click();
    });
    expect(container.querySelector('[data-testid="watch-expressions-panel"]')?.textContent).toContain("output.count");

    // Machine Rules & Diagram collapsible view
    const machineBtn = [...container.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Rules & Diagram"),
    );
    expect(machineBtn).not.toBeNull();
    act(() => {
      machineBtn!.click();
    });
    const machineBox = container.querySelector('[data-testid="machine-details-1"]');
    expect(machineBox?.textContent).toContain("guarded");
    expect(machineBox?.textContent).toContain("crl (cond not evaluated)");
    expect(machineBox?.textContent).toContain("trace: true");
  });

  it("FEAT-049: renders a rules Hook with bindings and fact counts", () => {
    const onSelectModel = vi.fn();
    const container = mount(
      <ModelInspectorPanel
        detail={{ found: true, live: true, model: {
          id: 1, name: "Guard", status: "active", createdAt: 0, evaluationCount: 1, commitCount: 1,
          scheduled: false, evaluating: false, hasTerminalError: false, input: undefined, queuedInputCount: 0, output: undefined,
          hooks: [{
            index: 0,
            kind: "rules",
            signals: { failure: { sourceModelId: 2, signal: "failed" }, lock: null },
            rules: { recent: { facts: {
              hits: { kind: "take", input: "failure", count: 2, max: 5, within: 100, itemCount: 3, items: [{ at: 12, value: "x" }] },
              total: { kind: "fold", inputs: ["failure"], state: { sum: 41 } },
            } } },
            decisions: { act: ["recent"] },
            clock: { custom: true, last: 99 },
          }],
          ports: { endpoints: [], snapshots: [] }, observerModelIds: [],
        } }}
        evaluations={[]}
        onSelectModel={onSelectModel}
        onTraceOperation={() => {}}
      />,
    );
    const section = container.querySelector('[data-testid="rules-details-0"]')!;
    const row = (name: string) => section.querySelector(`[data-testid="rules-input-${name}"]`)!;
    expect(row("failure").textContent).toContain("Model #2.failed");
    expect(row("lock").textContent).toContain("off");
    expect(row("lock").querySelector("button")).toBeNull();
    expect(section.textContent).toContain("3 / 5 items");
    expect(section.textContent).toContain("needs 2");
    expect(section.textContent).toContain("within 100");
    expect(section.textContent).toContain("41");
    expect(section.textContent).toContain("act");
    expect(section.textContent).toContain("last read: 99");
    expect(section.textContent).toContain("next Hook slot");
    act(() => {
      row("failure").querySelector("button")!.click();
    });
    expect(onSelectModel).toHaveBeenCalledWith(2);
  });

  it("FEAT-010: DiagnosticsPanel renders rankings, duplicate connections, and truncated badge", () => {
    const onSelectModel = vi.fn();
    const onTraceOperation = vi.fn();
    const summary: DiagnosticsSummary = {
      generatedAt: 1000,
      windowed: true,
      truncated: true,
      droppedEventCount: 12,
      totalEvaluations: 5,
      totalWastedCommits: 2,
      totalRetries: 1,
      totalErrors: 0,
      totalSignalInvocations: 4,
      slowModels: [
        {
          modelId: 3,
          modelName: "HeavyModel",
          status: "active",
          evaluationCount: 3,
          commitCount: 3,
          wastedCommitCount: 2,
          discardCount: 0,
          retryCount: 1,
          errorCount: 0,
          totalDurationMs: 14.5,
          averageDurationMs: 4.83,
          maxDurationMs: 8.0,
          lastOperationId: 42,
        },
      ],
      wastedModels: [],
      errorModels: [],
      retryModels: [],
      duplicateConnections: [
        {
          sourceModelId: 1,
          sourceModelName: "Src",
          signal: "fire",
          destinationModelId: 2,
          destinationModelName: "Dst",
          slot: "onFire",
          count: 2,
          connectionIds: [10, 11],
        },
      ],
      topSignals: [],
    };

    const container = mount(
      <DiagnosticsPanel
        summary={summary}
        onSelectModel={onSelectModel}
        onTraceOperation={onTraceOperation}
      />,
    );

    expect(container.querySelector('[data-testid="diagnostics-truncated-badge"]')?.textContent).toContain("12 dropped");
    expect(container.querySelector('[data-testid="diagnostics-duplicate-connections"]')?.textContent).toContain("×2");
    const dagBtn = container.querySelector<HTMLButtonElement>('[data-testid="diagnostics-slow-models"] .trace-btn');
    act(() => {
      dagBtn!.click();
    });
    expect(onTraceOperation).toHaveBeenCalledWith(42, "backward");
  });

  it("FEAT-016: TimelinePanel exposes Focus Window and disables Buffer Config editing in offline sessions", () => {
    const onSetFocusWindow = vi.fn();
    const onConfigureCollector = vi.fn();
    const container = mount(
      <TimelinePanel
        events={[]}
        drops={[]}
        models={[]}
        signals={[]}
        category="all"
        sourceFilter=""
        search=""
        onlySelectedModel={false}
        selectedModelId={null}
        selectedSequence={null}
        activeSession={{
          sessionId: "offline-1",
          kind: "offline",
          runtimeId: "r1",
          connected: false,
          createdAt: 100,
          status: {
            runtimeId: "r1",
            connected: false,
            paused: false,
            activeModelCount: 0,
            disposedModelCount: 0,
            bufferedEventCount: 0,
            droppedEventCount: 0,
            maxEvents: 500,
            maxDepth: 6,
            captureValues: true,
          },
        }}
        onCategoryChange={() => {}}
        onSourceFilterChange={() => {}}
        onSearchChange={() => {}}
        onOnlySelectedModelChange={() => {}}
        onSelectEvent={() => {}}
        onSelectModel={() => {}}
        onTraceOperation={() => {}}
        onSetFocusWindow={onSetFocusWindow}
        onConfigureCollector={onConfigureCollector}
      />,
    );

    expect(container.querySelector('[data-testid="focus-window-controls"]')).not.toBeNull();
    const cfgBtn = container.querySelector<HTMLButtonElement>('[data-testid="toggle-buffer-config-btn"]')!;
    act(() => {
      cfgBtn.click();
    });
    const popover = container.querySelector('[data-testid="buffer-config-popover"]')!;
    expect(popover.textContent).toContain("Read-only in offline session");
    const numberInputs = Array.from(popover.querySelectorAll<HTMLInputElement>("input[type='number']"));
    expect(numberInputs).toHaveLength(2);
    expect(numberInputs.map((input) => input.disabled)).toEqual([true, true]);
    expect(Array.from(popover.querySelectorAll("button")).some((b) => b.textContent?.includes("Save Policy"))).toBe(false);
  });
});

describe("REVIEW-126: TimelinePanel rejects invalid buffer policy and focus window input", () => {
  const setInputValue = (input: HTMLInputElement, value: string) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const clickButton = (root: ParentNode, label: string) => {
    const button = Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find(
      (b) => b.textContent?.trim() === label,
    )!;
    act(() => {
      button.click();
    });
  };
  const renderLive = (onConfigureCollector: () => void, onSetFocusWindow: () => void) =>
    mount(
      <TimelinePanel
        events={[]}
        drops={[]}
        models={[]}
        signals={[]}
        category="all"
        sourceFilter=""
        search=""
        onlySelectedModel={false}
        selectedModelId={null}
        selectedSequence={null}
        activeSession={{
          sessionId: "live-1",
          kind: "live",
          runtimeId: "r1",
          connected: true,
          createdAt: 100,
          status: {
            runtimeId: "r1",
            connected: true,
            paused: false,
            activeModelCount: 0,
            disposedModelCount: 0,
            bufferedEventCount: 0,
            droppedEventCount: 0,
            maxEvents: 500,
            maxDepth: 6,
            captureValues: true,
          },
        }}
        onCategoryChange={() => {}}
        onSourceFilterChange={() => {}}
        onSearchChange={() => {}}
        onOnlySelectedModelChange={() => {}}
        onSelectEvent={() => {}}
        onSelectModel={() => {}}
        onTraceOperation={() => {}}
        onSetFocusWindow={onSetFocusWindow}
        onConfigureCollector={onConfigureCollector}
      />,
    );
  const openPopover = (container: HTMLElement) => {
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="toggle-buffer-config-btn"]')!.click();
    });
    return container.querySelector<HTMLElement>('[data-testid="buffer-config-popover"]')!;
  };

  it.each([
    ["maxEvents", "0"],
    ["maxEvents", "1.5"],
    ["maxEvents", "200000"],
    ["maxDepth", "0"],
    ["maxDepth", "1.5"],
    ["maxDepth", "33"],
  ])("does not save when %s is %s, keeps the popover open, and shows the allowed range", (field, value) => {
    const onConfigureCollector = vi.fn();
    const container = renderLive(onConfigureCollector, vi.fn());
    const popover = openPopover(container);
    const input = popover.querySelector<HTMLInputElement>(`input[aria-label="${field}"]`)!;
    setInputValue(input, value);
    clickButton(popover, "Save Policy");
    expect(onConfigureCollector).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="buffer-config-popover"]')).not.toBeNull();
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const alert = container.querySelector('[data-testid="buffer-config-popover"] [role="alert"]')!;
    expect(alert.textContent).toContain(field === "maxEvents" ? "1 to 100000" : "1 to 32");
  });

  it("saves valid values and closes the popover", () => {
    const onConfigureCollector = vi.fn();
    const container = renderLive(onConfigureCollector, vi.fn());
    const popover = openPopover(container);
    setInputValue(popover.querySelector<HTMLInputElement>('input[aria-label="maxEvents"]')!, "100000");
    setInputValue(popover.querySelector<HTMLInputElement>('input[aria-label="maxDepth"]')!, "32");
    clickButton(popover, "Save Policy");
    expect(onConfigureCollector).toHaveBeenCalledWith({ maxEvents: 100000, maxDepth: 32 });
    expect(container.querySelector('[data-testid="buffer-config-popover"]')).toBeNull();
  });

  it.each([
    ["9", "3"],
    ["0", ""],
    ["1.5", ""],
  ])("does not apply the focus window from %s to %s and shows a notice", (from, to) => {
    const onSetFocusWindow = vi.fn();
    const container = renderLive(vi.fn(), onSetFocusWindow);
    setInputValue(container.querySelector<HTMLInputElement>('input[aria-label="Focus from sequence"]')!, from);
    setInputValue(container.querySelector<HTMLInputElement>('input[aria-label="Focus to sequence"]')!, to);
    clickButton(container, "Apply");
    expect(onSetFocusWindow).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="focus-window-error"]')?.getAttribute("role")).toBe("alert");
  });

  it("applies a valid focus window and treats an empty field as no limit", () => {
    const onSetFocusWindow = vi.fn();
    const container = renderLive(vi.fn(), onSetFocusWindow);
    setInputValue(container.querySelector<HTMLInputElement>('input[aria-label="Focus from sequence"]')!, "3");
    clickButton(container, "Apply");
    expect(onSetFocusWindow).toHaveBeenCalledWith(3, null);
    expect(container.querySelector('[data-testid="focus-window-error"]')).toBeNull();
  });
});

describe("BUG-157: data search does not match array indices", () => {
  it("matches a numeric object key but not an array or TypedArray index", () => {
    const value = {
      list: [7, 8],
      typed: { __behavonInspect__: "TypedArray", type: "Uint8Array", length: 1, items: [9] },
      keyed: { "0": "z" },
    };
    const { matched } = collectSearchMatchPaths(value, "output", "0");
    expect([...matched].sort()).toEqual(['output.keyed["0"]']);
  });

  it("matches what a sentinel row shows, not its internal field names", () => {
    const value = {
      big: { __behavonInspect__: "BigInt", value: "5" },
      nan: { __behavonInspect__: "Number", value: "NaN" },
      fn: { __behavonInspect__: "Function", name: "go" },
      when: { __behavonInspect__: "Date", iso: "2026-01-01T00:00:00.000Z" },
      err: { __behavonInspect__: "Error", name: "TypeError", message: "bad", stack: "at secretFrame" },
      cut: [1, { __behavonInspect__: "Truncated", remaining: 3 }],
      map: { __behavonInspect__: "Map", size: 1, entries: [["k", "mapItem"]] },
    };
    for (const word of ["value", "name", "behavon", "iso", "remaining", "secretFrame"]) {
      expect([...collectSearchMatchPaths(value, "output", word).matched]).toEqual([]);
    }
    expect([...collectSearchMatchPaths(value, "output", "5n").matched]).toEqual(["output.big"]);
    expect([...collectSearchMatchPaths(value, "output", "ƒ go()").matched]).toEqual(["output.fn"]);
    expect([...collectSearchMatchPaths(value, "output", "Date(").matched]).toEqual(["output.when"]);
    expect([...collectSearchMatchPaths(value, "output", "TypeError: bad").matched]).toEqual(["output.err"]);
    expect([...collectSearchMatchPaths(value, "output", "mapItem").matched]).toEqual(["output.map.entries[0][1]"]);
  });
});

describe("BUG-159: diff rows render values like the value tree", () => {
  it("shows NaN, bigint, and undefined instead of raw sentinel JSON", () => {
    const model = (output: unknown, commitCount: number): ModelInspection => ({
      id: 1,
      name: "DiffModel",
      status: "active",
      createdAt: 100,
      evaluationCount: commitCount,
      commitCount,
      scheduled: false,
      evaluating: false,
      hasTerminalError: false,
      input: undefined,
      queuedInputCount: 0,
      output,
      hooks: [],
      ports: { endpoints: [], snapshots: [] },
      observerModelIds: [],
    });
    const render = (m: ModelInspection) => (
      <ModelInspectorPanel
        detail={{ found: true, live: true, model: m }}
        evaluations={[]}
        onSelectModel={() => {}}
        onTraceOperation={() => {}}
      />
    );
    const container = mount(render(model({
      x: 1,
      big: { __behavonInspect__: "BigInt", value: "5" },
      gone: 1,
    }, 1)));
    act(() => {
      mountedRoot!.render(render(model({
        x: { __behavonInspect__: "Number", value: "NaN" },
        big: { __behavonInspect__: "BigInt", value: "6" },
        gone: undefined,
        fresh: undefined,
      }, 2)));
    });
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-testid="toggle-diff-btn"]')!.click();
    });
    const rows = [...container.querySelectorAll('[data-testid="model-diff-summary"] .diff-entry-row')];
    const text = rows.map((row) => row.textContent ?? "").join("\n");
    expect(rows.length).toBeGreaterThanOrEqual(4);
    expect(text).not.toContain("__behavonInspect__");
    expect(text).toContain("NaN");
    expect(text).toContain("5n");
    expect(text).toContain("6n");
    const freshRow = rows.find((row) => row.textContent?.includes("output.fresh"));
    const goneRow = rows.find((row) => row.textContent?.includes("output.gone"));
    expect(freshRow?.textContent).toContain("undefined");
    expect(goneRow?.textContent).toContain("undefined");
  });
});
