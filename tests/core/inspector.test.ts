import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build as viteBuild } from "vite";
import { describe, expect, it, vi } from "vitest";
import Behavon, { bag, crl, rl, term, v } from "behavon";
import type {
  MachineController,
  Model,
  ModelInstance,
  ResourceAbortSignal,
  Signal,
  Slot,
  SnapshotRootId,
} from "behavon";
import { inspectCollectorRetentionForTests } from "../../src/internal/inspection-collector";
import { inspectModelInstanceForTests } from "../../src/internal/model-inspection";
import {
  connectInspectionBridge,
  createBridgePqcClientHandshake,
  createBridgePqcServerHandshake,
  createInspectionCollector,
  createOfflineInspectionCollector,
  diffInspectionValues,
  executeInspectionQuery,
  getCauseTokenForSignal,
  getCurrentCauseToken,
  INSPECTION_SESSION_SCHEMA_VERSION,
  inspectionBridgeProtocol,
  lookupInspectionPath,
  prepareBridgeConnectUrl,
  recordExternalEvent,
  runtimeInspector,
  serializeInspectionValue,
  serializeInspectionValueWithIds,
  validateBridgeToken,
  withCauseToken,
  withExternalCause,
  withInspectionReason,
  type CauseToken,
  type ExternalOperationEvent,
  type PqcClientFinishMessage,
  type PqcEncryptedFrameMessage,
  type PqcTransportChannel,
  type InspectionBridgeRequestMessage,
  type InspectionBridgeSocket,
  type InspectionEvent,
} from "behavon/inspector";

interface CounterPort {
  readonly increment: Signal<readonly [step?: number]>;
  readonly same: Signal<readonly []>;
  readonly status: SnapshotRootId<number>;
}
const counterPort = Behavon.createPort<CounterPort>({
  increment: Behavon.SignalType(),
  same: Behavon.SignalType(),
  status: Behavon.SnapshotType(),
});

interface OrderPort {
  readonly cancel: Signal<readonly [orderId: string]>;
}
const orderPort = Behavon.createPort<OrderPort>({
  cancel: Behavon.SignalType(),
});

interface InventoryPort {
  readonly restore: Slot<readonly [orderId: string]>;
}
const inventoryPort = Behavon.createPort<InventoryPort>({
  restore: Behavon.SlotType(),
});

interface PaymentPort {
  readonly refund: Slot<readonly [orderId: string]>;
}
const paymentPort = Behavon.createPort<PaymentPort>({
  refund: Behavon.SlotType(),
});

interface SummaryPort {
  readonly summarySnap: SnapshotRootId<string>;
}
const summaryPort = Behavon.createPort<SummaryPort>({
  summarySnap: Behavon.SnapshotType(),
});

interface BankAccountPort {
  readonly adjust: Signal<readonly [delta: number]>;
  readonly transferOut: Signal<readonly [amount: number]>;
  readonly plainBump: Signal<readonly []>;
}
const bankAccountPort = Behavon.createPort<BankAccountPort>({
  adjust: Behavon.SignalType(),
  transferOut: Behavon.SignalType(),
  plainBump: Behavon.SignalType(),
});

const accountStateIds = Behavon.createId({
  balance: Behavon.StateType<number>(),
  transfers: Behavon.StateType<number>(),
});

interface SearchPort {
  readonly search: Signal<readonly [query: string]>;
  readonly cancelSearch: Signal<readonly []>;
  readonly resultSnap: SnapshotRootId<string>;
}
const searchPort = Behavon.createPort<SearchPort>({
  search: Behavon.SignalType(),
  cancelSearch: Behavon.SignalType(),
  resultSnap: Behavon.SnapshotType(),
});

interface SessionPort {
  readonly connectSession: Signal<readonly []>;
  readonly sendAction: Signal<readonly [payload: string]>;
  readonly disconnectSession: Signal<readonly []>;
  readonly phaseSnap: SnapshotRootId<string>;
}
const sessionPort = Behavon.createPort<SessionPort>({
  connectSession: Behavon.SignalType(),
  sendAction: Behavon.SignalType(),
  disconnectSession: Behavon.SignalType(),
  phaseSnap: Behavon.SnapshotType(),
});

const sessionResource = Behavon.createResource({
  open: ({ input }: { input: string; signal: ResourceAbortSignal; terminated(reason: string): void }) =>
    Promise.resolve({ endpoint: input }),
  close: () => Promise.resolve(),
  abort: () => undefined,
  actions: {
    send: ({ resource }: { resource: { endpoint: string }; signal: ResourceAbortSignal }, payload: string) =>
      `${resource.endpoint}:${payload}`,
  },
});

interface MachineDriverPort {
  readonly advance: Signal<readonly []>;
  readonly termSnap: SnapshotRootId<unknown>;
}
const machineDriverPort = Behavon.createPort<MachineDriverPort>({
  advance: Behavon.SignalType(),
  termSnap: Behavon.SnapshotType(),
});

const trafficMachine = Behavon.createMachine<string>({
  name: "TrafficLight",
  initial: (seed) => term("light", seed),
  rules: [
    rl("green-to-yellow", term("light", "green"), term("light", "yellow")),
    rl("yellow-to-red", term("light", "yellow"), term("light", "red")),
  ],
});

interface ParentSetterPort {
  readonly pushChildInput: Signal<readonly [next: number]>;
}
const parentSetterPort = Behavon.createPort<ParentSetterPort>({
  pushChildInput: Behavon.SignalType(),
});

interface GridPort {
  readonly updateCell: Signal<readonly [row: number, col: number, value: number]>;
}
const gridPort = Behavon.createPort<GridPort>({
  updateCell: Behavon.SignalType(),
});

async function flushMicrotasks(turns = 4): Promise<void> {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
}

