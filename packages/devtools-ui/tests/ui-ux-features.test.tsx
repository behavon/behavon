// @vitest-environment jsdom
import { createRoot } from "react-dom/client";
import { act, useEffect, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Behavon from "behavon";
import { createInspectionCollector, type ExportedInspectionSession, type ModelInspection } from "behavon/inspector";
import { InspectorApp } from "../src/client/App.js";
import { createDevToolsClientAdapter, type DevToolsClientAdapter } from "../src/client/api/devtools-client.js";
import { CommandPalette } from "../src/client/components/CommandPalette.js";
import { ModelInspectorPanel } from "../src/client/components/ModelInspectorPanel.js";
import { InspectorAppModel } from "../src/client/models/inspector-model.js";
import { deriveRecentActivity } from "../src/client/models/recent-activity.js";
import {
  applyThemeMode,
  loadThemeMode,
  resolveEffectiveTheme,
  saveThemeMode,
} from "../src/client/models/theme.js";
import {
  buildAgentContextMarkdown,
  buildDeepLinkUrl,
  loadPersistedInspectorContext,
  parseDeepLinkParams,
  savePersistedInspectorContext,
} from "../src/client/models/ui-persistence.js";

let mountedRoot: ReturnType<typeof createRoot> | null = null;
let mountedContainer: HTMLDivElement | null = null;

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
  window.localStorage.clear();
  delete document.documentElement.dataset.theme;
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

describe("DevTools UI FEAT-013, 015, 017, 018, 019", () => {
  it("FEAT-015: persists and validates UI context only when opt-in persistState is true", () => {
    savePersistedInspectorContext({ activeTab: "diagnostics", includeDisposed: false });
    expect(loadPersistedInspectorContext()).toEqual({
      activeTab: "diagnostics",
      includeDisposed: false,
    });

    // Corrupt JSON and invalid enum values fall back safely
    window.localStorage.setItem("behavon.devtools.ui.context.v1", "{bad-json");
    expect(loadPersistedInspectorContext()).toEqual({});

    window.localStorage.setItem(
      "behavon.devtools.ui.context.v1",
      JSON.stringify({ activeTab: "nonexistent", causalityViewMode: "bogus", includeDisposed: true }),
    );
    expect(loadPersistedInspectorContext()).toEqual({ includeDisposed: true });
    savePersistedInspectorContext({ activeTab: "signal-structure" });
    expect(loadPersistedInspectorContext()).toEqual({ activeTab: "signal-structure" });
    expect(parseDeepLinkParams("?tab=signal-structure&model=5")).toEqual({ tab: "signal-structure", modelId: 5 });
    savePersistedInspectorContext({ timelineCategory: "rules" });
    expect(loadPersistedInspectorContext()).toEqual({ timelineCategory: "rules" });

    const adapter: DevToolsClientAdapter = {
      importBrowserOfflineSession: () => {
        throw new Error("unused");
      },
      closeSession: async () => {},
      query: (async () => ({})) as DevToolsClientAdapter["query"],
      fetchWorkspaceSnapshot: async () => ({
        sessions: [],
        activeSessionId: null,
        bridgeUrls: [],
        serverReachable: false,
        models: [],
        modelTotalCount: 0, modelStatusCounts: { active: 0, disposed: 0 },
        relationshipGraph: { models: [], relations: [] },
        events: [],
        drops: [],
        evaluations: [],
        signals: [],
        transactions: [],
      }),
      exportCurrentSession: async () => {
        throw new Error("unused");
      },
    };
    const stored = JSON.stringify({ activeTab: "diagnostics" });
    for (const persistState of [undefined, true] as const) {
      window.localStorage.setItem("behavon.devtools.ui.context.v1", stored);
      const appModel = Behavon.createModel(InspectorAppModel, persistState === undefined ? { adapter } : { adapter, persistState });
      try {
        const activeTab = Behavon.getSnapshot(appModel.view)()?.activeTab;
        const after = window.localStorage.getItem("behavon.devtools.ui.context.v1");
        if (persistState === true) {
          // An unknown tab id falls back to the default tab.
          window.localStorage.setItem("behavon.devtools.ui.context.v1", JSON.stringify({ activeTab: "nonexistent" }));
          const fallback = Behavon.createModel(InspectorAppModel, { adapter, persistState });
          expect(Behavon.getSnapshot(fallback.view)()?.activeTab).toBe("inspector");
          fallback.dispose();
          expect(activeTab).toBe("diagnostics");
          expect(after).not.toBe(stored);
        } else {
          expect(activeTab).not.toBe("diagnostics");
          expect(after).toBe(stored);
        }
      } finally {
        appModel.dispose();
      }
    }
  });

  it("FEAT-049: relation kinds added after a context was saved are restored as enabled", () => {
    const key = "behavon.devtools.ui.context.v1";
    const oldKinds = ["observation", "port-reference", "connection", "snapshot-channel", "external-store"] as const;
    window.localStorage.setItem(key, JSON.stringify({ enabledRelationKinds: oldKinds }));
    expect(loadPersistedInspectorContext()).toEqual({ enabledRelationKinds: [...oldKinds, "listener", "rule-input"] });

    // An old kind the user turned off stays off.
    window.localStorage.setItem(key, JSON.stringify({ enabledRelationKinds: ["observation", "connection"] }));
    expect(loadPersistedInspectorContext()).toEqual({
      enabledRelationKinds: ["observation", "connection", "listener", "rule-input"],
    });

    // A new kind turned off by this version stays off after the next restore.
    savePersistedInspectorContext({ enabledRelationKinds: ["observation", "listener"] });
    expect(loadPersistedInspectorContext()).toEqual({ enabledRelationKinds: ["observation", "listener"] });
    savePersistedInspectorContext({ enabledRelationKinds: [] });
    expect(loadPersistedInspectorContext()).toEqual({ enabledRelationKinds: [] });
  });

  it("round trips selected fields containing query delimiters only with a model", () => {
    const field = 'output.users[0]["a.b&x=#"]';
    const link = buildDeepLinkUrl({ tab: "inspector", modelId: 5, field }, "tauri://localhost");
    expect(parseDeepLinkParams(new URL(link, "http://localhost").search)).toEqual({ tab: "inspector", modelId: 5, field });
    expect(parseDeepLinkParams("?field=output")).toEqual({});
  });

  it("FEAT-019: parses/builds deep links without leaking #token or tauri://localhost", () => {
    const parsed = parseDeepLinkParams("?tab=causality&model=5&op=42&dir=forward&from=10&to=50");
    expect(parsed).toEqual({
      tab: "causality",
      modelId: 5,
      operationId: 42,
      direction: "forward",
      fromSequence: 10,
      toSequence: 50,
    });

    // Invalid params safely ignored
    expect(parseDeepLinkParams("?tab=bad&model=-1&op=abc&dir=sideways")).toEqual({});

    // Uses deepLinkBaseUrl and strips any #token hash
    const url = buildDeepLinkUrl(
      { tab: "causality", modelId: 5, operationId: 42, direction: "backward" },
      "http://127.0.0.1:9229/#token=supersecret",
    );
    expect(url).toBe("http://127.0.0.1:9229/?tab=causality&model=5&op=42&dir=backward");
    expect(url).not.toContain("supersecret");

    // Never emits tauri://localhost
    const rel = buildDeepLinkUrl({ tab: "diagnostics" }, "tauri://localhost");
    expect(rel).not.toContain("tauri://");

    // The clipboard fallback has its own cases in clipboard.test.tsx (REVIEW-066).

    // Agent context markdown includes deep link and MCP hints
    const md = buildAgentContextMarkdown(
      {
        sessions: [],
        activeSessionId: "live-1",
        bridgeUrls: [],
        serverReachable: true,
        loading: false,
        errorMessage: null,
        autoRefresh: false,
        activeTab: "causality",
        models: [],
        modelTotalCount: 0, modelStatusCounts: { active: 0, disposed: 0 },
        filteredModels: [],
        selectedModelId: 5,
        modelDetail: undefined,
        modelSearch: "",
        modelStatusFilter: "all",
        includeDisposed: true,
        events: [],
        filteredEvents: [],
        drops: [],
        evaluations: [],
        timelineCategory: "all",
        timelineSourceFilter: "",
        timelineSearch: "",
        timelineOnlySelectedModel: false,
        selectedEventSequence: null,
        causalityRootOperationId: 42,
        causalityDirection: "backward",
        causalityViewMode: "dag",
        timingCompressGaps: true,
        causalityGraph: undefined,
        selectedCausalityOperationId: 42,
        relationshipGraph: { models: [], relations: [] },
        relationshipNeighborhoodOnly: false,
        enabledRelationKinds: [],
        showActivityOverlay: true,
        recentActivity: deriveRecentActivity([], []),
        signals: [],
        transactions: [],
        signalsSubTab: "signals",
        diagnosticsSummary: undefined,
        anomalies: undefined,
        pendingOperations: undefined,
        failureContext: undefined,
        performanceProfile: undefined,
        longTermStats: undefined,
        focusFromSequence: 10,
        focusToSequence: 50,
        watchedSignal: null,
        watchedSignals: [],
        watchedPathsByModel: {},
      },
      url,
    );
    expect(md).toContain("inspect_model(modelId=5)");
    expect(md).toContain('trace_causality(operationId=42, direction="backward")');
    expect(md).toContain(url);
  });

  it("FEAT-017: persists and applies dark/light/system themes safely without matchMedia", () => {
    expect(loadThemeMode()).toBe("dark");
    saveThemeMode("light");
    expect(loadThemeMode()).toBe("light");
    expect(applyThemeMode("light")).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(resolveEffectiveTheme("system")).toBe("dark");
  });

  it("FEAT-018: CommandPalette filters items and executes via keyboard navigation", () => {
    const onRunA = vi.fn();
    const onRunB = vi.fn();
    const onClose = vi.fn();
    const container = mount(
      <CommandPalette
        open
        items={[
          { id: "a", group: "View", label: "Model Inspector", run: onRunA },
          { id: "b", group: "View", label: "Problems / Performance", run: onRunB },
        ]}
        onClose={onClose}
      />,
    );
    const input = container.querySelector<HTMLInputElement>(".cmd-palette-input")!;
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    });
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(onClose).toHaveBeenCalled();
    expect(onRunB).toHaveBeenCalled();

    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setValue.call(input, "problems");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const labels = Array.from(container.querySelectorAll(".cmd-palette-item .cmd-palette-label")).map((el) => el.textContent);
    expect(labels).toEqual(["Problems / Performance"]);
  });

  it("REVIEW-135: CommandPalette scrolls the selected option into view and closes on Escape from an option", () => {
    const onClose = vi.fn();
    const items = Array.from({ length: 40 }, (_, i) => ({ id: `i${i}`, group: "G", label: `item ${i}`, run: () => {} }));
    const calls: string[] = [];
    const original = (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView = function (this: Element) {
      calls.push(this.textContent ?? "");
    };
    try {
      const container = mount(<CommandPalette open items={items} onClose={onClose} />);
      const input = container.querySelector<HTMLInputElement>(".cmd-palette-input")!;
      for (let i = 0; i < 30; i += 1) {
        act(() => {
          input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
        });
      }
      expect(calls.at(-1)).toContain("item 30");
      const option = container.querySelectorAll<HTMLButtonElement>(".cmd-palette-item")[5]!;
      option.focus();
      act(() => {
        option.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
      expect(onClose).toHaveBeenCalledTimes(1);
    } finally {
      (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView = original;
    }
  });

  describe("REVIEW-135: CommandPalette returns focus to where it was opened from", () => {
    function Harness({ moveFocusTo }: { readonly moveFocusTo?: string }) {
      const [open, setOpen] = useState(false);
      useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
          if (e.ctrlKey && e.key === "k") setOpen(true);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
      }, []);
      return (
        <>
          <input data-testid="work-input" />
          <button type="button" data-testid="cmdk-btn" onClick={() => setOpen(true)}>
            ⌘K
          </button>
          <input data-testid="other-target" />
          <CommandPalette
            open={open}
            onClose={() => setOpen(false)}
            items={[
              {
                id: "move",
                group: "G",
                label: "Move focus",
                run: () => {
                  if (moveFocusTo !== undefined) {
                    document.querySelector<HTMLElement>(`[data-testid="${moveFocusTo}"]`)!.focus();
                  }
                },
              },
            ]}
          />
        </>
      );
    }
    const pressOnPaletteInput = (container: HTMLElement, key: string) => {
      const input = container.querySelector<HTMLInputElement>(".cmd-palette-input")!;
      expect(document.activeElement).toBe(input);
      act(() => {
        input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      });
    };

    it("Ctrl+K from an input, then Escape, returns focus to that input", () => {
      const container = mount(<Harness />);
      const work = container.querySelector<HTMLInputElement>('[data-testid="work-input"]')!;
      work.focus();
      act(() => {
        work.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }));
      });
      pressOnPaletteInput(container, "Escape");
      expect(container.querySelector('[data-testid="command-palette"]')).toBeNull();
      expect(document.activeElement).toBe(work);
    });

    it("opening with the ⌘K button and closing returns focus to the button", () => {
      const container = mount(<Harness />);
      const btn = container.querySelector<HTMLButtonElement>('[data-testid="cmdk-btn"]')!;
      btn.focus();
      act(() => {
        btn.click();
      });
      pressOnPaletteInput(container, "Escape");
      expect(document.activeElement).toBe(btn);
    });

    it("does not take focus back when the executed item moved it elsewhere", () => {
      const container = mount(<Harness moveFocusTo="other-target" />);
      const btn = container.querySelector<HTMLButtonElement>('[data-testid="cmdk-btn"]')!;
      btn.focus();
      act(() => {
        btn.click();
      });
      pressOnPaletteInput(container, "Enter");
      expect(document.activeElement).toBe(container.querySelector('[data-testid="other-target"]'));
    });
  });

  it("FEAT-013 (UI): ModelInspectorPanel gates Dispatch on canDispatch, validates JSON array, and preserves draft across polls", async () => {
    const model: ModelInspection = {
      id: 7,
      name: "Counter",
      status: "active",
      createdAt: 100,
      evaluationCount: 1,
      commitCount: 1,
      scheduled: false,
      evaluating: false,
      hasTerminalError: false,
      input: undefined,
      queuedInputCount: 0,
      output: 1,
      hooks: [],
      ports: {
        endpoints: [
          { name: "inc", signalRegistrations: 1, slotRegistrations: 0, exported: true },
          { name: "internalSig", signalRegistrations: 1, slotRegistrations: 0, exported: false },
        ],
        snapshots: [],
      },
      observerModelIds: [],
    };

    const onDispatch = vi.fn().mockResolvedValue({ ok: true, modelId: 7, signal: "inc", operationId: 99 });
    const onTrace = vi.fn();

    // 1. Hidden when canDispatch is false
    const container = mount(
      <ModelInspectorPanel
        detail={{ found: true, live: true, model }}
        evaluations={[]}
        canDispatch={false}
        onDispatchSignal={onDispatch}
        onSelectModel={() => {}}
        onTraceOperation={onTrace}
      />,
    );
    expect(container.querySelector('[data-testid="signal-dispatch-panel"]')).toBeNull();

    // 2. Shown only for exported signals when canDispatch is true
    act(() => {
      mountedRoot!.render(
        <ModelInspectorPanel
          detail={{ found: true, live: true, model }}
          evaluations={[]}
          canDispatch
          onDispatchSignal={onDispatch}
          onSelectModel={() => {}}
          onTraceOperation={onTrace}
        />,
      );
    });
    expect(container.querySelector('[data-testid="dispatch-row-inc"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="dispatch-row-internalSig"]')).toBeNull();

    // 3. Invalid non-array JSON shows inline error and does not call onDispatch
    const argsInput = container.querySelector<HTMLInputElement>('input[aria-label="JSON args for inc"]')!;
    const dispatchBtn = container.querySelector<HTMLButtonElement>('[data-testid="dispatch-row-inc"] button.btn-primary')!;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(argsInput, '{"not":"array"}');
      argsInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      dispatchBtn.click();
    });
    expect(onDispatch).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="dispatch-error-inc"]')?.textContent).toContain("JSON array");

    // 4. Valid JSON array persists across poll re-render and invokes onDispatch
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(argsInput, "[5]");
      argsInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    // Simulate 1.5s poll with cloned model object
    act(() => {
      mountedRoot!.render(
        <ModelInspectorPanel
          detail={{ found: true, live: true, model: { ...model } }}
          evaluations={[]}
          canDispatch
          onDispatchSignal={onDispatch}
          onSelectModel={() => {}}
          onTraceOperation={onTrace}
        />,
      );
    });
    expect(argsInput.value).toBe("[5]");

    await act(async () => {
      dispatchBtn.click();
    });
    expect(onDispatch).toHaveBeenCalledWith(7, "inc", [5]);
    expect(container.textContent).toContain("Trace Impact (op #99)");
  });

  it.each([
    ["an Error", { __behavonInspect__: "Error", name: "RangeError", message: "quantity must be positive", stack: "RangeError: quantity must be positive\n    at go" }, "RangeError: quantity must be positive", 7],
    ["an omitted value", { __behavonInspect__: "Omitted" }, "[Omitted]", 7],
    ["a thrown string", "out of stock", "out of stock", 7],
    ["an Error without operationId", { __behavonInspect__: "Error", name: "Error", message: "model disposed" }, "Error: model disposed", undefined],
  ] as const)("REVIEW-153: a dispatch that threw shows %s in its row", async (_label, error, expectedText, operationId) => {
    const model: ModelInspection = {
      id: 7, name: "Counter", status: "active", createdAt: 100, evaluationCount: 1, commitCount: 1,
      scheduled: false, evaluating: false, hasTerminalError: false, input: undefined, queuedInputCount: 0,
      output: 1, hooks: [],
      ports: { endpoints: [{ name: "go", signalRegistrations: 1, slotRegistrations: 0, exported: true }], snapshots: [] },
      observerModelIds: [],
    };
    const onDispatch = vi.fn().mockResolvedValue({
      ok: false, modelId: 7, signal: "go", error, ...(operationId !== undefined ? { operationId } : {}),
    });
    const container = mount(
      <ModelInspectorPanel
        detail={{ found: true, live: true, model }}
        evaluations={[]}
        canDispatch
        onDispatchSignal={onDispatch}
        onSelectModel={() => {}}
        onTraceOperation={() => {}}
      />,
    );
    const row = container.querySelector('[data-testid="dispatch-row-go"]')!;
    await act(async () => {
      row.querySelector<HTMLButtonElement>("button.btn-primary")!.click();
    });
    expect(row.textContent).toContain("threw");
    expect(row.querySelector('[data-testid="dispatch-threw-go"]')?.textContent).toContain(expectedText);
    expect(row.querySelector('[data-testid="dispatch-error-go"]')).toBeNull();
    expect(row.textContent?.includes("Trace Impact (op #7)")).toBe(operationId !== undefined);
    expect(row.textContent).not.toContain("at go");
  });

  it("FEAT-017/018/019 (App): toggles theme and opens Command Palette with Ctrl+K", () => {
    const adapter: DevToolsClientAdapter = {
      importBrowserOfflineSession: () => {
        throw new Error("unused");
      },
      closeSession: async () => {},
      query: (async () => ({})) as DevToolsClientAdapter["query"],
      fetchWorkspaceSnapshot: async () => ({
        sessions: [],
        activeSessionId: null,
        bridgeUrls: [],
        serverReachable: false,
        models: [],
        modelTotalCount: 0, modelStatusCounts: { active: 0, disposed: 0 },
        relationshipGraph: { models: [], relations: [] },
        events: [],
        drops: [],
        evaluations: [],
        signals: [],
        transactions: [],
      }),
      exportCurrentSession: async () => {
        throw new Error("unused");
      },
    };
    const appModel = Behavon.createModel(InspectorAppModel, { adapter, persistState: false });
    try {
      const container = mount(<InspectorApp appModel={appModel} adapter={adapter} />);
      const themeBtn = container.querySelector<HTMLButtonElement>('[data-testid="theme-toggle-btn"]')!;
      act(() => {
        themeBtn.click();
      });
      expect(document.documentElement.dataset.theme).toBe("light");

      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }));
      });
      expect(container.querySelector('[data-testid="command-palette"]')).not.toBeNull();
    } finally {
      appModel.dispose();
    }
  });

  const waitUntil = async (what: string, condition: () => boolean, limitMs = 5_000): Promise<void> => {
    const deadline = performance.now() + limitMs;
    while (!condition()) {
      if (performance.now() > deadline) throw new Error(`Timed out after ${limitMs}ms waiting for ${what}`);
      await act(async () => {
        await new Promise<void>((resolve) => setTimeout(resolve, 5));
      });
    }
  };
  // Longer than every waitUntil limit of one test together, so waitUntil throws first and no test body outlives its test.
  const uiWaitTestTimeoutMs = 30_000;
  const sessionOptionCount = (container: HTMLElement): number =>
    container.querySelector<HTMLSelectElement>(".select-session")?.options.length ?? 0;
  const exportedSampleSession = (): ExportedInspectionSession => {
    const collector = createInspectionCollector({ maxEvents: 50 });
    try {
      Behavon.createModel(() => 1, undefined).dispose();
      return JSON.parse(JSON.stringify(collector.exportSession())) as ExportedInspectionSession;
    } finally {
      collector.disconnect();
    }
  };
  const offlineOnlyAdapter = (): DevToolsClientAdapter =>
    createDevToolsClientAdapter({
      apiBaseUrl: "http://127.0.0.1:1",
      fetchImpl: async () => {
        throw new Error("Network disabled in browser offline mode test");
      },
    });
  const errorBarLines = (container: HTMLElement): string[] =>
    Array.from(container.querySelectorAll(".global-error-bar > div")).map((node) => node.textContent ?? "");

  it("REVIEW-122: shows import and model errors together and clears the import error on the next session change", async () => {
    const base = offlineOnlyAdapter();
    const adapter: DevToolsClientAdapter = {
      ...base,
      closeSession: async (sessionId) => {
        if (sessionId === "missing") throw new Error("model-side failure");
        return base.closeSession(sessionId);
      },
    };
    const appModel = Behavon.createModel(InspectorAppModel, { adapter, persistState: false, defaultAutoRefresh: false });
    try {
      const container = mount(<InspectorApp appModel={appModel} adapter={adapter} />);
      act(() => {
        appModel.importOfflineSession(exportedSampleSession(), "a.json");
        appModel.importOfflineSession(exportedSampleSession(), "b.json");
      });
      await waitUntil("both imported sessions", () => sessionOptionCount(container) === 2);
      const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
      Object.defineProperty(input, "files", { configurable: true, value: [new File(["{not json"], "bad.json")] });
      await act(async () => {
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await waitUntil("the import error", () => errorBarLines(container).length === 1);
      act(() => {
        appModel.closeSession("missing");
      });
      await waitUntil("the import and model errors together", () => errorBarLines(container).length === 2);
      const lines = errorBarLines(container);
      expect(lines).toHaveLength(2);
      expect(lines[0]).toContain("JSON");
      expect(lines[1]).toBe("model-side failure");

      const select = container.querySelector<HTMLSelectElement>(".select-session")!;
      const other = Array.from(select.options).find((option) => option.value !== select.value)!.value;
      act(() => {
        select.value = other;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await waitUntil(
        "the session change to show and the import error to clear",
        () => select.value === other && !errorBarLines(container).some((line) => line.includes("JSON")),
      );
    } finally {
      appModel.dispose();
    }
  }, uiWaitTestTimeoutMs);

  it("REVIEW-123: closes the selected imported session and moves to a remaining one; disabled for live sessions", async () => {
    const adapter = offlineOnlyAdapter();
    const appModel = Behavon.createModel(InspectorAppModel, { adapter, persistState: false, defaultAutoRefresh: false });
    try {
      const container = mount(<InspectorApp appModel={appModel} adapter={adapter} />);
      act(() => {
        appModel.importOfflineSession(exportedSampleSession(), "a.json");
        appModel.importOfflineSession(exportedSampleSession(), "b.json");
      });
      await waitUntil("both imported sessions", () => sessionOptionCount(container) === 2);
      const select = container.querySelector<HTMLSelectElement>(".select-session")!;
      expect(select.options).toHaveLength(2);
      const closing = select.value;
      const closeButton = container.querySelector<HTMLButtonElement>('[aria-label="Close imported session"]')!;
      expect(closeButton.disabled).toBe(false);
      act(() => {
        closeButton.click();
      });
      await waitUntil("the closed session to leave the list", () => select.options.length === 1);
      expect(select.value).not.toBe(closing);
      expect(select.value).toMatch(/^browser-offline-/);
    } finally {
      appModel.dispose();
    }

    const liveAdapter: DevToolsClientAdapter = {
      ...offlineOnlyAdapter(),
      fetchWorkspaceSnapshot: async () => ({
        sessions: [{ sessionId: "live-1", kind: "live", runtimeId: "r", connected: true }] as never,
        activeSessionId: "live-1",
        bridgeUrls: [],
        serverReachable: true,
        models: [],
        modelTotalCount: 0, modelStatusCounts: { active: 0, disposed: 0 },
        relationshipGraph: { models: [], relations: [] },
        events: [],
        drops: [],
        evaluations: [],
        signals: [],
        transactions: [],
      }),
    };
    const liveModel = Behavon.createModel(InspectorAppModel, { adapter: liveAdapter, persistState: false, defaultAutoRefresh: false });
    try {
      act(() => {
        mountedRoot!.render(<InspectorApp appModel={liveModel} adapter={liveAdapter} />);
      });
      await waitUntil(
        "the live session to be selected",
        () => mountedContainer!.querySelector<HTMLSelectElement>(".select-session")?.value === "live-1",
      );
      expect(mountedContainer!.querySelector<HTMLButtonElement>('[aria-label="Close imported session"]')!.disabled).toBe(true);
    } finally {
      liveModel.dispose();
    }
  }, uiWaitTestTimeoutMs);

  it("FEAT-015 + FEAT-019 (E2E): initialDeepLink overrides persisted localStorage state on first fetchWorkspaceSnapshot", async () => {
    savePersistedInspectorContext({ activeTab: "timeline", includeDisposed: false });
    const fetchSpy = vi.fn().mockResolvedValue({
      sessions: [],
      activeSessionId: null,
      bridgeUrls: [],
      serverReachable: false,
      models: [],
      modelTotalCount: 0, modelStatusCounts: { active: 0, disposed: 0 },
      relationshipGraph: { models: [], relations: [] },
      events: [],
      drops: [],
      evaluations: [],
      signals: [],
      transactions: [],
    });
    const adapter: DevToolsClientAdapter = {
      importBrowserOfflineSession: () => {
        throw new Error("unused");
      },
      closeSession: async () => {},
      query: (async () => ({})) as DevToolsClientAdapter["query"],
      fetchWorkspaceSnapshot: fetchSpy,
      exportCurrentSession: async () => {
        throw new Error("unused");
      },
    };

    const appModel = Behavon.createModel(InspectorAppModel, {
      adapter,
      persistState: true,
      initialDeepLink: {
        tab: "causality",
        modelId: 9,
        operationId: 77,
        direction: "forward",
        fromSequence: 5,
        toSequence: 50,
      },
    });
    try {
      await Promise.resolve();
      await Promise.resolve();
      const snap = Behavon.getSnapshot(appModel.view)();
      expect(snap?.activeTab).toBe("causality");
      expect(snap?.includeDisposed).toBe(false);
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          tab: "causality",
          selectedModelId: 9,
          causalityTarget: { operationId: 77, direction: "forward" },
          fromSequence: 5,
          toSequence: 50,
          includeDisposed: false,
        }),
      );
    } finally {
      appModel.dispose();
    }
  });

  it("FEAT-018: suppresses Ctrl+K when IME is composing or another modal dialog is open", () => {
    const adapter: DevToolsClientAdapter = {
      importBrowserOfflineSession: () => {
        throw new Error("unused");
      },
      closeSession: async () => {},
      query: (async () => ({})) as DevToolsClientAdapter["query"],
      fetchWorkspaceSnapshot: async () => ({
        sessions: [],
        activeSessionId: null,
        bridgeUrls: [],
        serverReachable: false,
        models: [],
        modelTotalCount: 0, modelStatusCounts: { active: 0, disposed: 0 },
        relationshipGraph: { models: [], relations: [] },
        events: [],
        drops: [],
        evaluations: [],
        signals: [],
        transactions: [],
      }),
      exportCurrentSession: async () => {
        throw new Error("unused");
      },
    };
    const appModel = Behavon.createModel(InspectorAppModel, { adapter, persistState: false });
    const otherModal = document.createElement("div");
    otherModal.setAttribute("role", "dialog");
    otherModal.setAttribute("aria-modal", "true");
    try {
      const container = mount(<InspectorApp appModel={appModel} adapter={adapter} />);

      // 1. IME composing event must not open Command Palette
      const imeEvent = new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true });
      Object.defineProperty(imeEvent, "isComposing", { value: true });
      act(() => {
        window.dispatchEvent(imeEvent);
      });
      expect(container.querySelector('[data-testid="command-palette"]')).toBeNull();

      // 2. Existing aria-modal dialog (e.g. SettingsModal) must suppress Ctrl+K
      document.body.appendChild(otherModal);
      act(() => {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }));
      });
      expect(container.querySelector('[data-testid="command-palette"]')).toBeNull();
    } finally {
      otherModal.remove();
      appModel.dispose();
    }
  });

  it("FEAT-013 (Bridge E2E): bridge-server forwards dispatch-signal capability only when allowDispatch is true", async () => {
    const { default: WsClient } = await import("ws");
    const { createDevToolsUiServer } = await import("../src/server/bridge-server.js");
    const { connectInspectionBridge } = await import("behavon/inspector");

    const server = createDevToolsUiServer({
      host: "127.0.0.1",
      port: 0,
      token: "cap-test-token-1234",
      serveStatic: false,
    });
    const started = await server.start();
    const bridgeUrl = started.bridgeUrls[0]!;
    const createOnlyUiSocket = (url: string) => {
      if (!url.includes(`:${new URL(bridgeUrl).port}`)) {
        throw new Error("Skip MCP socket in UI capability test");
      }
      return new WsClient(url) as unknown as import("behavon/inspector").InspectionBridgeSocket;
    };
    const bridgeNoDispatch = connectInspectionBridge({
      uiHostUrl: bridgeUrl,
      sessionLabel: "read-only-app",
      reconnect: false,
      createSocket: createOnlyUiSocket,
    });
    const bridgeWithDispatch = connectInspectionBridge({
      uiHostUrl: bridgeUrl,
      sessionLabel: "dispatch-app",
      allowDispatch: true,
      reconnect: false,
      createSocket: createOnlyUiSocket,
    });
    try {
      const deadline = Date.now() + 3000;
      while (Date.now() < deadline) {
        const list = server.listSessions().sessions;
        const ro = list.find((s) => s.label === "read-only-app");
        const rw = list.find((s) => s.label === "dispatch-app");
        if (ro?.capabilities !== undefined && rw?.capabilities !== undefined) break;
        await new Promise((r) => setTimeout(r, 25));
      }
      const list = server.listSessions().sessions;
      const ro = list.find((s) => s.label === "read-only-app");
      const rw = list.find((s) => s.label === "dispatch-app");
      expect(ro?.capabilities).not.toContain("dispatch-signal");
      expect(rw?.capabilities).toContain("dispatch-signal");
    } finally {
      bridgeNoDispatch.close();
      bridgeWithDispatch.close();
      await server.stop();
    }
  });
});
