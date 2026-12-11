import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon, { type ModelInstance } from "behavon";
import { createInspectionCollector, runtimeInspector } from "behavon/inspector";
import { createDevToolsClientAdapter, MODEL_LIST_LIMIT } from "../src/client/api/devtools-client.js";
import { ModelExplorerSidebar } from "../src/client/components/ModelExplorerSidebar.js";
import { deriveRecentActivity } from "../src/client/models/recent-activity.js";
import { createDevToolsUiServer } from "../src/server/index.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const Leaf = (input: number): number => input;

describe("Shared session discovery", () => {
  it("waits for hello before resolving a shared bridge and rejects ambiguous sessions", async () => {
    let calls = 0;
    const live = { sessionId: "live-2", runtimeId: "same", kind: "live", status: { bridgeId: "target" } };
    const adapter = createDevToolsClientAdapter({
      fetchImpl: async (_url, init) => {
        if (init?.method === "GET") {
          calls++;
          const sessions = calls === 1
            ? [{ sessionId: "live-2", runtimeId: "pending-handshake", kind: "live" }]
            : calls === 2 ? [live] : [live, { ...live, sessionId: "live-3" }];
          return Response.json({ ok: true, sessions, activeSessionId: "live-2" });
        }
        return Response.json({ ok: true, result: { session: live, data: { models: [], totalCount: 0 } } });
      },
    });
    const input = { preferredSessionId: "bridge:target", includeDisposed: false };
    expect((await adapter.fetchWorkspaceSnapshot(input)).activeSessionId).toBe("live-2");
    expect(calls).toBe(2);
    await expect(adapter.fetchWorkspaceSnapshot(input)).rejects.toThrow(/ambiguous/);
  });
});

