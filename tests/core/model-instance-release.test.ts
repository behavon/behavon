import type { Model, Signal as PortOnlySignal, Slot as PortOnlySlot } from "behavon";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import type { ModelInstance, Signal, StateSetter } from "behavon";
import {
  inspectModelInstanceForTests,
  inspectRetainedOperationForTests,
  observeModelInstanceCreationForTests,
} from "../../src/internal/model-inspection";
import { inspectSnapshotChannelForTests } from "../../src/internal/snapshot-channels";
import { readTransactionIdentityRecord } from "../../src/internal/state-identities";
import { uniqueChannel, waitFor } from "../helpers";

async function captureScheduledFailure(trigger: () => void): Promise<unknown> {
  const originalEmit = process.emit;
  let surfaced: unknown;
  process.emit = ((event: string | symbol, ...args: unknown[]) => {
    if (event !== "uncaughtException") return Reflect.apply(originalEmit, process, [event, ...args]) as boolean;
    const error = args[0];
    surfaced = error;
    return true;
  }) as typeof process.emit;
  try {
    trigger();
    await Promise.resolve();
  } finally {
    process.emit = originalEmit;
  }
  return surfaced;
}

function expectReleased(ref: object, originalModel?: Function): void {
  const terminal = inspectModelInstanceForTests(ref);
  expect(terminal.status).toBe("disposed");
  if (originalModel !== undefined) expect(terminal.model).not.toBe(originalModel);
  expect(terminal.input).toBeUndefined();
  expect(terminal.output).toBeUndefined();
  expect(terminal.hooks).toEqual([]);
  expect(terminal.endpoints.size).toBe(0);
  expect(terminal.endpointCache.size).toBe(0);
  expect(terminal.ownerCell).toBeUndefined();
  expect(terminal.scheduled).toBe(false);
  expect(terminal.independentActivationRequired).toBe(false);
  expect(terminal.evaluating).toBe(false);
  expect(terminal.retainedOperationTargets.size).toBe(0);
}

function expectRetainedOperationReleased(operation: Function, kind: string): void {
  const target = inspectRetainedOperationForTests(operation);
  expect(target.kind).toBe(kind);
  expect(target.cell).toBeUndefined();
  expect((target.owner as { status: string }).status).toBe("disposed");
}

