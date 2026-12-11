// @vitest-environment jsdom
// BUG-212: the Watch list of the Model detail must survive a tab change, and must belong to the
// Model it was set on (runtime + Model id), not to the bare Model id.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import Behavon from "behavon";
import { InspectorApp } from "../src/client/App.js";
import type { DevToolsClientAdapter, InspectorSnapshotBundle } from "../src/client/api/devtools-client.js";
import { InspectorAppModel } from "../src/client/models/inspector-model.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeBundle(sessionId: string, modelName: string): InspectorSnapshotBundle {
  const summary = {
    id: 1, name: modelName, status: "active", evaluationCount: 1, commitCount: 1,
    discoveredBeforeAttach: false, scheduled: false, evaluating: false, hasTerminalError: false, createdAt: 1,
  };
  return {
    sessions: ["inproc-1", "inproc-2"].map((sid) => ({
      sessionId: sid, kind: "in-process", runtimeId: `rt-${sid}`, connected: true, createdAt: 1,
    })),
    activeSessionId: sessionId,
    bridgeUrls: [],
    serverReachable: true,
    models: [summary],
    modelTotalCount: 1, modelStatusCounts: { active: 1, disposed: 0 },
    relationshipGraph: { models: [], relations: [] },
    events: [], drops: [], evaluations: [], signals: [], transactions: [],
    diagnosticsSummary: undefined,
    watchedSignals: [],
    modelDetail: {
      found: true, live: true, modelId: 1,
      model: {
        ...summary, input: undefined, queuedInputCount: 0, output: { value: 1 },
        hooks: [], ports: { endpoints: [], snapshots: [] }, observerModelIds: [],
      },
    },
    causalityGraph: undefined,
  } as unknown as InspectorSnapshotBundle;
}

const watchText = (c: HTMLElement) =>
  c.querySelector('[data-testid="watch-expressions-panel"]')?.textContent ?? "(no Watch panel)";

async function withApp(run: (c: HTMLDivElement, appModel: ReturnType<typeof createApp>) => Promise<void>) {
  const appModel = createApp();
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => { root.render(<InspectorApp appModel={appModel} adapter={adapterOf(appModel)} />); });
    await vi.waitFor(() => expect(container.querySelector('button[aria-label="Watch output.value"]')).not.toBeNull());
    await run(container, appModel);
  } finally {
    await act(async () => { root.unmount(); });
    appModel.dispose();
    container.remove();
  }
}

const adapters = new WeakMap<object, DevToolsClientAdapter>();
/** When set, every load answers with this session, as when the watched runtime went away and another took its place. */
let forcedSession: string | null = null;
let defaults: InspectorSnapshotBundle["viewDefaults"];
let modelId = 1;
function createApp() {
  forcedSession = null;
  defaults = undefined;
  modelId = 1;
  const adapter: DevToolsClientAdapter = {
    fetchWorkspaceSnapshot: vi.fn(async (req) => {
      const sid = forcedSession ?? req.preferredSessionId ?? "inproc-1";
      const bundle = makeBundle(sid, sid === "inproc-2" ? "OtherModel" : "CounterModel");
      const model = { ...bundle.models[0]!, id: modelId };
      if (req.sidebarOnly) return { ...bundle, sidebarOnly: true, models: [] };
      return {
        ...bundle,
        viewDefaults: defaults,
        models: [model],
        modelDetail: {
          ...bundle.modelDetail,
          modelId,
          model: { ...bundle.modelDetail!.model, id: modelId },
        },
      };
    }),
    query: vi.fn(async (_session, _method, params) => ({
      signals: [{ modelId: 1, signal: params.signal, operationId: 11, args: [], deliveries: [], timestamp: 1 }],
    })),
    closeSession: vi.fn().mockResolvedValue(undefined),
    exportCurrentSession: vi.fn(),
    importBrowserOfflineSession: vi.fn(),
  } as unknown as DevToolsClientAdapter;
  const appModel = Behavon.createModel(InspectorAppModel, { adapter, defaultAutoRefresh: false });
  adapters.set(appModel, adapter);
  return appModel;
}
const adapterOf = (m: object) => adapters.get(m)!;

