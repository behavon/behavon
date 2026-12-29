import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import Behavon from "behavon";
import type { LiveObjectInspectionResult } from "behavon/inspector";
import { InspectorApp } from "../src/client/App.js";
import { createDevToolsClientAdapter } from "../src/client/api/devtools-client.js";
import type { DevToolsClientAdapter, InspectorSnapshotBundle } from "../src/client/api/devtools-client.js";
import { FieldLocation, ValueTreeView } from "../src/client/components/ValueTreeView.js";
import { StandaloneApp } from "../src/client/main.js";
import { InspectorAppModel } from "../src/client/models/inspector-model.js";

describe("ValueTreeView live object handle expansion", () => {
  it("renders live drawer when expanding truncated/MaxDepth sentinel nodes (BUG-079)", async () => {
    const liveResult: LiveObjectInspectionResult = {
      found: true,
      objectId: 88,
      evaluatedAt: Date.now(),
      kind: "Object",
      tag: "[object Object]",
      offset: 0,
      limit: 50,
      totalCount: 1,
      hasMore: false,
      entries: [{ key: "deepField", enumerable: true, value: "revealed" }],
    };
    const onInspectObject = vi.fn().mockResolvedValue(liveResult);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      const truncatedValue = { __behavonInspect__: "Object", tag: "[object Object]", truncated: true };
      await act(async () => {
        root.render(
          <ValueTreeView
            value={truncatedValue}
            objectIds={{ "": 88 }}
            path=""
            liveCache={{ 88: liveResult }}
            onInspectObject={onInspectObject}
          />,
        );
      });
      const btn = container.querySelector("[data-testid='live-handle-88']") as HTMLButtonElement | null;
      expect(btn).not.toBeNull();

      await act(async () => {
        btn!.click();
      });
      expect(onInspectObject).toHaveBeenCalledWith(88, undefined);
      expect(container.textContent).toContain("deepField");
      expect(container.textContent).toContain("revealed");
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });

  it("clicks #id badge in live mode, renders evaluated-now properties, and stays static in offline mode", async () => {
    const liveResult: LiveObjectInspectionResult = {
      found: true,
      objectId: 77,
      evaluatedAt: Date.now(),
      kind: "Object",
      tag: "[object Object]",
      offset: 0,
      limit: 50,
      totalCount: 1,
      hasMore: false,
      entries: [{ key: "liveKey", enumerable: true, value: "fresh-now" }],
    };
    const onInspectObject = vi.fn().mockResolvedValue(liveResult);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      // Live mode: clickable #77 button
      await act(async () => {
        root.render(
          <ValueTreeView
            value={{ a: 1 }}
            objectIds={{ "": 77 }}
            path=""
            liveCache={{}}
            onInspectObject={onInspectObject}
          />,
        );
      });
      const btn = container.querySelector("[data-testid='live-handle-77']") as HTMLButtonElement | null;
      expect(btn).not.toBeNull();

      await act(async () => {
        btn!.click();
      });
      expect(onInspectObject).toHaveBeenCalledWith(77, undefined);

      // Re-render with updated liveCache (simulating polling preserving external cache)
      await act(async () => {
        root.render(
          <ValueTreeView
            value={{ a: 1 }}
            objectIds={{ "": 77 }}
            path=""
            liveCache={{ 77: liveResult }}
            onInspectObject={onInspectObject}
          />,
        );
      });
      expect(container.querySelector("[data-testid='live-drawer-77']")?.textContent).toContain("fresh-now");

      // Offline mode (no onInspectObject): renders static span, not clickable button
      await act(async () => {
        root.render(<ValueTreeView value={{ a: 1 }} objectIds={{ "": 77 }} path="" />);
      });
      expect(container.querySelector("[data-testid='live-handle-77']")).toBeNull();
      expect(container.textContent).toContain("#77");
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });

  it("shows an error with Retry and allows closing the drawer when live inspection rejects", async () => {
    const liveResult: LiveObjectInspectionResult = {
      found: true,
      objectId: 88,
      evaluatedAt: Date.now(),
      kind: "Object",
      tag: "[object Object]",
      offset: 0,
      limit: 50,
      totalCount: 1,
      hasMore: false,
      entries: [{ key: "recovered", enumerable: true, value: "yes" }],
    };
    const onInspectObject = vi
      .fn()
      .mockRejectedValueOnce(new Error("Bridge timed out"))
      .mockRejectedValueOnce(new Error("Bridge timed out again"))
      .mockResolvedValueOnce(liveResult);

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(
          <ValueTreeView
            value={{ a: 1 }}
            objectIds={{ "": 88 }}
            path=""
            liveCache={{}}
            onInspectObject={onInspectObject}
          />,
        );
      });

      const badge = container.querySelector("[data-testid='live-handle-88']") as HTMLButtonElement;
      await act(async () => {
        badge.click();
      });

      const drawer = container.querySelector("[data-testid='live-drawer-88']");
      expect(drawer).not.toBeNull();
      expect(drawer!.textContent).toContain("Bridge timed out");

      // Clicking the #id badge again closes the failed drawer
      await act(async () => {
        badge.click();
      });
      expect(container.querySelector("[data-testid='live-drawer-88']")).toBeNull();

      // Re-opening through the badge asks again and shows the new failure with a Retry button
      await act(async () => {
        badge.click();
      });
      const reopened = container.querySelector("[data-testid='live-drawer-88']")!;
      expect(reopened.textContent).toContain("Bridge timed out again");
      const retryBtn = Array.from(reopened.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Retry");
      expect(retryBtn).toBeDefined();

      // The Retry button asks once more and the drawer recovers
      await act(async () => {
        retryBtn!.click();
      });
      expect(onInspectObject).toHaveBeenCalledTimes(3);
      expect(onInspectObject).toHaveBeenLastCalledWith(88, undefined);
      expect(container.querySelector("[data-testid='live-drawer-88']")?.textContent).not.toContain("Bridge timed out");
      await act(async () => {
        root.render(
          <ValueTreeView
            value={{ a: 1 }}
            objectIds={{ "": 88 }}
            path=""
            liveCache={{ 88: liveResult }}
            onInspectObject={onInspectObject}
          />,
        );
      });
      expect(container.querySelector("[data-testid='live-drawer-88']")?.textContent).toContain("fresh" in liveResult ? "" : "recovered");
      expect(onInspectObject).toHaveBeenCalledTimes(3);
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });
});