describe("RuntimeInspector and Headless InspectionCollector", () => {
  it("discovers pre-existing Models via late-attach Pull and inspects hooks and ports without leaks after dispose", async () => {
    const CounterModel: Model<number, { readonly doubled: number }, CounterPort> = (initial) => {
      const [count, setCount] = Behavon.useState(initial);
      const tags = Behavon.useMutable<readonly string[]>(["v1"]);
      const doubled = Behavon.useMemo(() => count * 2, [count]);
      const increment = Behavon.useCallback((step = 1) => {
        tags.set(["v1", "updated"]);
        setCount((prev) => prev + step);
      }, [setCount, tags]);
      const same = Behavon.useCallback(() => {
        setCount((prev) => prev);
      }, [setCount]);
      const statusId = Behavon.useExport(counterPort, "status");
      const [, publishStatus] = Behavon.useSnapshot(statusId);
      Behavon.useEffect(() => {
        publishStatus(doubled);
        return () => undefined;
      }, [doubled, publishStatus]);
      Behavon.useSignal(counterPort, "increment", increment);
      Behavon.useExport(counterPort, "increment");
      Behavon.useSignal(counterPort, "same", same);
      Behavon.useExport(counterPort, "same");
      return { doubled };
    };

    // Created and updated BEFORE collector attaches (Redux #2053 late-attach requirement)
    const counter = Behavon.createModel(CounterModel, 3);
    const counterId = runtimeInspector.getModelId(counter);
    expect(counterId).toBeTypeOf("number");
    counter.increment(2);
    await flushMicrotasks();

    const collector = createInspectionCollector();
    try {
      const models = collector.getModels();
      const recorded = models.find((m) => m.id === counterId);
      expect(recorded).toBeDefined();
      expect(recorded?.name).toBe("CounterModel");
      expect(recorded?.discoveredBeforeAttach).toBe(true);
      expect(recorded?.status).toBe("active");
      expect(recorded?.evaluationCount).toBe(2);
      expect(recorded?.commitCount).toBe(2);

      const detail = collector.getModel(counterId as number);
      expect(detail).toBeDefined();
      expect(detail?.input).toBe(3);
      expect(detail?.output).toEqual({ doubled: 10 });
      expect(detail?.ports.endpoints).toEqual([
        { name: "increment", signalRegistrations: 1, slotRegistrations: 0, exported: true },
        { name: "same", signalRegistrations: 1, slotRegistrations: 0, exported: true },
      ]);
      expect(detail?.ports.snapshots).toHaveLength(1);
      expect(detail?.ports.snapshots[0]?.exportName).toBe("status");
      expect(detail?.ports.snapshots[0]?.currentValue).toBe(10);

      const stateHook = detail?.hooks.find((h) => h.kind === "state");
      expect(stateHook).toMatchObject({ kind: "state", value: 5, queuedCount: 0, locked: false });
      const memoHook = detail?.hooks.find((h) => h.kind === "memo");
      expect(memoHook).toMatchObject({ kind: "memo", value: 10, recomputeCount: 2 });
      const effectHook = detail?.hooks.find((h) => h.kind === "effect");
      expect(effectHook).toMatchObject({ kind: "effect", hasActiveCleanup: true, executionCount: 2 });

      // Same-value update evaluates and discards without committing or leaking pendingCauses
      counter.same();
      await flushMicrotasks();
      const evalHistory = collector.getEvaluationHistory(counterId as number);
      expect(evalHistory).toHaveLength(1);
      expect(evalHistory[0]?.outcome).toBe("discard");
      expect(evalHistory[0]?.causes.map((c) => c.kind)).toEqual(["state-update"]);

      // Next real update has ONLY its own fresh cause (previous discarded cause was cleanly drained)
      counter.increment(1);
      await flushMicrotasks();
      const evalHistoryAfter = collector.getEvaluationHistory(counterId as number);
      expect(evalHistoryAfter).toHaveLength(2);
      expect(evalHistoryAfter[1]?.outcome).toBe("commit");
      expect(evalHistoryAfter[1]?.outputChanged).toBe(true);
      expect(evalHistoryAfter[1]?.causes).toHaveLength(1);
      expect(evalHistoryAfter[1]?.causes[0]?.kind).toBe("state-update");

      // Explicit dispose immediately releases live runtime reference while keeping bounded summary in Collector
      counter.dispose();
      expect(runtimeInspector.getModel(counterId as number)).toBeUndefined();
      expect(runtimeInspector.getModels().some((m) => m.id === counterId)).toBe(false);

      const disposedRecord = collector.getRecordedModel(counterId as number);
      expect(disposedRecord).toBeDefined();
      expect(disposedRecord?.status).toBe("disposed");
      expect(disposedRecord?.disposeReason).toBe("explicit");
      expect(disposedRecord?.discoveredBeforeAttach).toBe(true);
    } finally {
      collector.disconnect();
    }
  });

  it("tracks multi-cause diamond joins and reconstructs Relationship Graph and bidirectional Causality DAG", async () => {
    const OrderModel: Model<undefined, undefined, OrderPort> = () => {
      const cancel = Behavon.useCallback((_orderId: string) => undefined, []);
      Behavon.useSignal(orderPort, "cancel", cancel);
      Behavon.useExport(orderPort, "cancel");
      return undefined;
    };

    const InventoryModel: Model<number, number, InventoryPort> = (initialStock) => {
      const [stock, setStock] = Behavon.useState(initialStock);
      const restore = Behavon.useCallback((_orderId: string) => {
        setStock((s) => s + 1);
      }, [setStock]);
      Behavon.useSlot(inventoryPort, "restore", restore);
      return stock;
    };

    const PaymentModel: Model<undefined, number, PaymentPort> = () => {
      const [refundedCount, dispatch] = Behavon.useReducer(
        (count: number, _orderId: string) => count + 1,
        0,
      );
      const refund = Behavon.useCallback((orderId: string) => {
        dispatch(orderId);
      }, [dispatch]);
      Behavon.useSlot(paymentPort, "refund", refund);
      return refundedCount;
    };

    interface WiringInput {
      readonly order: ModelInstance<undefined, undefined, OrderPort>;
      readonly inventory: ModelInstance<number, number, InventoryPort>;
      readonly payment: ModelInstance<undefined, number, PaymentPort>;
    }

    const SummaryCoordinatorModel: Model<WiringInput, string, SummaryPort> = (models) => {
      const orderProxy = Behavon.usePort(models.order);
      const inventoryProxy = Behavon.usePort(models.inventory);
      const paymentProxy = Behavon.usePort(models.payment);
      Behavon.useConnect(orderProxy.cancel, inventoryProxy.restore);
      Behavon.useConnect(orderProxy.cancel, paymentProxy.refund);

      const [stock] = Behavon.useModel(models.inventory);
      const [refunds] = Behavon.useModel(models.payment);
      const summaryText = `stock=${stock},refunds=${refunds}`;

      const snapId = Behavon.useExport(summaryPort, "summarySnap");
      const [, publish] = Behavon.useSnapshot(snapId);
      Behavon.useEffect(() => {
        publish(summaryText);
      }, [publish, summaryText]);

      return summaryText;
    };

    const MirrorReaderModel = (snapId: SnapshotRootId<string>): string | undefined => {
      const mirrored = Behavon.useSyncExternalStore(
        Behavon.subscribe(snapId),
        Behavon.getSnapshot(snapId),
      );
      return mirrored;
    };

    const collector = createInspectionCollector();
    let order: ModelInstance<undefined, undefined, OrderPort> | undefined;
    let inventory: ModelInstance<number, number, InventoryPort> | undefined;
    let payment: ModelInstance<undefined, number, PaymentPort> | undefined;
    let summary: ModelInstance<WiringInput, string, SummaryPort> | undefined;
    let mirror: ModelInstance<SnapshotRootId<string>, string | undefined, object> | undefined;

    try {
      order = Behavon.createModel(OrderModel, undefined);
      inventory = Behavon.createModel(InventoryModel, 10);
      payment = Behavon.createModel(PaymentModel, undefined);
      summary = Behavon.createModel(SummaryCoordinatorModel, { order, inventory, payment });
      mirror = Behavon.createModel(MirrorReaderModel, summary.summarySnap);
      await flushMicrotasks();

      const orderId = runtimeInspector.getModelId(order) as number;
      const inventoryId = runtimeInspector.getModelId(inventory) as number;
      const paymentId = runtimeInspector.getModelId(payment) as number;
      const summaryId = runtimeInspector.getModelId(summary) as number;
      const mirrorId = runtimeInspector.getModelId(mirror) as number;

      // 1. Verify Relationship Graph (3-party connections, observation, port-reference, snapshot-channel -> external-store)
      const relGraph = collector.getRelationshipGraph();
      const connections = relGraph.relations.filter((r) => r.kind === "connection");
      expect(connections).toHaveLength(2);
      expect(connections).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            kind: "connection",
            ownerModelId: summaryId,
            sourceModelId: orderId,
            signal: "cancel",
            destinationModelId: inventoryId,
            slot: "restore",
            status: "active",
          }),
          expect.objectContaining({
            kind: "connection",
            ownerModelId: summaryId,
            sourceModelId: orderId,
            signal: "cancel",
            destinationModelId: paymentId,
            slot: "refund",
            status: "active",
          }),
        ]),
      );

      const observations = relGraph.relations.filter((r) => r.kind === "observation");
      expect(observations).toHaveLength(2);
      expect(observations.map((o) => o.targetModelId).sort()).toEqual([inventoryId, paymentId].sort());

      const snapRelations = relGraph.relations.filter((r) => r.kind === "snapshot-channel");
      expect(snapRelations).toContainEqual(
        expect.objectContaining({
          kind: "snapshot-channel",
          ownerModelId: summaryId,
          consumerModelIds: [mirrorId],
        }),
      );

      // Clear startup history so we inspect the exact cancel action diamond
      collector.clear();

      withInspectionReason("customer-requested-cancel", () => {
        order?.cancel("ORD-100");
      });
      await flushMicrotasks();

      expect(Behavon.getSnapshot(summary.summarySnap)()).toBe("stock=11,refunds=1");

      // 2. Verify Signal & Slot call tree
      const signals = collector.getSignalHistory({ modelId: orderId, signal: "cancel" });
      expect(signals).toHaveLength(1);
      expect(signals[0]?.args).toEqual(["ORD-100"]);
      expect(signals[0]?.status).toBe("completed");
      expect(signals[0]?.deliveries).toHaveLength(2);
      expect(signals[0]?.deliveries.map((d) => `${d.modelId}:${d.kind === "slot" ? d.slot : d.callbackName}`)).toEqual([
        `${inventoryId}:restore`,
        `${paymentId}:refund`,
      ]);

      // 3. Verify Diamond Join: SummaryCoordinatorModel evaluated ONCE with TWO model-output causes!
      const summaryEvals = collector.getEvaluationHistory(summaryId);
      expect(summaryEvals).toHaveLength(1);
      const summaryEval = summaryEvals[0]!;
      expect(summaryEval.outcome).toBe("commit");
      expect(summaryEval.causes).toHaveLength(2);
      expect(summaryEval.causes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            kind: "model-output",
            sourceModelId: inventoryId,
            previousOutput: 10,
            nextOutput: 11,
          }),
          expect.objectContaining({
            kind: "model-output",
            sourceModelId: paymentId,
            previousOutput: 0,
            nextOutput: 1,
          }),
        ]),
      );

      // 4. Verify Backward Trace from MirrorReaderModel evaluation all the way back to Order.cancel Signal!
      const mirrorEvals = collector.getEvaluationHistory(mirrorId);
      expect(mirrorEvals).toHaveLength(1);
      expect(mirrorEvals[0]?.causes[0]?.kind).toBe("external-store");

      const backwardFromMirror = collector.traceBackward(mirrorEvals[0]!.operationId);
      const signalOpId = signals[0]!.operationId;
      expect(backwardFromMirror.nodes.map((n) => n.operationId)).toContain(signalOpId);
      expect(backwardFromMirror.nodes.map((n) => n.operationId)).toContain(summaryEval.operationId);

      // Verify optional reason propagated to local causes initiated inside withInspectionReason
      const inventoryEval = collector.getEvaluationHistory(inventoryId)[0]!;
      expect(inventoryEval.causes[0]).toMatchObject({
        kind: "state-update",
        reason: "customer-requested-cancel",
      });

      // 5. Verify Forward Trace from Order.cancel Signal reaches Inventory, Payment, Summary, Snapshot, and Mirror!
      const forwardFromSignal = collector.traceForward(signalOpId);
      const forwardOpIds = new Set(forwardFromSignal.nodes.map((n) => n.operationId));
      expect(forwardOpIds.has(inventoryEval.operationId)).toBe(true);
      expect(forwardOpIds.has(summaryEval.operationId)).toBe(true);
      expect(forwardOpIds.has(mirrorEvals[0]!.operationId)).toBe(true);
    } finally {
      collector.disconnect();
      mirror?.dispose();
      summary?.dispose();
      payment?.dispose();
      inventory?.dispose();
      order?.dispose();
    }
  });

  it("tracks transactions, rollbacks, deferred nontransactional updates, input changes, and arrayState paths", async () => {
    const AccountModel: Model<undefined, { readonly balance: number; readonly transfers: number; readonly note: number }, BankAccountPort> = () => {
      const [balance] = Behavon.useLabelState(accountStateIds.balance, 100);
      const [transfers] = Behavon.useLabelState(accountStateIds.transfers, 0);
      const [note, setNote] = Behavon.useState(0);

      const adjust = Behavon.useCallback((delta: number) => {
        const tx = Behavon.createId();
        Behavon.transaction.start(tx, [accountStateIds.balance, accountStateIds.transfers]);
        Behavon.transaction.run(tx, ({ get, set }) => {
          const next = get(accountStateIds.balance) + delta;
          if (next < 0) {
            throw new Error("Insufficient funds");
          }
          set(accountStateIds.balance, next);
          set(accountStateIds.transfers, (count) => count + 1);
          // Plain useState inside transaction.run is deferred until root transaction ends
          setNote((n) => n + 1);
        });
        Behavon.transaction.commit(tx);
      }, [setNote]);

      const transferOut = Behavon.useCallback((amount: number) => {
        adjust(-amount);
      }, [adjust]);

      const plainBump = Behavon.useCallback(() => {
        setNote((n) => n + 10);
      }, [setNote]);

      Behavon.useSignal(bankAccountPort, "adjust", adjust);
      Behavon.useExport(bankAccountPort, "adjust");
      Behavon.useSignal(bankAccountPort, "transferOut", transferOut);
      Behavon.useExport(bankAccountPort, "transferOut");
      Behavon.useSignal(bankAccountPort, "plainBump", plainBump);
      Behavon.useExport(bankAccountPort, "plainBump");

      return { balance, transfers, note };
    };

    const ChildInputModel = (value: number): number => value * 10;

    const ParentDriverModel: Model<ModelInstance<number, number, object>, number, ParentSetterPort> = (childRef) => {
      const [childOut, setChildInput] = Behavon.useModel(childRef);
      const pushChildInput = Behavon.useCallback((next: number) => {
        setChildInput(next);
      }, [setChildInput]);
      Behavon.useSignal(parentSetterPort, "pushChildInput", pushChildInput);
      Behavon.useExport(parentSetterPort, "pushChildInput");
      return childOut;
    };

    const GridModel: Model<undefined, readonly (readonly number[])[], GridPort> = () => {
      const [grid, setGridAt] = Behavon.useArrayState<number[][]>([[1, 2], [3, 4]]);
      const updateCell = Behavon.useCallback((row: number, col: number, value: number) => {
        setGridAt([row, col], value);
      }, [setGridAt]);
      Behavon.useSignal(gridPort, "updateCell", updateCell);
      Behavon.useExport(gridPort, "updateCell");
      return grid;
    };

    // Suppress expected development console.warn for plain useState inside transaction.run
    const originalWarn = console.warn;
    console.warn = () => undefined;
    const collector = createInspectionCollector();
    let account: ModelInstance<undefined, { readonly balance: number; readonly transfers: number; readonly note: number }, BankAccountPort> | undefined;
    let child: ModelInstance<number, number, object> | undefined;
    let parent: ModelInstance<ModelInstance<number, number, object>, number, ParentSetterPort> | undefined;
    let grid: ModelInstance<undefined, readonly (readonly number[])[], GridPort> | undefined;

    try {
      account = Behavon.createModel(AccountModel, undefined);
      const accountId = runtimeInspector.getModelId(account) as number;

      collector.clear();
      account.adjust(50);
      await flushMicrotasks();

      const txHistory = collector.getTransactionHistory();
      expect(txHistory).toHaveLength(1);
      expect(txHistory[0]?.status).toBe("committed");
      expect(txHistory[0]?.participantModelIds).toEqual([accountId]);
      expect(txHistory[0]?.committedChanges).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            modelId: accountId,
            previousValue: 100,
            nextValue: 150,
            stateIdPath: expect.stringContaining(".balance"),
          }),
          expect.objectContaining({
            modelId: accountId,
            previousValue: 0,
            nextValue: 1,
            stateIdPath: expect.stringContaining(".transfers"),
          }),
        ]),
      );

      // Evaluation 1 was synchronous transaction commit; Evaluation 2 was the deferred plain useState unlocked after root end!
      const accountEvals = collector.getEvaluationHistory(accountId);
      expect(accountEvals).toHaveLength(2);
      expect(accountEvals[0]?.causes[0]).toMatchObject({ kind: "transaction", role: "commit" });
      expect(accountEvals[1]?.causes.map((c) => c.kind)).toEqual(["state-update", "transaction"]);
      expect(accountEvals[1]?.causes[1]).toMatchObject({ kind: "transaction", role: "unlock-deferred" });

      // Exception rollback test
      expect(() => account?.transferOut(500)).toThrow("Insufficient funds");
      await flushMicrotasks();
      const txHistoryAfterFail = collector.getTransactionHistory();
      expect(txHistoryAfterFail).toHaveLength(2);
      expect(txHistoryAfterFail[1]?.status).toBe("rolledback");
      expect(txHistoryAfterFail[1]?.rollbackReason).toBe("exception");

      // Input change cause & ArrayState path cause
      child = Behavon.createModel(ChildInputModel, 1);
      parent = Behavon.createModel(ParentDriverModel, child);
      grid = Behavon.createModel(GridModel, undefined);
      const childId = runtimeInspector.getModelId(child) as number;
      const parentId = runtimeInspector.getModelId(parent) as number;
      const gridId = runtimeInspector.getModelId(grid) as number;

      collector.clear();
      parent.pushChildInput(7);
      grid.updateCell(1, 0, 99);
      await flushMicrotasks();

      const childEval = collector.getEvaluationHistory(childId)[0]!;
      expect(childEval.causes).toEqual([
        expect.objectContaining({
          kind: "input-change",
          modelId: childId,
          sourceModelId: parentId,
        }),
      ]);

      const gridEval = collector.getEvaluationHistory(gridId)[0]!;
      expect(gridEval.causes).toEqual([
        expect.objectContaining({
          kind: "state-update",
          modelId: gridId,
          hookKind: "arrayState",
          arrayPath: [1, 0],
        }),
      ]);
    } finally {
      console.warn = originalWarn;
      collector.disconnect();
      grid?.dispose();
      parent?.dispose();
      child?.dispose();
      account?.dispose();
    }
  });

  it("links async useFuture, useResource, useMachine, and external correlation tokens across await boundaries", async () => {
    const resolvers = new Map<string, (result: string) => void>();

    const SearchModel: Model<undefined, string, SearchPort> = () => {
      const searchFuture = Behavon.useFuture(
        (query: string) =>
          new Promise<string>((resolve) => {
            resolvers.set(query, resolve);
          }),
        { concurrency: "latest" },
      );
      const snap = searchFuture.snapshot();
      const text = snap.status === "fulfilled" ? snap.value : snap.status;

      const search = Behavon.useCallback((query: string) => {
        void searchFuture.start(query).catch(() => undefined);
      }, [searchFuture]);
      const cancelSearch = Behavon.useCallback(() => {
        searchFuture.abort("user-cancelled");
      }, [searchFuture]);

      const snapId = Behavon.useExport(searchPort, "resultSnap");
      const [, publish] = Behavon.useSnapshot(snapId);
      Behavon.useEffect(() => {
        publish(text);
      }, [publish, text]);

      Behavon.useSignal(searchPort, "search", search);
      Behavon.useExport(searchPort, "search");
      Behavon.useSignal(searchPort, "cancelSearch", cancelSearch);
      Behavon.useExport(searchPort, "cancelSearch");
      return text;
    };

    const SessionModel: Model<string, string, SessionPort> = (endpoint) => {
      const [resSnap, resCtrl] = Behavon.useResource(sessionResource, endpoint);
      const connectSession = Behavon.useCallback(() => {
        resCtrl.open();
      }, [resCtrl]);
      const sendAction = Behavon.useCallback((payload: string) => {
        resCtrl.send(payload);
      }, [resCtrl]);
      const disconnectSession = Behavon.useCallback(() => {
        resCtrl.close("done");
      }, [resCtrl]);

      const snapId = Behavon.useExport(sessionPort, "phaseSnap");
      const [, publish] = Behavon.useSnapshot(snapId);
      Behavon.useEffect(() => {
        publish(resSnap.phase);
      }, [publish, resSnap.phase]);

      Behavon.useSignal(sessionPort, "connectSession", connectSession);
      Behavon.useExport(sessionPort, "connectSession");
      Behavon.useSignal(sessionPort, "sendAction", sendAction);
      Behavon.useExport(sessionPort, "sendAction");
      Behavon.useSignal(sessionPort, "disconnectSession", disconnectSession);
      Behavon.useExport(sessionPort, "disconnectSession");
      return resSnap.phase;
    };

    const TrafficModel: Model<string, unknown, MachineDriverPort> = (seed) => {
      const [meta, machine] = Behavon.useMachine(trafficMachine, seed, { trace: { limit: 10 } });
      const advance = Behavon.useCallback(() => {
        machine.step();
      }, [machine]);
      const snapId = Behavon.useExport(machineDriverPort, "termSnap");
      const [, publish] = Behavon.useSnapshot(snapId);
      Behavon.useEffect(() => {
        publish(meta.term);
      }, [meta.term, publish]);
      Behavon.useSignal(machineDriverPort, "advance", advance);
      Behavon.useExport(machineDriverPort, "advance");
      return meta.term;
    };

    // External query store simulation (Part 2 Section 6 behavon-query correlation)
    let externalValue = "idle";
    const externalListeners = new Set<() => void>();
    let capturedMutationToken: CauseToken | undefined;

    interface QueryTriggerPort {
      readonly mutate: Signal<readonly []>;
    }
    const queryTriggerPort = Behavon.createPort<QueryTriggerPort>({
      mutate: Behavon.SignalType(),
    });
    const QueryConsumerModel: Model<undefined, string, QueryTriggerPort> = () => {
      const data = Behavon.useSyncExternalStore(
        (listener) => {
          externalListeners.add(listener);
          return () => externalListeners.delete(listener);
        },
        () => externalValue,
      );
      const mutate = Behavon.useCallback(() => {
        capturedMutationToken = getCurrentCauseToken();
      }, []);
      Behavon.useSignal(queryTriggerPort, "mutate", mutate);
      Behavon.useExport(queryTriggerPort, "mutate");
      return data;
    };

    const collector = createInspectionCollector();
    let searchModel: ModelInstance<undefined, string, SearchPort> | undefined;
    let sessionModel: ModelInstance<string, string, SessionPort> | undefined;
    let trafficModel: ModelInstance<string, unknown, MachineDriverPort> | undefined;
    let queryModel: ModelInstance<undefined, string, QueryTriggerPort> | undefined;

    try {
      searchModel = Behavon.createModel(SearchModel, undefined);
      sessionModel = Behavon.createModel(SessionModel, "wss://api");
      trafficModel = Behavon.createModel(TrafficModel, "green");
      queryModel = Behavon.createModel(QueryConsumerModel, undefined);
      await flushMicrotasks();

      const searchId = runtimeInspector.getModelId(searchModel) as number;
      const sessionId = runtimeInspector.getModelId(sessionModel) as number;
      const trafficId = runtimeInspector.getModelId(trafficModel) as number;
      const queryId = runtimeInspector.getModelId(queryModel) as number;

      collector.clear();

      // 1. Future latest superseding + async fulfillment traces back to second Signal!
      searchModel.search("first");
      await flushMicrotasks();
      searchModel.search("second");
      await flushMicrotasks();
      resolvers.get("second")?.("Results for second");
      await flushMicrotasks(6);

      expect(Behavon.getSnapshot(searchModel.resultSnap)()).toBe("Results for second");
      const cancelledEvents = collector.getEvents(
        (e) => e.type === "future-transition" && e.transition === "cancelled",
      );
      expect(cancelledEvents).toHaveLength(1);
      expect(cancelledEvents[0]).toMatchObject({ cancellationKind: "superseded" });

      const searchSignals = collector.getSignalHistory({ modelId: searchId, signal: "search" });
      expect(searchSignals).toHaveLength(2);
      const secondSearchSignalOpId = searchSignals[1]!.operationId;

      const searchEvals = collector.getEvaluationHistory(searchId);
      const fulfilledEval = searchEvals[searchEvals.length - 1]!;
      expect(fulfilledEval.causes[0]).toMatchObject({ kind: "future", transition: "fulfilled" });

      const futureBackward = collector.traceBackward(fulfilledEval.operationId);
      expect(futureBackward.nodes.map((n) => n.operationId)).toContain(secondSearchSignalOpId);

      // 2. Resource lifecycle traces back to connectSession Signal!
      sessionModel.connectSession();
      await flushMicrotasks(6);
      expect(Behavon.getSnapshot(sessionModel.phaseSnap)()).toBe("open");
      sessionModel.sendAction("ping");
      sessionModel.disconnectSession();
      await flushMicrotasks(6);
      expect(Behavon.getSnapshot(sessionModel.phaseSnap)()).toBe("closed");

      const sessionEvals = collector.getEvaluationHistory(sessionId);
      expect(sessionEvals.some((ev) => ev.causes.some((c) => c.kind === "resource" && c.phase === "open"))).toBe(true);

      // 3. Machine transition & trace inspection
      trafficModel.advance();
      await flushMicrotasks();
      const trafficDetail = collector.getModel(trafficId);
      const machineHook = trafficDetail?.hooks.find((h) => h.kind === "machine");
      expect(machineHook).toMatchObject({
        kind: "machine",
        machineName: "TrafficLight",
        traceEnabled: true,
      });
      if (machineHook?.kind === "machine") {
        expect(machineHook.traceEntries?.some((entry) => entry.kind === "transition")).toBe(true);
      }
      const trafficEvals = collector.getEvaluationHistory(trafficId);
      expect(trafficEvals[0]?.causes[0]).toMatchObject({ kind: "machine", machineName: "TrafficLight" });

      // 4. Cross-library correlation (Model Signal -> getCurrentCauseToken -> async query settle -> withExternalCause -> Model re-evaluation)
      queryModel.mutate();
      expect(capturedMutationToken).toBeDefined();
      expect(capturedMutationToken?.modelId).toBe(queryId);

      await flushMicrotasks();
      withExternalCause(
        {
          source: "behavon-query",
          externalId: "query:todos",
          label: "Query invalidated after mutation",
          upstreamOperationId: capturedMutationToken?.operationId,
          upstreamRuntimeId: capturedMutationToken?.runtimeId,
        },
        () => {
          externalValue = "loaded-todos";
          for (const listener of externalListeners) listener();
        },
      );
      await flushMicrotasks();

      const queryEvals = collector.getEvaluationHistory(queryId);
      expect(queryEvals).toHaveLength(1);
      const queryBackward = collector.traceBackward(queryEvals[0]!.operationId);
      expect(queryBackward.nodes.map((n) => n.operationId)).toContain(capturedMutationToken!.operationId);
    } finally {
      collector.disconnect();
      queryModel?.dispose();
      trafficModel?.dispose();
      sessionModel?.dispose();
      searchModel?.dispose();
    }
  });

  it("traces a machine command forward to its publication and the owner's evaluation, and back", async () => {
    const MachineOwner: Model<string, MachineController> = (seed) => {
      const [, machine] = Behavon.useMachine(trafficMachine, seed);
      return machine;
    };
    const collector = createInspectionCollector();
    const owner = Behavon.createModel(MachineOwner, "green");
    try {
      await flushMicrotasks();
      const ownerId = runtimeInspector.getModelId(owner) as number;
      collector.clear();

      (inspectModelInstanceForTests(owner).output as MachineController).step();
      await flushMicrotasks();

      const machineEvents = collector.getEvents((e) => e.type === "machine-event" && e.modelId === ownerId);
      const commandEvent = machineEvents.find((e) => e.type === "machine-event" && e.eventKind === "command");
      const publishedEvent = machineEvents.find((e) => e.type === "machine-event" && e.eventKind === "published");
      expect(commandEvent).toBeDefined();
      expect(publishedEvent).toMatchObject({ parentOperationId: commandEvent!.operationId });

      const evaluations = collector.getEvaluationHistory(ownerId);
      expect(evaluations).toHaveLength(1);
      const forward = new Set(collector.traceForward(commandEvent!.operationId).nodes.map((n) => n.operationId));
      expect(forward.has(publishedEvent!.operationId)).toBe(true);
      expect(forward.has(evaluations[0]!.operationId)).toBe(true);
      const backward = collector.traceBackward(evaluations[0]!.operationId).nodes.map((n) => n.operationId);
      expect(backward).toContain(commandEvent!.operationId);
    } finally {
      collector.disconnect();
      owner.dispose();
    }
  });

  it("keeps eviction and disposal bookkeeping within the event buffer and still reports evicted causes", async () => {
    interface TickPort {
      readonly tick: Signal<readonly []>;
    }
    const tickPort = Behavon.createPort<TickPort>({ tick: Behavon.SignalType() });
    const TickModel: Model<undefined, number, TickPort> = () => {
      const [count, setCount] = Behavon.useState(0);
      const tick = Behavon.useCallback(() => setCount((prev) => prev + 1), [setCount]);
      Behavon.useSignal(tickPort, "tick", tick);
      Behavon.useExport(tickPort, "tick");
      return count;
    };

    const collector = createInspectionCollector({ maxEvents: 4, maxDisposedModels: 0 });
    try {
      const before = inspectCollectorRetentionForTests(collector);
      for (let round = 0; round < 100; round += 1) {
        const model = Behavon.createModel(TickModel, undefined);
        model.tick();
        await flushMicrotasks();
        model.dispose();
      }
      const after = inspectCollectorRetentionForTests(collector);
      expect(after.events).toBe(4);
      expect(after.disposedModels).toBe(0);
      expect(after.createdTimestamps).toBe(before.createdTimestamps);
      // Only operations that a retained node still points at are remembered.
      expect(after.evictedOperations).toBeLessThanOrEqual(after.edgeSources);
      expect(after.edgeSources).toBeLessThanOrEqual(after.events * 4);
    } finally {
      collector.disconnect();
    }

    // An evicted cause stays reportable while a retained operation points at it, and is forgotten after.
    const small = createInspectionCollector({ maxEvents: 4 });
    try {
      const external = (eventKind: string, parentOperationId?: number) => recordExternalEvent({
        source: "test",
        externalId: eventKind,
        eventKind,
        label: eventKind,
        status: "completed",
        ...(parentOperationId !== undefined ? { parentOperationId } : {}),
      })!;
      const origin = external("origin");
      const child = external("child", origin.operationId);
      external("filler-1");
      external("filler-2");
      external("filler-3");
      expect(small.traceBackward(child.operationId).unobservedBoundaries).toContainEqual(expect.objectContaining({
        targetOperationId: child.operationId,
        referencedOperationId: origin.operationId,
        reason: "evicted",
      }));
      expect(inspectCollectorRetentionForTests(small).evictedOperations).toBe(1);
      external("filler-4");
      expect(inspectCollectorRetentionForTests(small).evictedOperations).toBe(0);
    } finally {
      small.disconnect();
    }
  });

  it("forgets creation times and attach flags of Models disposed while disconnected", () => {
    const Plain: Model<undefined, number> = () => 1;
    const survivor = Behavon.createModel(Plain, undefined);
    const survivorId = runtimeInspector.getModelId(survivor) as number;
    for (const options of [undefined, { maxDisposedModels: 0 }, { maxEvents: 20 }]) {
      const collector = createInspectionCollector(options);
      try {
        const live = inspectCollectorRetentionForTests(collector);
        const survivorCreatedAt = collector.getRecordedModel(survivorId)!.createdAt;
        for (let round = 0; round < 3; round += 1) {
          const models = Array.from({ length: 50 }, () => Behavon.createModel(Plain, undefined));
          collector.disconnect();
          for (const model of models) model.dispose();
          collector.connect();
          const retention = inspectCollectorRetentionForTests(collector);
          expect(retention.createdTimestamps).toBe(live.createdTimestamps);
          expect(retention.discoveredBeforeAttach).toBe(live.discoveredBeforeAttach);
          expect(collector.getRecordedModel(survivorId)).toMatchObject({
            status: "active",
            createdAt: survivorCreatedAt,
            discoveredBeforeAttach: true,
          });
        }
        expect(inspectCollectorRetentionForTests(collector).createdTimestamps).toBe(runtimeInspector.getModels().length);

        // A Model created while disconnected and still alive is picked up as found at attach time.
        collector.disconnect();
        const late = Behavon.createModel(Plain, undefined);
        collector.connect();
        try {
          expect(collector.getRecordedModel(runtimeInspector.getModelId(late) as number)).toMatchObject({
            status: "active",
            discoveredBeforeAttach: true,
          });
          expect(inspectCollectorRetentionForTests(collector).createdTimestamps).toBe(live.createdTimestamps + 1);
        } finally {
          late.dispose();
        }
        expect(inspectCollectorRetentionForTests(collector).createdTimestamps).toBe(live.createdTimestamps);
      } finally {
        collector.disconnect();
      }
    }
    survivor.dispose();
  });

  it("enforces error isolation, getter-safe serialization, historical snapshot immutability, and ring-buffer drop tracking", async () => {
    // 1. Error isolation: throwing subscriber must NEVER break Model creation, Signal dispatch, or evaluation
    const brokenUnsubscribe = runtimeInspector.subscribe(() => {
      throw new Error("Simulated DevTools subscriber crash");
    });

    interface PayloadPort {
      readonly pushItem: Signal<readonly [payload: { items: string[] }]>;
    }
    const payloadPort = Behavon.createPort<PayloadPort>({
      pushItem: Behavon.SignalType(),
    });
    const PayloadModel: Model<undefined, number, PayloadPort> = () => {
      const [count, setCount] = Behavon.useState(0);
      const pushItem = Behavon.useCallback((_payload: { items: string[] }) => {
        setCount((c) => c + 1);
      }, [setCount]);
      Behavon.useSignal(payloadPort, "pushItem", pushItem);
      Behavon.useExport(payloadPort, "pushItem");
      return count;
    };

    const collector = createInspectionCollector({ maxEvents: 5 });
    let instance: ModelInstance<undefined, number, PayloadPort> | undefined;

    try {
      instance = Behavon.createModel(PayloadModel, undefined);
      const mutableArg = { items: ["a"] };
      instance.pushItem(mutableArg);
      // Mutate user object AFTER Signal call — recorded Collector snapshot must preserve ["a"]!
      mutableArg.items.push("mutated-later");

      const signalEvents = collector.getEvents(
        (e): e is Extract<InspectionEvent, { type: "signal-invoked" }> => e.type === "signal-invoked",
      );
      expect(signalEvents.length).toBeGreaterThan(0);
      expect(signalEvents[0]?.args[0]).toEqual({ items: ["a"] });
      await flushMicrotasks();

      // Trigger more updates to exceed maxEvents: 5 and verify Ring Buffer eviction + unobservedBoundaries
      instance.pushItem({ items: ["b"] });
      await flushMicrotasks();
      instance.pushItem({ items: ["c"] });
      await flushMicrotasks();

      expect(collector.getEvents().length).toBeLessThanOrEqual(5);
      const drops = collector.getDrops();
      expect(drops.some((d) => d.kind === "evicted" && d.count > 0)).toBe(true);

      const latestEval = collector.getEvaluationHistory().slice(-1)[0];
      expect(latestEval).toBeDefined();
      const trace = collector.traceBackward(latestEval!.operationId);
      expect(trace.unobservedBoundaries.some((b) => b.reason === "evicted")).toBe(true);

      // Pause / Resume records paused drop ranges without recording events
      collector.pause();
      const countBeforePause = collector.getEvents().length;
      instance.pushItem({ items: ["while-paused"] });
      await flushMicrotasks();
      expect(collector.getEvents().length).toBe(countBeforePause);
      expect(collector.getDrops().some((d) => d.kind === "paused")).toBe(true);
      collector.resume();

      // 2. Getter-safe & circular-safe serializer verification
      let getterExecuted = false;
      const tricky: Record<string, unknown> = {
        big: 9007199254740993n,
        sym: Symbol("tag"),
        fn: function sampleFn() { return 1; },
        map: new Map([["k", 1]]),
        set: new Set(["x"]),
        modelRef: instance,
      };
      Object.defineProperty(tricky, "dangerousGetter", {
        enumerable: true,
        get() {
          getterExecuted = true;
          throw new Error("Getter must not run");
        },
      });
      tricky.self = tricky;

      const serialized = serializeInspectionValue(tricky) as Record<string, unknown>;
      expect(getterExecuted).toBe(false);
      expect(serialized.dangerousGetter).toEqual({ __behavonInspect__: "Getter" });
      expect(serialized.self).toEqual({ __behavonInspect__: "Circular" });
      expect(serialized.big).toEqual({ __behavonInspect__: "BigInt", value: "9007199254740993" });
      expect(serialized.modelRef).toMatchObject({ __behavonInspect__: "ModelRef" });

      const exported = collector.exportSession();
      expect(() => JSON.stringify(exported)).not.toThrow();
    } finally {
      brokenUnsubscribe();
      collector.disconnect();
      instance?.dispose();
    }
  });

  it("completely disables live registry and event emission in production builds (NODE_ENV=production)", () => {
    const distIndexUrl = new URL("../../dist/index.js", import.meta.url).href;
    const distInspectorUrl = new URL("../../dist/inspector.js", import.meta.url).href;
    const script = `
      const { default: Behavon } = await import(${JSON.stringify(distIndexUrl)});
      const { runtimeInspector, createInspectionCollector } = await import(${JSON.stringify(distInspectorUrl)});
      const port = Behavon.createPort({ ping: Behavon.SignalType() });
      const M = () => {
        const cb = Behavon.useCallback(() => undefined, []);
        Behavon.useSignal(port, "ping", cb);
        Behavon.useExport(port, "ping");
        return 1;
      };
      const collector = createInspectionCollector();
      const inst = Behavon.createModel(M, undefined);
      inst.ping();
      const result = {
        enabled: runtimeInspector.enabled,
        modelsLength: runtimeInspector.getModels().length,
        eventsLength: collector.getEvents().length,
      };
      inst.dispose();
      collector.disconnect();
      console.log(JSON.stringify(result));
    `;
    const stdout = execFileSync(
      process.execPath,
      ["--input-type=module", "-e", script],
      {
        cwd: fileURLToPath(new URL("../..", import.meta.url)),
        env: { ...process.env, NODE_ENV: "production" },
        encoding: "utf8",
      },
    );
    expect(JSON.parse(stdout.trim())).toEqual({
      enabled: false,
      modelsLength: 0,
      eventsLength: 0,
    });
  });

  it("records render-phase retries, terminal evaluation errors, and observed target disposal causes", async () => {
    const RenderRetryModel = (limit: number): number => {
      const [step, setStep] = Behavon.useState(0);
      if (step < limit) {
        setStep(step + 1);
      }
      return step;
    };

    interface CrashPort {
      readonly triggerCrash: Signal<readonly []>;
    }
    const crashPort = Behavon.createPort<CrashPort>({
      triggerCrash: Behavon.SignalType(),
    });
    const CrashableModel: Model<undefined, number, CrashPort> = () => {
      const [armed, setArmed] = Behavon.useState(false);
      if (armed) {
        throw new Error("Scheduled evaluation boom");
      }
      const triggerCrash = Behavon.useCallback(() => {
        setArmed(true);
      }, [setArmed]);
      Behavon.useSignal(crashPort, "triggerCrash", triggerCrash);
      Behavon.useExport(crashPort, "triggerCrash");
      return 1;
    };

    const LeafModel = (seed: number): number => seed;
    const ResilientObserverModel = (leaf: ModelInstance<number, number, object>): string => {
      // Note: when leaf is disposed, useModel throws to terminate observer unless observer switches target;
      // here we verify observer evaluation receives model-disposed cause before failing!
      const [val] = Behavon.useModel(leaf);
      return `leaf:${val}`;
    };

    const collector = createInspectionCollector();
    let retryInst: ModelInstance<number, number, object> | undefined;
    let crashInst: ModelInstance<undefined, number, CrashPort> | undefined;
    let leafInst: ModelInstance<number, number, object> | undefined;
    let observerInst: ModelInstance<ModelInstance<number, number, object>, string, object> | undefined;

    const captureUncaught = async (fn: () => void): Promise<unknown> => {
      const origEmit = process.emit;
      let caught: unknown;
      process.emit = ((event: string | symbol, ...args: unknown[]) => {
        if (event !== "uncaughtException") {
          return Reflect.apply(origEmit, process, [event, ...args]) as boolean;
        }
        caught = args[0];
        return true;
      }) as typeof process.emit;
      try {
        fn();
        await flushMicrotasks();
      } finally {
        process.emit = origEmit;
      }
      return caught;
    };

    try {
      // 1. Render-phase retry
      retryInst = Behavon.createModel(RenderRetryModel, 2);
      const retryId = runtimeInspector.getModelId(retryInst) as number;
      const retryEvals = collector.getEvaluationHistory(retryId);
      expect(retryEvals.map((e) => ({ attempt: e.attempt, outcome: e.outcome }))).toEqual([
        { attempt: 1, outcome: "retry" },
        { attempt: 2, outcome: "retry" },
        { attempt: 3, outcome: "commit" },
      ]);
      expect(retryEvals[1]?.causes[0]).toMatchObject({ kind: "state-update", renderPhase: true });

      // 2. Scheduled evaluation failure -> error outcome + model-disposed (reason: "error")
      crashInst = Behavon.createModel(CrashableModel, undefined);
      const crashId = runtimeInspector.getModelId(crashInst) as number;
      const err = await captureUncaught(() => crashInst?.triggerCrash());
      expect(err).toBeInstanceOf(Error);
      const crashEvals = collector.getEvaluationHistory(crashId);
      expect(crashEvals[crashEvals.length - 1]?.outcome).toBe("error");
      const crashDisposed = collector.getRecordedModel(crashId);
      expect(crashDisposed?.status).toBe("disposed");
      expect(crashDisposed?.disposeReason).toBe("error");

      // 3. Disposing observed target schedules observer with model-disposed cause
      leafInst = Behavon.createModel(LeafModel, 5);
      observerInst = Behavon.createModel(ResilientObserverModel, leafInst);
      const leafId = runtimeInspector.getModelId(leafInst) as number;
      const observerId = runtimeInspector.getModelId(observerInst) as number;
      await captureUncaught(() => {
        leafInst?.dispose();
        leafInst = undefined;
      });
      const observerEvals = collector.getEvaluationHistory(observerId);
      const terminalObserverEval = observerEvals[observerEvals.length - 1]!;
      expect(terminalObserverEval.causes).toContainEqual(
        expect.objectContaining({ kind: "model-disposed", sourceModelId: leafId }),
      );
      observerInst = undefined;
    } finally {
      collector.disconnect();
      observerInst?.dispose();
      leafInst?.dispose();
      retryInst?.dispose();
    }
  });

  it("tracks nested Signal trees, manual useConnect disconnection, locked-state deferral on rollback, and shared dist chunks", async () => {
    interface HopAPort {
      readonly startHop: Signal<readonly [n: number]>;
    }
    const hopAPort = Behavon.createPort<HopAPort>({ startHop: Behavon.SignalType() });

    interface HopBPort {
      readonly onHop: Slot<readonly [n: number]>;
      readonly relayed: Signal<readonly [n: number]>;
    }
    const hopBPort = Behavon.createPort<HopBPort>({
      onHop: Behavon.SlotType(),
      relayed: Behavon.SignalType(),
    });

    interface WireCtrlPort {
      readonly sever: Signal<readonly []>;
    }
    const wireCtrlPort = Behavon.createPort<WireCtrlPort>({ sever: Behavon.SignalType() });

    const HopAModel: Model<undefined, undefined, HopAPort> = () => {
      const startHop = Behavon.useCallback((_n: number) => undefined, []);
      Behavon.useSignal(hopAPort, "startHop", startHop);
      Behavon.useExport(hopAPort, "startHop");
      return undefined;
    };

    const HopBModel: Model<undefined, number, HopBPort> = () => {
      const [last, setLast] = Behavon.useState(0);
      const relayBody = Behavon.useCallback((_n: number) => undefined, []);
      const relaySig = Behavon.useSignal(hopBPort, "relayed", relayBody);
      Behavon.useExport(hopBPort, "relayed");
      const onHop = Behavon.useCallback((n: number) => {
        setLast(n);
        relaySig(n * 2);
      }, [relaySig, setLast]);
      Behavon.useSlot(hopBPort, "onHop", onHop);
      return last;
    };

    const WireModel: Model<
      { readonly a: ModelInstance<undefined, undefined, HopAPort>; readonly b: ModelInstance<undefined, number, HopBPort> },
      undefined,
      WireCtrlPort
    > = (endpoints) => {
      const aPort = Behavon.usePort(endpoints.a);
      const bPort = Behavon.usePort(endpoints.b);
      const disconnect = Behavon.useConnect(aPort.startHop, bPort.onHop);
      const sever = Behavon.useCallback(() => {
        disconnect();
      }, [disconnect]);
      Behavon.useSignal(wireCtrlPort, "sever", sever);
      Behavon.useExport(wireCtrlPort, "sever");
      return undefined;
    };

    // Locked-state external update deferral + explicit rollback
    const lockIds = Behavon.createId({ lockedVal: Behavon.StateType<number>() });
    interface LockHoldPort {
      readonly beginTx: Signal<readonly []>;
      readonly externalWrite: Signal<readonly [val: number]>;
      readonly rollbackTx: Signal<readonly []>;
    }
    const lockHoldPort = Behavon.createPort<LockHoldPort>({
      beginTx: Behavon.SignalType(),
      externalWrite: Behavon.SignalType(),
      rollbackTx: Behavon.SignalType(),
    });
    const LockHoldModel: Model<undefined, number, LockHoldPort> = () => {
      const [val, setVal] = Behavon.useLabelState(lockIds.lockedVal, 1);
      const txHolder = Behavon.useMutable<ReturnType<typeof Behavon.createId> | undefined>(undefined);
      const beginTx = Behavon.useCallback(() => {
        const tx = Behavon.createId();
        txHolder.set(tx);
        Behavon.transaction.start(tx, [lockIds.lockedVal]);
      }, [txHolder]);
      const externalWrite = Behavon.useCallback((next: number) => {
        setVal(next);
      }, [setVal]);
      const rollbackTx = Behavon.useCallback(() => {
        const tx = txHolder.get();
        if (tx !== undefined) Behavon.transaction.rollback(tx);
      }, [txHolder]);
      Behavon.useSignal(lockHoldPort, "beginTx", beginTx);
      Behavon.useExport(lockHoldPort, "beginTx");
      Behavon.useSignal(lockHoldPort, "externalWrite", externalWrite);
      Behavon.useExport(lockHoldPort, "externalWrite");
      Behavon.useSignal(lockHoldPort, "rollbackTx", rollbackTx);
      Behavon.useExport(lockHoldPort, "rollbackTx");
      return val;
    };

    const collector = createInspectionCollector();
    let hopA: ModelInstance<undefined, undefined, HopAPort> | undefined;
    let hopB: ModelInstance<undefined, number, HopBPort> | undefined;
    let wire: ModelInstance<
      { readonly a: ModelInstance<undefined, undefined, HopAPort>; readonly b: ModelInstance<undefined, number, HopBPort> },
      undefined,
      WireCtrlPort
    > | undefined;
    let lockModel: ModelInstance<undefined, number, LockHoldPort> | undefined;

    try {
      hopA = Behavon.createModel(HopAModel, undefined);
      hopB = Behavon.createModel(HopBModel, undefined);
      wire = Behavon.createModel(WireModel, { a: hopA, b: hopB });
      lockModel = Behavon.createModel(LockHoldModel, undefined);
      const lockId = runtimeInspector.getModelId(lockModel) as number;

      collector.clear();
      hopA.startHop(5);
      await flushMicrotasks();

      const rootSignals = collector.getSignalHistory();
      expect(rootSignals).toHaveLength(1);
      expect(rootSignals[0]?.signal).toBe("startHop");
      expect(rootSignals[0]?.deliveries).toHaveLength(1);
      expect(rootSignals[0]?.deliveries[0]?.nestedSignals).toHaveLength(1);
      expect(rootSignals[0]?.deliveries[0]?.nestedSignals[0]?.signal).toBe("relayed");
      expect(rootSignals[0]?.deliveries[0]?.nestedSignals[0]?.args).toEqual([10]);

      wire.sever();
      const disconnectEvents = collector.getEvents(
        (e) => e.type === "connection-changed" && e.change === "disconnected",
      );
      expect(disconnectEvents).toHaveLength(1);
      expect(disconnectEvents[0]).toMatchObject({ status: "manual" });

      // Locked external write is rejected immediately while locked, then succeeds after rollback.
      collector.clear();
      lockModel.beginTx();
      expect(() => lockModel?.externalWrite(42)).toThrow(/locked state/);

      lockModel.rollbackTx();
      lockModel.externalWrite(42);
      await flushMicrotasks();

      const lockEvals = collector.getEvaluationHistory(lockId);
      expect(lockEvals).toHaveLength(1);
      expect(lockEvals[0]?.output).toBe(42);
      expect(lockEvals[0]?.causes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            kind: "state-update",
            hookKind: "labelState",
          }),
        ]),
      );

      // Verify built dist/index.js and dist/inspector.js share runtime state in development mode
      const distIndexUrl = new URL("../../dist/index.js", import.meta.url).href;
      const distInspectorUrl = new URL("../../dist/inspector.js", import.meta.url).href;
      const devScript = `
        const { default: B } = await import(${JSON.stringify(distIndexUrl)});
        const { runtimeInspector: ri, createInspectionCollector: createCol } = await import(${JSON.stringify(distInspectorUrl)});
        const p = B.createPort({ bump: B.SignalType() });
        const M = () => {
          const [v, setV] = B.useState(1);
          const bump = B.useCallback(() => setV((x) => x + 1), [setV]);
          B.useSignal(p, "bump", bump);
          B.useExport(p, "bump");
          return v;
        };
        const pre = B.createModel(M, undefined);
        const col = createCol();
        pre.bump();
        await Promise.resolve();
        await Promise.resolve();
        const out = {
          enabled: ri.enabled,
          models: col.getModels().length,
          evals: col.getEvaluationHistory().length,
        };
        col.disconnect();
        pre.dispose();
        console.log(JSON.stringify(out));
      `;
      const devOut = execFileSync(
        process.execPath,
        ["--input-type=module", "-e", devScript],
        {
          cwd: fileURLToPath(new URL("../..", import.meta.url)),
          env: { ...process.env, NODE_ENV: "development" },
          encoding: "utf8",
        },
      );
      expect(JSON.parse(devOut.trim())).toEqual({
        enabled: true,
        models: 1,
        evals: 1,
      });
    } finally {
      collector.disconnect();
      lockModel?.dispose();
      wire?.dispose();
      hopB?.dispose();
      hopA?.dispose();
    }
  });

  it("retains only nonempty intervals across gaps, eviction, replay and clear", () => {
    const c = createInspectionCollector({ maxEvents: 100 });
    try {
      Behavon.createModel(() => 1, undefined).dispose();
      c.disconnect();
      c.connect();
      c.disconnect();
      c.connect();
      Behavon.createModel(() => 2, undefined).dispose();
      const rows = c.getRecordingIntervals!()!;
      expect(rows.map((r) => r[0])).toEqual([1, 3]);
      expect(rows[0]![4]).toBeTypeOf("number");
      expect(rows[1]![4]).toBeNull();
      const file = JSON.parse(JSON.stringify(c.exportSession()));
      const replay = createOfflineInspectionCollector(file);
      expect(replay.getRecordingIntervals!()).toEqual(rows);
      expect(executeInspectionQuery(replay, "getEvents")).toMatchObject({ recordingIntervals: rows });
      expect(() => createOfflineInspectionCollector({ ...file, recordingIntervals: [[1]] })).toThrow(/intervals/);
      const legacy = { ...file };
      delete legacy.recordingIntervals;
      expect(createOfflineInspectionCollector(legacy).getRecordingIntervals!()).toBeUndefined();
      c.setConfig({ maxEvents: 1 });
      const last = c.getEvents()[0]!.sequence;
      expect(c.getRecordingIntervals!()).toEqual([[3, last, last, rows[1]![3], null]]);
      c.clear();
      expect(c.getRecordingIntervals!()).toEqual([]);
      expect(replay.getRecordingIntervals!()).toEqual(rows);
    } finally {
      c.disconnect();
    }
  });

  it("rejects offline sessions outside the exported format and accepts schema versions up to the current one", () => {
    const c = createInspectionCollector({ maxEvents: 100 });
    let file: Record<string, unknown>;
    try {
      Behavon.createModel(() => 1, undefined).dispose();
      file = JSON.parse(JSON.stringify(c.exportSession())) as Record<string, unknown>;
    } finally {
      c.disconnect();
    }
    const load = (session: unknown) => createOfflineInspectionCollector(session as never);
    expect(() => load({ ...file, schemaVersion: 3 })).toThrow(new TypeError("Unsupported inspection session schemaVersion: 3"));
    expect(() => load({ ...file, schemaVersion: "2" })).toThrow(/schemaVersion: "2"/);
    expect(() => load({ ...file, schemaVersion: 0 })).toThrow(TypeError);
    expect(() => load({ ...file, events: [1] })).toThrow(new TypeError("Invalid inspection session: events[0] must be an object"));
    expect(() => load({ ...file, events: [{ type: "x", timestamp: 0 }] })).toThrow(/events\[0\]\.sequence/);
    expect(() => load({ ...file, models: {} })).toThrow(new TypeError("Invalid inspection session: models must be an array"));
    expect(() => load({ ...file, models: [{ id: "1", status: "live" }] })).toThrow(/models\[0\]\.id/);
    expect(() => load({ ...file, relations: "x" })).toThrow(/relations must be an array/);
    expect(() => load({ ...file, drops: 1 })).toThrow(/drops must be an array/);
    for (const valuesTransformed of [null, 0, "false"]) {
      expect(() => load({ ...file, valuesTransformed })).toThrow(
        new TypeError("Invalid inspection session: valuesTransformed must be a boolean"),
      );
    }
    const legacy = { ...file };
    delete legacy.schemaVersion;
    for (const session of [legacy, { ...file, schemaVersion: 1 }, { ...file, schemaVersion: 2 }]) {
      expect(load(session).getEvents().length).toBe((file.events as unknown[]).length);
    }
  });

  it("keeps bridge counters aligned with lists through eviction, pause, stop and clear", () => {
    const c = createInspectionCollector({ maxEvents: 2, maxDisposedModels: 1 });
    const verify = () => {
      const models = c.getModels({ includeDisposed: true });
      expect(executeInspectionQuery(c, "ping")).toMatchObject({
        activeModelCount: models.filter((m) => m.status !== "disposed").length,
        disposedModelCount: models.filter((m) => m.status === "disposed").length,
        bufferedEventCount: c.getEvents().length,
        droppedEventCount: c.getDrops().reduce((n, d) => n + d.count, 0),
      });
    };
    try {
      const first = Behavon.createModel(() => 1, undefined);
      verify();
      first.dispose();
      Behavon.createModel(() => 2, undefined).dispose();
      verify();
      c.pause();
      Behavon.createModel(() => 3, undefined).dispose();
      verify();
      c.disconnect();
      c.clear();
      verify();
    } finally {
      c.disconnect();
    }
  });

  it("opens an exported session that holds the maximum of 100000 events without evicting any", () => {
    const eventAt = (sequence: number): InspectionEvent => ({
      sequence,
      timestamp: sequence,
      runtimeId: "r",
      type: "flush-started",
      scheduledCount: 0,
      operationId: sequence,
      causes: [],
    }) as unknown as InspectionEvent;
    const drops = [{ kind: "evicted" as const, fromSequence: 1, toSequence: 7, count: 7 }];
    const sessionOf = (count: number) => ({
      schemaVersion: 2,
      runtimeId: "r",
      exportedAt: 0,
      models: [],
      relations: [],
      events: Array.from({ length: count }, (_, index) => eventAt(index + 8)),
      drops,
      modelInspections: {},
    });

    const full = createOfflineInspectionCollector(sessionOf(100_000));
    const replayed = full.getEvents();
    expect(replayed).toHaveLength(100_000);
    expect(replayed[0]!.sequence).toBe(8);
    expect(replayed[replayed.length - 1]!.sequence).toBe(100_007);
    expect(full.getDrops()).toEqual(drops);

    const three = createOfflineInspectionCollector(sessionOf(3));
    expect(three.getEvents().map((event) => event.sequence)).toEqual([8, 9, 10]);
    expect(three.getDrops()).toEqual(drops);
    expect(createOfflineInspectionCollector(sessionOf(0)).getEvents()).toEqual([]);
    expect(() => createOfflineInspectionCollector(sessionOf(100_001))).toThrow(RangeError);
  });

  it("replays exported sessions via createOfflineInspectionCollector and serves Pull RPC over connectInspectionBridge", async () => {
    const SimpleCounter: Model<number, number, CounterPort> = (seed) => {
      const [count, setCount] = Behavon.useState(seed);
      const increment = Behavon.useCallback((step = 1) => {
        setCount((c) => c + step);
      }, [setCount]);
      const same = Behavon.useCallback(() => {
        setCount((c) => c);
      }, [setCount]);
      const statusId = Behavon.useExport(counterPort, "status");
      const [, publish] = Behavon.useSnapshot(statusId);
      Behavon.useEffect(() => {
        publish(count);
      }, [count, publish]);
      Behavon.useSignal(counterPort, "increment", increment);
      Behavon.useExport(counterPort, "increment");
      Behavon.useSignal(counterPort, "same", same);
      Behavon.useExport(counterPort, "same");
      return count;
    };

    const sentPayloads: string[] = [];
    const listeners = new Map<string, Array<(ev: { readonly data?: unknown }) => void>>();
    const mockSocket: InspectionBridgeSocket = {
      readyState: 1,
      send(data: string) {
        sentPayloads.push(data);
      },
      close() {
        for (const fn of listeners.get("close") ?? []) fn({});
      },
      addEventListener(type, listener) {
        const list = listeners.get(type) ?? [];
        list.push(listener);
        listeners.set(type, list);
      },
    };
    const deliver = (payload: unknown) => {
      for (const fn of listeners.get("message") ?? []) fn({ data: JSON.stringify(payload) });
    };
    const waitForCount = async (count: number) => {
      for (let i = 0; i < 200 && sentPayloads.length < count; i += 1) {
        await new Promise((r) => setTimeout(r, 10));
      }
    };

    const testToken = "unit-bridge-secret-token";
    const uiUrl = `ws://127.0.0.1:9999/?token=${testToken}`;
    const expectedWireUiUrl = prepareBridgeConnectUrl(uiUrl).connectUrl;
    expect(expectedWireUiUrl).not.toContain(testToken);
    expect(expectedWireUiUrl).not.toContain("token=");
    expect(expectedWireUiUrl).not.toContain("tokenId=");

    const createdUrls: string[] = [];
    const bridge = connectInspectionBridge({
      mcpHostUrl: "ws://127.0.0.1:9998",
      uiHostUrl: uiUrl,
      recordingMode: "on-connect",
      sessionLabel: "unit-bridge",
      viewDefaults: {
        watch: [{ model: SimpleCounter, path: "output" }],
        watchSignal: { model: "SimpleCounter", signal: "increment" },
      },
      createSocket: (url) => {
        createdUrls.push(url);
        if (url !== expectedWireUiUrl) throw new Error("MCP host is not running");
        return mockSocket;
      },
    });
    let counter: ModelInstance<number, number, CounterPort> | undefined;
    let serverChannel: PqcTransportChannel | undefined;

    try {
      expect(createdUrls).toEqual(["ws://127.0.0.1:9998", expectedWireUiUrl]);
      expect(bridge.mcpHostUrl).toBe("ws://127.0.0.1:9998");
      expect(bridge.uiHostUrl).toBe(uiUrl);

      // Perform PQC v2 server-side handshake against mockSocket
      const serverHandshake = createBridgePqcServerHandshake(testToken);
      deliver(serverHandshake.serverInit);
      await waitForCount(1);
      const clientFinish = JSON.parse(sentPayloads[0]!) as PqcClientFinishMessage;
      expect(clientFinish.kind).toBe("pqc-client-finish");
      const finished = await serverHandshake.processClientFinish(clientFinish);
      serverChannel = finished.channel;
      deliver(finished.serverFinish);
      await waitForCount(2);

      expect(bridge.connected).toBe(true);
      const helloFrame = JSON.parse(sentPayloads[1]!) as PqcEncryptedFrameMessage;
      expect(helloFrame.kind).toBe("pqc-frame");
      const hello = JSON.parse(serverChannel.decrypt(helloFrame)) as {
        protocol: string;
        kind: string;
        sessionLabel: string;
      };
      expect(hello).toMatchObject({
        protocol: inspectionBridgeProtocol,
        kind: "hello",
        sessionLabel: "unit-bridge",
      });

      counter = Behavon.createModel(SimpleCounter, 10);
      const counterId = runtimeInspector.getModelId(counter) as number;
      counter.increment(5);
      await flushMicrotasks();

      const request: InspectionBridgeRequestMessage = {
        protocol: inspectionBridgeProtocol,
        kind: "request",
        requestId: 42,
        method: "inspectModel",
        params: { modelId: counterId },
      };
      deliver(serverChannel.encrypt(JSON.stringify(request)));
      await waitForCount(3);
      const responseFrame = JSON.parse(sentPayloads[2]!) as PqcEncryptedFrameMessage;
      const response = JSON.parse(serverChannel.decrypt(responseFrame)) as {
        requestId: number;
        ok: boolean;
        result: { found: boolean; model: { output: number } };
      };
      expect(response.requestId).toBe(42);
      expect(response.ok).toBe(true);
      expect(response.result.found).toBe(true);
      expect(response.result.model.output).toBe(15);

      expect(hello).toMatchObject({ capabilities: expect.arrayContaining(["view-defaults-v1"]) });
      deliver(serverChannel.encrypt(JSON.stringify({ ...request, method: "getViewDefaults", params: {} })));
      await waitForCount(4);
      expect(JSON.parse(serverChannel.decrypt(JSON.parse(sentPayloads[3]!)))).toMatchObject({
        ok: true,
        result: { viewDefaults: {
          watch: [{ model: SimpleCounter.name, path: "output" }],
          watchSignal: { model: "SimpleCounter", signal: "increment" },
        } },
      });
      expect(executeInspectionQuery(bridge.collector, "getViewDefaults")).toEqual({ viewDefaults: null });

      const exported = bridge.collector.exportSession();
      const jsonRoundTrip = JSON.parse(JSON.stringify(exported)) as typeof exported;
      const offline = createOfflineInspectionCollector(jsonRoundTrip);
      expect(executeInspectionQuery(offline, "getViewDefaults")).toEqual({ viewDefaults: null });
      expect(offline.recording).toEqual(exported.recording);
      expect(offline.recording?.interval).toBe(1);
      expect(offline.getModel(counterId)?.output).toBe(15);
      const evals = offline.getEvaluationHistory(counterId);
      expect(evals.length).toBeGreaterThanOrEqual(2);
      const trace = offline.traceBackward(evals[evals.length - 1]!.operationId);
      expect(trace.nodes.length).toBeGreaterThanOrEqual(2);

      const offlineStatus = executeInspectionQuery(offline, "ping", {}, { allowControl: false }) as {
        activeModelCount: number;
      };
      expect(offlineStatus.activeModelCount).toBeGreaterThanOrEqual(1);
      expect(() =>
        executeInspectionQuery(offline, "control", { action: "pause" }, { allowControl: false }),
      ).toThrow(/offline session/);
    } finally {
      serverChannel?.destroy();
      bridge.close();
      counter?.dispose();
    }
  });

  it("answers a query whose frame would exceed the bridge frame limit with an error and keeps the socket (BUG-208)", async () => {
    const Big: Model<readonly string[], number> = (items) => {
      const [list] = Behavon.useState(items);
      return list.length;
    };
    const sentPayloads: string[] = [];
    let closed = 0;
    const listeners = new Map<string, Array<(ev: { readonly data?: unknown }) => void>>();
    const mockSocket: InspectionBridgeSocket = {
      readyState: 1,
      send(data: string) {
        sentPayloads.push(data);
      },
      close() {
        closed += 1;
        for (const fn of listeners.get("close") ?? []) fn({});
      },
      addEventListener(type, listener) {
        const list = listeners.get(type) ?? [];
        list.push(listener);
        listeners.set(type, list);
      },
    };
    const deliver = (payload: unknown) => {
      for (const fn of listeners.get("message") ?? []) fn({ data: JSON.stringify(payload) });
    };
    const waitForCount = async (count: number) => {
      for (let i = 0; i < 500 && sentPayloads.length < count; i += 1) {
        await new Promise((r) => setTimeout(r, 10));
      }
    };
    const testToken = "unit-bridge-frame-limit-token";
    const uiUrl = `ws://127.0.0.1:9999/?token=${testToken}`;
    const wireUrl = prepareBridgeConnectUrl(uiUrl).connectUrl;
    const bridge = connectInspectionBridge({
      mcpHostUrl: "ws://127.0.0.1:9998",
      uiHostUrl: uiUrl,
      createSocket: (url) => {
        if (url !== wireUrl) throw new Error("MCP host is not running");
        return mockSocket;
      },
    });
    const big = Behavon.createModel(Big, Array.from({ length: 300 }, (_, i) => `${i}:`.padEnd(65536, "x")));
    let serverChannel: PqcTransportChannel | undefined;
    try {
      const serverHandshake = createBridgePqcServerHandshake(testToken);
      deliver(serverHandshake.serverInit);
      await waitForCount(1);
      const finished = await serverHandshake.processClientFinish(JSON.parse(sentPayloads[0]!) as PqcClientFinishMessage);
      serverChannel = finished.channel;
      deliver(finished.serverFinish);
      await waitForCount(2);
      serverChannel.decrypt(JSON.parse(sentPayloads[1]!) as PqcEncryptedFrameMessage);

      const modelId = runtimeInspector.getModelId(big) as number;
      const ask = async (requestId: number, params: Record<string, unknown>) => {
        deliver(serverChannel!.encrypt(JSON.stringify({
          protocol: inspectionBridgeProtocol, kind: "request", requestId, method: "inspectModel", params,
        } satisfies InspectionBridgeRequestMessage)));
        await waitForCount(sentPayloads.length + 1);
        const frame = sentPayloads[sentPayloads.length - 1]!;
        return { frame, response: JSON.parse(serverChannel!.decrypt(JSON.parse(frame) as PqcEncryptedFrameMessage)) as {
          requestId: number; ok: boolean; error?: { message: string };
        } };
      };
      const over = await ask(7, { modelId, maxStringLength: 65536, maxEntries: 1000 });
      expect(over.response.requestId).toBe(7);
      expect(over.response.ok).toBe(false);
      expect(over.response.error?.message).toMatch(/over the 33554432-byte bridge frame limit/);
      expect(over.response.error?.message).toMatch(/maxEntries, maxStringLength, or maxDepth/);
      expect(over.frame.length).toBeLessThan(4096);
      expect(closed).toBe(0);
      expect(bridge.connected).toBe(true);

      const small = await ask(8, { modelId });
      expect(small.response).toMatchObject({ requestId: 8, ok: true });
    } finally {
      serverChannel?.destroy();
      bridge.close();
      big.dispose();
    }
  }, 30000);

  it("warns once and tells the host when the host speaks another bridge protocol version", async () => {
    const sentPayloads: string[] = [];
    const listeners = new Map<string, Array<(ev: { readonly data?: unknown }) => void>>();
    const mockSocket: InspectionBridgeSocket = {
      readyState: 1,
      send(data: string) {
        sentPayloads.push(data);
      },
      close() {
        for (const fn of listeners.get("close") ?? []) fn({});
      },
      addEventListener(type, listener) {
        const list = listeners.get(type) ?? [];
        list.push(listener);
        listeners.set(type, list);
      },
    };
    const deliver = (message: unknown) => {
      for (const fn of listeners.get("message") ?? []) fn({ data: JSON.stringify(message) });
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const bridge = connectInspectionBridge({
      mcpHostUrl: "ws://127.0.0.1:9998",
      uiHostUrl: "ws://127.0.0.1:9999",
      createSocket: (url) => {
        if (url !== "ws://127.0.0.1:9999") throw new Error("MCP host is not running");
        return mockSocket;
      },
    });
    try {
      const otherVersion = "behavon-devtools-bridge/v999";
      deliver({ protocol: otherVersion, kind: "request", requestId: 1, method: "ping" });
      deliver({ protocol: otherVersion, kind: "request", requestId: 2, method: "ping" });
      await flushMicrotasks();

      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]?.[0])).toContain(
        `the DevTools host at ws://127.0.0.1:9999 speaks bridge protocol '${otherVersion}' and this Behavon speaks '${inspectionBridgeProtocol}'`,
      );
      expect(sentPayloads.map((text) => JSON.parse(text) as unknown)).toEqual([
        { protocol: inspectionBridgeProtocol, kind: "protocol-mismatch", received: otherVersion },
      ]);
    } finally {
      bridge.close();
      warn.mockRestore();
    }
  });

  it("responds with ok: false when a bridge query result cannot be JSON-serialized (e.g. BigInt in custom captureValues)", async () => {
    const sentPayloads: string[] = [];
    const listeners = new Map<string, Array<(ev: { readonly data?: unknown }) => void>>();
    const mockSocket: InspectionBridgeSocket = {
      readyState: 1,
      send(data: string) {
        sentPayloads.push(data);
      },
      close() {
        for (const fn of listeners.get("close") ?? []) fn({});
      },
      addEventListener(type, listener) {
        const list = listeners.get(type) ?? [];
        list.push(listener);
        listeners.set(type, list);
      },
    };
    const deliver = (message: unknown) => {
      for (const fn of listeners.get("message") ?? []) fn({ data: JSON.stringify(message) });
    };
    const waitForCount = async (count: number) => {
      for (let i = 0; i < 200 && sentPayloads.length < count; i += 1) {
        await new Promise((r) => setTimeout(r, 10));
      }
    };
    const testToken = "bigint-bridge-secret";
    const uiUrl = `ws://127.0.0.1:9999/?token=${testToken}`;
    const expectedWireUiUrl = prepareBridgeConnectUrl(uiUrl).connectUrl;
    const bridge = connectInspectionBridge({
      mcpHostUrl: "ws://127.0.0.1:9998",
      uiHostUrl: uiUrl,
      collectorOptions: {
        autoConnect: true,
        captureValues: (value) => value,
      },
      createSocket: (url) => {
        if (url !== expectedWireUiUrl) throw new Error("MCP host is not running");
        return mockSocket;
      },
    });
    const BigIntModel = () => 42n;
    const handle = Behavon.createModel(BigIntModel, undefined);
    let serverChannel: PqcTransportChannel | undefined;
    try {
      const serverHandshake = createBridgePqcServerHandshake(testToken);
      deliver(serverHandshake.serverInit);
      await waitForCount(1);
      const finished = await serverHandshake.processClientFinish(JSON.parse(sentPayloads[0]!) as PqcClientFinishMessage);
      serverChannel = finished.channel;
      deliver(finished.serverFinish);
      await waitForCount(2);
      serverChannel.decrypt(JSON.parse(sentPayloads[1]!) as PqcEncryptedFrameMessage); // hello

      const modelId = runtimeInspector.getModelId(handle) as number;
      expect(modelId).toBeDefined();
      // In-process raw value retention still works
      expect(bridge.collector.getModel(modelId)?.output).toBe(42n);

      // Bridge query returns ok: false instead of silently dropping the response
      deliver(
        serverChannel.encrypt(
          JSON.stringify({ protocol: inspectionBridgeProtocol, kind: "request", requestId: 7, method: "getEvents", params: {} }),
        ),
      );
      await waitForCount(3);
      const response = JSON.parse(
        serverChannel.decrypt(JSON.parse(sentPayloads[2]!) as PqcEncryptedFrameMessage),
      ) as Record<string, unknown>;
      expect(response.kind).toBe("response");
      expect(response.requestId).toBe(7);
      expect(response.ok).toBe(false);
      expect((response.error as { message?: string })?.message).toMatch(/BigInt|serialize/i);
    } finally {
      serverChannel?.destroy();
      handle.dispose();
      bridge.close();
    }
  });

  it("BUG-205: cancels the connection to a host that speaks another bridge protocol and does not reconnect", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    interface FakeSocket {
      readonly sent: string[];
      readonly closes: Array<{ readonly code: number | undefined; readonly reason: string | undefined }>;
      deliver(message: unknown): void;
      closeFromHost(): void;
    }
    const open = (): { readonly sockets: FakeSocket[]; readonly bridge: ReturnType<typeof connectInspectionBridge> } => {
      const sockets: FakeSocket[] = [];
      const bridge = connectInspectionBridge({
        mcpHostUrl: "ws://127.0.0.1:9998",
        uiHostUrl: "ws://127.0.0.1:9999",
        reconnect: true,
        reconnectIntervalMs: 50,
        createSocket: (url) => {
          if (url !== "ws://127.0.0.1:9999") throw new Error("MCP host is not running");
          const sent: string[] = [];
          const closes: Array<{ code: number | undefined; reason: string | undefined }> = [];
          const listeners = new Map<string, Array<(ev: { readonly data?: unknown }) => void>>();
          const fire = (type: string, event: { readonly data?: unknown }): void => {
            for (const fn of listeners.get(type) ?? []) fn(event);
          };
          const sock: InspectionBridgeSocket = {
            readyState: 1,
            send(data: string) {
              sent.push(data);
            },
            close(code?: number, reason?: string) {
              closes.push({ code, reason });
              fire("close", {});
            },
            addEventListener(type, listener) {
              const list = listeners.get(type) ?? [];
              list.push(listener);
              listeners.set(type, list);
            },
          };
          sockets.push({
            sent,
            closes,
            deliver: (message: unknown) => fire("message", { data: JSON.stringify(message) }),
            closeFromHost: () => fire("close", {}),
          });
          return sock;
        },
      });
      return { sockets, bridge };
    };
    const otherVersion = "behavon-devtools-bridge/v999";
    const mismatched = open();
    const control = open();
    try {
      // Control: a connection the host closes, with no mismatch, is opened again.
      expect(control.sockets).toHaveLength(1);
      control.sockets[0]!.closeFromHost();
      await vi.advanceTimersByTimeAsync(60);
      expect(control.sockets).toHaveLength(2);

      expect(mismatched.sockets).toHaveLength(1);
      const first = mismatched.sockets[0]!;
      first.deliver({ protocol: otherVersion, kind: "request", requestId: 1, method: "ping" });
      first.deliver({ protocol: otherVersion, kind: "request", requestId: 2, method: "ping" });
      await flushMicrotasks();

      // One notice, then this side closes the socket.
      expect(first.sent.map((t) => JSON.parse(t) as unknown)).toEqual([
        { protocol: inspectionBridgeProtocol, kind: "protocol-mismatch", received: otherVersion },
      ]);
      expect(first.closes).toHaveLength(1);
      expect(first.closes[0]!.reason).toBe("Bridge protocol mismatch");
      expect(mismatched.bridge.connected).toBe(false);
      const warnings = warn.mock.calls.map((call) => String(call[0])).filter((text) => text.includes(otherVersion));
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain("The connection to this host is cancelled and is not tried again.");

      // No second socket, however long it waits; a late close from the host changes nothing.
      await vi.advanceTimersByTimeAsync(5_000);
      first.closeFromHost();
      await vi.advanceTimersByTimeAsync(5_000);
      expect(mismatched.sockets).toHaveLength(1);
      expect(first.sent).toHaveLength(1);
    } finally {
      mismatched.bridge.close();
      control.bridge.close();
      warn.mockRestore();
      vi.useRealTimers();
    }
  });

  it("enforces PQC v2 hybrid KEM + scrypt PSK auth, rejects short tokens/tampered/replayed frames, and strips PQC code from dist/prod", async () => {
    // 1. Minimum 8-character token enforcement
    expect(() => validateBridgeToken("")).toThrow(/at least 8 characters/);
    expect(() => validateBridgeToken("1234567")).toThrow(/at least 8 characters/);
    expect(() => validateBridgeToken("12345678")).not.toThrow();

    // 2. Wrong PSK rejected during mutual handshake (MITM / wrong token)
    const serverWrong = createBridgePqcServerHandshake("correct-secret-1");
    const clientWrong = createBridgePqcClientHandshake("wrong-secret-222");
    const wrongPending = await clientWrong.processServerInit(serverWrong.serverInit);
    await expect(serverWrong.processClientFinish(wrongPending.clientFinish)).rejects.toThrow(/authentication failed/i);
    wrongPending.destroy();

    // 3. Valid bidirectional encryption, strict sequence ordering, tamper & replay rejection, and key zeroize
    const serverHs = createBridgePqcServerHandshake("shared-pqc-secret");
    const clientHs = createBridgePqcClientHandshake("shared-pqc-secret");
    const pending = await clientHs.processServerInit(serverHs.serverInit);
    const { serverFinish, channel: serverCh } = await serverHs.processClientFinish(pending.clientFinish);
    const clientCh = pending.verifyServerFinish(serverFinish);

    const f0 = clientCh.encrypt('{"msg":"first"}');
    const f1 = clientCh.encrypt('{"msg":"second"}');
    expect(f0.seq).toBe(0);
    expect(f1.seq).toBe(1);

    // Out-of-order frame rejected
    expect(() => serverCh.decrypt(f1)).toThrow(/out-of-order/i);
    // In-order succeeds
    expect(serverCh.decrypt(f0)).toBe('{"msg":"first"}');
    // Replay of seq 0 rejected
    expect(() => serverCh.decrypt(f0)).toThrow(/out-of-order/i);
    // Tampered ciphertext rejected (AEAD tag check)
    const tampered: PqcEncryptedFrameMessage = {
      ...f1,
      ciphertext: f1.ciphertext.slice(0, -4) + (f1.ciphertext.endsWith("AAAA") ? "BBBB" : "AAAA"),
    };
    expect(() => serverCh.decrypt(tampered)).toThrow();
    // Original f1 still decrypts since tampered failed before advancing seq
    expect(serverCh.decrypt(f1)).toBe('{"msg":"second"}');

    // Destroy zeroizes and blocks further operations
    clientCh.destroy();
    serverCh.destroy();
    expect(clientCh.established).toBe(false);
    expect(() => clientCh.encrypt("after-destroy")).toThrow(/destroyed/);

    // 4. Production build (dist/prod/**/*.js) must contain zero PQC crypto implementation
    const prodRoot = fileURLToPath(new URL("../../dist/prod/", import.meta.url));
    const prodInternalDir = fileURLToPath(new URL("../../dist/prod/internal/", import.meta.url));
    const prodJsBundle = [
      readFileSync(`${prodRoot}index.js`, "utf8"),
      readFileSync(`${prodRoot}inspector.js`, "utf8"),
      ...readdirSync(prodInternalDir)
        .filter((name) => name.endsWith(".js"))
        .map((name) => readFileSync(`${prodInternalDir}${name}`, "utf8")),
    ].join("\n");
    expect(prodJsBundle).not.toContain("pqc-server-init");
    expect(prodJsBundle).not.toContain("pqc-client-finish");
    expect(prodJsBundle).not.toContain("pqc-server-finish");
    // FEAT-025: the pairing protocol is development-only as well.
    expect(prodJsBundle).not.toContain("behavon-peer-pair");
    expect(prodJsBundle).not.toContain("pair-offer");
    expect(prodJsBundle).not.toContain("behavon-peer-pair-sas");
  });

  it("rejects invalid view defaults before connecting", () => {
    for (const viewDefaults of [
      { watch: Array(51).fill({ model: "Cart", path: "output" }) },
      { watch: [{ model: "Cart", path: "x".repeat(513) }] },
      { watch: [{ model: {}, path: "output" }] },
      { watch: [{ model: "Cart", path: "output[" }] },
      { watch: [{ model: "Cart", path: 'output["__proto__"]' }] },
      { watchSignal: { model: "x".repeat(201), signal: "checkout" } },
      { watchSignal: { model: "Cart", signal: " " } },
    ]) {
      expect(() => connectInspectionBridge({ viewDefaults } as Parameters<typeof connectInspectionBridge>[0]))
        .toThrow(TypeError);
    }
  });

  it("connectInspectionBridge connects to the MCP host on 9228 and the UI host on 9229 by default", () => {
    const createdUrls: string[] = [];
    const bridge = connectInspectionBridge({
      createSocket: (url) => {
        createdUrls.push(url);
        throw new Error("no host running");
      },
    });
    try {
      expect(createdUrls).toEqual(["ws://127.0.0.1:9228", "ws://127.0.0.1:9229"]);
      expect(bridge.mcpHostUrl).toBe("ws://127.0.0.1:9228");
      expect(bridge.uiHostUrl).toBe("ws://127.0.0.1:9229");
      expect(bridge.connected).toBe(false);
      expect(bridge.collector.connected).toBe(false);
    } finally {
      bridge.close();
    }
  });

  it("does not open a bridge socket in production builds (NODE_ENV=production)", () => {
    const distInspectorUrl = new URL("../../dist/inspector.js", import.meta.url).href;
    const script = `
      const { connectInspectionBridge } = await import(${JSON.stringify(distInspectorUrl)});
      let socketsCreated = 0;
      const bridge = connectInspectionBridge({
        get viewDefaults() { throw new Error("viewDefaults must not be read"); },
        createSocket: () => {
          socketsCreated += 1;
          throw new Error("socket must not be created");
        },
      });
      const result = {
        socketsCreated,
        connected: bridge.connected,
        collectorConnected: bridge.collector.connected,
      };
      bridge.close();
      console.log(JSON.stringify(result));
    `;
    const stdout = execFileSync(
      process.execPath,
      ["--input-type=module", "-e", script],
      {
        cwd: fileURLToPath(new URL("../..", import.meta.url)),
        env: { ...process.env, NODE_ENV: "production" },
        encoding: "utf8",
      },
    );
    expect(JSON.parse(stdout.trim())).toEqual({
      socketsCreated: 0,
      connected: false,
      collectorConnected: false,
    });
  });

  it("reconstructs multi-cause external-operation joins, useFuture signal provenance, and withCauseToken across await", async () => {
    let storeValue = "idle";
    const storeListeners = new Set<() => void>();
    const subscribeStore = (listener: () => void) => {
      storeListeners.add(listener);
      return () => {
        storeListeners.delete(listener);
      };
    };
    const readStore = () => storeValue;

    interface TriggerPort {
      readonly startA: Signal<readonly []>;
      readonly joinB: Signal<readonly []>;
    }
    const triggerPort = Behavon.createPort<TriggerPort>({
      startA: Behavon.SignalType(),
      joinB: Behavon.SignalType(),
    });

    let capturedBeforeAwait: CauseToken | undefined;
    let capturedViaSignalAfterAwait: CauseToken | undefined;
    let capturedViaWithCauseToken: CauseToken | undefined;
    let unblockFuture: (() => void) | undefined;

    const ExternalJoinModel: Model<undefined, string, TriggerPort> = () => {
      const current = Behavon.useSyncExternalStore(subscribeStore, readStore);
      const runner = Behavon.useFuture(async (_input: undefined, { signal }) => {
        capturedBeforeAwait = getCurrentCauseToken();
        await new Promise<void>((resolve) => {
          unblockFuture = resolve;
        });
        capturedViaSignalAfterAwait = getCauseTokenForSignal(signal);
        withCauseToken(capturedBeforeAwait, () => {
          capturedViaWithCauseToken = getCurrentCauseToken();
        });
        return "done";
      }, { concurrency: "serial" });

      const startA = Behavon.useCallback(() => {
        void runner.start(undefined);
      }, [runner]);
      const joinB = Behavon.useCallback(() => undefined, []);

      Behavon.useSignal(triggerPort, "startA", startA);
      Behavon.useExport(triggerPort, "startA");
      Behavon.useSignal(triggerPort, "joinB", joinB);
      Behavon.useExport(triggerPort, "joinB");
      return current;
    };

    const collector = createInspectionCollector();
    let model: ModelInstance<undefined, string, TriggerPort> | undefined;

    try {
      model = Behavon.createModel(ExternalJoinModel, undefined);
      const modelId = runtimeInspector.getModelId(model) as number;

      model.startA();
      await flushMicrotasks();
      expect(capturedBeforeAwait).toBeDefined();
      unblockFuture?.();
      await flushMicrotasks();

      expect(capturedViaSignalAfterAwait?.operationId).toBe(capturedBeforeAwait?.operationId);
      expect(capturedViaWithCauseToken?.operationId).toBe(capturedBeforeAwait?.operationId);

      // Record an external in-flight request started by startA's future run, and joined by joinB Signal.
      const reqStartToken = recordExternalEvent({
        source: "ext-query",
        externalId: "req-42",
        eventKind: "http-request",
        label: "GET /items (pending)",
        status: "started",
        upstreamOperationIds: [capturedBeforeAwait!.operationId],
      });
      expect(reqStartToken).toBeDefined();

      // Progress & completion share the same operationId and update the DAG node label.
      recordExternalEvent({
        source: "ext-query",
        externalId: "req-42",
        eventKind: "http-send",
        label: "GET /items attempt 1 -> 200",
        operationId: reqStartToken!.operationId,
        status: "progress",
      });
      recordExternalEvent({
        source: "ext-query",
        externalId: "req-42",
        eventKind: "http-request",
        label: "GET /items -> 200",
        operationId: reqStartToken!.operationId,
        status: "completed",
        durationMs: 12,
      });

      model.joinB();
      const joinBSignal = collector.getSignalHistory({ modelId, signal: "joinB" })[0]!;
      const joinToken = recordExternalEvent({
        source: "ext-query",
        externalId: "join-42",
        eventKind: "query-join",
        label: "join items[] (invalidate)",
        status: "completed",
        upstreamOperationIds: [joinBSignal.operationId],
      });

      const settledEntryToken = recordExternalEvent({
        source: "ext-query",
        externalId: "entry-items",
        eventKind: "query-entry",
        label: "items[] -> fulfilled",
        status: "completed",
        upstreamOperationIds: [reqStartToken!.operationId, joinToken!.operationId],
      });

      storeValue = "fulfilled-items";
      withExternalCause(
        {
          source: "ext-query",
          externalId: "entry-items",
          label: "items[] -> fulfilled",
          upstreamOperationId: settledEntryToken!.operationId,
          upstreamOperationIds: [settledEntryToken!.operationId],
        },
        () => {
          for (const listener of [...storeListeners]) listener();
        },
      );
      await flushMicrotasks();

      const reqNode = collector.getCausalityNode(reqStartToken!.operationId);
      expect(reqNode?.label).toBe("[ext-query] GET /items -> 200");
      expect(reqNode?.events).toHaveLength(3);

      const evals = collector.getEvaluationHistory(modelId);
      const finalEval = evals[evals.length - 1]!;
      expect(finalEval.output).toBe("fulfilled-items");

      const startASignal = collector.getSignalHistory({ modelId, signal: "startA" })[0]!;
      const backward = collector.traceBackward(finalEval.operationId);
      const backwardIds = new Set(backward.nodes.map((n) => n.operationId));
      expect(backwardIds.has(settledEntryToken!.operationId)).toBe(true);
      expect(backwardIds.has(reqStartToken!.operationId)).toBe(true);
      expect(backwardIds.has(joinToken!.operationId)).toBe(true);
      expect(backwardIds.has(startASignal.operationId)).toBe(true);
      expect(backwardIds.has(joinBSignal.operationId)).toBe(true);
      expect(backward.unobservedBoundaries).toHaveLength(0);

      const forwardFromJoinB = collector.traceForward(joinBSignal.operationId);
      expect(forwardFromJoinB.nodes.some((n) => n.operationId === finalEval.operationId)).toBe(true);

      const filteredBySource = executeInspectionQuery(collector, "getEvents", {
        source: "ext-query",
      }) as { totalMatching: number; events: readonly ExternalOperationEvent[] };
      expect(filteredBySource.totalMatching).toBe(5);
      expect(filteredBySource.events.every((e) => e.type === "external-operation" && e.source === "ext-query")).toBe(true);
    } finally {
      collector.disconnect();
      model?.dispose();
    }
  });

  it("applies captureValues to events, the inspectModel query, and the exported session", async () => {
    interface SecretPort {
      readonly rotate: Signal<readonly [next: string]>;
      readonly current: SnapshotRootId<string>;
    }
    const secretPort = Behavon.createPort<SecretPort>({
      rotate: Behavon.SignalType(),
      current: Behavon.SnapshotType(),
    });
    const SecretModel: Model<string, { readonly token: string }, SecretPort> = (initial) => {
      const [token, setToken] = Behavon.useState(initial);
      const rotate = Behavon.useCallback((next: string) => setToken(next), [setToken]);
      const currentId = Behavon.useExport(secretPort, "current");
      const [, publishCurrent] = Behavon.useSnapshot(currentId);
      Behavon.useEffect(() => {
        publishCurrent(token);
      }, [token, publishCurrent]);
      Behavon.useSignal(secretPort, "rotate", rotate);
      Behavon.useExport(secretPort, "rotate");
      return { token };
    };

    const policies = [
      false,
      () => "[redacted]",
      {
        mask: (_key: string | number | undefined, value: unknown) =>
          typeof value === "string" && value.includes("hunter2") ? "[masked]" : value,
      },
    ] as const;

    for (const captureValues of policies) {
      const collector = createInspectionCollector({ captureValues });
      const model = Behavon.createModel(SecretModel, "hunter2-initial");
      try {
        const modelId = runtimeInspector.getModelId(model) as number;
        model.rotate("hunter2-rotated");
        await flushMicrotasks();

        expect(JSON.stringify(collector.getEvents())).not.toContain("hunter2");
        const detail = executeInspectionQuery(collector, "inspectModel", { modelId }) as {
          found: boolean;
          model?: { input: unknown; output: unknown; hooks: readonly { value?: unknown }[] };
        };
        expect(detail.found).toBe(true);
        expect(JSON.stringify(detail)).not.toContain("hunter2");
        expect(JSON.stringify(executeInspectionQuery(collector, "exportSession", {}))).not.toContain("hunter2");
        expect(JSON.stringify(collector.exportSession())).not.toContain("hunter2");
        if (captureValues === false) {
          expect(detail.model?.input).toEqual({ __behavonInspect__: "Omitted" });
          expect(detail.model?.output).toEqual({ __behavonInspect__: "Omitted" });
          expect(detail.model?.hooks[0]?.value).toEqual({ __behavonInspect__: "Omitted" });
          const signalEvent = collector.getEvents((e) => e.type === "signal-invoked")[0];
          expect(signalEvent?.type === "signal-invoked" ? signalEvent.args : undefined).toEqual([
            { __behavonInspect__: "Omitted" },
          ]);
        }
      } finally {
        collector.disconnect();
        model.dispose();
      }
    }
  });

  it("handles revoked Proxies safely without throwing during serialization", () => {
    const revocable = Proxy.revocable({ secret: 1 }, {});
    revocable.revoke();
    expect(serializeInspectionValue(revocable.proxy)).toEqual({ __behavonInspect__: "Unreadable" });
    expect(serializeInspectionValue({ nested: revocable.proxy })).toEqual({
      nested: { __behavonInspect__: "Unreadable" },
    });
  });

  it("replaces values whose traps or accessors throw with Unreadable and keeps sibling values", () => {
    const unreadable = { __behavonInspect__: "Unreadable" };
    const thrower = (): never => {
      throw new Error("trap");
    };
    const namedByGetter = (): number => 1;
    Object.defineProperty(namedByGetter, "name", { get: thrower });
    const revokedFunction = Proxy.revocable(function () {}, {});
    revokedFunction.revoke();
    const brokenView = new Uint8Array(2);
    Object.setPrototypeOf(brokenView, new Proxy(Uint8Array.prototype, { getPrototypeOf: thrower }));
    const hostileValues: readonly unknown[] = [
      new Proxy({}, { getPrototypeOf: thrower }),
      new Proxy([], { getPrototypeOf: thrower }),
      new Proxy(function f() {}, { get: thrower }),
      namedByGetter,
      new Proxy([1, 2], { get: thrower }),
      revokedFunction.proxy,
      brokenView,
    ];
    for (const value of hostileValues) {
      expect(serializeInspectionValue(value)).toEqual(unreadable);
      expect(serializeInspectionValue(value, { maxDepth: 0 })).toEqual(unreadable);
    }
    expect(serializeInspectionValue({ a: 1, p: new Proxy({}, { getPrototypeOf: thrower }), z: 2 })).toEqual({
      a: 1,
      p: unreadable,
      z: 2,
    });
    expect(serializeInspectionValue([1, new Proxy([1, 2], { get: thrower }), new Map([["k", namedByGetter]])])).toEqual([
      1,
      unreadable,
      { __behavonInspect__: "Map", size: 1, entries: [["k", unreadable]] },
    ]);

    // An ancestor that held an unreadable value is no longer treated as being visited.
    const shared = { p: new Proxy({}, { getPrototypeOf: thrower }) };
    expect(serializeInspectionValue([shared, shared])).toEqual([{ p: unreadable }, { p: unreadable }]);
  });

  it("passes on an error thrown by the mask function at any depth", () => {
    const mask = (key: string | number | undefined, value: unknown): unknown => {
      if (key === "deep") throw new Error("mask failed");
      return value;
    };
    expect(() => serializeInspectionValue({ a: { deep: 1 } }, { mask })).toThrow("mask failed");
    expect(() => serializeInspectionValue(new Map([["deep", 1]]), { mask })).toThrow("mask failed");
  });

  it("does not run accessors or overridden methods of built-in subclasses", () => {
    const calls = { message: 0, name: 0, entries: 0, mapSize: 0, values: 0, setSize: 0, getTime: 0, toISOString: 0, toString: 0 };
    const thrower = (): never => {
      throw new Error("overridden");
    };

    class CountingError extends Error {}
    Object.defineProperty(CountingError.prototype, "message", {
      get() {
        calls.message += 1;
        return "from getter";
      },
    });
    const countingError = serializeInspectionValue({ e: new CountingError() }) as { e: Record<string, unknown> };
    expect(calls.message).toBe(0);
    expect(countingError.e).toEqual({ __behavonInspect__: "Error", name: "Error", message: "" });

    class ThrowingError extends Error {}
    Object.defineProperty(ThrowingError.prototype, "message", { get: thrower });
    expect(serializeInspectionValue(new ThrowingError())).toEqual({ __behavonInspect__: "Error", name: "Error", message: "" });
    class NamedByGetterError extends Error {}
    Object.defineProperty(NamedByGetterError.prototype, "name", {
      get() {
        calls.name += 1;
        return "Custom";
      },
    });
    expect(serializeInspectionValue(new NamedByGetterError("kept"))).toEqual({
      __behavonInspect__: "Error",
      name: "Error",
      message: "kept",
    });
    expect(calls.name).toBe(0);
    const stackByGetter = new Error("x");
    Object.defineProperty(stackByGetter, "stack", { get: thrower });
    expect(serializeInspectionValue(stackByGetter)).toEqual({ __behavonInspect__: "Error", name: "Error", message: "x" });

    const plainError = serializeInspectionValue(new TypeError("x is undefined")) as Record<string, unknown>;
    expect(plainError).toMatchObject({ __behavonInspect__: "Error", name: "TypeError", message: "x is undefined" });
    expect(plainError.stack).toEqual(expect.stringContaining("TypeError: x is undefined"));
    class DomainError extends Error {
      override name = "DomainError";
    }
    expect(serializeInspectionValue(new DomainError("d"))).toMatchObject({ name: "DomainError", message: "d" });

    class CountingMap<K, V> extends Map<K, V> {
      override entries(): ReturnType<Map<K, V>["entries"]> {
        calls.entries += 1;
        throw new Error("entries");
      }
    }
    Object.defineProperty(CountingMap.prototype, "size", {
      get() {
        calls.mapSize += 1;
        throw new Error("size");
      },
    });
    expect(serializeInspectionValue(new CountingMap([["k", 1]]))).toEqual({
      __behavonInspect__: "Map",
      size: 1,
      entries: [["k", 1]],
    });
    expect(serializeInspectionValue(new CountingMap([["k", 1]]), { maxDepth: 0 })).toEqual({
      __behavonInspect__: "Map",
      size: 1,
      truncated: true,
    });

    class CountingSet<T> extends Set<T> {
      override values(): ReturnType<Set<T>["values"]> {
        calls.values += 1;
        throw new Error("values");
      }
    }
    Object.defineProperty(CountingSet.prototype, "size", {
      get() {
        calls.setSize += 1;
        throw new Error("size");
      },
    });
    expect(serializeInspectionValue(new CountingSet([1, 2]))).toEqual({ __behavonInspect__: "Set", size: 2, values: [1, 2] });
    expect(serializeInspectionValue(new CountingSet([1, 2]), { maxDepth: 0 })).toEqual({
      __behavonInspect__: "Set",
      size: 2,
      truncated: true,
    });

    class CountingDate extends Date {
      override getTime(): number {
        calls.getTime += 1;
        throw new Error("getTime");
      }
      override toISOString(): string {
        calls.toISOString += 1;
        throw new Error("toISOString");
      }
    }
    expect(serializeInspectionValue(new CountingDate(0))).toEqual({ __behavonInspect__: "Date", iso: "1970-01-01T00:00:00.000Z" });
    expect(serializeInspectionValue(new CountingDate(NaN))).toEqual({ __behavonInspect__: "Date", iso: "Invalid Date" });

    class CountingRegExp extends RegExp {
      override toString(): string {
        calls.toString += 1;
        throw new Error("toString");
      }
    }
    expect(serializeInspectionValue(new CountingRegExp("a/b", "gi"))).toEqual({ __behavonInspect__: "RegExp", source: "/a\\/b/gi" });
    expect(serializeInspectionValue(/x+/dgimsuy)).toEqual({ __behavonInspect__: "RegExp", source: String(/x+/dgimsuy) });
    expect(serializeInspectionValue(new RegExp(""))).toEqual({ __behavonInspect__: "RegExp", source: "/(?:)/" });

    expect(calls).toEqual({ message: 0, name: 0, entries: 0, mapSize: 0, values: 0, setSize: 0, getTime: 0, toISOString: 0, toString: 0 });
  });

  it("never stores a non-string function name or Error message in a sentinel", () => {
    const oddlyNamed = (): number => 1;
    Object.defineProperty(oddlyNamed, "name", { value: { a: 1 } });
    expect(serializeInspectionValue(oddlyNamed)).toEqual({ __behavonInspect__: "Function", name: "anonymous" });

    const objectMessage = new Error("x");
    (objectMessage as { message: unknown }).message = { deep: new Map() };
    (objectMessage as { name: unknown }).name = 5;
    const serialized = serializeInspectionValue(objectMessage) as Record<string, unknown>;
    expect(serialized).toEqual({ __behavonInspect__: "Error", name: "Error", message: "" });

    // Reading the stack would convert the object to a string, so the stack is left out.
    let conversions = 0;
    const convertingMessage = new Error("x");
    (convertingMessage as { message: unknown }).message = {
      toString() {
        conversions += 1;
        return "converted";
      },
    };
    expect(serializeInspectionValue(convertingMessage)).toEqual({ __behavonInspect__: "Error", name: "Error", message: "" });
    expect(conversions).toBe(0);
  });

  it("keeps every event of a Model whose input cannot be read", () => {
    const hostile = new Proxy({}, {
      getPrototypeOf() {
        throw new Error("trap");
      },
    });
    const HostileInputModel: Model<{ readonly h: object }, number> = () => {
      const [value] = Behavon.useState(1);
      return value;
    };
    const collector = createInspectionCollector();
    const model = Behavon.createModel(HostileInputModel, { h: hostile });
    try {
      const modelId = runtimeInspector.getModelId(model) as number;
      const own = collector.getEvents().filter((event) => "modelId" in event && event.modelId === modelId);
      expect(own.map((event) => event.type)).toEqual([
        "model-created",
        "evaluation-started",
        "evaluation-completed",
        "model-committed",
      ]);
      expect(collector.getDrops()).toEqual([]);
      const created = own[0] as { readonly initialInput?: unknown };
      expect(created.initialInput).toEqual({ h: { __behavonInspect__: "Unreadable" } });
      expect(() => collector.exportSession()).not.toThrow();
      const detail = executeInspectionQuery(collector, "inspectModel", { modelId }) as { found: boolean };
      expect(detail.found).toBe(true);
    } finally {
      collector.disconnect();
      model.dispose();
    }
  });

  it("copies array-like hook dependencies into real arrays for inspection", () => {
    const deps = (): readonly unknown[] => ({ 0: 1, length: 1 }) as unknown as readonly unknown[];
    // The dependency lists are array-like objects on purpose: that is the input under test.
    /* eslint-disable behavon-hooks/exhaustive-deps, behavon-hooks/canonical-api */
    const ArrayLikeDepsModel: Model<void, number> = () => {
      const memo = Behavon.useMemo(() => 1, deps());
      Behavon.useCallback(() => memo, deps());
      Behavon.useEffect(() => undefined, deps());
      return memo;
    };
    /* eslint-enable behavon-hooks/exhaustive-deps, behavon-hooks/canonical-api */
    const collector = createInspectionCollector();
    const model = Behavon.createModel(ArrayLikeDepsModel, undefined);
    try {
      const modelId = runtimeInspector.getModelId(model) as number;
      const hooks = runtimeInspector.getModel(modelId)?.hooks ?? [];
      expect(hooks).toHaveLength(3);
      for (const hook of hooks) {
        const dependencies = (hook as { readonly dependencies?: unknown }).dependencies;
        expect(Array.isArray(dependencies)).toBe(true);
        expect(dependencies).toEqual([1]);
      }
      expect(() => collector.getModel(modelId)).not.toThrow();
      expect(() => collector.exportSession()).not.toThrow();
    } finally {
      collector.disconnect();
      model.dispose();
    }
  });

  it("inspectObject reports unreadable targets and children without throwing", () => {
    const thrower = (): never => {
      throw new Error("trap");
    };
    let messageReads = 0;
    class CountingError extends Error {}
    Object.defineProperty(CountingError.prototype, "message", {
      get() {
        messageReads += 1;
        return "from getter";
      },
    });
    class ThrowingMap<K, V> extends Map<K, V> {
      override entries(): ReturnType<Map<K, V>["entries"]> {
        throw new Error("entries");
      }
    }
    class ThrowingSet<T> extends Set<T> {
      override values(): ReturnType<Set<T>["values"]> {
        throw new Error("values");
      }
    }
    Object.defineProperty(ThrowingSet.prototype, "size", { get: thrower });
    const hostile = new Proxy({}, { getPrototypeOf: thrower });
    const holder = { p: hostile, e: new CountingError(), ok: 1 };
    const throwingMap = new ThrowingMap([["k", hostile]]);
    const throwingSet = new ThrowingSet([1, 2]);

    const collector = createInspectionCollector();
    const HolderModel: Model<undefined, { holder: unknown; throwingMap: unknown; throwingSet: unknown }> = () => ({
      holder,
      throwingMap,
      throwingSet,
    });
    const model = Behavon.createModel(HolderModel, undefined);
    try {
      const modelId = runtimeInspector.getModelId(model) as number;
      const detail = executeInspectionQuery(collector, "inspectModel", { modelId }) as {
        model?: { objectIds?: Readonly<Record<string, number>> };
      };
      const ids = detail.model!.objectIds!;
      const inspect = (objectId: number) =>
        executeInspectionQuery(collector, "inspectObject", { objectId }) as {
          found: boolean;
          kind?: string;
          totalCount?: number;
          reason?: string;
          entries?: ReadonlyArray<{ key: string; value?: unknown }>;
        };

      const holderResult = inspect(ids["output.holder"]!);
      expect(holderResult.found).toBe(true);
      expect(holderResult.entries!.map((entry) => [entry.key, entry.value])).toEqual([
        ["p", { __behavonInspect__: "Unreadable" }],
        ["e", { __behavonInspect__: "Error", name: "Error", message: "" }],
        ["ok", 1],
      ]);
      expect(messageReads).toBe(0);

      const hostileId = ids["output.holder.p"]!;
      expect(inspect(hostileId)).toEqual({ found: false, objectId: hostileId, reason: "unreadable" });

      const mapResult = inspect(ids["output.throwingMap"]!);
      expect(mapResult).toMatchObject({ found: true, kind: "Map", totalCount: 1 });
      expect(mapResult.entries!.map((entry) => [entry.key, entry.value])).toEqual([["k", { __behavonInspect__: "Unreadable" }]]);
      const setResult = inspect(ids["output.throwingSet"]!);
      expect(setResult).toMatchObject({ found: true, kind: "Set", totalCount: 2 });
      expect(setResult.entries!.map((entry) => entry.value)).toEqual([1, 2]);
    } finally {
      collector.disconnect();
      model.dispose();
    }
  });

  it("does not double-serialize offline modelInspections or clobber query maxDepth with explicit undefined", async () => {
    const DeepModel: Model<undefined, { a: { b: { c: { d: string } } } }> = () => {
      return { a: { b: { c: { d: "leaf" } } } };
    };

    const collector = createInspectionCollector({
      captureValues: {
        mask: (_k, v) => v,
        maxDepth: undefined,
      },
    });
    const model = Behavon.createModel(DeepModel, undefined);
    try {
      const modelId = runtimeInspector.getModelId(model) as number;
      await flushMicrotasks();

      const liveDetail = executeInspectionQuery(collector, "inspectModel", {
        modelId,
        maxDepth: 2,
      }) as { found: boolean; model?: { output: { a: { b: unknown } } } };
      expect(liveDetail.found).toBe(true);
      expect(liveDetail.model?.output.a.b).toEqual({
        __behavonInspect__: "Object",
        tag: "[object Object]",
        truncated: true,
      });

      const exported = collector.exportSession();
      const offline = createOfflineInspectionCollector(exported);
      const offlineDetail = executeInspectionQuery(offline, "inspectModel", {
        modelId,
        maxDepth: 1,
      }) as { found: boolean; model?: { output: { a: { b: { c: { d: string } } } } } };
      expect(offlineDetail.found).toBe(true);
      // Offline inspection must preserve the exported snapshot without re-truncating it.
      expect(offlineDetail.model?.output.a.b.c.d).toBe("leaf");
    } finally {
      collector.disconnect();
      model.dispose();
    }
  });

  it("assigns stable WeakMap objectIds across events, inspectModel, and offline replay without changing JSON shapes", async () => {
    const sharedObj = { label: "same" };
    const twinObj = { label: "same" };
    const sharedArr = [sharedObj];
    const sharedFn = function myHandler() {};
    const circular: Record<string, unknown> = { name: "cycle" };
    circular.self = circular;
    const deep = { a: { b: { c: "leaf" } } };

    // 1. Standalone helper covers objects, arrays, functions, circulars, truncated stubs, and mask omission.
    const serialized = serializeInspectionValueWithIds(
      { obj: sharedObj, twin: twinObj, arr: sharedArr, fn: sharedFn, circular, deep },
      { maxDepth: 2 },
    );
    expect(Array.isArray((serialized.value as { arr: unknown }).arr)).toBe(true);
    expect(serialized.objectIds[""]).toBeTypeOf("number");
    expect(serialized.objectIds["obj"]).toBeTypeOf("number");
    expect(serialized.objectIds["twin"]).toBeTypeOf("number");
    expect(serialized.objectIds["obj"]).not.toBe(serialized.objectIds["twin"]);
    expect(serialized.objectIds["arr"]).toBeTypeOf("number");
    expect(serialized.objectIds["arr[0]"]).toBe(serialized.objectIds["obj"]);
    expect(serialized.objectIds["fn"]).toBeTypeOf("number");
    expect(serialized.objectIds["circular"]).toBeTypeOf("number");
    expect(serialized.objectIds["circular.self"]).toBe(serialized.objectIds["circular"]);
    expect(serialized.objectIds["deep.a"]).toBeTypeOf("number");

    // 2. Masking omits objectId when mask replaces the value (prevents identity leak & shared constant collisions).
    const REDACTED = { masked: true };
    const maskedRes = serializeInspectionValueWithIds(
      { secretA: sharedObj, secretB: twinObj, visible: sharedObj },
      {
        mask: (key, val) => (key === "secretA" || key === "secretB" ? REDACTED : val),
      },
    );
    expect(maskedRes.objectIds["secretA"]).toBeUndefined();
    expect(maskedRes.objectIds["secretB"]).toBeUndefined();
    expect(maskedRes.objectIds["visible"]).toBe(serialized.objectIds["obj"]);

    // 3. Same object tracked across signal-invoked, model-committed, inspectModel, and offline export/replay.
    interface BoxPort {
      readonly setBox: Signal<readonly [box: { readonly label: string }]>;
    }
    const boxPort = Behavon.createPort<BoxPort>({ setBox: Behavon.SignalType() });
    const BoxModel: Model<{ readonly label: string }, { readonly box: { readonly label: string } }, BoxPort> = (input) => {
      const [box, setBoxState] = Behavon.useState(input);
      const setBox = Behavon.useCallback((next: { readonly label: string }) => setBoxState(next), [setBoxState]);
      Behavon.useSignal(boxPort, "setBox", setBox);
      Behavon.useExport(boxPort, "setBox");
      return { box };
    };

    const collector = createInspectionCollector();
    const model = Behavon.createModel(BoxModel, sharedObj);
    try {
      const modelId = runtimeInspector.getModelId(model) as number;
      model.setBox(sharedObj);
      await flushMicrotasks();

      const signalEvent = collector.getEvents((e) => e.type === "signal-invoked")[0];
      expect(signalEvent?.objectIds?.["args[0]"]).toBe(serialized.objectIds["obj"]);

      const detail = executeInspectionQuery(collector, "inspectModel", { modelId }) as {
        found: boolean;
        model?: { objectIds?: Readonly<Record<string, number>> };
      };
      expect(detail.found).toBe(true);
      expect(detail.model?.objectIds?.["input"]).toBe(serialized.objectIds["obj"]);
      expect(detail.model?.objectIds?.["output.box"]).toBe(serialized.objectIds["obj"]);
      expect(detail.model?.objectIds?.["hooks[0].value"]).toBe(serialized.objectIds["obj"]);

      const exported = collector.exportSession();
      expect(exported.schemaVersion).toBe(INSPECTION_SESSION_SCHEMA_VERSION);
      const offline = createOfflineInspectionCollector(exported);
      const offlineSignal = offline.getEvents((e) => e.type === "signal-invoked")[0];
      expect(offlineSignal?.objectIds?.["args[0]"]).toBe(serialized.objectIds["obj"]);
      const offlineDetail = executeInspectionQuery(offline, "inspectModel", { modelId }) as {
        found: boolean;
        model?: { objectIds?: Readonly<Record<string, number>> };
      };
      expect(offlineDetail.model?.objectIds?.["output.box"]).toBe(serialized.objectIds["obj"]);
    } finally {
      collector.disconnect();
      model.dispose();
    }
  });

  it("strips dev-only branches and strings from dist/prod while preserving getInterface and offline replay", () => {
    const prodIndexPath = fileURLToPath(new URL("../../dist/prod/index.js", import.meta.url));
    const prodInternalDir = fileURLToPath(new URL("../../dist/prod/internal/", import.meta.url));
    const defaultIndexPath = fileURLToPath(new URL("../../dist/index.js", import.meta.url));
    const prodCode = readFileSync(prodIndexPath, "utf8");
    const prodAllCode = [
      prodCode,
      ...readdirSync(prodInternalDir)
        .filter((name) => name.endsWith(".js"))
        .map((name) => readFileSync(`${prodInternalDir}${name}`, "utf8")),
    ].join("\n");
    const defaultCode = readFileSync(defaultIndexPath, "utf8");

    expect(prodAllCode).not.toContain("was called directly");
    expect(prodAllCode).not.toContain("getValueHistory");
    expect(prodAllCode).not.toContain("process.env.NODE_ENV");
    expect(prodAllCode).not.toContain("catch{return!0}");
    expect(prodCode.length).toBeLessThan(defaultCode.length);

    const prodIndexUrl = new URL("../../dist/prod/index.js", import.meta.url).href;
    const prodInspectorUrl = new URL("../../dist/prod/inspector.js", import.meta.url).href;
    const script = `
      const { default: Behavon } = await import(${JSON.stringify(prodIndexUrl)});
      const {
        runtimeInspector,
        connectInspectionBridge,
        createOfflineInspectionCollector,
        serializeInspectionValue,
      } = await import(${JSON.stringify(prodInspectorUrl)});

      const port = Behavon.createPort({ ping: Behavon.SignalType() });
      const M = () => {
        const ping = Behavon.useCallback(() => undefined, []);
        Behavon.useSignal(port, "ping", ping);
        Behavon.useExport(port, "ping");
        return "ok";
      };
      const m = Behavon.createModel(M, undefined);
      const iface = Behavon.getInterface(m);
      let sockets = 0;
      const bridge = connectInspectionBridge({
        createSocket: () => {
          sockets += 1;
          throw new Error("must not open");
        },
      });
      const offline = createOfflineInspectionCollector({
        schemaVersion: 2,
        runtimeId: "r-off",
        exportedAt: 1,
        models: [],
        relations: [],
        events: [],
        drops: [],
      });
      const serialized = serializeInspectionValue({ ok: true });
      bridge.close();
      m.dispose();
      console.log(JSON.stringify({
        enabled: runtimeInspector.enabled,
        sockets,
        endpointCount: iface.endpoints.length,
        offlineModels: offline.getModels().length,
        serialized,
      }));
    `;
    const stdout = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      cwd: fileURLToPath(new URL("../..", import.meta.url)),
      encoding: "utf8",
    });
    expect(JSON.parse(stdout.trim())).toEqual({
      enabled: false,
      sockets: 0,
      endpointCount: 1,
      offlineModels: 0,
      serialized: { ok: true },
    });
  });

  it("resolves --conditions=development without split-brain and handles missing/partial process in default build", () => {
    const cwd = fileURLToPath(new URL("../..", import.meta.url));

    // 1. --conditions=development shares runtime-inspection between behavon and behavon/inspector
    const devScript = `
      const { default: Behavon } = await import("behavon");
      const { runtimeInspector } = await import("behavon/inspector");
      const M = () => "dev-ok";
      const m = Behavon.createModel(M, undefined);
      const result = {
        enabled: runtimeInspector.enabled,
        modelCount: runtimeInspector.getModels().length,
      };
      m.dispose();
      console.log(JSON.stringify(result));
    `;
    const devOut = execFileSync(
      process.execPath,
      ["--conditions=development", "--input-type=module", "-e", devScript],
      { cwd, encoding: "utf8" },
    );
    expect(JSON.parse(devOut.trim())).toEqual({ enabled: true, modelCount: 1 });

    // 2. --conditions=production resolves prod build with inspector disabled
    const prodOut = execFileSync(
      process.execPath,
      ["--conditions=production", "--input-type=module", "-e", devScript],
      { cwd, encoding: "utf8" },
    );
    expect(JSON.parse(prodOut.trim())).toEqual({ enabled: false, modelCount: 0 });

    // 3. default build with partial process={} does not throw TypeError and stays enabled
    const distIndexUrl = new URL("../../dist/index.js", import.meta.url).href;
    const distInspectorUrl = new URL("../../dist/inspector.js", import.meta.url).href;
    const partialProcessScript = `
      const originalProcess = globalThis.process;
      Object.defineProperty(globalThis, "process", { value: {}, configurable: true, writable: true });
      const { default: Behavon } = await import(${JSON.stringify(distIndexUrl)});
      const { runtimeInspector } = await import(${JSON.stringify(distInspectorUrl)});
      const m = Behavon.createModel(() => 1, undefined);
      const enabled = runtimeInspector.enabled;
      const count = runtimeInspector.getModels().length;
      m.dispose();
      Object.defineProperty(globalThis, "process", { value: originalProcess, configurable: true, writable: true });
      console.log(JSON.stringify({ enabled, count }));
    `;
    const partialOut = execFileSync(process.execPath, ["--input-type=module", "-e", partialProcessScript], {
      cwd,
      encoding: "utf8",
    });
    expect(JSON.parse(partialOut.trim())).toEqual({ enabled: true, count: 1 });
  });

  it("Vite 8 production build resolves behavon via the production export condition with zero dev warning strings", async () => {
    const rootDir = fileURLToPath(new URL("../..", import.meta.url));
    const virtualEntryId = "\0behavon-prod-smoke-entry";
    const previousNodeEnv = process.env.NODE_ENV;
    delete process.env.NODE_ENV;
    try {
      const output = await viteBuild({
        root: rootDir,
        configFile: false,
        mode: "production",
        logLevel: "silent",
        plugins: [
          {
            name: "behavon-prod-smoke",
            resolveId(id) {
              if (id === virtualEntryId) return id;
              return null;
            },
            load(id) {
              if (id === virtualEntryId) {
                return `
                  import Behavon from "behavon";
                  const M = () => {
                    const [n] = Behavon.useState(0);
                    return n;
                  };
                  export const run = () => Behavon.createModel(M, undefined);
                `;
              }
              return null;
            },
          },
        ],
        build: {
          write: false,
          rollupOptions: {
            input: virtualEntryId,
          },
        },
      });
      const outputs = Array.isArray(output) ? output : [output];
      const chunks = outputs.flatMap((o) => ("output" in o ? o.output : []));
      const bundledCode = chunks
        .filter((chunk): chunk is Extract<typeof chunk, { type: "chunk" }> => chunk.type === "chunk")
        .map((chunk) => chunk.code)
        .join("\n");

      expect(bundledCode.length).toBeGreaterThan(0);
      expect(bundledCode).not.toContain("was called directly");
      expect(bundledCode).not.toContain("process.env.NODE_ENV");
      expect(bundledCode).not.toContain("FinalizationRegistry");

      // REVIEW-055: behavon/inspector production entry must also strip dev/Node/PQC code
      const bridgeEntryId = "\0behavon-prod-bridge-smoke-entry";
      const bridgeOutput = await viteBuild({
        root: rootDir,
        configFile: false,
        mode: "production",
        logLevel: "silent",
        plugins: [
          {
            name: "behavon-prod-bridge-smoke",
            resolveId(id) {
              if (id === bridgeEntryId) return id;
              return null;
            },
            load(id) {
              if (id === bridgeEntryId) {
                return `
                  import { connectInspectionBridge } from "behavon/inspector";
                  export const b = connectInspectionBridge({});
                `;
              }
              return null;
            },
          },
        ],
        build: {
          write: false,
          rollupOptions: {
            input: bridgeEntryId,
          },
        },
      });
      const bridgeOutputs = Array.isArray(bridgeOutput) ? bridgeOutput : [bridgeOutput];
      const bridgeChunks = bridgeOutputs.flatMap((o) => ("output" in o ? o.output : []));
      const bridgeBundledCode = bridgeChunks
        .filter((chunk): chunk is Extract<typeof chunk, { type: "chunk" }> => chunk.type === "chunk")
        .map((chunk) => chunk.code)
        .join("\n");

      expect(bridgeBundledCode.length).toBeGreaterThan(0);
      expect(bridgeBundledCode).not.toContain("typeof process");
      expect(bridgeBundledCode).not.toContain("NODE_ENV");
      expect(bridgeBundledCode).not.toContain("pqc-server-init");
    } finally {
      if (previousNodeEnv === undefined) {
        delete process.env.NODE_ENV;
      } else {
        process.env.NODE_ENV = previousNodeEnv;
      }
    }
  });

  it("inspects live objects by objectId (evaluated now) with pagination, opt-in getter, proxy safety, and privacy guards", async () => {
    const sym = Symbol("hiddenSym");
    let getterCalls = 0;
    const liveObj: Record<string | symbol, unknown> = Object.create({ inherited: 1 });
    liveObj.visible = "initial";
    liveObj.secret = "hunter2";
    liveObj[sym] = "sym-val";
    Object.defineProperty(liveObj, "hiddenProp", { value: 42, enumerable: false });
    Object.defineProperty(liveObj, "computed", {
      enumerable: true,
      get() {
        getterCalls += 1;
        return `call-${getterCalls}`;
      },
    });
    const bigArr = [10, 20, 30, 40, 50];
    const revocable = Proxy.revocable({ a: 1 }, {});
    const hostileProxy = new Proxy(
      {},
      {
        ownKeys() {
          throw new Error("trap-boom");
        },
      },
    );

    const collector = createInspectionCollector({
      captureValues: {
        mask: (key, val) => (key === "secret" ? "[masked]" : val),
      },
    });
    const HolderModel: Model<
      undefined,
      { liveObj: unknown; bigArr: unknown; revocable: unknown; hostileProxy: unknown; promise: Promise<number> }
    > = () => ({
      liveObj,
      bigArr,
      revocable: revocable.proxy,
      hostileProxy,
      promise: Promise.resolve(1),
    });
    const model = Behavon.createModel(HolderModel, undefined);
    try {
      const modelId = runtimeInspector.getModelId(model) as number;
      await flushMicrotasks();

      const detail = executeInspectionQuery(collector, "inspectModel", { modelId }) as {
        found: boolean;
        model?: { objectIds?: Readonly<Record<string, number>> };
      };
      const liveObjId = detail.model!.objectIds!["output.liveObj"]!;
      const bigArrId = detail.model!.objectIds!["output.bigArr"]!;
      const revocableId = detail.model!.objectIds!["output.revocable"]!;
      const hostileId = detail.model!.objectIds!["output.hostileProxy"]!;
      const promiseId = detail.model!.objectIds!["output.promise"]!;

      // Mutate AFTER recording — live inspection must see the new state ("evaluated now")!
      liveObj.visible = "mutated-now";

      // 1. Default inspect: does NOT invoke getters, applies mask, respects includeNonEnumerable/Symbols/Prototype.
      const inspected = executeInspectionQuery(collector, "inspectObject", {
        objectId: liveObjId,
        includeNonEnumerable: true,
        includeSymbols: true,
        includePrototype: true,
      }) as {
        found: boolean;
        entries: readonly { key: string; value?: unknown; isGetter?: boolean; isSymbol?: boolean }[];
        prototype?: { tag: string; objectId?: number };
      };
      expect(inspected.found).toBe(true);
      expect(getterCalls).toBe(0);
      expect(inspected.entries.find((e) => e.key === "visible")?.value).toBe("mutated-now");
      expect(inspected.entries.find((e) => e.key === "secret")?.value).toBe("[masked]");
      expect(inspected.entries.find((e) => e.key === "hiddenProp")?.value).toBe(42);
      expect(inspected.entries.find((e) => e.isSymbol)?.value).toBe("sym-val");
      expect(inspected.entries.find((e) => e.key === "computed")?.isGetter).toBe(true);
      expect(inspected.prototype?.objectId).toBeTypeOf("number");

      // 2. Explicit opt-in getter evaluation runs once.
      const withGetter = executeInspectionQuery(collector, "inspectObject", {
        objectId: liveObjId,
        evaluateGetterKey: "computed",
      }) as { found: boolean; getterEvaluation?: { key: string; ok: boolean; value?: unknown } };
      expect(withGetter.found).toBe(true);
      expect(withGetter.getterEvaluation).toEqual({ key: "computed", ok: true, value: "call-1" });
      expect(getterCalls).toBe(1);

      // 3. Pagination on Array.
      const page1 = executeInspectionQuery(collector, "inspectObject", {
        objectId: bigArrId,
        offset: 1,
        limit: 2,
      }) as { found: boolean; totalCount: number; hasMore: boolean; entries: readonly { key: string; value: unknown }[] };
      expect(page1.found).toBe(true);
      expect(page1.totalCount).toBe(5);
      expect(page1.hasMore).toBe(true);
      expect(page1.entries.map((e) => [e.key, e.value])).toEqual([
        ["1", 20],
        ["2", 30],
      ]);

      // 4. Revoked Proxy, hostile Proxy trap, Promise, and unknown ID.
      revocable.revoke();
      expect(executeInspectionQuery(collector, "inspectObject", { objectId: revocableId })).toEqual({
        found: false,
        objectId: revocableId,
        reason: "revoked-proxy",
      });
      expect(executeInspectionQuery(collector, "inspectObject", { objectId: hostileId })).toEqual({
        found: false,
        objectId: hostileId,
        reason: "unreadable",
      });
      const promiseRes = executeInspectionQuery(collector, "inspectObject", { objectId: promiseId }) as {
        found: boolean;
        kind: string;
        totalCount: number;
      };
      expect(promiseRes.found).toBe(true);
      expect(promiseRes.kind).toBe("Promise");
      expect(promiseRes.totalCount).toBe(0);
      expect(executeInspectionQuery(collector, "inspectObject", { objectId: 999_999 })).toEqual({
        found: false,
        objectId: 999_999,
        reason: "expired",
      });

      // 5. Offline collector rejects live handle inspection cleanly.
      const offline = createOfflineInspectionCollector(collector.exportSession());
      expect(executeInspectionQuery(offline, "inspectObject", { objectId: liveObjId })).toEqual({
        found: false,
        objectId: liveObjId,
        reason: "offline",
      });

      // 6. captureValues: false disables live handle inspection.
      const omittedCollector = createInspectionCollector({ captureValues: false });
      try {
        expect(executeInspectionQuery(omittedCollector, "inspectObject", { objectId: liveObjId })).toEqual({
          found: false,
          objectId: liveObjId,
          reason: "disabled",
        });
      } finally {
        omittedCollector.disconnect();
      }
    } finally {
      collector.disconnect();
      model.dispose();
    }
  });

  it("FEAT-008: computes structural diffs with sentinels, previousOutput, and offline support", async () => {
    // 1. Pure diff unit checks
    const d1 = diffInspectionValues(
      { a: 1, b: [10, 20], kept: true, removed: "x" },
      { a: 2, b: [10, 25, 30], kept: true, added: "y" },
      { basePath: "output" },
    );
    expect(d1.changed).toBe(true);
    expect(d1.truncated).toBe(false);
    expect(d1.partial).toBe(false);
    expect(d1.omitted).toBe(false);
    expect(d1.entries.map((e) => `${e.kind}:${e.path}`)).toEqual(
      expect.arrayContaining([
        "changed:output.a",
        "changed:output.b[1]",
        "added:output.b[2]",
        "removed:output.removed",
        "added:output.added",
      ]),
    );

    // 2. Sentinel handling (Omitted, Truncated, __behavonTruncatedKeys__, Date)
    const dOmitted = diffInspectionValues(
      { __behavonInspect__: "Omitted" },
      { __behavonInspect__: "Omitted" },
    );
    expect(dOmitted.omitted).toBe(true);
    expect(dOmitted.partial).toBe(true);
    expect(dOmitted.changed).toBe(false);

    const dTrunc = diffInspectionValues(
      { a: 1, __behavonTruncatedKeys__: 5 },
      { a: 1, __behavonTruncatedKeys__: 5 },
    );
    expect(dTrunc.partial).toBe(true);
    expect(dTrunc.changed).toBe(false);

    // 3. maxEntries cap
    const bigA: Record<string, number> = {};
    const bigB: Record<string, number> = {};
    for (let i = 0; i < 30; i += 1) {
      bigA[`k${i}`] = i;
      bigB[`k${i}`] = i + 1;
    }
    const dCap = diffInspectionValues(bigA, bigB, { maxEntries: 5 });
    expect(dCap.entries).toHaveLength(5);
    expect(dCap.truncated).toBe(true);

    // 4. EvaluationRecord.previousOutput + includeDiff + offline replay
    interface CounterPort {
      readonly inc: Signal<readonly [delta: number]>;
    }
    const counterPort = Behavon.createPort<CounterPort>({ inc: Behavon.SignalType() });
    const CounterModel: Model<undefined, { readonly count: number; readonly label: string }, CounterPort> = () => {
      const [count, setCount] = Behavon.useState(0);
      const inc = Behavon.useCallback((delta: number) => setCount((c) => c + delta), [setCount]);
      Behavon.useSignal(counterPort, "inc", inc);
      Behavon.useExport(counterPort, "inc");
      return { count, label: `v${count}` };
    };

    const collector = createInspectionCollector();
    const m = Behavon.createModel(CounterModel, undefined);
    try {
      const modelId = runtimeInspector.getModelId(m) as number;
      m.inc(3);
      await flushMicrotasks();

      const res = executeInspectionQuery(collector, "getEvaluationHistory", {
        modelId,
        includeDiff: true,
      }) as {
        evaluations: Array<{
          outcome: string;
          previousOutput?: { count: number };
          output?: { count: number };
          outputDiff?: { changed?: boolean; entries?: Array<{ path: string; before?: unknown; after?: unknown }> };
        }>;
      };
      const last = res.evaluations[res.evaluations.length - 1];
      expect(last?.outcome).toBe("commit");
      expect(last?.previousOutput).toEqual({ count: 0, label: "v0" });
      expect(last?.output).toEqual({ count: 3, label: "v3" });
      expect(last?.outputDiff?.changed).toBe(true);
      expect(last?.outputDiff?.entries?.some((e) => e.path === "output.count" && e.before === 0 && e.after === 3)).toBe(true);

      // Offline replay preserves previousOutput and diff
      const offline = createOfflineInspectionCollector(collector.exportSession());
      const offlineRes = executeInspectionQuery(offline, "getEvaluationHistory", {
        modelId,
        includeDiff: true,
      }) as typeof res;
      const offlineLast = offlineRes.evaluations[offlineRes.evaluations.length - 1];
      expect(offlineLast?.outputDiff?.changed).toBe(true);
    } finally {
      collector.disconnect();
      m.dispose();
    }
  });

  it("reports equal Map and Set values as unchanged and different ones as one atomic change", () => {
    const diffOf = (before: unknown, after: unknown) =>
      diffInspectionValues(serializeInspectionValue(before), serializeInspectionValue(after));
    const unchanged = { changed: false, entries: [], truncated: false, partial: false, omitted: false };

    expect(diffOf(new Map([[1, 2]]), new Map([[1, 2]]))).toEqual(unchanged);
    expect(diffOf(new Set([1]), new Set([1]))).toEqual(unchanged);
    expect(diffOf(new Map(), new Map())).toEqual(unchanged);
    expect(diffOf(new Map([["k", NaN]]), new Map([["k", NaN]]))).toEqual(unchanged);
    expect(diffOf(new Map([["k", new Map([[1, new Date(0)]])]]), new Map([["k", new Map([[1, new Date(0)]])]]))).toEqual(unchanged);

    const throughJson = (value: unknown): unknown => JSON.parse(JSON.stringify(serializeInspectionValue(value)));
    expect(diffInspectionValues(throughJson(new Map([[1, 2]])), throughJson(new Map([[1, 2]])))).toEqual(unchanged);

    const nested = diffOf({ m: new Map([[1, 2]]), n: 1 }, { m: new Map([[1, 2]]), n: 1 });
    expect(nested).toEqual(unchanged);

    const different = diffOf(new Map([[1, 2]]), new Map([[1, 3]]));
    expect(different.partial).toBe(false);
    expect(different.entries).toEqual([
      {
        path: "",
        kind: "changed",
        before: { __behavonInspect__: "Map", size: 1, entries: [[1, 2]] },
        after: { __behavonInspect__: "Map", size: 1, entries: [[1, 3]] },
      },
    ]);
    expect(diffOf({ m: new Set([1]) }, { m: new Set([2]) }).entries.map((entry) => `${entry.kind}:${entry.path}`)).toEqual(["changed:m"]);

    // Iteration order is part of the serialized value, and -0 differs from 0 as it does in plain objects.
    expect(diffOf(new Set([1, 2]), new Set([2, 1])).changed).toBe(true);
    expect(diffOf(new Map([["k", -0]]), new Map([["k", 0]])).changed).toBe(true);
    expect(diffOf(new Map([[1, 2]]), new Set([1])).changed).toBe(true);
    expect(diffOf(new Map([[1, 2]]), { size: 1 }).changed).toBe(true);
  });

  it("marks comparisons of truncated Map and Set sentinels as partial", () => {
    const cutAtDepth = (value: unknown): unknown => serializeInspectionValue(value, { maxDepth: 0 });
    const depthCut = diffInspectionValues(cutAtDepth(new Map([[1, 2]])), cutAtDepth(new Map([[1, 2]])));
    expect(depthCut.changed).toBe(false);
    expect(depthCut.partial).toBe(true);

    const firstTwo = (value: unknown): unknown => serializeInspectionValue(value, { maxEntries: 2 });
    const sameHead = diffInspectionValues(
      firstTwo(new Map([[1, 1], [2, 2], [3, 3]])),
      firstTwo(new Map([[1, 1], [2, 2], [3, 4]])),
    );
    expect(sameHead.changed).toBe(false);
    expect(sameHead.partial).toBe(true);
    const sameSetHead = diffInspectionValues(firstTwo(new Set([1, 2, 3])), firstTwo(new Set([1, 2, 4])));
    expect(sameSetHead.changed).toBe(false);
    expect(sameSetHead.partial).toBe(true);

    // A cyclic hand-made sentinel ends at the comparison depth limit instead of recursing without end.
    const cyclic = (): Record<string, unknown> => {
      const sentinel: Record<string, unknown> = { __behavonInspect__: "Set", size: 1 };
      sentinel.values = [sentinel];
      return sentinel;
    };
    const looped = diffInspectionValues(cyclic(), cyclic());
    expect(looped.changed).toBe(true);
    expect(looped.partial).toBe(true);
  });

  it("FEAT-009: supports inspectModel path lookup with special keys, prototype blocking, and omitted handling", async () => {
    const ModelWithTree: Model<undefined, { readonly "a.b": readonly [{ readonly x: number; readonly undef?: undefined }] }> = () => {
      const [nestedState] = Behavon.useState({ nested: { value: 42 } });
      return { "a.b": [{ x: nestedState.nested.value - 35, undef: undefined }] };
    };

    const collector = createInspectionCollector();
    const m = Behavon.createModel(ModelWithTree, undefined);
    try {
      const modelId = runtimeInspector.getModelId(m) as number;

      // Bracket-quoted key + array index
      const okRes = executeInspectionQuery(collector, "inspectModel", {
        modelId,
        path: 'output["a.b"][0].x',
      }) as { found: boolean; live: boolean; pathFound: boolean; omitted: boolean; value: unknown };
      expect(okRes.found).toBe(true);
      expect(okRes.live).toBe(true);
      expect(okRes.pathFound).toBe(true);
      expect(okRes.omitted).toBe(false);
      expect(okRes.value).toBe(7);

      // Present undefined vs missing path
      const undefRes = lookupInspectionPath({ a: undefined }, "a");
      expect(undefRes.pathFound).toBe(true);
      expect(undefRes.value).toBeUndefined();
      const missRes = lookupInspectionPath({ a: 1 }, "b.c");
      expect(missRes.pathFound).toBe(false);
      expect(missRes.failedAtSegment).toBe("b");

      // Prototype traversal blocked
      for (const bad of ["__proto__", "output.constructor", "hooks[0].prototype"]) {
        const blocked = executeInspectionQuery(collector, "inspectModel", { modelId, path: bad }) as {
          pathFound: boolean;
          error?: string;
        };
        expect(blocked.pathFound).toBe(false);
        expect(blocked.error).toContain("not allowed");
      }

      // captureValues: false reports omitted: true
      const omittedCollector = createInspectionCollector({ captureValues: false });
      try {
        const omitRes = executeInspectionQuery(omittedCollector, "inspectModel", {
          modelId,
          path: "hooks[0].value.nested",
        }) as { pathFound: boolean; omitted: boolean };
        expect(omitRes.omitted).toBe(true);
      } finally {
        omittedCollector.disconnect();
      }
    } finally {
      collector.disconnect();
      m.dispose();
    }
  });

  it("FEAT-010: computes getDiagnosticsSummary including wasted commits, nested signals, and active duplicate connections", async () => {
    interface SrcPort {
      readonly fire: Signal<readonly [n: number]>;
    }
    interface DstPort {
      readonly onFire: Slot<readonly [n: number]>;
      readonly ping: Signal<readonly []>;
    }
    const srcPort = Behavon.createPort<SrcPort>({ fire: Behavon.SignalType() });
    const dstPort = Behavon.createPort<DstPort>({ onFire: Behavon.SlotType(), ping: Behavon.SignalType() });

    const SrcModel: Model<undefined, number, SrcPort> = () => {
      const [n, setN] = Behavon.useState(0);
      const fire = Behavon.useCallback((v: number) => setN(v), [setN]);
      Behavon.useSignal(srcPort, "fire", fire);
      Behavon.useExport(srcPort, "fire");
      // Always returns constant 1 so re-evaluations with different state are wasted commits
      return n >= 0 ? 1 : 0;
    };

    const DstModel: Model<undefined, number, DstPort> = () => {
      const [hits, setHits] = Behavon.useState(0);
      const pingCb = Behavon.useCallback(() => {}, []);
      const ping = Behavon.useSignal(dstPort, "ping", pingCb);
      Behavon.useExport(dstPort, "ping");
      const onFire = Behavon.useCallback(
        () => {
          setHits((h) => h + 1);
          ping();
        },
        [setHits, ping],
      );
      Behavon.useSlot(dstPort, "onFire", onFire);
      return hits;
    };

    const DupWire: Model<{
      readonly s: ModelInstance<undefined, number, SrcPort>;
      readonly d: ModelInstance<undefined, number, DstPort>;
    }, undefined> = (inp) => {
      const sp = Behavon.usePort(inp.s);
      const dp = Behavon.usePort(inp.d);
      Behavon.useConnect(sp.fire, dp.onFire);
      Behavon.useConnect(sp.fire, dp.onFire);
      return undefined;
    };

    const collector = createInspectionCollector();
    const s = Behavon.createModel(SrcModel, undefined);
    const d = Behavon.createModel(DstModel, undefined);
    const w = Behavon.createModel(DupWire, { s, d });
    try {
      s.fire(1);
      await flushMicrotasks();
      s.fire(2);
      await flushMicrotasks();

      const summary = executeInspectionQuery(collector, "getDiagnosticsSummary", { limit: 10 }) as {
        windowed: boolean;
        truncated: boolean;
        totalWastedCommits: number;
        totalSignalInvocations: number;
        wastedModels: Array<{ modelName: string; wastedCommitCount: number }>;
        duplicateConnections: Array<{ signal: string; slot: string; count: number }>;
        topSignals: Array<{ signal: string; count: number }>;
      };
      expect(summary.windowed).toBe(true);
      expect(summary.totalWastedCommits).toBeGreaterThanOrEqual(2);
      expect(summary.wastedModels.some((m) => m.modelName === "SrcModel" && m.wastedCommitCount >= 2)).toBe(true);
      expect(summary.duplicateConnections).toHaveLength(1);
      expect(summary.duplicateConnections[0]?.count).toBe(2);
      // Nested signal `ping` must be counted too!
      expect(summary.topSignals.some((sig) => sig.signal === "ping" && sig.count >= 2)).toBe(true);

      // Disposing wire removes active duplicate warning
      w.dispose();
      const afterDispose = collector.getDiagnosticsSummary();
      expect(afterDispose.duplicateConnections).toHaveLength(0);
    } finally {
      collector.disconnect();
      d.dispose();
      s.dispose();
    }
  });

  it("FEAT-012: inspects useMachine rules and candidates without executing crl conditions", () => {
    const condSpy = vi.fn(() => true);
    const TestMachine = Behavon.createMachine({
      initial: term("idle"),
      rules: [
        rl("go", term("idle"), term("running")),
        crl("guarded", term("idle"), term("done"), condSpy),
      ],
    });
    const MachineModel: Model<undefined, unknown> = () => {
      const [current] = Behavon.useMachine(TestMachine, undefined);
      return current;
    };

    const collector = createInspectionCollector();
    const m = Behavon.createModel(MachineModel, undefined);
    try {
      const modelId = runtimeInspector.getModelId(m) as number;
      const res = executeInspectionQuery(collector, "inspectModel", { modelId }) as {
        found: boolean;
        live: boolean;
        model: {
          hooks: Array<{
            kind: string;
            rules?: Array<{ label: string; conditional: boolean }>;
            candidates?: Array<{ ruleLabel: string; conditional: boolean; conditionEvaluated: boolean }>;
            candidatesTruncated?: boolean;
          }>;
        };
      };
      const mh = res.model.hooks.find((h) => h.kind === "machine");
      expect(mh).toBeDefined();
      expect(mh?.rules?.map((r) => `${r.label}:${r.conditional}`)).toEqual(["go:false", "guarded:true"]);
      expect(mh?.candidates?.map((c) => `${c.ruleLabel}:${c.conditional}:${c.conditionEvaluated}`)).toEqual([
        "go:false:false",
        "guarded:true:false",
      ]);
      expect(mh?.candidatesTruncated).toBe(false);
      // Critical: crl condition function was NEVER invoked during inspection
      expect(condSpy).not.toHaveBeenCalled();

      // captureValues: false redacts rule lhs/rhs and candidate bindings
      const omitCollector = createInspectionCollector({ captureValues: false });
      try {
        const omitRes = executeInspectionQuery(omitCollector, "inspectModel", { modelId }) as {
          model: { hooks: Array<{ kind: string; rules?: Array<{ lhs: unknown }> }> };
        };
        const omh = omitRes.model.hooks.find((h) => h.kind === "machine");
        expect(omh?.rules?.[0]?.lhs).toEqual({ __behavonInspect__: "Omitted" });
      } finally {
        omitCollector.disconnect();
      }
    } finally {
      collector.disconnect();
      m.dispose();
    }
  });

  it("FEAT-016: supports runtime collector configure (eviction, mask/captureValues protection) and sequence range queries", async () => {
    interface PingPort {
      readonly bump: Signal<readonly [secret: string]>;
    }
    const pingPort = Behavon.createPort<PingPort>({ bump: Behavon.SignalType() });
    const PingModel: Model<undefined, { readonly secret: string; readonly step: number }, PingPort> = () => {
      const [state, setState] = Behavon.useState({ secret: "s0", step: 0 });
      const bump = Behavon.useCallback(
        (secret: string) => setState((prev) => ({ secret, step: prev.step + 1 })),
        [setState],
      );
      Behavon.useSignal(pingPort, "bump", bump);
      Behavon.useExport(pingPort, "bump");
      return state;
    };

    const mask = (key: string | number | undefined, value: unknown): unknown =>
      key === "secret" ? "[MASKED]" : value;
    const collector = createInspectionCollector({
      maxEvents: 500,
      captureValues: { maxDepth: 4, mask },
    });
    const m = Behavon.createModel(PingModel, undefined);
    try {
      for (let i = 1; i <= 5; i += 1) {
        m.bump(`secret-${i}`);
        await flushMicrotasks();
      }
      const allEvents = collector.getEvents();
      expect(allEvents.length).toBeGreaterThan(10);

      // Sequence range filtering on evaluation & signal histories
      // The boundary is the evaluation-started event of a later evaluation, so no evaluation straddles it.
      const startedEvents = allEvents.filter((event) => event.type === "evaluation-started");
      expect(startedEvents.length).toBeGreaterThan(4);
      const boundary = startedEvents[3]!;
      const evalWindow = executeInspectionQuery(collector, "getEvaluationHistory", {
        fromSequence: boundary.sequence,
      }) as { evaluations: Array<{ operationId: number }> };
      const allEvals = collector.getEvaluationHistory();
      const windowOperationIds = evalWindow.evaluations.map((evaluation) => evaluation.operationId);
      const beforeBoundary = startedEvents.slice(0, 3).map((event) => event.operationId);
      const fromBoundary = startedEvents.slice(3).map((event) => event.operationId);
      expect(allEvals.map((evaluation) => evaluation.operationId)).toEqual([...beforeBoundary, ...fromBoundary]);
      expect(windowOperationIds.length).toBeGreaterThan(0);
      // The lower bound is inclusive: the evaluation that starts at the boundary is returned.
      expect(windowOperationIds).toEqual(fromBoundary);
      for (const operationId of beforeBoundary) expect(windowOperationIds).not.toContain(operationId);

      // Shrink maxEvents -> immediate eviction + drop record
      const status = executeInspectionQuery(collector, "control", {
        action: "configure",
        maxEvents: 5,
        maxDepth: 2,
      }) as { maxEvents: number; maxDepth: number; bufferedEventCount: number; droppedEventCount: number };
      expect(status.maxEvents).toBe(5);
      expect(status.maxDepth).toBe(2);
      expect(status.bufferedEventCount).toBeLessThanOrEqual(5);
      expect(status.droppedEventCount).toBeGreaterThan(0);

      // Mask preserved after maxDepth update
      m.bump("super-secret");
      await flushMicrotasks();
      const modelId = runtimeInspector.getModelId(m) as number;
      const detail = executeInspectionQuery(collector, "inspectModel", { modelId }) as {
        model: { output: { secret: string } };
      };
      expect(detail.model.output.secret).toBe("[MASKED]");

      // captureValues: false refuses maxDepth change
      const omittedCollector = createInspectionCollector({ captureValues: false });
      try {
        expect(() => omittedCollector.setConfig({ maxDepth: 4 })).toThrow(/captureValues is disabled/);
      } finally {
        omittedCollector.disconnect();
      }

      // Offline collector refuses setConfig
      const offline = createOfflineInspectionCollector(collector.exportSession());
      expect(() => offline.setConfig({ maxEvents: 10 })).toThrow(/offline/);
    } finally {
      collector.disconnect();
      m.dispose();
    }
  });

  it("FEAT-013: enforces opt-in allowDispatch, exported-Signal-only boundary, devtools-dispatch reason, and error operationId capture", async () => {
    interface DispPort {
      readonly add: Signal<readonly [delta: number]>;
      readonly boom: Signal<readonly []>;
      readonly onAdd: Slot<readonly [delta: number]>;
      readonly view: SnapshotRootId<number>;
    }
    const dispPort = Behavon.createPort<DispPort>({
      add: Behavon.SignalType(),
      boom: Behavon.SignalType(),
      onAdd: Behavon.SlotType(),
      view: Behavon.SnapshotType(),
    });

    const TargetModel: Model<undefined, number, DispPort> = () => {
      const [val, setVal] = Behavon.useState(10);
      const viewId = Behavon.useExport(dispPort, "view");
      const [, publishView] = Behavon.useSnapshot(viewId);
      Behavon.useEffect(() => {
        publishView(val);
      }, [publishView, val]);

      const addCb = Behavon.useCallback((delta: number) => setVal((v) => v + delta), [setVal]);
      Behavon.useSignal(dispPort, "add", addCb);
      Behavon.useExport(dispPort, "add");

      const boomCb = Behavon.useCallback(() => {
        throw new Error("boom-from-signal");
      }, []);
      Behavon.useSignal(dispPort, "boom", boomCb);
      Behavon.useExport(dispPort, "boom");

      const slotCb = Behavon.useCallback((delta: number) => setVal((v) => v + delta), [setVal]);
      Behavon.useSlot(dispPort, "onAdd", slotCb);

      return val;
    };

    const collector = createInspectionCollector();
    const m = Behavon.createModel(TargetModel, undefined);
    try {
      const modelId = runtimeInspector.getModelId(m) as number;

      // 1. Rejected by default (allowDispatch omitted / false)
      expect(() =>
        executeInspectionQuery(collector, "dispatchSignal", { modelId, signal: "add", args: [5] }),
      ).toThrow(/disabled/);

      // 2. Rejected on offline session even if allowDispatch: true
      const offline = createOfflineInspectionCollector(collector.exportSession());
      expect(() =>
        executeInspectionQuery(
          offline,
          "dispatchSignal",
          { modelId, signal: "add", args: [5] },
          { allowDispatch: true },
        ),
      ).toThrow(/offline/);

      // 3. Rejects unknown Signal, Slot-only, exported Snapshot, non-array args
      expect(() =>
        executeInspectionQuery(
          collector,
          "dispatchSignal",
          { modelId, signal: "hidden", args: [] },
          { allowDispatch: true },
        ),
      ).toThrow(/not exported/);
      expect(() =>
        executeInspectionQuery(
          collector,
          "dispatchSignal",
          { modelId, signal: "onAdd", args: [1] },
          { allowDispatch: true },
        ),
      ).toThrow(/not exported/);
      expect(() =>
        executeInspectionQuery(
          collector,
          "dispatchSignal",
          { modelId, signal: "view", args: [] },
          { allowDispatch: true },
        ),
      ).toThrow(/not a Signal/);
      expect(() =>
        executeInspectionQuery(
          collector,
          "dispatchSignal",
          { modelId, signal: "add", args: "not-array" },
          { allowDispatch: true },
        ),
      ).toThrow(/JSON array/);

      // 4. Succeeds with allowDispatch: true, returns exact operationId, tags downstream cause with devtools-dispatch
      const okRes = executeInspectionQuery(
        collector,
        "dispatchSignal",
        { modelId, signal: "add", args: [7] },
        { allowDispatch: true },
      ) as { ok: boolean; modelId: number; signal: string; operationId?: number };
      expect(okRes.ok).toBe(true);
      expect(okRes.operationId).toBeTypeOf("number");
      await flushMicrotasks();

      const evals = collector.getEvaluationHistory(modelId);
      const lastEval = evals[evals.length - 1];
      expect(lastEval?.output).toBe(17);
      expect(lastEval?.causes.some((c) => c.reason === "devtools-dispatch")).toBe(true);

      // 5. Thrown Signal returns structured { ok: false, operationId, error } so caller can trace it
      const errRes = executeInspectionQuery(
        collector,
        "dispatchSignal",
        { modelId, signal: "boom", args: [] },
        { allowDispatch: true },
      ) as { ok: boolean; operationId?: number; error?: { __behavonInspect__?: string; message?: string } };
      expect(errRes.ok).toBe(false);
      expect(errRes.operationId).toBeTypeOf("number");
      expect(errRes.error?.__behavonInspect__).toBe("Error");
      expect(errRes.error?.message).toBe("boom-from-signal");

      // 6. Disposed Model rejected
      m.dispose();
      expect(() =>
        executeInspectionQuery(
          collector,
          "dispatchSignal",
          { modelId, signal: "add", args: [1] },
          { allowDispatch: true },
        ),
      ).toThrow(/not live/);

      // 7. Production bundle (including dist/prod/internal/*.js) strips dispatch strings
      const prodDir = fileURLToPath(new URL("../../dist/prod/", import.meta.url));
      const prodInternal = fileURLToPath(new URL("../../dist/prod/internal/", import.meta.url));
      const prodAll = [
        readFileSync(`${prodDir}index.js`, "utf8"),
        readFileSync(`${prodDir}inspector.js`, "utf8"),
        ...readdirSync(prodInternal)
          .filter((name) => name.endsWith(".js"))
          .map((name) => readFileSync(`${prodInternal}${name}`, "utf8")),
      ].join("\n");
      expect(prodAll).not.toContain("devtools-dispatch");
    } finally {
      collector.disconnect();
    }
  });

  it("FEAT-012 & FEAT-013 edge cases: caps BagTerm machine candidates at 50 and returns outer operationId on nested Signal dispatch", async () => {
    // 1. BagTerm combinatorial cap (10 items -> choose 2 ordered pairs = 90 matches > 50)
    const BagMachine = Behavon.createMachine({
      initial: bag(
        term("a"), term("a"), term("a"), term("a"), term("a"),
        term("a"), term("a"), term("a"), term("a"), term("a"),
      ),
      rules: [rl("pair", bag(v("x"), v("y")), term("merged"))],
    });
    const BagModel: Model<undefined, unknown> = () => {
      const [t] = Behavon.useMachine(BagMachine, undefined);
      return t;
    };

    // 2. Nested Signal dispatch returns outer operationId
    interface NestedPort {
      readonly outer: Signal<readonly []>;
      readonly inner: Signal<readonly []>;
    }
    const nestedPort = Behavon.createPort<NestedPort>({
      outer: Behavon.SignalType(),
      inner: Behavon.SignalType(),
    });
    const NestedModel: Model<undefined, number, NestedPort> = () => {
      const [hits, setHits] = Behavon.useState(0);
      const innerCb = Behavon.useCallback(() => setHits((h) => h + 1), [setHits]);
      const innerSig = Behavon.useSignal(nestedPort, "inner", innerCb);
      Behavon.useExport(nestedPort, "inner");
      const outerCb = Behavon.useCallback(() => {
        innerSig();
      }, [innerSig]);
      Behavon.useSignal(nestedPort, "outer", outerCb);
      Behavon.useExport(nestedPort, "outer");
      return hits;
    };

    const collector = createInspectionCollector();
    const bm = Behavon.createModel(BagModel, undefined);
    const nm = Behavon.createModel(NestedModel, undefined);
    try {
      const bmId = runtimeInspector.getModelId(bm) as number;
      const bmRes = executeInspectionQuery(collector, "inspectModel", { modelId: bmId }) as {
        model: { hooks: Array<{ kind: string; candidates?: unknown[]; candidatesTruncated?: boolean }> };
      };
      const mh = bmRes.model.hooks.find((h) => h.kind === "machine");
      expect(mh?.candidates).toHaveLength(50);
      expect(mh?.candidatesTruncated).toBe(true);

      const nmId = runtimeInspector.getModelId(nm) as number;
      const disp = executeInspectionQuery(
        collector,
        "dispatchSignal",
        { modelId: nmId, signal: "outer", args: [] },
        { allowDispatch: true },
      ) as { ok: boolean; operationId?: number };
      expect(disp.ok).toBe(true);
      await flushMicrotasks();

      const roots = collector.getSignalHistory();
      const outerRec = roots.find((r) => r.signal === "outer");
      expect(outerRec).toBeDefined();
      expect(disp.operationId).toBe(outerRec?.operationId);
    } finally {
      collector.disconnect();
      bm.dispose();
      nm.dispose();
    }
  });

  it("BUG-039 passes { maxDepth, serialize } context to functional captureValues and honors setConfig({ maxDepth }) in events and inspectModel", async () => {
    const seenDepths: number[] = [];
    const collector = createInspectionCollector({
      captureValues: (value, context) => {
        seenDepths.push(context.maxDepth);
        if (typeof value === "string" && value === "secret") return "[REDACTED]";
        return context.serialize(value);
      },
    });
    interface DeepPort {
      readonly setVal: Signal<readonly [v: unknown]>;
    }
    const deepPort = Behavon.createPort<DeepPort>({ setVal: Behavon.SignalType() });
    const DeepModel: Model<undefined, unknown, DeepPort> = () => {
      const [val, setVal] = Behavon.useState<unknown>({ a: { b: { c: "secret" } } });
      const update = Behavon.useCallback((next: unknown) => setVal(next), [setVal]);
      Behavon.useSignal(deepPort, "setVal", update);
      Behavon.useExport(deepPort, "setVal");
      return val;
    };
    const m = Behavon.createModel(DeepModel, undefined);
    try {
      const id = runtimeInspector.getModelId(m) as number;
      collector.setConfig({ maxDepth: 1 });
      expect(collector.getConfig().maxDepth).toBe(1);

      seenDepths.length = 0;
      m.setVal({ a: { b: { c: 123 } } });
      await flushMicrotasks();
      expect(seenDepths.length).toBeGreaterThan(0);
      expect(seenDepths.every((d) => d === 1)).toBe(true);

      const evals = collector.getEvaluationHistory(id);
      const latestOutput = evals[evals.length - 1]?.output as { a?: { __behavonInspect__?: string } };
      expect(latestOutput?.a?.__behavonInspect__).toBe("Object");

      seenDepths.length = 0;
      const inspected = executeInspectionQuery(collector, "inspectModel", { modelId: id }) as {
        found: boolean;
        model?: { output?: { a?: { __behavonInspect__?: string } } };
      };
      expect(inspected.found).toBe(true);
      expect(seenDepths.every((d) => d === 1)).toBe(true);
      expect(inspected.model?.output?.a?.__behavonInspect__).toBe("Object");
    } finally {
      collector.disconnect();
      m.dispose();
    }
  });

  it("BUG-040 generates unique runtimeId per loaded runtime instance", () => {
    expect(runtimeInspector.runtimeId).toMatch(/^behavon-runtime-\d+-[a-z0-9-]+$/i);
    expect(runtimeInspector.runtimeId).not.toBe("behavon-runtime-1");
  });

  it("BUG-041 preserves forward causal links when an evicted operation receives a later event", async () => {
    const collector = createInspectionCollector({ maxEvents: 20 });
    interface PingPort {
      readonly ping: Signal<readonly []>;
    }
    const pingPort = Behavon.createPort<PingPort>({ ping: Behavon.SignalType() });
    const PingModel: Model<undefined, number, PingPort> = () => {
      const [n, setN] = Behavon.useState(0);
      const ping = Behavon.useCallback(() => setN((v) => v + 1), [setN]);
      Behavon.useSignal(pingPort, "ping", ping);
      Behavon.useExport(pingPort, "ping");
      return n;
    };
    const m = Behavon.createModel(PingModel, undefined);
    try {
      collector.clear();
      const token = recordExternalEvent({
        externalId: "bug-041-req-1",
        eventKind: "http",
        source: "bug-041",
        label: "req",
        status: "started",
      });
      expect(token).toBeDefined();
      const extOpId = token!.operationId;

      withCauseToken(token!, () => {
        m.ping();
      });
      await flushMicrotasks();

      const eventsBeforeEvict = collector.getEvents();
      expect(eventsBeforeEvict[0]?.operationId).toBe(extOpId);
      const evals = collector.getEvaluationHistory(runtimeInspector.getModelId(m) as number);
      expect(evals.length).toBeGreaterThan(0);
      const downstreamOpId = evals[evals.length - 1]!.operationId;

      // Evict only the oldest event (extOpId started), keeping all downstream nodes alive.
      collector.setConfig({ maxEvents: eventsBeforeEvict.length - 1 });
      expect(collector.getEvents().some((e) => e.operationId === extOpId)).toBe(false);

      // Re-grow buffer so the completed event does not evict downstream nodes, then send completed for extOpId.
      collector.setConfig({ maxEvents: eventsBeforeEvict.length + 5 });
      recordExternalEvent({
        operationId: extOpId,
        externalId: "bug-041-req-1",
        eventKind: "http",
        source: "bug-041",
        label: "req",
        status: "completed",
      });

      const backward = collector.traceBackward(downstreamOpId);
      const backwardIds = backward.nodes.map((n) => n.operationId);
      expect(backwardIds).toContain(extOpId);

      const forward = collector.traceForward(extOpId);
      const forwardIds = forward.nodes.map((n) => n.operationId);
      expect(forwardIds).toContain(extOpId);
      expect(forwardIds).toContain(downstreamOpId);
    } finally {
      collector.disconnect();
      m.dispose();
    }
  });

  it("BUG-043 encodes non-identifier keys consistently between serializer objectIds and inspectModel path lookup", () => {
    const collector = createInspectionCollector();
    const SpecialKeyModel: Model<undefined, Record<string, unknown>> = () => {
      return {
        "a.b": { nested: { ok: true } },
        a: { b: { nested: { ok: false } } },
        "with space": { value: 42 },
      };
    };
    const m = Behavon.createModel(SpecialKeyModel, undefined);
    try {
      const id = runtimeInspector.getModelId(m) as number;
      const full = executeInspectionQuery(collector, "inspectModel", { modelId: id }) as {
        found: boolean;
        model?: { objectIds?: Record<string, number> };
      };
      expect(full.found).toBe(true);
      const ids = full.model?.objectIds ?? {};
      expect(ids['output["a.b"]']).toBeTypeOf("number");
      expect(ids['output["a.b"].nested']).toBeTypeOf("number");
      expect(ids["output.a.b"]).toBeTypeOf("number");
      expect(ids['output["a.b"]']).not.toBe(ids["output.a.b"]);
      expect(ids['output["with space"]']).toBeTypeOf("number");

      const lookupQuoted = executeInspectionQuery(collector, "inspectModel", {
        modelId: id,
        path: 'output["a.b"]',
      }) as {
        found: boolean;
        pathFound: boolean;
        value?: { nested?: { ok?: boolean } };
        objectIds?: Record<string, number>;
      };
      expect(lookupQuoted.pathFound).toBe(true);
      expect(lookupQuoted.value?.nested?.ok).toBe(true);
      expect(lookupQuoted.objectIds?.['output["a.b"]']).toBe(ids['output["a.b"]']);
      expect(lookupQuoted.objectIds?.["output.a.b"]).toBeUndefined();

      // Single-quoted path query also matches canonical double-quoted objectIds
      const lookupSingleQuoted = executeInspectionQuery(collector, "inspectModel", {
        modelId: id,
        path: "output['a.b']",
      }) as {
        pathFound: boolean;
        objectIds?: Record<string, number>;
      };
      expect(lookupSingleQuoted.pathFound).toBe(true);
      expect(lookupSingleQuoted.objectIds?.['output["a.b"]']).toBe(ids['output["a.b"]']);
    } finally {
      collector.disconnect();
      m.dispose();
    }
  });

  it("BUG-045 tracks duplicate runtimeInspector.subscribe registrations independently", () => {
    let calls = 0;
    const listener = () => {
      calls += 1;
    };
    const u1 = runtimeInspector.subscribe(listener);
    const u2 = runtimeInspector.subscribe(listener);
    try {
      const m1 = Behavon.createModel(() => 1, undefined);
      const countAfterBoth = calls;
      expect(countAfterBoth).toBeGreaterThanOrEqual(2);
      // Unsubscribing u1 leaves u2 active
      u1();
      // Calling u1 a second time is a no-op
      u1();
      calls = 0;
      const m2 = Behavon.createModel(() => 2, undefined);
      expect(calls).toBeGreaterThan(0);
      expect(calls).toBe(countAfterBoth / 2);
      // Unsubscribing u2 stops all notifications
      u2();
      calls = 0;
      const m3 = Behavon.createModel(() => 3, undefined);
      expect(calls).toBe(0);
      m1.dispose();
      m2.dispose();
      m3.dispose();
    } finally {
      u1();
      u2();
    }
  });

  it("BUG-067 does not double-serialize functional captureValues and preserves per-query maxDepth precedence", () => {
    const deep = { a: { b: { c: { d: { e: "leaf" } } } } };

    // 1. Functional captureValues calling ctx.serialize(v, { maxDepth: 10 }) must not be re-truncated to collector maxDepth
    const fnCollector = createInspectionCollector({
      captureValues: (val, ctx) => ctx.serialize(val, { maxDepth: 10 }),
    });
    fnCollector.setConfig({ maxDepth: 1 });
    interface BoomPort {
      readonly fail: Signal<readonly []>;
    }
    const boomPort = Behavon.createPort<BoomPort>({
      fail: Behavon.SignalType(),
    });
    const DeepModel: Model<undefined, typeof deep, BoomPort> = () => {
      const fail = Behavon.useCallback(() => {
        throw deep;
      }, []);
      Behavon.useSignal(boomPort, "fail", fail);
      Behavon.useExport(boomPort, "fail");
      return deep;
    };
    const m1 = Behavon.createModel(DeepModel, undefined);
    try {
      const id = runtimeInspector.getModelId(m1) as number;
      const detail = executeInspectionQuery(fnCollector, "inspectModel", { modelId: id, maxDepth: 1 }) as {
        found: boolean;
        model?: { output: typeof deep; objectIds?: Record<string, number> };
      };
      expect(detail.found).toBe(true);
      expect(detail.model?.output.a.b.c.d.e).toBe("leaf");
      expect(detail.model?.objectIds?.output).toBeTypeOf("number");

      // dispatchSignal error path must also not double-serialize functional captureValues
      const dispatchRes = executeInspectionQuery(
        fnCollector,
        "dispatchSignal",
        { modelId: id, signal: "fail", args: [] },
        { allowDispatch: true },
      ) as { ok: boolean; error?: typeof deep };
      expect(dispatchRes.ok).toBe(false);
      expect(dispatchRes.error?.a.b.c.d.e).toBe("leaf");
    } finally {
      fnCollector.disconnect();
      m1.dispose();
    }

    // 2. Object captureValues: per-query options.maxDepth overrides collector default & setConfig, while preserving option.mask
    const objCollector = createInspectionCollector({
      captureValues: {
        maxDepth: 6,
        mask: (key, value) => (key === "secret" ? "[masked]" : value),
      },
    });
    objCollector.setConfig({ maxDepth: 8 });
    const MaskedDeepModel = () => ({ secret: "hunter2", nested: { lvl2: { lvl3: "deep" } } });
    const m2 = Behavon.createModel(MaskedDeepModel, undefined);
    try {
      const id = runtimeInspector.getModelId(m2) as number;
      const detail = executeInspectionQuery(objCollector, "inspectModel", { modelId: id, maxDepth: 2 }) as {
        found: boolean;
        model?: { output: { secret: unknown; nested: { lvl2: unknown } } };
      };
      expect(detail.found).toBe(true);
      expect(detail.model?.output.secret).toBe("[masked]");
      expect(detail.model?.output.nested.lvl2).toEqual({
        __behavonInspect__: "Object",
        tag: "[object Object]",
        truncated: true,
      });
    } finally {
      objCollector.disconnect();
      m2.dispose();
    }
  });

  it("BUG-070 emits transaction-committed when a commit-phase effect throws and preserves scheduled during mount effect", async () => {
    // 1. Transaction commit-phase effect throws: transaction-committed must still be recorded in history
    const collector = createInspectionCollector();
    const txStateIds = Behavon.createId({ count: Behavon.StateType<number>() });
    interface TxPort {
      readonly bump: Signal<readonly []>;
    }
    const txPort = Behavon.createPort<TxPort>({
      bump: Behavon.SignalType(),
    });
    const TxModel: Model<undefined, number, TxPort> = () => {
      const [count] = Behavon.useLabelState(txStateIds.count, 0);
      Behavon.useEffect(() => {
        if (count > 0) {
          throw new Error("commit-phase effect boom");
        }
      }, [count]);
      const bump = Behavon.useCallback(() => {
        const tx = Behavon.createId();
        Behavon.transaction.start(tx, [txStateIds.count]);
        Behavon.transaction.run(tx, ({ set }) => {
          set(txStateIds.count, 1);
        });
        Behavon.transaction.commit(tx);
      }, []);
      Behavon.useSignal(txPort, "bump", bump);
      Behavon.useExport(txPort, "bump");
      return count;
    };
    const m1 = Behavon.createModel(TxModel, undefined);
    try {
      expect(() => m1.bump()).toThrow("commit-phase effect boom");
      const history = collector.getTransactionHistory();
      expect(history).toHaveLength(1);
      expect(history[0]?.status).toBe("committed");
    } finally {
      collector.disconnect();
      try {
        m1.dispose();
      } catch {
        // Model may already be terminated when its commit-phase effect throws.
      }
    }

    // 2. Model scheduled synchronously during its own mount useEffect keeps scheduled=true and flushes cleanly
    const MountScheduleModel = () => {
      const [val, setVal] = Behavon.useState(0);
      Behavon.useEffect(() => {
        setVal(1);
      }, []);
      return val;
    };
    const m2 = Behavon.createModel(MountScheduleModel, undefined);
    try {
      const m2Id = runtimeInspector.getModelId(m2) as number;
      expect(runtimeInspector.getModel(m2Id)?.output).toBe(0);
      expect(runtimeInspector.getModel(m2Id)?.scheduled).toBe(true);
      await flushMicrotasks();
      expect(runtimeInspector.getModel(m2Id)?.output).toBe(1);
      expect(runtimeInspector.getModel(m2Id)?.scheduled).toBe(false);
    } finally {
      m2.dispose();
    }
  });

  it("BUG-071 unescapes JSON escape sequences in bracket paths and uses canonical paths in inspectObject", () => {
    const collector = createInspectionCollector();
    const specialKey = 'line1\nline2\r\t\b\f\\quote"apos\'uni\u00e9';
    const SpecialModel = () => ({
      [specialKey]: { nested: "ok" },
      "a.b": { child: 1 },
      "has\nnewline": { child: 2 },
    });
    const m = Behavon.createModel(SpecialModel, undefined);
    try {
      const id = runtimeInspector.getModelId(m) as number;
      const canonicalPath = `output[${JSON.stringify(specialKey)}]`;
      const lookup = executeInspectionQuery(collector, "inspectModel", {
        modelId: id,
        path: canonicalPath,
      }) as {
        found: boolean;
        pathFound: boolean;
        value?: { nested?: string };
        objectIds?: Record<string, number>;
      };
      expect(lookup.found).toBe(true);
      expect(lookup.pathFound).toBe(true);
      expect(lookup.value?.nested).toBe("ok");
      expect(lookup.objectIds?.[canonicalPath]).toBeTypeOf("number");

      // inspectObject must use canonical joinInspectionPath for non-identifier keys
      const full = executeInspectionQuery(collector, "inspectModel", { modelId: id }) as {
        model?: { objectIds?: Record<string, number> };
      };
      const outputObjectId = full.model?.objectIds?.output as number;
      expect(outputObjectId).toBeTypeOf("number");
      const live = executeInspectionQuery(collector, "inspectObject", {
        objectId: outputObjectId,
      }) as {
        found: boolean;
        entries?: readonly { key: string; valueObjectId?: number }[];
      };
      expect(live.found).toBe(true);
      const dotted = live.entries?.find((e) => e.key === "a.b");
      const newlined = live.entries?.find((e) => e.key === "has\nnewline");
      expect(dotted?.valueObjectId).toBeTypeOf("number");
      expect(newlined?.valueObjectId).toBeTypeOf("number");
    } finally {
      collector.disconnect();
      m.dispose();
    }
  });
});

