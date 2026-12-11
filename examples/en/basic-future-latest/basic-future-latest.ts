import Behavon, {
  FutureCancellationError,
  type FutureAbortSignal,
  type FutureCancellationKind,
  type FutureSnapshot,
  type Model,
  type Signal,
  type SnapshotRootId,
} from "behavon";

export type TaskName = "A" | "B";

export interface ManualRunStatus {
  readonly id: number;
  readonly task: TaskName;
  readonly phase: "running" | "resolved" | "aborted" | "late-rejected";
  readonly signalAborted: boolean;
  readonly cancellationKind: FutureCancellationKind | undefined;
}

export interface ManualFutureDriver {
  execute(task: TaskName, signal: FutureAbortSignal): Promise<string>;
  resolveTask(task: TaskName): boolean;
  rejectCancelledLate(): boolean;
  runs(): readonly ManualRunStatus[];
  subscribe(listener: () => void): () => void;
}

interface PendingManualRun {
  readonly id: number;
  readonly task: TaskName;
  readonly signal: FutureAbortSignal;
  readonly resolve: (value: string) => void;
  readonly reject: (reason: unknown) => void;
  phase: ManualRunStatus["phase"];
  cancellationKind: FutureCancellationKind | undefined;
}

export function createManualFutureDriver(): ManualFutureDriver {
  const listeners = new Set<() => void>();
  const records: PendingManualRun[] = [];
  let nextId = 1;
  let snapshot: readonly ManualRunStatus[] = [];

  const refresh = () => {
    snapshot = records.map((item) => ({
      id: item.id,
      task: item.task,
      phase: item.phase,
      signalAborted: item.signal.aborted,
      cancellationKind: item.cancellationKind,
    }));
    for (const listener of listeners) listener();
  };

  const settledPromises = new Set<number>();

  return {
    execute(task, signal) {
      return new Promise<string>((resolve, reject) => {
        const record: PendingManualRun = {
          id: nextId,
          task,
          signal,
          resolve,
          reject,
          phase: "running",
          cancellationKind: undefined,
        };
        nextId += 1;
        records.push(record);
        signal.addEventListener(
          "abort",
          () => {
            if (record.phase === "running") record.phase = "aborted";
            record.cancellationKind =
              signal.reason instanceof FutureCancellationError ? signal.reason.kind : undefined;
            refresh();
          },
          { once: true },
        );
        refresh();
      });
    },
    resolveTask(task) {
      const target = [...records].reverse().find(
        (item) =>
          item.task === task &&
          !settledPromises.has(item.id) &&
          (item.phase === "running" || item.phase === "aborted"),
      );
      if (target === undefined) return false;
      const value = `${target.task}#${target.id}`;
      settledPromises.add(target.id);
      if (target.phase === "running") target.phase = "resolved";
      target.resolve(value);
      refresh();
      return true;
    },
    rejectCancelledLate() {
      const cancelled = [...records].reverse().find(
        (item) => item.phase === "aborted" && !settledPromises.has(item.id),
      );
      if (cancelled === undefined) return false;
      settledPromises.add(cancelled.id);
      cancelled.phase = "late-rejected";
      cancelled.reject(new Error(`late failure from ${cancelled.task}#${cancelled.id}`));
      refresh();
      return true;
    },
    runs() {
      return snapshot;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export interface BasicFutureLatestViewData {
  readonly snapshot: FutureSnapshot<string>;
  readonly runs: readonly ManualRunStatus[];
  readonly events: readonly string[];
  readonly lateRejections: readonly string[];
}

export interface BasicFutureLatestPort {
  view: SnapshotRootId<BasicFutureLatestViewData>;
  requestA: Signal;
  requestB: Signal;
  resolveA: Signal;
  resolveB: Signal;
  abortActive: Signal;
  rejectCancelledLate: Signal;
}

const latestPort = Behavon.createPort<BasicFutureLatestPort>({
  view: Behavon.SnapshotType(),
  requestA: Behavon.SignalType(),
  requestB: Behavon.SignalType(),
  resolveA: Behavon.SignalType(),
  resolveB: Behavon.SignalType(),
  abortActive: Behavon.SignalType(),
  rejectCancelledLate: Behavon.SignalType(),
});

export const BasicFutureLatest: Model<ManualFutureDriver, FutureSnapshot<string>, BasicFutureLatestPort> = (
  driver,
) => {
  const viewId = Behavon.useExport(latestPort, "view");
  const runs = Behavon.useSyncExternalStore(driver.subscribe, driver.runs);
  const [events, setEvents] = Behavon.useState<readonly string[]>([]);
  const [lateRejections, setLateRejections] = Behavon.useState<readonly string[]>([]);

  const future = Behavon.useFuture(
    (task: TaskName, { signal }) => driver.execute(task, signal),
    { concurrency: "latest" },
  );
  const snapshot = future.snapshot();

  Behavon.useEffect(() => {
    const offPending = future.pending.subscribe(({ input }) => {
      setEvents((prev) => [...prev, `pending:${input}`]);
    });
    const offFulfilled = future.fulfilled.subscribe(({ input, value }) => {
      setEvents((prev) => [...prev, `fulfilled:${input}=${value}`]);
    });
    const offRejected = future.rejected.subscribe(({ input, reason }) => {
      const detail =
        reason instanceof FutureCancellationError
          ? `cancelled(${reason.kind})`
          : reason instanceof Error
            ? reason.message
            : String(reason);
      setEvents((prev) => [...prev, `rejected:${input}:${detail}`]);
    });
    const offDiagnostics = Behavon.futureDiagnostics.subscribe((diagnostic) => {
      const message = diagnostic.error instanceof Error ? diagnostic.error.message : String(diagnostic.error);
      setLateRejections((prev) => [
        ...prev,
        `${diagnostic.type}:${String(diagnostic.input)}(${diagnostic.cancellation.kind}):${message}`,
      ]);
    });
    return () => {
      offPending();
      offFulfilled();
      offRejected();
      offDiagnostics();
    };
  }, [future, setEvents, setLateRejections]);

  const view = Behavon.useMemo<BasicFutureLatestViewData>(
    () => ({ snapshot, runs, events, lateRejections }),
    [events, lateRejections, runs, snapshot],
  );
  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish(view);
  }, [publish, view]);

  const requestA = Behavon.useCallback(() => {
    future.start("A").catch(() => undefined);
  }, [future]);
  Behavon.useSignal(latestPort, "requestA", requestA);
  Behavon.useExport(latestPort, "requestA");

  const requestB = Behavon.useCallback(() => {
    future.start("B").catch(() => undefined);
  }, [future]);
  Behavon.useSignal(latestPort, "requestB", requestB);
  Behavon.useExport(latestPort, "requestB");

  const resolveA = Behavon.useCallback(() => {
    driver.resolveTask("A");
  }, [driver]);
  Behavon.useSignal(latestPort, "resolveA", resolveA);
  Behavon.useExport(latestPort, "resolveA");

  const resolveB = Behavon.useCallback(() => {
    driver.resolveTask("B");
  }, [driver]);
  Behavon.useSignal(latestPort, "resolveB", resolveB);
  Behavon.useExport(latestPort, "resolveB");

  const abortActive = Behavon.useCallback(() => {
    future.abort("user-cancelled");
  }, [future]);
  Behavon.useSignal(latestPort, "abortActive", abortActive);
  Behavon.useExport(latestPort, "abortActive");

  const rejectCancelledLate = Behavon.useCallback(() => {
    driver.rejectCancelledLate();
  }, [driver]);
  Behavon.useSignal(latestPort, "rejectCancelledLate", rejectCancelledLate);
  Behavon.useExport(latestPort, "rejectCancelledLate");

  return snapshot;
};