describe("BUG-072 client fixes", () => {
  function makeBundle(sessionId: string, evalOpId: number, kind: "live" | "in-process" | "offline" = "in-process"): InspectorSnapshotBundle {
    return {
      sessions: [
        {
          sessionId,
          kind,
          runtimeId: `rt-${sessionId}`,
          connected: true,
          createdAt: 1,
          capabilities: kind === "offline" ? undefined : ["live-handles", "dispatch-signal"],
        },
      ],
      activeSessionId: sessionId,
      bridgeUrls: [],
      serverReachable: true,
      models: [
        {
          id: 1,
          name: "CounterModel",
          status: "active",
          evaluationCount: 1,
          commitCount: 1,
          discoveredBeforeAttach: false,
          scheduled: false,
          evaluating: false,
          hasTerminalError: false,
          createdAt: 1,
        },
      ],
      modelTotalCount: 1, modelStatusCounts: { active: 1, disposed: 0 },
      relationshipGraph: { models: [], relations: [] },
      events: [],
      drops: [],
      evaluations: [
        {
          operationId: evalOpId,
          modelId: 1,
          modelName: "CounterModel",
          attempt: 1,
          outcome: "commit",
          durationMs: 1,
          timestamp: 1,
          causes: [],
        },
      ] as unknown as InspectorSnapshotBundle["evaluations"],
      signals: [],
      transactions: [],
      diagnosticsSummary: undefined,
      watchedSignals: [],
      modelDetail: {
        found: true,
        live: true,
        modelId: 1,
        model: {
          id: 1,
          name: "CounterModel",
          status: "active",
          createdAt: 1,
          evaluationCount: 1,
          commitCount: 1,
          scheduled: false,
          evaluating: false,
          hasTerminalError: false,
          input: undefined,
          queuedInputCount: 0,
          output: { value: 1 },
          objectIds: { output: 55 },
          hooks: [],
          ports: {
            endpoints: [{ name: "increment", signalRegistrations: 1, slotRegistrations: 0, exported: true }],
            snapshots: [],
          },
          observerModelIds: [],
        },
      },
      causalityGraph: undefined,
    };
  }

  it("keeps anomaly watch independent of Live Poll and pauses both in a hidden window", async ({ onTestFinished }) => {
    const query = vi.fn().mockResolvedValue({ incidents: [], totalIncidents: 0 });
    const fetchWorkspaceSnapshot = vi.fn(async () => makeBundle("inproc-1", 101));
    const adapter: DevToolsClientAdapter = {
      fetchWorkspaceSnapshot, query, closeSession: vi.fn(),
      exportCurrentSession: vi.fn(), importBrowserOfflineSession: vi.fn(),
    };
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    onTestFinished(() => { vi.useRealTimers(); });
    const model = Behavon.createModel(InspectorAppModel, { adapter, pollIntervalMs: 100 });
    try {
      await vi.waitFor(() => expect(Behavon.getSnapshot(model.view)()?.activeSessionId).toBe("inproc-1"));
      expect(Behavon.getSnapshot(model.view)()?.autoRefresh).toBe(false);
      expect(Behavon.getSnapshot(model.view)()?.watchAnomalies).toBe(false);
      const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
      model.setAutoRefresh(true);
      await vi.advanceTimersByTimeAsync(110);
      expect(fetchWorkspaceSnapshot).toHaveBeenCalledTimes(2);
      expect(query).not.toHaveBeenCalled();
      model.setWatchAnomalies(true);
      await vi.advanceTimersByTimeAsync(110);
      expect(query).toHaveBeenCalledWith("inproc-1", "getAnomalies", { limit: 50 });
      expect(fetchWorkspaceSnapshot).toHaveBeenCalledTimes(3);
      hidden.mockReturnValue(true);
      await vi.advanceTimersByTimeAsync(220);
      expect(query).toHaveBeenCalledTimes(1);
      expect(fetchWorkspaceSnapshot).toHaveBeenCalledTimes(3);
      hidden.mockReturnValue(false);
      model.setAutoRefresh(false);
      await vi.advanceTimersByTimeAsync(110);
      expect(query).toHaveBeenCalledTimes(2);
      expect(fetchWorkspaceSnapshot).toHaveBeenCalledTimes(3);
      model.setWatchAnomalies(false);
      await vi.advanceTimersByTimeAsync(220);
      expect(query).toHaveBeenCalledTimes(2);
    } finally {
      model.dispose();
      vi.restoreAllMocks();
    }
  });

  it("ignores a late tab response and coalesces manual refreshes during a request", async () => {
    const bundle = makeBundle("inproc-1", 101);
    let finish!: (value: InspectorSnapshotBundle) => void;
    const delayed = new Promise<InspectorSnapshotBundle>((resolve) => { finish = resolve; });
    const fetchWorkspaceSnapshot = vi.fn(async () => bundle).mockReturnValueOnce(delayed);
    const adapter: DevToolsClientAdapter = {
      fetchWorkspaceSnapshot, query: vi.fn(), closeSession: vi.fn(),
      exportCurrentSession: vi.fn(), importBrowserOfflineSession: vi.fn(),
    };
    const model = Behavon.createModel(InspectorAppModel, { adapter });
    try {
      await vi.waitFor(() => expect(Behavon.getSnapshot(model.view)()?.loading).toBe(true));
      model.refreshNow();
      model.refreshNow();
      expect(fetchWorkspaceSnapshot).toHaveBeenCalledTimes(1);
      finish(bundle);
      await vi.waitFor(() => expect(fetchWorkspaceSnapshot).toHaveBeenCalledTimes(2));
      await vi.waitFor(() => expect(Behavon.getSnapshot(model.view)()?.loading).toBe(false));
      const stale = new Promise<InspectorSnapshotBundle>((resolve) => { finish = resolve; });
      fetchWorkspaceSnapshot.mockReturnValueOnce(stale);
      model.refreshNow();
      await vi.waitFor(() => expect(fetchWorkspaceSnapshot).toHaveBeenCalledTimes(3));
      model.setActiveTab("timeline");
      await vi.waitFor(() => expect(fetchWorkspaceSnapshot).toHaveBeenCalledTimes(4));
      finish(makeBundle("stale", 202));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(Behavon.getSnapshot(model.view)()?.activeSessionId).toBe("inproc-1");
      expect(Behavon.getSnapshot(model.view)()?.activeTab).toBe("timeline");
    } finally {
      model.dispose();
    }
  });

  describe("BUG-132: a control response that arrives after the user moved on", () => {
    const createAppModel = (adapter: DevToolsClientAdapter) => Behavon.createModel(InspectorAppModel, { adapter });
    type AppModel = ReturnType<typeof createAppModel>;
    const controls: ReadonlyArray<readonly [string, (model: AppModel) => void]> = [
      ["controlRecording", (model) => model.controlRecording("pause")],
      ["controlLongTermStats", (model) => model.controlLongTermStats("startLongTermStats")],
      ["configureCollector", (model) => model.configureCollector({ maxEvents: 100 })],
      ["closeSession", (model) => model.closeSession("C")],
    ];

    function setup() {
      let release!: () => void;
      const gate = new Promise<void>((resolve) => { release = resolve; });
      const calls: Array<{ tab: unknown; preferredSessionId: unknown }> = [];
      const adapter: DevToolsClientAdapter = {
        fetchWorkspaceSnapshot: vi.fn(async (req) => {
          calls.push({ tab: req.tab, preferredSessionId: req.preferredSessionId });
          const base = makeBundle(req.preferredSessionId ?? "A", 101);
          return req.tab === "timeline"
            ? {
                ...base,
                events: [
                  { type: "model-scheduled", sequence: 1, operationId: 1, modelId: 1, timestamp: 1 },
                ] as unknown as InspectorSnapshotBundle["events"],
              }
            : base;
        }),
        query: vi.fn(async () => { await gate; return {}; }) as unknown as DevToolsClientAdapter["query"],
        closeSession: vi.fn(async () => { await gate; }),
        exportCurrentSession: vi.fn(),
        importBrowserOfflineSession: vi.fn(),
      };
      const model = createAppModel(adapter);
      return { model, calls, release };
    }
    const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

    it.each(controls)("%s keeps the tab opened while the response was pending", async (_name, run) => {
      const { model, calls, release } = setup();
      try {
        await vi.waitFor(() => expect(Behavon.getSnapshot(model.view)()?.activeSessionId).toBe("A"));
        run(model);
        model.setActiveTab("timeline");
        await vi.waitFor(() => expect(Behavon.getSnapshot(model.view)()?.events).toHaveLength(1));
        const before = calls.length;
        release();
        await vi.waitFor(() => expect(calls.length).toBeGreaterThan(before));
        await settle();
        expect(calls[calls.length - 1]?.tab).toBe("timeline");
        expect(Behavon.getSnapshot(model.view)()?.activeTab).toBe("timeline");
        expect(Behavon.getSnapshot(model.view)()?.events).toHaveLength(1);
      } finally {
        model.dispose();
      }
    });

    it.each(controls)("%s keeps the session selected while the response was pending", async (_name, run) => {
      const { model, calls, release } = setup();
      try {
        await vi.waitFor(() => expect(Behavon.getSnapshot(model.view)()?.activeSessionId).toBe("A"));
        run(model);
        model.selectSession("B");
        await vi.waitFor(() => expect(Behavon.getSnapshot(model.view)()?.activeSessionId).toBe("B"));
        const before = calls.length;
        release();
        await vi.waitFor(() => expect(calls.length).toBeGreaterThan(before));
        await settle();
        expect(calls[calls.length - 1]?.preferredSessionId).toBe("B");
        expect(Behavon.getSnapshot(model.view)()?.activeSessionId).toBe("B");
      } finally {
        model.dispose();
      }
    });
  });

  it("BUG-132: a control response reloads at once while another load is still in flight", async () => {
    let serverState = 0;
    let releaseControl!: () => void;
    const gate = new Promise<void>((resolve) => { releaseControl = resolve; });
    let holdNext = false;
    let finishHeld: (() => void) | undefined;
    const fetchWorkspaceSnapshot = vi.fn(async () => {
      const captured = serverState;
      if (holdNext) {
        holdNext = false;
        await new Promise<void>((resolve) => { finishHeld = resolve; });
      }
      const base = makeBundle("A", 101);
      return captured === 1
        ? { ...base, events: [{ type: "model-scheduled", sequence: 1, operationId: 1, modelId: 1, timestamp: 1 }] as unknown as InspectorSnapshotBundle["events"] }
        : base;
    });
    const adapter = {
      fetchWorkspaceSnapshot,
      query: vi.fn(async () => { await gate; serverState = 1; return {}; }),
      closeSession: vi.fn(), exportCurrentSession: vi.fn(), importBrowserOfflineSession: vi.fn(),
    } as unknown as DevToolsClientAdapter;
    const model = Behavon.createModel(InspectorAppModel, { adapter });
    const shown = () => Behavon.getSnapshot(model.view)()?.events.length;
    try {
      await vi.waitFor(() => expect(Behavon.getSnapshot(model.view)()?.activeSessionId).toBe("A"));
      model.controlRecording("pause");
      holdNext = true;
      model.refreshNow();
      await vi.waitFor(() => expect(finishHeld).toBeDefined());
      releaseControl();
      // The refresh started before the control finished is still held; the controlled state must already show.
      await vi.waitFor(() => expect(shown()).toBe(1));
      expect(fetchWorkspaceSnapshot).toHaveBeenCalledTimes(3);
      finishHeld!();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(shown()).toBe(1);
      expect(Behavon.getSnapshot(model.view)()?.errorMessage).toBeNull();
    } finally {
      model.dispose();
    }
  });

  it("populates causalityRootOperationId on first load after selectSession and enables live handles/dispatch for in-process sessions", async () => {
    const query = vi.fn().mockResolvedValue({ found: true, objectId: 55, evaluatedAt: 1, kind: "Object", tag: "[object Object]", offset: 0, limit: 50, totalCount: 0, hasMore: false, entries: [] });
    const adapter: DevToolsClientAdapter = {
      fetchWorkspaceSnapshot: vi.fn(async (req) => {
        const sid = req.preferredSessionId ?? "inproc-1";
        return makeBundle(sid, sid === "inproc-2" ? 202 : 101, "in-process");
      }),
      query,
      closeSession: vi.fn().mockResolvedValue(undefined),
      exportCurrentSession: vi.fn(),
      importBrowserOfflineSession: vi.fn(),
    };
    const appModel = Behavon.createModel(InspectorAppModel, { adapter, defaultAutoRefresh: false });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(<InspectorApp appModel={appModel} adapter={adapter} />);
      });
      await vi.waitFor(() => {
        expect(Behavon.getSnapshot(appModel.view)()?.activeSessionId).toBe("inproc-1");
        expect(Behavon.getSnapshot(appModel.view)()?.causalityRootOperationId).toBeNull();
      });
      // Live handle button and signal dispatch panel are enabled for in-process sessions (not restricted to kind === "live")
      expect(container.querySelector("[data-testid='live-handle-55']")).not.toBeNull();
      expect(container.querySelector("[data-testid='signal-dispatch-panel']")).not.toBeNull();

      await act(async () => { appModel.setActiveTab("causality"); });
      await vi.waitFor(() => {
        expect(Behavon.getSnapshot(appModel.view)()?.causalityRootOperationId).toBe(101);
      });
      // Switch to second session: causalityRootOperationId must populate to 202 on first load
      await act(async () => {
        appModel.selectSession("inproc-2");
      });
      await vi.waitFor(() => {
        expect(Behavon.getSnapshot(appModel.view)()?.activeSessionId).toBe("inproc-2");
        expect(Behavon.getSnapshot(appModel.view)()?.causalityRootOperationId).toBe(202);
      });
    } finally {
      await act(async () => {
        root.unmount();
      });
      appModel.dispose();
      container.remove();
    }
  });

  it("initializes StandaloneApp auth banner when 401 arrived before mount and registers callback in useEffect", async () => {
    const adapter: DevToolsClientAdapter = {
      fetchWorkspaceSnapshot: vi.fn(async () => makeBundle("live-1", 101, "live")),
      query: vi.fn(),
      closeSession: vi.fn().mockResolvedValue(undefined),
      exportCurrentSession: vi.fn(),
      importBrowserOfflineSession: vi.fn(),
    };
    const appModel = Behavon.createModel(InspectorAppModel, { adapter, defaultAutoRefresh: false });
    const registerSpy = vi.fn();
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          <StandaloneApp
            appModel={appModel}
            adapter={adapter}
            initialUnauthorized={true}
            onRegisterUnauthorized={registerSpy}
          />,
        );
      });
      expect(container.querySelector(".auth-banner")).not.toBeNull();
      expect(registerSpy).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => {
        root.unmount();
      });
      appModel.dispose();
      container.remove();
    }
  });

  it("BUG-110, BUG-111, REVIEW-097 & REVIEW-101: renders field selection on sentinel leaves, isolates live drawer paths with Prev/Next page, keeps ?event= focus window open, and clears bridge:<id> on closeSession", async () => {
    const page2: LiveObjectInspectionResult = {
      found: true,
      objectId: 91,
      evaluatedAt: Date.now(),
      kind: "Array",
      tag: "[object Array]",
      offset: 2,
      limit: 2,
      totalCount: 5,
      hasMore: true,
      entries: [
        { key: "2", enumerable: true, value: "c", valueObjectId: 92 },
        { key: "3", enumerable: true, value: "d" },
      ],
    };
    const onInspect = vi.fn().mockResolvedValue(page2);
    const onSelectField = vi.fn();
    const onToggleWatch = vi.fn();

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
      const sentinels = {
        createdAt: { __behavonInspect__: "Date", iso: "2026-12-23T00:00:00.000Z" },
        big: { __behavonInspect__: "BigInt", value: "42" },
        nan: { __behavonInspect__: "Number", value: "NaN" },
        err: { __behavonInspect__: "Error", name: "TypeError", message: "bad" },
        omitted: { __behavonInspect__: "Omitted" },
        arr: [1, 2, { __behavonInspect__: "Truncated", remaining: 10 }],
      };
      await act(async () => {
        root.render(
          <FieldLocation.Provider value={{ selected: "output.createdAt", select: onSelectField }}>
            <ValueTreeView
              value={sentinels}
              path="output"
              defaultExpandDepth={2}
              objectIds={{ output: 91 }}
              liveCache={{ 91: page2 }}
              onInspectObject={onInspect}
              watchedPaths={new Set()}
              onToggleWatch={onToggleWatch}
            />
          </FieldLocation.Provider>,
        );
      });

      // Sentinel fields expose field-selection buttons, while synthetic Truncated tail marker does NOT
      expect(container.querySelector("button[aria-label='Select field output.createdAt'][aria-pressed='true']")).not.toBeNull();
      expect(container.querySelector("button[aria-label='Select field output.big']")).not.toBeNull();
      expect(container.querySelector("button[aria-label='Select field output.nan']")).not.toBeNull();
      expect(container.querySelector("button[aria-label='Select field output.err']")).not.toBeNull();
      expect(container.querySelector("button[aria-label='Select field output.omitted']")).not.toBeNull();
      expect(container.querySelector("button[aria-label='Select field output.arr[2]']")).toBeNull();

      // Open live drawer on #91 -> Prev page button is rendered when offset > 0, and nested drawer entries do NOT inherit FieldLocation
      const handleBtn = container.querySelector<HTMLButtonElement>("[data-testid='live-handle-91']")!;
      await act(async () => {
        handleBtn.click();
      });
      const drawer = container.querySelector("[data-testid='live-drawer-91']")!;
      expect(drawer.querySelectorAll("button[aria-label^='Select field']")).toHaveLength(0);
      const prevBtn = Array.from(drawer.querySelectorAll("button")).find((b) => b.textContent?.includes("Previous page"));
      expect(prevBtn).toBeDefined();
      await act(async () => {
        prevBtn!.click();
      });
      expect(onInspect).toHaveBeenLastCalledWith(91, { offset: 0, limit: 2 });
      const nextBtn = Array.from(drawer.querySelectorAll("button")).find((b) => b.textContent?.includes("Next page (4/5)"));
      expect(nextBtn).toBeDefined();
      await act(async () => {
        nextBtn!.click();
      });
      expect(onInspect).toHaveBeenLastCalledWith(91, { offset: 4, limit: 2 });

      // BUG-110 & REVIEW-097: ?event=42 sets selectedEventSequence=42 without locking focusFromSequence/focusToSequence,
      // and closeSession("live-1") clears preferredSessionId="bridge:shared-1"
      const fetchCalls: Array<{ preferredSessionId?: string | null; fromSequence?: number | null; toSequence?: number | null }> = [];
      let closed = false;
      const adapter: DevToolsClientAdapter = {
        fetchWorkspaceSnapshot: vi.fn(async (opts) => {
          fetchCalls.push({
            preferredSessionId: opts.preferredSessionId,
            fromSequence: opts.fromSequence,
            toSequence: opts.toSequence,
          });
          const base = makeBundle(closed ? "live-2" : "live-1", 101, "live");
          return {
            ...base,
            sessions: closed
              ? [{ sessionId: "live-2", kind: "live" as const, runtimeId: "rt-2", connected: true, createdAt: 2 }]
              : [
                  {
                    sessionId: "live-1",
                    kind: "live" as const,
                    runtimeId: "rt-1",
                    connected: true,
                    createdAt: 1,
                    status: {
                      runtimeId: "rt-1",
                      bridgeId: "shared-1",
                      connected: true,
                      paused: false,
                      activeModelCount: 1,
                      disposedModelCount: 0,
                      totalRecordedModelCount: 1,
                      bufferedEventCount: 10,
                      droppedRangeCount: 0,
                      droppedEventCount: 0,
                    },
                  },
                  { sessionId: "live-2", kind: "live" as const, runtimeId: "rt-2", connected: true, createdAt: 2 },
                ],
          };
        }),
        query: vi.fn(),
        closeSession: vi.fn(async () => {
          closed = true;
        }),
        exportCurrentSession: vi.fn(),
        importBrowserOfflineSession: vi.fn(),
      };
      const model = Behavon.createModel(InspectorAppModel, {
        adapter,
        defaultAutoRefresh: true,
        initialDeepLink: { tab: "diagnostics", bridgeId: "shared-1", eventSequence: 42 },
      });
      try {
        await vi.waitFor(() => {
          expect(Behavon.getSnapshot(model.view)()?.activeSessionId).toBe("live-1");
        });
        const v1 = Behavon.getSnapshot(model.view)()!;
        expect(v1.selectedEventSequence).toBe(42);
        expect(v1.focusFromSequence).toBeNull();
        expect(v1.focusToSequence).toBeNull();

        await act(async () => {
          root.render(<InspectorApp appModel={model} adapter={adapter} />);
        });
        // REVIEW-101: Live Poll shows "(paused)" indicator on Diagnostics tab while keeping checkbox checked
        expect(container.textContent).toContain("Live Poll (paused)");

        await act(async () => {
          model.closeSession("live-1");
        });
        await vi.waitFor(() => {
          expect(Behavon.getSnapshot(model.view)()?.activeSessionId).toBe("live-2");
        });
        expect(fetchCalls[fetchCalls.length - 1]?.preferredSessionId).toBeNull();
      } finally {
        model.dispose();
      }
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });
});