describe("REVIEW-136: Model disposal reports the Futures it cancels and the Resources it aborts", () => {
  interface DisposePort {
    readonly run: Signal<readonly [input: string]>;
    readonly open: Signal<readonly []>;
    readonly boom: Signal<readonly []>;
  }
  const disposePort = Behavon.createPort<DisposePort>({
    run: Behavon.SignalType(),
    open: Behavon.SignalType(),
    boom: Behavon.SignalType(),
  });
  const pending = new Map<string, (value: string) => void>();
  const brokenIds = Behavon.createId({ broken: Behavon.StateType<boolean>() });
  const DisposeModel: Model<"latest" | "serial", string, DisposePort> = (concurrency) => {
    const future = Behavon.useFuture(
      (input: string) => new Promise<string>((resolve) => pending.set(input, resolve)),
      { concurrency },
    );
    const [resSnap, resCtrl] = Behavon.useResource(sessionResource, "wss://dispose");
    const [broken] = Behavon.useLabelState(brokenIds.broken, false);
    const run = Behavon.useCallback((input: string) => {
      void future.start(input).catch(() => undefined);
    }, [future]);
    const open = Behavon.useCallback(() => {
      resCtrl.open();
    }, [resCtrl]);
    // A transaction commit flushes synchronously, so the commit-phase failure surfaces from the Signal call.
    const boom = Behavon.useCallback(() => {
      const tx = Behavon.createId();
      Behavon.transaction.start(tx, [brokenIds.broken]);
      Behavon.transaction.run(tx, ({ set }) => {
        set(brokenIds.broken, true);
      });
      Behavon.transaction.commit(tx);
    }, []);
    Behavon.useEffect(() => {
      if (broken) throw new Error("commit-phase failure");
    }, [broken]);
    Behavon.useSignal(disposePort, "run", run);
    Behavon.useExport(disposePort, "run");
    Behavon.useSignal(disposePort, "open", open);
    Behavon.useExport(disposePort, "open");
    Behavon.useSignal(disposePort, "boom", boom);
    Behavon.useExport(disposePort, "boom");
    return `${future.snapshot().status}/${resSnap.phase}`;
  };

  const disposalEvents = (collector: ReturnType<typeof createInspectionCollector>, modelId: number) =>
    collector.getEvents(
      (e) =>
        "modelId" in e &&
        e.modelId === modelId &&
        (e.type === "model-disposed" ||
          (e.type === "future-transition" && e.transition === "cancelled") ||
          (e.type === "resource-transition" && e.transition === "aborted")),
    );

  it("dispose() emits one owner-dispose cancellation for an in-flight run before model-disposed and counts it", async () => {
    pending.clear();
    const collector = createInspectionCollector();
    const m = Behavon.createModel(DisposeModel, "latest");
    try {
      await flushMicrotasks();
      const id = runtimeInspector.getModelId(m) as number;
      m.run("a");
      await flushMicrotasks();
      m.dispose();
      await flushMicrotasks();
      const events = disposalEvents(collector, id);
      expect(events.map((e) => e.type)).toEqual(["future-transition", "model-disposed"]);
      expect(events[0]).toMatchObject({ transition: "cancelled", cancellationKind: "owner-dispose", input: "a" });
      const futureEntry = collector.getPerformanceProfile().async.find((a) => a.kind === "future" && a.modelId === id);
      expect(futureEntry).toMatchObject({ started: 1, cancelled: 1 });
    } finally {
      collector.disconnect();
      try {
        m.dispose();
      } catch {
        // Already disposed by the test.
      }
    }
  });

  it("dispose() reports every queued run as well as the active one", async () => {
    pending.clear();
    const collector = createInspectionCollector();
    const m = Behavon.createModel(DisposeModel, "serial");
    try {
      await flushMicrotasks();
      const id = runtimeInspector.getModelId(m) as number;
      m.run("a");
      m.run("b");
      m.run("c");
      await flushMicrotasks();
      m.dispose();
      const events = disposalEvents(collector, id);
      expect(events.map((e) => (e.type === "future-transition" ? e.input : e.type))).toEqual(["a", "b", "c", "model-disposed"]);
      expect(events.slice(0, 3).every((e) => e.type === "future-transition" && e.cancellationKind === "owner-dispose")).toBe(true);
    } finally {
      collector.disconnect();
      try {
        m.dispose();
      } catch {
        // Already disposed by the test.
      }
    }
  });

  it("dispose() reports an open Resource as aborted before model-disposed", async () => {
    const collector = createInspectionCollector();
    const m = Behavon.createModel(DisposeModel, "latest");
    try {
      await flushMicrotasks();
      const id = runtimeInspector.getModelId(m) as number;
      m.open();
      await flushMicrotasks(6);
      expect(collector.getEvents((e) => e.type === "resource-transition" && e.modelId === id && e.transition === "opened")).toHaveLength(1);
      m.dispose();
      const events = disposalEvents(collector, id);
      expect(events.map((e) => e.type)).toEqual(["resource-transition", "model-disposed"]);
      expect(events[0]).toMatchObject({ transition: "aborted", phase: "closed", closedBy: "abort" });
      const resourceEntry = collector.getPerformanceProfile().async.find((a) => a.kind === "resource" && a.modelId === id);
      expect(resourceEntry).toMatchObject({ cancelled: 1 });
    } finally {
      collector.disconnect();
      try {
        m.dispose();
      } catch {
        // Already disposed by the test.
      }
    }
  });

  it("dispose() reports nothing for a run that already finished or a Resource that is closed", async () => {
    pending.clear();
    const collector = createInspectionCollector();
    const m = Behavon.createModel(DisposeModel, "latest");
    try {
      await flushMicrotasks();
      const id = runtimeInspector.getModelId(m) as number;
      m.run("done");
      await flushMicrotasks();
      pending.get("done")!("ok");
      await flushMicrotasks(6);
      m.dispose();
      expect(disposalEvents(collector, id).map((e) => e.type)).toEqual(["model-disposed"]);
    } finally {
      collector.disconnect();
      try {
        m.dispose();
      } catch {
        // Already disposed by the test.
      }
    }
  });

  it("termination by a commit-phase failure also reports the cancelled run before model-disposed", async () => {
    pending.clear();
    const collector = createInspectionCollector();
    const m = Behavon.createModel(DisposeModel, "latest");
    try {
      await flushMicrotasks();
      const id = runtimeInspector.getModelId(m) as number;
      m.run("a");
      await flushMicrotasks();
      expect(() => m.boom()).toThrow("commit-phase failure");
      await flushMicrotasks();
      const events = disposalEvents(collector, id);
      expect(events.map((e) => e.type)).toEqual(["future-transition", "model-disposed"]);
      expect(events[0]).toMatchObject({ cancellationKind: "owner-dispose" });
    } finally {
      collector.disconnect();
      try {
        m.dispose();
      } catch {
        // Already disposed by the test.
      }
    }
  });
});

