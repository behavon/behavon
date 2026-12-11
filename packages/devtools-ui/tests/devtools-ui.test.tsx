import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon, { type ModelInstance } from "behavon";
import { InspectorApp } from "../src/client/App.js";
import { createDevToolsClientAdapter } from "../src/client/api/devtools-client.js";
import {
  InspectorAppModel,
  type InspectorModelInput,
  type InspectorPort,
  type InspectorViewState,
} from "../src/client/models/inspector-model.js";
import { createDevToolsUiServer } from "../src/server/index.js";
import { findBehavonQueryEntry } from "./behavon-query-entry.js";

// Enable React 19 act() environment flag for clean synchronous DOM flushes in jsdom
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function waitForUi(predicate: () => boolean, label = "UI state", timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() <= deadline) {
    let matched = false;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      matched = predicate();
    });
    if (matched) return;
  }
  throw new Error(`Timed out waiting for DevTools ${label}`);
}

function clickElement(el: Element | null | undefined): void {
  if (el === null || el === undefined) {
    throw new Error("Expected clickable DOM element to exist");
  }
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

function setInputValue(input: HTMLInputElement, nextValue: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(input, nextValue);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

const optionalBehavonQueryEntry = findBehavonQueryEntry(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."),
);

describe("behavon-devtools-ui Standalone Web Inspector (Live Bridge + behavon-query + Offline JSON)", () => {
  it.skipIf(optionalBehavonQueryEntry === undefined)(
    "serves static client bundle and inspects a live out-of-process Behavon + behavon-query app across all 5 tabs, then replays exported JSON offline",
    async () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const repoRoot = path.resolve(here, "../../..");
    const behavonEntryUrl = pathToFileURL(path.join(repoRoot, "dist/index.js")).href;
    const inspectorEntryUrl = pathToFileURL(path.join(repoRoot, "dist/inspector.js")).href;
    const behavonQueryUrl = pathToFileURL(optionalBehavonQueryEntry!).href;
    const wsModuleUrl = pathToFileURL(
      path.join(here, "../node_modules/ws/index.js"),
    ).href;

    const server = createDevToolsUiServer({
      host: "127.0.0.1",
      port: 0,
    });
    const started = await server.start();

    // 1. Verify built static SPA HTML is served from dist/client/
    const indexRes = await fetch(`${started.httpUrl}/`);
    expect(indexRes.status).toBe(200);
    const indexHtml = await indexRes.text();
    expect(indexHtml).toContain("<title>Behavon DevTools Inspector</title>");

    // 2. Launch an isolated child Node process running a real Behavon + behavon-query app connected over TCP WebSocket!
    const childScript = `
      import WebSocket from ${JSON.stringify(wsModuleUrl)};
      import Behavon from ${JSON.stringify(behavonEntryUrl)};
      import {
        connectInspectionBridge,
        getCauseTokenForSignal,
        prepareBridgeConnectUrl,
        withCauseToken,
      } from ${JSON.stringify(inspectorEntryUrl)};
      import {
        createMutation,
        createQuery,
        createQueryClient,
        useQuery,
      } from ${JSON.stringify(behavonQueryUrl)};

      const expectedWireUrl = prepareBridgeConnectUrl(${JSON.stringify(started.bridgeUrls[0])}).connectUrl;
      const bridge = connectInspectionBridge({
        uiHostUrl: ${JSON.stringify(started.bridgeUrls[0])},
        sessionLabel: "order-and-todos",
        viewDefaults: {
          watch: [{ model: "TodoBoardModel", path: "output.status" }],
          watchSignal: { model: "TodoBoardModel", signal: "toggle" },
        },
        collectorOptions: { autoConnect: true },
        createSocket: (url) => {
          if (url !== expectedWireUrl) throw new Error("MCP host is not running");
          return new WebSocket(url);
        },
      });

      const EphemeralModel = (n) => n * 2;
      const ephemeral = Behavon.createModel(EphemeralModel, 21);
      ephemeral.dispose();

      const orderPort = Behavon.createPort({ cancel: Behavon.SignalType() });
      const inventoryPort = Behavon.createPort({ restore: Behavon.SlotType() });
      const paymentPort = Behavon.createPort({ refund: Behavon.SlotType() });
      const summaryPort = Behavon.createPort({ summarySnap: Behavon.SnapshotType() });
      const paymentIds = Behavon.createId({ refundTotal: Behavon.StateType() });

      const OrderModel = () => {
        const cancel = Behavon.useCallback((_orderId) => undefined, []);
        Behavon.useSignal(orderPort, "cancel", cancel);
        Behavon.useExport(orderPort, "cancel");
        return "ready";
      };

      const InventoryModel = (initialStock) => {
        const [stock, setStock] = Behavon.useState(initialStock);
        const restore = Behavon.useCallback((_orderId) => {
          setStock((prev) => prev + 1);
        }, [setStock]);
        Behavon.useSlot(inventoryPort, "restore", restore);
        return stock;
      };

      const PaymentModel = () => {
        const [refunded] = Behavon.useLabelState(paymentIds.refundTotal, 0);
        const refund = Behavon.useCallback((_orderId) => {
          const tx = Behavon.createId();
          Behavon.transaction.start(tx, [paymentIds.refundTotal]);
          Behavon.transaction.run(tx, ({ get, set }) => {
            set(paymentIds.refundTotal, get(paymentIds.refundTotal) + 100);
          });
          Behavon.transaction.commit(tx);
        }, []);
        Behavon.useSlot(paymentPort, "refund", refund);
        return refunded;
      };

      const SummaryCoordinatorModel = (deps) => {
        const orderProxy = Behavon.usePort(deps.order);
        const invProxy = Behavon.usePort(deps.inventory);
        const payProxy = Behavon.usePort(deps.payment);
        Behavon.useConnect(orderProxy.cancel, invProxy.restore);
        Behavon.useConnect(orderProxy.cancel, payProxy.refund);
        const [stock] = Behavon.useModel(deps.inventory);
        const [refunded] = Behavon.useModel(deps.payment);
        const text = "stock=" + stock + ",refunded=" + refunded;
        const snapId = Behavon.useExport(summaryPort, "summarySnap");
        const [, publish] = Behavon.useSnapshot(snapId);
        Behavon.useEffect(() => {
          publish(text);
        }, [publish, text]);
        return text;
      };

      const todos = [{ id: 1, title: "Build Inspector UI", done: false }];
      const todosQuery = createQuery({
        name: "todosQuery",
        fn: ({ api }) => api.get("/todos"),
      });
      const toggleTodo = createMutation({
        name: "toggleTodo",
        fn: (vars, { api }) => api.patch("/todos/" + vars.id, { done: vars.done }),
      });
      const ApiClient = createQueryClient({ name: "TodoApi" });
      const todoPort = Behavon.createPort({
        view: Behavon.SnapshotType(),
        toggle: Behavon.SignalType(),
      });

      const clientInput = {
        transport: async (req) => {
          if (req.method === "PATCH") {
            const body = JSON.parse(String(req.body ?? "{}"));
            todos[0] = { ...todos[0], done: body.done };
            return { status: 200, headers: {}, data: todos[0] };
          }
          return { status: 200, headers: {}, data: [...todos] };
        },
        getToken: () => "tok-1",
        setToken: () => undefined,
      };

      const TodoBoardModel = (input) => {
        const [, api] = Behavon.useResource(ApiClient, input);
        Behavon.useEffect(() => {
          api.open();
          return () => api.abort();
        }, [api]);
        const list = useQuery(api, todosQuery, []);
        const saver = Behavon.useFuture(async (vars, { signal }) => {
          const client = api.client();
          await client.mutate(toggleTodo, vars, { signal, reason: "ui-toggle" });
          const token = getCauseTokenForSignal(signal);
          await withCauseToken(token, () =>
            client.invalidate(todosQuery, [], { reason: "todo-updated" }));
        }, { concurrency: "serial" });
        const viewId = Behavon.useExport(todoPort, "view");
        const [, publish] = Behavon.useSnapshot(viewId);
        Behavon.useEffect(() => {
          publish(list);
        }, [publish, list]);
        const toggle = Behavon.useCallback((id, done) => {
          saver.start({ id, done }).catch(() => undefined);
        }, [saver]);
        Behavon.useSignal(todoPort, "toggle", toggle);
        Behavon.useExport(todoPort, "toggle");
        return list;
      };

      const order = Behavon.createModel(OrderModel, undefined);
      const inventory = Behavon.createModel(InventoryModel, 5);
      const payment = Behavon.createModel(PaymentModel, undefined);
      const summary = Behavon.createModel(SummaryCoordinatorModel, { order, inventory, payment });
      const board = Behavon.createModel(TodoBoardModel, clientInput);

      await new Promise((r) => setTimeout(r, 80));
      order.cancel("ORD-77");
      board.toggle(1, true);
      await new Promise((r) => setTimeout(r, 120));

      process.stdout.write("READY\\n");
      process.stdin.resume();
      process.on("SIGTERM", () => {
        bridge.close();
        board.dispose();
        summary.dispose();
        payment.dispose();
        inventory.dispose();
        order.dispose();
        process.exit(0);
      });
    `;

    let child: ChildProcess | undefined;
    let container: HTMLDivElement | undefined;
    let root: Root | undefined;
    let liveAppModel: ModelInstance<InspectorModelInput, InspectorViewState, InspectorPort> | undefined;
    let offlineContainer: HTMLDivElement | undefined;
    let offlineRoot: Root | undefined;
    let offlineAppModel: ModelInstance<InspectorModelInput, InspectorViewState, InspectorPort> | undefined;

    try {
      child = spawn(process.execPath, ["--input-type=module", "-e", childScript], {
        stdio: ["pipe", "pipe", "pipe"],
      });

      await new Promise<void>((resolve, reject) => {
        let out = "";
        let err = "";
        child!.stdout?.on("data", (chunk: Buffer) => {
          out += chunk.toString("utf8");
          if (out.includes("READY")) resolve();
        });
        child!.stderr?.on("data", (chunk: Buffer) => {
          err += chunk.toString("utf8");
        });
        child!.once("exit", (code) => {
          if (!out.includes("READY")) {
            reject(new Error(`Child target app exited early (${code}): ${err}`));
          }
        });
      });

      // Wait until UI server completes PQC handshake and receives hello for the live WebSocket session
      await waitForUi(() => server.listSessions().sessions[0]?.label === "order-and-todos");

      // 3. Mount the Behavon-dogfooded React InspectorApp in jsdom against the live server!
      const methods: string[] = [];
      const liveAdapter = createDevToolsClientAdapter({
        apiBaseUrl: started.httpUrl,
        token: server.token,
        fetchImpl: (url, init) => {
          if (typeof init?.body === "string") methods.push(JSON.parse(init.body).method);
          return fetch(url, init);
        },
      });
      liveAppModel = Behavon.createModel(InspectorAppModel, {
        adapter: liveAdapter,
        defaultAutoRefresh: false,
      });

      container = document.createElement("div");
      document.body.appendChild(container);
      await act(async () => {
        root = createRoot(container!);
        root.render(<InspectorApp appModel={liveAppModel!} adapter={liveAdapter} />);
      });

      await waitForUi(
        () =>
          container!.textContent?.includes("order-and-todos") === true &&
          container!.textContent?.includes("5 active · 1 disposed") === true &&
          container!.querySelector('[data-testid="model-inspector-detail"]') !== null,
      );

      // --- Tab 1: Model Explorer & Model Inspector ---
      expect(container.textContent).toContain("order-and-todos");
      expect(container.textContent).toContain("TodoBoardModel");
      expect(container.textContent).toContain("SummaryCoordinatorModel");
      expect(container.textContent).toContain("EphemeralModel");

      // Search in Model Explorer for TodoBoardModel and click it
      const searchInput = container.querySelector('input[aria-label="Search Models"]') as HTMLInputElement;
      setInputValue(searchInput, "TodoBoard");
      await waitForUi(() => container!.querySelectorAll(".model-card").length === 1);
      const todoModelBtn = container.querySelector(".model-card")!;
      clickElement(todoModelBtn);

      await waitForUi(
        () =>
          container!
            .querySelector('[data-testid="model-inspector-detail"]')
            ?.textContent?.includes("TodoBoardModel") === true,
      );
      const detailEl = container.querySelector('[data-testid="model-inspector-detail"]')!;
      expect(detailEl.textContent).toContain("useResource");
      expect(detailEl.textContent).toContain("useFuture");
      expect(detailEl.textContent).toContain("[Getter]");
      expect(detailEl.querySelector(".watch-row")?.textContent).toContain("output.status");

      // Expand lazy ValueTreeView node `0: {id, title, done}` inside Committed Output
      const collapsedItemToggle = [...detailEl.querySelectorAll(".vt-toggle")].find((btn) =>
        btn.textContent?.includes("{id, title, done}"),
      );
      clickElement(collapsedItemToggle);
      expect(detailEl.textContent).toContain("Build Inspector UI");

      // Reset search filter
      setInputValue(searchInput, "");
      await waitForUi(() => container!.querySelectorAll(".model-card").length === 6);

      // --- Jump from Evaluation Reason directly to Tab 3: Causality Graph (DAG) ---
      expect(methods.filter((method) => method === "getViewDefaults")).toHaveLength(1);
      expect([...new Set(methods.filter((method) => method !== "getViewDefaults"))])
        .toEqual(["listModels", "inspectModel", "getHookSites"]);
      methods.length = 0;
      expect(container.querySelector(".eval-row")).toBeNull();
      clickElement([...container.querySelectorAll("label")].find((l) => l.textContent?.includes("Evaluation history"))?.querySelector("input"));
      await waitForUi(() => container!.querySelector(".eval-row") !== null);
      expect(methods).toEqual(["getEvaluationHistory", "inspectModel"]);
      const targetEvalRow = [...container.querySelectorAll(".eval-row")].find((row) =>
        row.textContent?.includes("invalidate(todo-updated)"),
      );
      expect(targetEvalRow).toBeDefined();
      clickElement(targetEvalRow!.querySelector(".trace-btn"));

      await waitForUi(
        () =>
          container!
            .querySelector('[data-testid="causality-dag-svg"]')
            ?.textContent?.includes("invalidate todosQuery[]") === true,
      );
      const dagSvgText = container.querySelector('[data-testid="causality-dag-svg"]')!.textContent!;
      expect(dagSvgText).toContain("toggle (Signal)");
      expect(dagSvgText).toContain("invalidate todosQuery[]");
      expect(dagSvgText).toContain("GET /todos → 200");
      expect(dagSvgText).toContain("todosQuery[] → fulfilled");

      // Select the root `toggle (Signal)` node in the SVG and click "Re-root Forward" to inspect full fan-out (including PATCH /todos/1)!
      const toggleDagNode = [...container.querySelectorAll('[data-testid^="dag-node-"]')].find(
        (node) => node.textContent?.includes("toggle (Signal)"),
      );
      clickElement(toggleDagNode);
      await waitForUi(
        () =>
          container!
            .querySelector('[data-testid="causality-node-detail"]')
            ?.textContent?.includes("toggle (Signal)") === true,
        "selected DAG node detail",
      );
      const nodeDetail = container.querySelector('[data-testid="causality-node-detail"]')!;
      expect(nodeDetail.textContent).toContain("Coalesced Events");

      const rerootForwardBtn = [...nodeDetail.querySelectorAll("button")].find((btn) =>
        btn.textContent?.includes("Re-root Forward"),
      );
      clickElement(rerootForwardBtn);
      await waitForUi(() =>
        container!
          .querySelector('[data-testid="causality-dag-svg"]')!
          .textContent!.includes("PATCH /todos/1 → 200"),
      );
      const forwardSvgText = container.querySelector('[data-testid="causality-dag-svg"]')!.textContent!;
      expect(forwardSvgText).toContain("PATCH /todos/1 → 200");
      expect(forwardSvgText).toContain("GET /todos → 200");

      // Switch Causality view mode to UML Sequence Diagram
      clickElement(container.querySelector('[data-testid="causality-mode-sequence"]'));
      await waitForUi(
        () => container!.querySelector('[data-testid="causality-sequence-svg"]') !== null,
      );
      const seqSvgText = container.querySelector('[data-testid="causality-sequence-svg"]')!.textContent!;
      expect(seqSvgText).toContain("External / View");
      expect(seqSvgText).toContain("TodoBoardModel");
      expect(seqSvgText).toContain("[behavon-query]");
      expect(seqSvgText).toContain(".toggle(2)");
      expect(seqSvgText).toContain("PATCH /todos/1");
      expect(seqSvgText).toContain("Microtask Scheduler Flush");
      expect(seqSvgText).toContain("eval → commit");

      // Switch Causality view mode to UML Timing Diagram
      clickElement(container.querySelector('[data-testid="causality-mode-timing"]'));
      await waitForUi(
        () => container!.querySelector('[data-testid="causality-timing-svg"]') !== null,
      );
      const timingSvg = container.querySelector('[data-testid="causality-timing-svg"]')!;
      const timingSvgText = timingSvg.textContent!;
      expect(timingSvgText).toContain("TodoBoardModel");
      expect(timingSvgText).toContain("[behavon-query]");
      expect(timingSvgText).toContain(".toggle()");
      expect(timingSvgText).toContain("Eval → commit");
      expect(timingSvgText).toContain("ACT");
      expect(timingSvgText).toContain("QUE");
      expect(timingSvgText).toContain("IDL");

      // Toggle Compress Idle Gaps -> Linear scale and back to DAG
      clickElement(container.querySelector('[data-testid="timing-compress-gaps"]'));
      expect(container.querySelector('[data-testid="causality-timing-svg"]')).not.toBeNull();
      clickElement(container.querySelector('[data-testid="causality-mode-dag"]'));
      await waitForUi(
        () => container!.querySelector('[data-testid="causality-dag-svg"]') !== null,
      );

      // --- Tab 2: Execution Timeline (with behavon-query external source filter) ---
      clickElement(container.querySelector('[data-testid="tab-timeline"]'));
      await waitForUi(() => container!.querySelector('[data-testid="timeline-panel"]') !== null);
      const sourceInput = container.querySelector(
        'input[aria-label="Filter external source"]',
      ) as HTMLInputElement;
      setInputValue(sourceInput, "behavon-query");
      await waitForUi(() =>
        container!.querySelector('[data-testid="timeline-panel"]')!.textContent!.includes("mutate toggleTodo"),
      );
      expect(container.querySelector('[data-testid="timeline-panel"]')!.textContent).toContain(
        "[behavon-query]",
      );
      clickElement(container.querySelector('[data-testid="timeline-mode-lifecycle"]'));
      await waitForUi(() =>
        container!.querySelector<HTMLSelectElement>('[aria-label="Watch Signal selector"]')?.value.endsWith(":toggle") === true,
      );

      methods.length = 0;
      // --- Tab 4: Relationship Graph (3-party useConnect + useModel + usePort + Recent Activity Overlay) ---
      clickElement(container.querySelector('[data-testid="tab-relationships"]'));
      await waitForUi(
        () => container!.querySelector('[data-testid="relationship-graph-svg"]') !== null,
      );
      expect(methods).toEqual(["getRelationshipGraph", "getEvents"]);
      const relSvgText = container.querySelector('[data-testid="relationship-graph-svg"]')!.textContent!;
      expect(relSvgText).toContain("SummaryCoordinatorModel");
      expect(relSvgText).toContain("OrderModel");
      expect(relSvgText).toContain("InventoryModel");
      expect(relSvgText).toContain("PaymentModel");
      expect(relSvgText).toContain("useModel (observes)");
      expect(relSvgText).toContain("cancel → restore");
      expect(relSvgText).toContain("cancel → refund");
      expect(relSvgText).toContain("ENTRY+COMMIT");

      const waveBanner = container.querySelector('[data-testid="latest-wave-banner"]')!;
      expect(waveBanner.textContent).toContain("TodoBoardModel");
      expect(waveBanner.textContent).toContain(".toggle");
      expect(waveBanner.textContent).toContain("external-store");

      // Select InventoryModel node in the Relationship Graph to inspect its earlier-wave Slot delivery & state cause
      const inventoryRelNode = [...container.querySelectorAll('[data-testid^="rel-node-"]')].find(
        (node) => node.textContent?.includes("InventoryModel"),
      );
      clickElement(inventoryRelNode);
      await waitForUi(
        () =>
          container!
            .querySelector('[data-testid="rel-selected-activity"]')
            ?.textContent?.includes("InventoryModel") === true,
      );
      const relSelectedText = container.querySelector('[data-testid="rel-selected-activity"]')!.textContent!;
      expect(relSelectedText).toContain("Slot .restore");
      expect(relSelectedText).toContain("state[0]");

      methods.length = 0;
      setInputValue(searchInput, "InventoryModel");
      await waitForUi(() => container!.querySelectorAll(".model-card").length === 1 && methods.length > 0);
      expect(methods).toEqual(["listModels"]);
      expect(container.querySelector('[data-testid="relationship-graph-svg"]')?.textContent).toContain("PaymentModel");
      setInputValue(searchInput, "");
      await waitForUi(() => container!.querySelectorAll(".model-card").length === 6 && methods.length > 1);
      expect(methods).toEqual(["listModels", "listModels"]);
      methods.length = 0;
      // --- Tab 5: Signals & Transactions ---
      clickElement(container.querySelector('[data-testid="tab-signals-transactions"]'));
      await waitForUi(
        () => container!.querySelector('[data-testid="signals-transactions-panel"]')?.textContent?.includes(".cancel") === true,
      );
      // getEvents reads the rule Fact loads drawn under each Signal call.
      expect(methods).toEqual(["getSignalHistory", "getEvents"]);
      const sigPanelText = container.querySelector('[data-testid="signals-transactions-panel"]')!.textContent!;
      expect(sigPanelText).toContain(".cancel");
      expect(sigPanelText).toContain(".restore");
      expect(sigPanelText).toContain(".refund");

      // Switch sub-tab to Transaction Inspector
      methods.length = 0;
      const txSubTabBtn = [...container.querySelectorAll(".seg-btn")].find((b) =>
        b.textContent?.includes("Transaction Inspector"),
      );
      clickElement(txSubTabBtn);
      await waitForUi(() => container!.querySelector('[data-testid="tx-card-1"]') !== null);
      expect(methods).toEqual(["getTransactionHistory"]);
      const txText = container.querySelector('[data-testid="tx-card-1"]')!.textContent!;
      expect(txText).toContain("committed");
      expect(txText).toContain("100");

      methods.length = 0;
      clickElement(container.querySelector('[data-testid="tab-diagnostics"]'));
      await waitForUi(() => methods.includes("getAnomalies"));
      expect(methods.filter((method) => method === "getAnomalies")).toHaveLength(1);
      expect(methods).toContain("getDiagnosticsSummary");
      expect(methods).not.toContain("getRelationshipGraph");
      expect(methods).not.toContain("getEvents");

      // 4. Export session JSON from live session, shut down server & child app, and verify pure Browser Offline JSON replay!
      const liveSessionId = server.listSessions().sessions[0]!.sessionId;
      const exportedJson = await liveAdapter.exportCurrentSession(liveSessionId);

      // Unmount live tree cleanly before stopping server
      await act(async () => {
        root?.unmount();
        root = undefined;
      });
      liveAppModel.dispose();
      liveAppModel = undefined;

      child.kill();
      child = undefined;
      await server.stop();

      const offlineAdapter = createDevToolsClientAdapter({
        apiBaseUrl: "http://127.0.0.1:1",
        fetchImpl: async () => {
          throw new Error("Network disabled in browser offline mode test");
        },
      });
      offlineAppModel = Behavon.createModel(InspectorAppModel, {
        adapter: offlineAdapter,
        defaultAutoRefresh: false,
      });

      offlineContainer = document.createElement("div");
      document.body.appendChild(offlineContainer);
      await act(async () => {
        offlineRoot = createRoot(offlineContainer!);
        offlineRoot.render(<InspectorApp appModel={offlineAppModel!} adapter={offlineAdapter} />);
      });

      await waitForUi(
        () => offlineContainer!.querySelector('[data-testid="welcome-empty-state"]') !== null,
      );
      expect(offlineContainer.textContent).toContain("Browser Offline Mode");

      act(() => {
        offlineAppModel!.importOfflineSession(exportedJson, "incident-dump.json");
      });

      await waitForUi(
        () =>
          offlineContainer!.textContent?.includes("incident-dump.json") === true &&
          offlineContainer!.textContent?.includes("5 active · 1 disposed") === true,
      );

      clickElement(offlineContainer.querySelector('[data-testid="tab-causality"]'));
      await waitForUi(
        () => offlineContainer!.querySelector('[data-testid="causality-dag-svg"]') !== null,
        "offline default causality DAG",
      );
      expect(
        offlineContainer.querySelector('[data-testid="causality-dag-svg"]')!.textContent,
      ).toContain("toggle (Signal)");
    } finally {
      if (child !== undefined) {
        child.kill();
      }
      await act(async () => {
        offlineRoot?.unmount();
      });
      liveAppModel?.dispose();
      offlineAppModel?.dispose();
      container?.remove();
      offlineContainer?.remove();
      await server.stop();
    }
  }, 15_000);
});