describe("BUG-192: a late inspectObject response from a previous session", () => {
  const ses = (id: string) => ({
    sessionId: id, kind: "in-process", runtimeId: `rt-${id}`, connected: true, createdAt: 1,
    capabilities: ["live-handles", "dispatch-signal"],
  });
  const bundleFor = (sessionId: string) => ({
    sessions: [ses("s1"), ses("s2")], activeSessionId: sessionId, bridgeUrls: [], serverReachable: true,
    models: [{
      id: 1, name: "CounterModel", status: "active", evaluationCount: 1, commitCount: 1,
      discoveredBeforeAttach: false, scheduled: false, evaluating: false, hasTerminalError: false, createdAt: 1,
    }],
    modelTotalCount: 1, modelStatusCounts: { active: 1, disposed: 0 }, relationshipGraph: { models: [], relations: [] }, events: [], drops: [], evaluations: [],
    signals: [], transactions: [], watchedSignals: [],
    modelDetail: {
      found: true, live: true, modelId: 1,
      model: {
        id: 1, name: "CounterModel", status: "active", createdAt: 1, evaluationCount: 1, commitCount: sessionId === "s1" ? 1 : 2,
        scheduled: false, evaluating: false, hasTerminalError: false, input: undefined, queuedInputCount: 0,
        output: { owner: sessionId }, objectIds: { output: 55 }, hooks: [],
        ports: { endpoints: [], snapshots: [] }, observerModelIds: [],
      },
    },
  }) as unknown as InspectorSnapshotBundle;
  const live = (who: string): LiveObjectInspectionResult => ({
    found: true, objectId: 55, evaluatedAt: 1, kind: "Object", tag: "[object Object]", offset: 0, limit: 50,
    totalCount: 1, hasMore: false, entries: [{ key: "who", enumerable: true, value: who }],
  });

  it("does not overwrite the current session's object with the previous session's value", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const tick = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
    const pending: Array<{ sid: string; resolve: (v: LiveObjectInspectionResult) => void }> = [];
    const adapter: DevToolsClientAdapter = {
      fetchWorkspaceSnapshot: vi.fn(async (req) => bundleFor(req.preferredSessionId ?? "s1")),
      query: vi.fn((sid: string) => new Promise((resolve) => { pending.push({ sid, resolve }); })) as unknown as DevToolsClientAdapter["query"],
      closeSession: vi.fn(), exportCurrentSession: vi.fn(), importBrowserOfflineSession: vi.fn(),
    };
    const appModel = Behavon.createModel(InspectorAppModel, { adapter, defaultAutoRefresh: false });
    const c = document.createElement("div");
    document.body.appendChild(c);
    const root = createRoot(c);
    try {
      await act(async () => { root.render(<InspectorApp appModel={appModel} adapter={adapter} />); });
      await tick(150);
      await act(async () => { (c.querySelector("[data-testid='live-handle-55']") as HTMLElement).click(); });
      await act(async () => { appModel.selectSession("s2"); });
      await tick(200);
      expect(c.querySelector("[data-testid='live-drawer-55']")).toBeNull();
      expect(c.querySelector('[data-testid="toggle-diff-btn"]')?.textContent).toContain("Diff (0)");
      await act(async () => { (c.querySelector("[data-testid='live-handle-55']") as HTMLElement).click(); });
      expect(pending.map((p) => p.sid)).toEqual(["s1", "s2"]);
      await act(async () => { pending[1]!.resolve(live("FRESH-FROM-s2")); });
      await tick(100);
      await act(async () => { pending[0]!.resolve(live("STALE-FROM-s1")); });
      await tick(100);
      const drawer = c.querySelector("[data-testid='live-drawer-55']")?.textContent ?? "";
      expect(drawer).toContain("FRESH-FROM-s2");
      expect(drawer).not.toContain("STALE-FROM-s1");
      await act(async () => { appModel.selectSession("s1"); });
      await tick(200);
      expect(c.querySelector("[data-testid='live-drawer-55']")).toBeNull();
      expect(c.querySelector('[data-testid="toggle-diff-btn"]')?.textContent).toContain("Diff (0)");
    } finally {
      await act(async () => { root.unmount(); });
      appModel.dispose();
      c.remove();
    }
  });
});