// BUG-211: scopes that joined another transaction must close when their root ends.
interface JoinLeafPort {
  readonly apply: Signal<readonly [end: "commit" | "rollback", lockless: boolean]>;
}
interface JoinRelayPort {
  readonly relay: Signal<readonly [leaf: ModelInstance<undefined, number, JoinLeafPort>, end: "commit" | "rollback"]>;
}
interface JoinRootPort {
  readonly go: Signal<readonly [body: () => void, end: "commit" | "rollback"]>;
}
const joinLeafPort = Behavon.createPort<JoinLeafPort>({ apply: Behavon.SignalType() });
const joinRelayPort = Behavon.createPort<JoinRelayPort>({ relay: Behavon.SignalType() });
const joinRootPort = Behavon.createPort<JoinRootPort>({ go: Behavon.SignalType() });
const joinLeafIds = Behavon.createId({ value: Behavon.StateType<number>() });

const JoinLeafModel: Model<undefined, number, JoinLeafPort> = () => {
  const [value] = Behavon.useLabelState(joinLeafIds.value, 0);
  const apply = Behavon.useCallback((end: "commit" | "rollback", lockless: boolean) => {
    const id = Behavon.createId();
    Behavon.transaction.start(id, lockless ? [] : [joinLeafIds.value]);
    Behavon.transaction.run(id, ({ set }) => {
      if (!lockless) set(joinLeafIds.value, (n) => n + 1);
    });
    if (end === "commit") Behavon.transaction.commit(id);
    else Behavon.transaction.rollback(id);
  }, []);
  Behavon.useSignal(joinLeafPort, "apply", apply);
  Behavon.useExport(joinLeafPort, "apply");
  return value;
};
const JoinRelayModel: Model<undefined, number, JoinRelayPort> = () => {
  const relay = Behavon.useCallback((leaf: ModelInstance<undefined, number, JoinLeafPort>, end: "commit" | "rollback") => {
    const id = Behavon.createId();
    Behavon.transaction.start(id, []);
    Behavon.transaction.run(id, () => { leaf.apply("commit", false); });
    if (end === "commit") Behavon.transaction.commit(id);
    else Behavon.transaction.rollback(id);
  }, []);
  Behavon.useSignal(joinRelayPort, "relay", relay);
  Behavon.useExport(joinRelayPort, "relay");
  return 0;
};
const JoinRootModel: Model<undefined, number, JoinRootPort> = () => {
  const go = Behavon.useCallback((body: () => void, end: "commit" | "rollback") => {
    const id = Behavon.createId();
    Behavon.transaction.start(id, []);
    Behavon.transaction.run(id, () => { body(); });
    if (end === "commit") Behavon.transaction.commit(id);
    else Behavon.transaction.rollback(id);
  }, []);
  Behavon.useSignal(joinRootPort, "go", go);
  Behavon.useExport(joinRootPort, "go");
  return 0;
};