describe("BUG-212 Watch list", () => {
  it("survives leaving the inspector tab and coming back", async () => {
    await withApp(async (c, appModel) => {
      await act(async () => { c.querySelector<HTMLButtonElement>('button[aria-label="Watch output.value"]')!.click(); });
      expect(watchText(c)).toContain("output.value");
      await act(async () => { appModel.setActiveTab("timeline"); });
      await vi.waitFor(() => expect(c.querySelector('[data-testid="watch-expressions-panel"]')).toBeNull());
      await act(async () => { appModel.setActiveTab("inspector"); });
      await vi.waitFor(() => expect(c.querySelector('button[aria-label$="atch output.value"]')).not.toBeNull());
      console.log("after leaving the tab and coming back:", watchText(c));
      expect(watchText(c)).toContain("output.value");
    });
  });

  it("is not inherited by Model #1 of another runtime, and comes back with its own Model", async () => {
    await withApp(async (c, appModel) => {
      await act(async () => { c.querySelector<HTMLButtonElement>('button[aria-label="Watch output.value"]')!.click(); });
      expect(watchText(c)).toContain("output.value");
      await act(async () => { appModel.selectSession("inproc-2"); });
      await vi.waitFor(() => expect(c.textContent).toContain("OtherModel"));
      console.log("session inproc-2, Model #1 OtherModel:", watchText(c));
      expect(c.querySelector('[data-testid="watch-expressions-panel"]')).toBeNull();
      await act(async () => { appModel.selectSession("inproc-1"); });
      await vi.waitFor(() => expect(c.textContent).toContain("CounterModel"));
      console.log("back to inproc-1, Model #1 CounterModel:", watchText(c));
      expect(watchText(c)).toContain("output.value");
    });
  });

  it("is not inherited when a reload answers with another runtime whose first Model is also #1", async () => {
    await withApp(async (c, appModel) => {
      await act(async () => { c.querySelector<HTMLButtonElement>('button[aria-label="Watch output.value"]')!.click(); });
      expect(watchText(c)).toContain("output.value");
      forcedSession = "inproc-2";
      await act(async () => { appModel.refreshNow(); });
      await vi.waitFor(() => expect(c.textContent).toContain("OtherModel"));
      console.log("reload answered by rt-inproc-2, Model #1 OtherModel:", watchText(c));
      expect(c.querySelector('[data-testid="watch-expressions-panel"]')).toBeNull();
    });
  });
});