describe("disposed ModelInstance terminal graph release", () => {
  it("scrubs root user state while preserving stale-ref diagnostics and ordinary callback lifetime", () => {
    interface Endpoints {
      readonly ping: Signal;
    }
    const channel = uniqueChannel("model-instance-root-release");
    const input = { source: "input" };
    const output = { source: "output" };
    const state = { source: "state" };
    const dependency = { source: "dependency" };
    const queued = { source: "queued" };
    let setter: StateSetter<typeof state> | undefined;
    let retainedCallback: (() => object) | undefined;

    type PeerPortType = { "alive": PortOnlySignal<any> };
    const peerPort = Behavon.createPort<PeerPortType>({ "alive": Behavon.SignalType() });
    function Peer(): undefined {
      const alive = Behavon.useCallback(() => undefined, []);
      Behavon.useSignal(peerPort, "alive", alive);
      Behavon.useExport(peerPort, "alive");
      return undefined;
    }
    const peer = Behavon.createModel((Peer as unknown as Model<any, any, PeerPortType>), undefined);

    type ModelPortType = { "ping": PortOnlySignal<any> };
    const modelPort = Behavon.createPort<ModelPortType>({ "ping": Behavon.SignalType() });
    function Model(modelInput: object): object {
      const [, setValue] = Behavon.useState(state);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      setter = setValue;
      // eslint-disable-next-line behavon-hooks/canonical-api, behavon-hooks/exhaustive-deps -- test-only terminal scrub probe intentionally retains an outer dependency in an otherwise unused memo cell
      Behavon.useMemo(() => dependency, [dependency]);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      retainedCallback = Behavon.useCallback(() => modelInput, [modelInput]);
      // eslint-disable-next-line behavon-hooks/canonical-api -- This release probe intentionally retains an otherwise unused dependency Hook cell.
      Behavon.usePort(peer);
      Behavon.useSnapshot(channel);
      // eslint-disable-next-line behavon-hooks/exhaustive-deps -- test-only terminal scrub probe intentionally retains an outer dependency in an Effect cell
      Behavon.useEffect(() => () => void dependency, [dependency]);
      Behavon.useSignal(modelPort, "ping", retainedCallback);
      Behavon.useExport(modelPort, "ping");
      return output;
    }

    const root = Behavon.createModel((Model as unknown as Model<any, any, ModelPortType>), input);
    const disposeOnly = root.dispose;
    const before = inspectModelInstanceForTests(root as object);
    expect(before.model).toBe(Model);
    expect(before.input).toBe(input);
    expect(before.output).toBe(output);
    expect(before.hooks.length).toBeGreaterThan(0);
    expect(before.endpoints.size).toBe(1);
    expect(before.endpointCache.size).toBeGreaterThan(0);

    setter?.(queued);
    const stateHook = inspectModelInstanceForTests(root as object).hooks.find(
      (hook) => (hook as { kind?: string }).kind === "state",
    ) as { queue: unknown[] };
    expect(stateHook.queue).toEqual([queued]);

    disposeOnly();
    expectReleased(root as object, Model);
    expect(inspectSnapshotChannelForTests(channel)).toBeUndefined();
    expect(retainedCallback?.()).toBe(input);
    expect(() => Behavon.getInterface(root)).toThrow(/disposed during interface inspection/);
    expect(() => root.ping()).toThrow(/disposed during endpoint lookup 'ping'/);
    expect(() => disposeOnly()).toThrow(/dispose\(\) called more than once/);
    expect(() => Behavon.getInterface(peer)).not.toThrow();
    peer.dispose();
  });

  it("finalizes failed construction candidates", () => {
    const created: object[] = [];
    const stopObserving = observeModelInstanceCreationForTests((ref) => created.push(ref));
    const failure = new Error("construction failed");

    function Broken(): never {
      // eslint-disable-next-line behavon-hooks/canonical-api -- failed-construction probe intentionally retains payload in a state cell
      Behavon.useState({ retained: true });
      throw failure;
    }
    try {
      expect(() => Behavon.createModel(Broken, undefined)).toThrow(failure);
    } finally {
      stopObserving();
    }
    expect(created).toHaveLength(1);
    expectReleased(created[0], Broken);

  });

  it("finalizes a root after explicit cleanup failure and scheduled commit-phase failure", async () => {
    const disposeFailure = new Error("explicit cleanup failed");
    function ExplicitFailure(): undefined {
      Behavon.useEffect(() => () => {
        throw disposeFailure;
      }, []);
      return undefined;
    }
    const explicitRoot = Behavon.createModel(ExplicitFailure, undefined);
    expect(() => explicitRoot.dispose()).toThrow(disposeFailure);
    expectReleased(explicitRoot as object, ExplicitFailure);

    const unsubscribeFailure = new Error("explicit unsubscribe failed");
    function ExplicitUnsubscribeFailure(): undefined {
      Behavon.useSyncExternalStore(
        () => () => {
          throw unsubscribeFailure;
        },
        () => 0,
      );
      return undefined;
    }
    const unsubscribeRoot = Behavon.createModel(ExplicitUnsubscribeFailure, undefined);
    expect(() => unsubscribeRoot.dispose()).toThrow(unsubscribeFailure);
    expectReleased(unsubscribeRoot as object, ExplicitUnsubscribeFailure);

    const setupFailure = new Error("scheduled setup failed");
    let fail: (() => void) | undefined;
    function ScheduledFailure(): undefined {
      const [phase, setPhase] = Behavon.useState(0);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      fail = Behavon.useCallback(() => setPhase(1), [setPhase]);
      Behavon.useEffect(() => {
        if (phase === 1) throw setupFailure;
      }, [phase]);
      return undefined;
    }
    const scheduledRoot = Behavon.createModel(ScheduledFailure, undefined);
    expect(await captureScheduledFailure(() => fail?.())).toBe(setupFailure);
    expectReleased(scheduledRoot as object, ScheduledFailure);
  });
});