describe("Inspector transaction.atomic", () => {
  type Port = { go: Signal<[() => void]> };
  const port = Behavon.createPort<Port>({ go: Behavon.SignalType() });
  const Probe: Model<undefined, number, Port> = () => {
    const [value] = Behavon.useLabelState(joinLeafIds.value, 0);
    const go = Behavon.useCallback((action: () => void) => action(), []);
    Behavon.useSignal(port, "go", go);
    Behavon.useExport(port, "go");
    return value;
  };

  it("reports stages and preserves the reason and error for every rollback", () => {
    const model = Behavon.createModel(Probe, undefined);
    const events: InspectionEvent[] = [];
    const off = runtimeInspector.subscribe((event) => {
      if (event.type.startsWith("transaction-")) events.push(event);
    });
    const run = (body: () => boolean) => model.go(() => Behavon.transaction.atomic([joinLeafIds.value], ({ set }) => {
      set(joinLeafIds.value, 1);
      return body();
    }));
    try {
      run(() => true);
      expect(events.map((event) => event.type)).toEqual([
        "transaction-started", "transaction-staged", "transaction-committed",
      ]);
      run(() => false);
      expect(events.at(-1)).toMatchObject({ type: "transaction-rolledback", reason: "explicit" });
      const failure = new Error("failed");
      expect(() => run(() => { throw failure; })).toThrow(failure);
      expect(events.at(-1)).toMatchObject({ type: "transaction-rolledback", reason: "exception", error: failure });
      expect(() => run(() => Promise.resolve(true) as never)).toThrow(/synchronous body/);
      expect(events.at(-1)).toMatchObject({ type: "transaction-rolledback", reason: "exception", error: expect.any(Error) });
    } finally {
      off();
      model.dispose();
    }
  });

  it.each(["commit", "rollback", "unfinished"])("closes all joined records on %s", async (end) => {
    const collector = createInspectionCollector();
    const root = Behavon.createModel(Probe, undefined);
    const account = Behavon.createModel(Probe, undefined);
    const run = () => root.go(() => Behavon.transaction.atomic([], () => {
      account.go(() => Behavon.transaction.atomic([joinLeafIds.value], ({ set }) => {
        set(joinLeafIds.value, 1);
        return true;
      }));
      if (end === "unfinished") Behavon.transaction.start(Behavon.createId(), []);
      return end !== "rollback";
    }));
    try {
      if (end === "unfinished") expect(run).toThrow(/active nested transaction/);
      else run();
      await flushMicrotasks();
      const status = end === "commit" ? "committed" : "rolledback";
      expect(collector.getTransactionHistory().map((record) => record.status)).toEqual(
        end === "unfinished" ? [status, status, status] : [status, status],
      );
      expect(collector.getPendingOperations().operations).toEqual([]);
    } finally {
      root.dispose();
      account.dispose();
    }
  });
});