describe("Model list past the list limit", () => {
  it("finds, selects, and inspects a Model past the limit, and reports the total", async () => {
    const collector = createInspectionCollector();
    const server = createDevToolsUiServer({ port: 0 });
    const models: ModelInstance<number, number>[] = [];
    try {
      const { httpUrl } = await server.start();
      const session = server.registerCollectorSession(collector, { label: "many models" });
      for (let index = 0; index < MODEL_LIST_LIMIT + 20; index += 1) {
        models.push(Behavon.createModel(Leaf, index));
      }
      const lastId = runtimeInspector.getModelId(models.at(-1)!) as number;
      const adapter = createDevToolsClientAdapter({ apiBaseUrl: httpUrl, token: server.token });

      const unfiltered = await adapter.fetchWorkspaceSnapshot({
        preferredSessionId: session.sessionId,
        includeDisposed: true,
      });
      expect(unfiltered.models).toHaveLength(MODEL_LIST_LIMIT);
      expect(unfiltered.modelTotalCount).toBeGreaterThanOrEqual(MODEL_LIST_LIMIT + 20);
      expect(unfiltered.models.some((model) => model.id === lastId)).toBe(false);

      const searched = await adapter.fetchWorkspaceSnapshot({
        preferredSessionId: session.sessionId,
        includeDisposed: true,
        modelSearch: `#${lastId}`,
      });
      expect(searched.models.map((model) => model.id)).toEqual([lastId]);
      expect(searched.modelTotalCount).toBe(1);

      const selected = await adapter.fetchWorkspaceSnapshot({
        preferredSessionId: session.sessionId,
        includeDisposed: true,
        selectedModelId: lastId,
      });
      expect(selected.modelDetail).toMatchObject({ found: true, live: true });
      expect(selected.modelDetail?.model?.id).toBe(lastId);
    } finally {
      for (const model of models) model.dispose();
      collector.disconnect();
      await server.stop();
    }
  });

  it("counts active and disposed Models over every match, not only the listed ones (REVIEW-155)", async () => {
    const collector = createInspectionCollector();
    const server = createDevToolsUiServer({ port: 0 });
    const models: ModelInstance<number, number>[] = [];
    try {
      const { httpUrl } = await server.start();
      const session = server.registerCollectorSession(collector, { label: "status counts" });
      for (let index = 0; index < MODEL_LIST_LIMIT + 20; index += 1) {
        models.push(Behavon.createModel(Leaf, index));
      }
      // Dispose the last 30, so some disposed Models sit past the list limit.
      for (const model of models.slice(-30)) model.dispose();
      const adapter = createDevToolsClientAdapter({ apiBaseUrl: httpUrl, token: server.token });

      const all = await adapter.fetchWorkspaceSnapshot({ preferredSessionId: session.sessionId, includeDisposed: true });
      expect(all.models).toHaveLength(MODEL_LIST_LIMIT);
      expect(all.modelStatusCounts.active + all.modelStatusCounts.disposed).toBe(all.modelTotalCount);
      expect(all.modelStatusCounts.disposed).toBeGreaterThanOrEqual(30);
      expect(all.modelStatusCounts.active).toBe(all.modelTotalCount - all.modelStatusCounts.disposed);

      const liveOnly = await adapter.fetchWorkspaceSnapshot({ preferredSessionId: session.sessionId, includeDisposed: false });
      expect(liveOnly.modelStatusCounts).toEqual({ active: liveOnly.modelTotalCount, disposed: 0 });

      const searched = await adapter.fetchWorkspaceSnapshot({
        preferredSessionId: session.sessionId,
        includeDisposed: true,
        modelSearch: `#${runtimeInspector.getModelId(models.at(-1)!) as number}`,
      });
      expect(searched.modelStatusCounts).toEqual({ active: 0, disposed: 1 });

      const container = document.createElement("div");
      const root = createRoot(container);
      try {
        act(() => {
          root.render(
            <ModelExplorerSidebar
              allModels={all.models}
              totalModelCount={all.modelTotalCount}
              statusCounts={all.modelStatusCounts}
              filteredModels={all.models}
              selectedModelId={null}
              search=""
              statusFilter="all"
              includeDisposed
              showActivityOverlay={false}
              recentActivity={deriveRecentActivity([], [])}
              onSelectModel={() => undefined}
              onSearchChange={() => undefined}
              onStatusFilterChange={() => undefined}
              onIncludeDisposedChange={() => undefined}
            />,
          );
        });
        expect(container.querySelector(".summary-pill")?.textContent).toBe(
          `${all.modelStatusCounts.active} active · ${all.modelStatusCounts.disposed} disposed`,
        );
      } finally {
        act(() => root.unmount());
      }
    } finally {
      for (const model of models.slice(0, Math.max(0, models.length - 30))) model.dispose();
      collector.disconnect();
      await server.stop();
    }
  });

  it("tells the user when the list holds fewer Models than match", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    const shown = [{
      id: 1,
      name: "Leaf",
      status: "active",
      createdAt: 0,
      evaluationCount: 1,
      commitCount: 1,
      scheduled: false,
      evaluating: false,
      hasTerminalError: false,
      discoveredBeforeAttach: false,
    }] as const;
    const render = (totalModelCount: number) => act(() => {
      root.render(
        <ModelExplorerSidebar
          allModels={shown}
          totalModelCount={totalModelCount}
          statusCounts={{ active: 1, disposed: 0 }}
          filteredModels={shown}
          selectedModelId={1}
          search=""
          statusFilter="all"
          includeDisposed
          showActivityOverlay={false}
          recentActivity={deriveRecentActivity([], [])}
          onSelectModel={() => undefined}
          onSearchChange={() => undefined}
          onStatusFilterChange={() => undefined}
          onIncludeDisposedChange={() => undefined}
        />,
      );
    });
    try {
      render(1);
      expect(container.querySelector("[data-testid='model-list-truncated']")).toBeNull();
      render(700);
      expect(container.querySelector("[data-testid='model-list-truncated']")?.textContent).toContain("Showing 1 of 700");
    } finally {
      act(() => root.unmount());
    }
  });
});