describe("retained Model operation terminal graph release", () => {
  it("releases a consumer's state setter and its useModel setter when the consumer is disposed", async () => {
    let stateSetter: StateSetter<number> | undefined;
    let modelSetter: StateSetter<number> | undefined;
    let renderCount = 0;

    function Child(input: number): number {
      return input;
    }
    const child = Behavon.createModel(Child, 0);
    function Model(): undefined {
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      renderCount += 1;
      const [, setState] = Behavon.useState(0);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe retains a Hook result or records synchronous evaluation behavior
      [, modelSetter] = Behavon.useModel(child);
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      stateSetter = setState;
      return undefined;
    }

    const root = Behavon.createModel(Model, undefined);
    const firstStateSetter = stateSetter as StateSetter<number>;
    expect(inspectRetainedOperationForTests(firstStateSetter).cell).toBeDefined();
    firstStateSetter(1);
    await waitFor(() => renderCount === 2);
    expect(stateSetter).toBe(firstStateSetter);

    root.dispose();
    expectRetainedOperationReleased(firstStateSetter, "stateSetter");
    expect(() => firstStateSetter(2)).not.toThrow();
    // The useModel setter belonged to the consumer's relation with the child, which ended with the consumer.
    const modelTarget = inspectRetainedOperationForTests(modelSetter as Function);
    expect(modelTarget.kind).toBe("modelInputSetter");
    expect(modelTarget.instance).toBeUndefined();
    expect(() => modelSetter?.(2)).toThrow(/input setter is not bound/);

    function CrossOwner(): undefined {
      firstStateSetter(3);
      return undefined;
    }
    expect(() => Behavon.createModel(CrossOwner, undefined)).toThrow(
      /useState setter for target Model#\d+ cannot be called while evaluating source Model#\d+/,
    );
    child.dispose();
    expect(() => modelSetter?.(3)).toThrow(/input setter is not bound/);
  });

  it("detaches an externally retained listener after normal disposal and cleanup failure", () => {
    const cleanupFailure = new Error("unsubscribe failed");

    function createSubscribingModel(failCleanup: boolean) {
      let listener: (() => void) | undefined;
      let snapshotReads = 0;
      let unsubscribed = 0;

      function Model(): undefined {
        Behavon.useSyncExternalStore(
          (nextListener) => {
            listener = nextListener;
            return () => {
              unsubscribed += 1;
              if (failCleanup) throw cleanupFailure;
            };
          },
          () => {
            // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
            snapshotReads += 1;
            return 0;
          },
        );
        return undefined;
      }

      const root = Behavon.createModel(Model, undefined);
      return {
        root,
        retained: listener as () => void,
        reads: () => snapshotReads,
        unsubscribed: () => unsubscribed,
      };
    }

    const normal = createSubscribingModel(false);
    expect(inspectRetainedOperationForTests(normal.retained).cell).toBeDefined();
    normal.root.dispose();
    expect(normal.unsubscribed()).toBe(1);
    expectRetainedOperationReleased(normal.retained, "externalStoreListener");
    const readsAfterNormalDispose = normal.reads();
    normal.retained();
    expect(normal.reads()).toBe(readsAfterNormalDispose);

    const failing = createSubscribingModel(true);
    expect(inspectRetainedOperationForTests(failing.retained).cell).toBeDefined();
    expect(() => failing.root.dispose()).toThrow(cleanupFailure);
    expect(failing.unsubscribed()).toBe(1);
    expectRetainedOperationReleased(failing.retained, "externalStoreListener");
    const readsAfterFailingDispose = failing.reads();
    failing.retained();
    expect(failing.reads()).toBe(readsAfterFailingDispose);
  });

  it("detaches operations escaped from failed construction and subscribe failure", () => {
    const constructionFailure = new Error("construction failed after setter escaped");
    let escapedSetter: StateSetter<{ payload: boolean }> | undefined;
    function BrokenConstruction(): never {
      const [, setValue] = Behavon.useState({ payload: true });
      // eslint-disable-next-line behavon-hooks/evaluation-purity -- test-only probe records evaluation or dispatch behavior outside supported authoring
      escapedSetter = setValue;
      throw constructionFailure;
    }
    expect(() => Behavon.createModel(BrokenConstruction, undefined)).toThrow(constructionFailure);
    expectRetainedOperationReleased(escapedSetter as Function, "stateSetter");

    const subscribeFailure = new Error("subscribe failed after listener escaped");
    let escapedListener: (() => void) | undefined;
    function BrokenSubscription(): undefined {
      Behavon.useSyncExternalStore(
        (listener) => {
          escapedListener = listener;
          throw subscribeFailure;
        },
        () => ({ payload: true }),
      );
      return undefined;
    }
    expect(() => Behavon.createModel(BrokenSubscription, undefined)).toThrow(subscribeFailure);
    expectRetainedOperationReleased(escapedListener as Function, "externalStoreListener");
    expect(() => escapedListener?.()).not.toThrow();
  });
});