describe("Inspector joined transaction scopes (BUG-211)", () => {
  const setup = () => {
    const collector = createInspectionCollector();
    const root = Behavon.createModel(JoinRootModel, undefined);
    const relay = Behavon.createModel(JoinRelayModel, undefined);
    const leaf = Behavon.createModel(JoinLeafModel, undefined);
    collector.clear();
    const statuses = () => collector.getTransactionHistory().map((r) => ({ nested: r.nested, status: r.status }));
    const pending = () => collector.getPendingOperations().operations.filter((o) => o.kind === "transaction");
    const dispose = () => { for (const m of [leaf, relay, root]) m.dispose(); };
    return { collector, root, relay, leaf, statuses, pending, dispose };
  };

  it("(a) closes a joined scope that committed when the root commits", async () => {
    const t = setup();
    try {
      t.root.go(() => t.leaf.apply("commit", false), "commit");
      await flushMicrotasks();
      expect(t.statuses()).toEqual([
        { nested: false, status: "committed" },
        { nested: true, status: "committed" },
      ]);
      expect(t.pending()).toEqual([]);
    } finally { t.dispose(); }
  });

  it("(b) marks joined scopes rolled back when the root rolls back", async () => {
    const t = setup();
    try {
      t.root.go(() => t.leaf.apply("commit", false), "rollback");
      await flushMicrotasks();
      expect(t.statuses()).toEqual([
        { nested: false, status: "rolledback" },
        { nested: true, status: "rolledback" },
      ]);
      expect(t.collector.getTransactionHistory()[1]?.rollbackReason).toBe("explicit");
      expect(t.pending()).toEqual([]);
    } finally { t.dispose(); }
  });

  it("(c) keeps a joined rollback as rolled back when the root commits", async () => {
    const t = setup();
    try {
      t.root.go(() => t.leaf.apply("rollback", false), "commit");
      await flushMicrotasks();
      expect(t.statuses()).toEqual([
        { nested: false, status: "committed" },
        { nested: true, status: "rolledback" },
      ]);
      expect(t.pending()).toEqual([]);
    } finally { t.dispose(); }
  });

  it("(d) closes a lockless joined scope", async () => {
    const t = setup();
    try {
      t.root.go(() => t.leaf.apply("commit", true), "commit");
      await flushMicrotasks();
      expect(t.statuses()).toEqual([
        { nested: false, status: "committed" },
        { nested: true, status: "committed" },
      ]);
      expect(t.pending()).toEqual([]);
    } finally { t.dispose(); }
  });

  it("(e) closes two levels of joined scopes", async () => {
    const t = setup();
    try {
      t.root.go(() => t.relay.relay(t.leaf, "commit"), "commit");
      await flushMicrotasks();
      expect(t.statuses()).toEqual([
        { nested: false, status: "committed" },
        { nested: true, status: "committed" },
        { nested: true, status: "committed" },
      ]);
      expect(t.pending()).toEqual([]);
      t.root.go(() => t.relay.relay(t.leaf, "commit"), "rollback");
      await flushMicrotasks();
      expect(t.statuses().slice(3)).toEqual([
        { nested: false, status: "rolledback" },
        { nested: true, status: "rolledback" },
        { nested: true, status: "rolledback" },
      ]);
      expect(t.pending()).toEqual([]);
    } finally { t.dispose(); }
  });
});

it("keeps no values of an event type the collector does not know", () => {
  let send!: (event: InspectionEvent) => void;
  const inspector = {
    enabled: true,
    runtimeId: runtimeInspector.runtimeId,
    getModels: () => [],
    getModel: () => undefined,
    getRelations: () => [],
    getModelId: () => undefined,
    subscribe: (listener: (event: InspectionEvent) => void) => {
      send = listener;
      return () => {};
    },
  } as typeof runtimeInspector;
  const collector = createInspectionCollector({ inspector });
  try {
    const known = { sequence: 1, timestamp: 2, runtimeId: "rt", modelId: 3, operationId: 4, parentOperationId: 5 };
    send({ ...known, causes: [], type: "future-kind", secret: "s3cret", big: 1n } as unknown as InspectionEvent);
    const [event] = collector.getEvents();
    expect(event).toEqual({ ...known, causes: [], type: "future-kind" });
    expect(JSON.stringify(event)).not.toContain("s3cret");
    expect(collector.getCausalityNode(4)?.label).toBe("future-kind");
  } finally {
    collector.disconnect();
  }
});