describe("FEAT-058 declared watches", () => {
  it("merges late declarations with manual paths and remembers each instance's dismissals", async () => {
    await withApp(async (c, appModel) => {
      await act(async () => { c.querySelector<HTMLButtonElement>('button[aria-label="Watch output.value"]')!.click(); });
      defaults = { watch: [
        { model: "CounterModel", path: "output.value" },
        { model: "CounterModel", path: "output.missing" },
        { model: "FutureModel", path: "output.value" },
      ] };
      await act(async () => { appModel.refreshNow(); });
      await vi.waitFor(() => expect(watchText(c)).toContain("Watch (2)"));
      expect(watchText(c)).toContain("Declared");
      expect(watchText(c)).toContain("(missing)");
      expect(c.querySelector('[data-testid="unmatched-view-defaults"]')?.textContent).toContain("1");
      await act(async () => { c.querySelector<HTMLButtonElement>('button[aria-label="Unwatch output.value"]')!.click(); });
      expect(watchText(c)).not.toContain("output.value");
      modelId = 2;
      await act(async () => { appModel.refreshNow(); });
      await vi.waitFor(() => expect(watchText(c)).toContain("Watch (2)"));
      modelId = 1;
      await act(async () => { appModel.selectSession("inproc-1"); });
      await vi.waitFor(() => expect(watchText(c)).toContain("Watch (1)"));
      expect(watchText(c)).not.toContain("output.value");
    });
  });

  it("resolves a late Signal and preserves manual selection and clear on reconnect", async () => {
    await withApp(async (c, appModel) => {
      const calls = vi.mocked(adapterOf(appModel).fetchWorkspaceSnapshot).mock.calls;
      await act(async () => { appModel.setActiveTab("timeline"); });
      await vi.waitFor(() => expect(c.querySelector('[data-testid="timeline-mode-lifecycle"]')).not.toBeNull());
      await act(async () => { c.querySelector<HTMLButtonElement>('[data-testid="timeline-mode-lifecycle"]')!.click(); });
      const selector = () => c.querySelector<HTMLSelectElement>('[aria-label="Watch Signal selector"]')!;
      expect(selector().value).toBe("");
      const beforeRefresh = calls.length;
      defaults = { watchSignal: { model: "CounterModel", signal: "increment" } };
      await act(async () => { appModel.refreshNow(); });
      await vi.waitFor(() => expect(selector().value).toBe("1:increment"));
      await vi.waitFor(() => expect(Behavon.getSnapshot(appModel.view)()?.watchedSignals).toHaveLength(1));
      expect(calls).toHaveLength(beforeRefresh + 1);
      const query = adapterOf(appModel).query;
      expect(query).toHaveBeenCalledWith("inproc-1", "getSignalHistory", {
        modelId: 1, signal: "increment", limit: 300,
      });
      await act(async () => { appModel.setModelSearch("OtherModel"); });
      await vi.waitFor(() => expect(Behavon.getSnapshot(appModel.view)()?.models).toHaveLength(0));
      expect(selector().value).toBe("1:increment");
      expect(query).toHaveBeenCalledTimes(1);
      await act(async () => { appModel.setWatchedSignal({ modelId: 1, signal: "manual" }); });
      await act(async () => { appModel.selectSession("inproc-1"); });
      await vi.waitFor(() => expect(query).toHaveBeenLastCalledWith("inproc-1", "getSignalHistory", {
        modelId: 1, signal: "manual", limit: 300,
      }));
      await act(async () => { appModel.selectSession("inproc-2"); });
      await vi.waitFor(() => expect(Behavon.getSnapshot(appModel.view)()?.activeSessionId).toBe("inproc-2"));
      expect(Behavon.getSnapshot(appModel.view)()?.watchedSignal).toBeNull();
      expect(Behavon.getSnapshot(appModel.view)()?.watchedSignals).toHaveLength(0);
      await act(async () => { appModel.selectSession("inproc-1"); });
      await vi.waitFor(() => expect(Behavon.getSnapshot(appModel.view)()?.watchedSignal?.signal).toBe("manual"));
      await act(async () => { appModel.setWatchedSignal(null); });
      await act(async () => { appModel.selectSession("inproc-1"); });
      await vi.waitFor(() => expect(c.querySelector('[data-testid="timeline-mode-lifecycle"]')).not.toBeNull());
      expect(calls.at(-1)?.[0].watchedSignal).toBeNull();
      expect(Behavon.getSnapshot(appModel.view)()?.watchedSignal).toBeNull();
    });
  });

  it("ignores a pending declared Signal response after a manual choice", async () => {
    await withApp(async (_c, appModel) => {
      const pending = Promise.withResolvers<{ signals: readonly unknown[] }>();
      const query = vi.mocked(adapterOf(appModel).query);
      query.mockReturnValueOnce(pending.promise);
      defaults = { watchSignal: { model: "CounterModel", signal: "increment" } };
      await act(async () => { appModel.setActiveTab("timeline"); });
      await vi.waitFor(() => expect(query).toHaveBeenCalledTimes(1));
      await act(async () => { appModel.setWatchedSignal({ modelId: 1, signal: "manual" }); });
      await vi.waitFor(() => expect(Behavon.getSnapshot(appModel.view)()?.watchedSignal?.signal).toBe("manual"));
      await act(async () => { pending.resolve({ signals: [{ modelId: 1, signal: "increment" }] }); });
      expect(Behavon.getSnapshot(appModel.view)()?.watchedSignals).toHaveLength(0);
      expect(query).toHaveBeenCalledTimes(1);
    });
  });
});