describe("REVIEW-181: a long-lived TransactionId does not retain disposed Model instances", () => {
  interface TransactionPort {
    readonly open: Signal;
    readonly commit: Signal;
    readonly rollback: Signal;
  }
  const transactionPort = Behavon.createPort<TransactionPort>({
    open: Behavon.SignalType(),
    commit: Behavon.SignalType(),
    rollback: Behavon.SignalType(),
  });
  const stateIds = Behavon.createId({ value: Behavon.StateType<number>() });
  // Module-lifetime id shared by every Model below, the way a module-level constant would be.
  const sharedId = Behavon.createId();

  const TransactionModel: Model<undefined, number, TransactionPort> = () => {
    const [value] = Behavon.useLabelState(stateIds.value, 0);
    const open = Behavon.useCallback(() => {
      Behavon.transaction.start(sharedId, [stateIds.value]);
      Behavon.transaction.run(sharedId, ({ set }) => set(stateIds.value, 1));
    }, []);
    const commit = Behavon.useCallback(() => Behavon.transaction.commit(sharedId), []);
    const rollback = Behavon.useCallback(() => Behavon.transaction.rollback(sharedId), []);
    Behavon.useSignal(transactionPort, "open", open);
    Behavon.useExport(transactionPort, "open");
    Behavon.useSignal(transactionPort, "commit", commit);
    Behavon.useExport(transactionPort, "commit");
    Behavon.useSignal(transactionPort, "rollback", rollback);
    Behavon.useExport(transactionPort, "rollback");
    return value;
  };

  // Everything reachable from the id's record through own properties, array items, and Set/Map members.
  function reachableFromIdRecord(): Set<unknown> {
    const seen = new Set<unknown>();
    const pending: unknown[] = [readTransactionIdentityRecord(sharedId)];
    while (pending.length > 0) {
      const value = pending.pop();
      if ((typeof value !== "object" && typeof value !== "function") || value === null || seen.has(value)) continue;
      seen.add(value);
      if (value instanceof Map) for (const [key, item] of value) pending.push(key, item);
      else if (value instanceof Set) for (const item of value) pending.push(item);
      for (const key of Reflect.ownKeys(value)) {
        const property = Object.getOwnPropertyDescriptor(value, key);
        if (property !== undefined && "value" in property) pending.push(property.value);
      }
    }
    return seen;
  }

  it.each(["commit", "rollback", "left open"] as const)(
    "drops the instance from the id after the transaction ends by %s and the Model is disposed",
    (ending) => {
      const model = Behavon.createModel(TransactionModel, undefined);
      const instance = inspectModelInstanceForTests(model as object);
      model.open();
      expect(reachableFromIdRecord().has(instance)).toBe(true);
      if (ending === "commit") model.commit();
      if (ending === "rollback") model.rollback();
      model.dispose();
      expect(reachableFromIdRecord().has(instance)).toBe(false);
    },
  );

  it("keeps the id record bounded when many short-lived Models use the same id", () => {
    const sizeOfRecord = (): number => {
      const record = readTransactionIdentityRecord(sharedId);
      return Array.isArray(record) ? record.length : record === undefined ? 0 : 1;
    };
    const live = Behavon.createModel(TransactionModel, undefined);
    live.open();
    live.commit();
    for (let index = 0; index < 20; index += 1) {
      const model = Behavon.createModel(TransactionModel, undefined);
      model.open();
      model.commit();
      model.dispose();
    }
    expect(sizeOfRecord()).toBeLessThanOrEqual(2);
    expect(() => live.open()).toThrow(/cannot reuse a TransactionId in the same Model instance/);
    live.dispose();
  });
});
