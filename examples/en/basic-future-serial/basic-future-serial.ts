import Behavon, {
  FutureCancellationError,
  type FutureAbortSignal,
  type FutureSnapshot,
  type Model,
  type Signal,
  type SnapshotRootId,
} from "behavon";

export type SerialJobName = "A" | "B";

export interface SerialJobItem {
  readonly id: number;
  readonly name: SerialJobName;
  readonly state: "queued" | "running" | "done" | "cancelled";
}

export interface ManualSerialDriver {
  execute(label: string, signal: FutureAbortSignal): Promise<string>;
  resolveJob(name: SerialJobName): boolean;
  startedFactoryCalls(): readonly string[];
  subscribe(listener: () => void): () => void;
}

interface ActiveSerialCall {
  readonly label: string;
  readonly name: SerialJobName;
  readonly signal: FutureAbortSignal;
  readonly resolve: (value: string) => void;
  settled: boolean;
}

export function createManualSerialDriver(): ManualSerialDriver {
  const listeners = new Set<() => void>();
  const calls: ActiveSerialCall[] = [];
  let startedSnapshot: readonly string[] = [];

  const refresh = () => {
    startedSnapshot = calls.map((call) => call.label);
    for (const listener of listeners) listener();
  };

  return {
    execute(label, signal) {
      const name = (label.startsWith("B") ? "B" : "A") as SerialJobName;
      return new Promise<string>((resolve) => {
        const record: ActiveSerialCall = { label, name, signal, resolve, settled: false };
        calls.push(record);
        signal.addEventListener(
          "abort",
          () => {
            record.settled = true;
            refresh();
          },
          { once: true },
        );
        refresh();
      });
    },
    resolveJob(name) {
      const target = calls.find((call) => call.name === name && !call.settled && !call.signal.aborted);
      if (target === undefined) return false;
      target.settled = true;
      target.resolve(`${target.label}:ok`);
      refresh();
      return true;
    },
    startedFactoryCalls() {
      return startedSnapshot;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export interface BasicFutureSerialViewData {
  readonly snapshot: FutureSnapshot<string>;
  readonly queued: readonly string[];
  readonly started: readonly string[];
  readonly completed: readonly string[];
  readonly cancelled: readonly string[];
  readonly active: string | undefined;
}

export interface BasicFutureSerialPort {
  view: SnapshotRootId<BasicFutureSerialViewData>;
  enqueueA: Signal;
  enqueueB: Signal;
  resolveA: Signal;
  resolveB: Signal;
  abortCurrent: Signal;
}

const serialPort = Behavon.createPort<BasicFutureSerialPort>({
  view: Behavon.SnapshotType(),
  enqueueA: Behavon.SignalType(),
  enqueueB: Behavon.SignalType(),
  resolveA: Behavon.SignalType(),
  resolveB: Behavon.SignalType(),
  abortCurrent: Behavon.SignalType(),
});

interface SerialQueueRequest {
  readonly id: number;
  readonly name: SerialJobName;
  readonly label: string;
}

export const BasicFutureSerial: Model<ManualSerialDriver, FutureSnapshot<string>, BasicFutureSerialPort> = (
  driver,
) => {
  const viewId = Behavon.useExport(serialPort, "view");
  const started = Behavon.useSyncExternalStore(driver.subscribe, driver.startedFactoryCalls);
  const [items, setItems] = Behavon.useState<readonly SerialJobItem[]>([]);
  const nextId = Behavon.useMutable(1);

  const worker = Behavon.useFuture(
    (request: SerialQueueRequest, { signal }) => driver.execute(request.label, signal),
    { concurrency: "serial" },
  );
  const snapshot = worker.snapshot();

  Behavon.useEffect(() => {
    const mark = (id: number, state: SerialJobItem["state"]) => {
      setItems((prev) => prev.map((item) => (item.id === id ? { ...item, state } : item)));
    };
    const offPending = worker.pending.subscribe(({ input }) => mark(input.id, "running"));
    const offFulfilled = worker.fulfilled.subscribe(({ input }) => mark(input.id, "done"));
    const offRejected = worker.rejected.subscribe(({ input, reason }) => {
      if (reason instanceof FutureCancellationError) mark(input.id, "cancelled");
    });
    return () => {
      offPending();
      offFulfilled();
      offRejected();
    };
  }, [setItems, worker]);

  const view = Behavon.useMemo<BasicFutureSerialViewData>(() => {
    const labelOf = (item: SerialJobItem) => `${item.name}#${item.id}`;
    const runningItem = items.find((item) => item.state === "running");
    return {
      snapshot,
      queued: items.filter((item) => item.state === "queued").map(labelOf),
      started,
      completed: items.filter((item) => item.state === "done").map(labelOf),
      cancelled: items.filter((item) => item.state === "cancelled").map(labelOf),
      active: runningItem ? labelOf(runningItem) : undefined,
    };
  }, [items, snapshot, started]);

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish(view);
  }, [publish, view]);

  const enqueueJob = Behavon.useCallback(
    (name: SerialJobName) => {
      const id = nextId.get();
      nextId.set(id + 1);
      const label = `${name}#${id}`;
      setItems((prev) => [...prev, { id, name, state: "queued" }]);
      worker.start({ id, name, label }).catch(() => undefined);
    },
    [nextId, setItems, worker],
  );

  const enqueueA = Behavon.useCallback(() => enqueueJob("A"), [enqueueJob]);
  Behavon.useSignal(serialPort, "enqueueA", enqueueA);
  Behavon.useExport(serialPort, "enqueueA");

  const enqueueB = Behavon.useCallback(() => enqueueJob("B"), [enqueueJob]);
  Behavon.useSignal(serialPort, "enqueueB", enqueueB);
  Behavon.useExport(serialPort, "enqueueB");

  const resolveA = Behavon.useCallback(() => {
    driver.resolveJob("A");
  }, [driver]);
  Behavon.useSignal(serialPort, "resolveA", resolveA);
  Behavon.useExport(serialPort, "resolveA");

  const resolveB = Behavon.useCallback(() => {
    driver.resolveJob("B");
  }, [driver]);
  Behavon.useSignal(serialPort, "resolveB", resolveB);
  Behavon.useExport(serialPort, "resolveB");

  const abortCurrent = Behavon.useCallback(() => {
    worker.abort("skip-current");
  }, [worker]);
  Behavon.useSignal(serialPort, "abortCurrent", abortCurrent);
  Behavon.useExport(serialPort, "abortCurrent");

  return snapshot;
};