describe("BUG-131: Live Poll and the Model list", () => {
  it("reads the Model list again on every poll, and not on a tab change", async () => {
    let modelCount = 1;
    const methods: string[] = [];
    const session = (): Record<string, unknown> => ({
      sessionId: "live-1", kind: "live", runtimeId: "r1", connected: true, createdAt: 1,
      status: { activeModelCount: modelCount, bufferedEventCount: 0 },
    });
    // The real adapter decides whether a load reuses the list, so only fetch is replaced.
    const fetchImpl = ((_url: unknown, init?: RequestInit) => {
      if (init?.method === "GET") {
        return Promise.resolve(Response.json({ ok: true, sessions: [session()], activeSessionId: "live-1", bridgeUrls: [] }));
      }
      const body = JSON.parse(String(init?.body)) as { method: string; params: { modelId?: number } };
      methods.push(body.method);
      let data: unknown = {};
      if (body.method === "listModels") {
        const models = Array.from({ length: modelCount }, (_, index) => ({ id: index + 1, name: `M${index + 1}`, status: "active" }));
        data = { models, totalCount: models.length, returnedCount: models.length };
      } else if (body.method === "inspectModel") {
        data = { found: true, modelId: body.params.modelId };
      } else if (body.method === "getEvents") {
        data = { events: [], drops: [] };
      } else if (body.method === "getSignalHistory") {
        data = { signals: [] };
      }
      return Promise.resolve(Response.json({ ok: true, result: { session: session(), data } }));
    }) as typeof fetch;
    const listCalls = (): number => methods.filter((method) => method === "listModels").length;
    const model = Behavon.createModel(InspectorAppModel, { adapter: createDevToolsClientAdapter({ fetchImpl }), pollIntervalMs: 30 });
    const view = (): { models: readonly unknown[]; activeTab: string } =>
      Behavon.getSnapshot(model.view)() as unknown as { models: readonly unknown[]; activeTab: string };
    try {
      await vi.waitFor(() => expect(view().models).toHaveLength(1));

      // Live Poll off: a tab change keeps the list it has.
      modelCount = 2;
      const beforeTabChange = listCalls();
      model.setActiveTab("timeline");
      await vi.waitFor(() => expect(methods).toContain("getEvents"));
      model.setActiveTab("inspector");
      await vi.waitFor(() => expect(view().activeTab).toBe("inspector"));
      expect(listCalls()).toBe(beforeTabChange);
      expect(view().models).toHaveLength(1);

      // Live Poll on: the inspected runtime creates Models and the sidebar follows without Refresh.
      model.setAutoRefresh(true);
      await vi.waitFor(() => expect(view().models).toHaveLength(2));
      modelCount = 4;
      const beforePolls = listCalls();
      await vi.waitFor(() => expect(view().models).toHaveLength(4));
      await vi.waitFor(() => expect(listCalls()).toBeGreaterThanOrEqual(beforePolls + 3));
    } finally {
      model.dispose();
    }
  });
});
