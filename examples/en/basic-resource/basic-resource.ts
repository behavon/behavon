import Behavon, {
  ResourceActionSupersededError,
  type Model,
  type ResourceAbortSignal,
  type ResourceClosedBy,
  type ResourcePhase,
  type Signal,
  type SnapshotRootId,
} from "behavon";

interface SteppedHandle {
  runTask(label: string, signal: ResourceAbortSignal): Promise<string>;
  closeHandle(): Promise<void>;
  abortHandle(): void;
}

/** Deterministic manual controller so tests and interactive UI step through every Resource phase without timers. */
export interface ManualResourceHarness {
  readonly driverEvents: readonly string[];
  startOpen(signal: ResourceAbortSignal): Promise<SteppedHandle>;
  finishOpen(): boolean;
  finishTask(): boolean;
  finishClose(): boolean;
}

export function createManualResourceHarness(): ManualResourceHarness {
  const events: string[] = [];
  let resolveOpen: (() => void) | undefined;
  const pendingTasks: Array<() => void> = [];
  let resolveClose: (() => void) | undefined;

  return {
    driverEvents: events,
    startOpen(signal: ResourceAbortSignal) {
      events.push("driver:open-start");
      return new Promise<SteppedHandle>((resolve, reject) => {
        signal.addEventListener(
          "abort",
          () => {
            resolveOpen = undefined;
            reject(signal.reason ?? new Error("open aborted"));
          },
          { once: true },
        );
        resolveOpen = () => {
          resolveOpen = undefined;
          events.push("driver:open-done");
          resolve({
            runTask(label, actionSignal) {
              events.push(`driver:task-start(${label})`);
              return new Promise<string>((answer, fail) => {
                const finish = () => {
                  const index = pendingTasks.indexOf(finish);
                  if (index !== -1) pendingTasks.splice(index, 1);
                  events.push(`driver:task-done(${label})`);
                  answer(`done:${label}`);
                };
                actionSignal.addEventListener(
                  "abort",
                  () => {
                    const index = pendingTasks.indexOf(finish);
                    if (index !== -1) pendingTasks.splice(index, 1);
                    fail(actionSignal.reason ?? new Error("task aborted"));
                  },
                  { once: true },
                );
                pendingTasks.push(finish);
              });
            },
            closeHandle() {
              events.push("driver:close-start");
              return new Promise<void>((done) => {
                resolveClose = () => {
                  resolveClose = undefined;
                  events.push("driver:close-done");
                  done();
                };
              });
            },
            abortHandle() {
              pendingTasks.length = 0;
              resolveClose = undefined;
              events.push("driver:abort");
            },
          });
        };
      });
    },
    finishOpen() {
      if (resolveOpen === undefined) return false;
      resolveOpen();
      return true;
    },
    finishTask() {
      const oldest = pendingTasks[0];
      if (oldest === undefined) return false;
      oldest();
      return true;
    },
    finishClose() {
      if (resolveClose === undefined) return false;
      resolveClose();
      return true;
    },
  };
}

export const SteppedSession = Behavon.createResource({
  open: ({ input, signal }: { input: ManualResourceHarness; signal: ResourceAbortSignal }) =>
    input.startOpen(signal),
  close: ({
    resource,
  }: {
    resource: SteppedHandle;
    reason: string | undefined;
  }) => resource.closeHandle(),
  abort: ({
    resource,
  }: {
    resource: SteppedHandle | undefined;
    reason: string | undefined;
  }) => {
    resource?.abortHandle();
  },
  actions: {
    execute: (
      { resource, signal }: { resource: SteppedHandle; signal: ResourceAbortSignal },
      label: string,
    ) => resource.runTask(label, signal),
  },
});

export type ActionOutcome = "idle" | "running" | "resolved" | "superseded" | "failed";

export interface BasicResourceView {
  readonly phase: ResourcePhase;
  readonly closedBy: ResourceClosedBy | undefined;
  readonly reason: string | undefined;
  readonly actionOutcome: ActionOutcome;
  readonly actionDetail: string;
}

export interface BasicResourcePort {
  view: SnapshotRootId<BasicResourceView>;
  requestOpen: Signal;
  completeOpen: Signal;
  startAction: Signal<[label: string]>;
  completeAction: Signal;
  requestClose: Signal;
  completeClose: Signal;
  requestAbort: Signal;
}

const basicResourcePort = Behavon.createPort<BasicResourcePort>({
  view: Behavon.SnapshotType(),
  requestOpen: Behavon.SignalType(),
  completeOpen: Behavon.SignalType(),
  startAction: Behavon.SignalType(),
  completeAction: Behavon.SignalType(),
  requestClose: Behavon.SignalType(),
  completeClose: Behavon.SignalType(),
  requestAbort: Behavon.SignalType(),
});

/** Steps deterministically through `useResource` phases, `close` action draining, and `abort` superseding. */
export const BasicResourceDemo: Model<ManualResourceHarness, ResourcePhase, BasicResourcePort> = (
  harness,
) => {
  const viewId = Behavon.useExport(basicResourcePort, "view");
  const [snapshot, session] = Behavon.useResource(SteppedSession, harness);
  const [actionState, setActionState] = Behavon.useState<{
    readonly outcome: ActionOutcome;
    readonly detail: string;
  }>({ outcome: "idle", detail: "-" });
  const [, publish] = Behavon.useSnapshot(viewId);

  Behavon.useEffect(() => {
    publish({
      phase: snapshot.phase,
      closedBy: snapshot.phase === "closed" ? snapshot.closedBy : undefined,
      reason: snapshot.phase === "closed" ? snapshot.reason : undefined,
      actionOutcome: actionState.outcome,
      actionDetail: actionState.detail,
    });
  }, [actionState, publish, snapshot]);

  const requestOpen = Behavon.useCallback(() => {
    session.open();
  }, [session]);
  Behavon.useSignal(basicResourcePort, "requestOpen", requestOpen);
  Behavon.useExport(basicResourcePort, "requestOpen");

  const completeOpen = Behavon.useCallback(() => {
    harness.finishOpen();
  }, [harness]);
  Behavon.useSignal(basicResourcePort, "completeOpen", completeOpen);
  Behavon.useExport(basicResourcePort, "completeOpen");

  const startAction = Behavon.useCallback(async (label: string) => {
    if (snapshot.phase !== "open") return;
    setActionState({ outcome: "running", detail: label });
    try {
      const value = await session.execute(label);
      setActionState({ outcome: "resolved", detail: value });
    } catch (error) {
      if (error instanceof ResourceActionSupersededError) {
        setActionState({ outcome: "superseded", detail: error.name });
        return;
      }
      setActionState({
        outcome: "failed",
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }, [session, setActionState, snapshot.phase]);
  Behavon.useSignal(basicResourcePort, "startAction", startAction);
  Behavon.useExport(basicResourcePort, "startAction");

  const completeAction = Behavon.useCallback(() => {
    harness.finishTask();
  }, [harness]);
  Behavon.useSignal(basicResourcePort, "completeAction", completeAction);
  Behavon.useExport(basicResourcePort, "completeAction");

  const requestClose = Behavon.useCallback(() => {
    session.close("graceful");
  }, [session]);
  Behavon.useSignal(basicResourcePort, "requestClose", requestClose);
  Behavon.useExport(basicResourcePort, "requestClose");

  const completeClose = Behavon.useCallback(() => {
    harness.finishClose();
  }, [harness]);
  Behavon.useSignal(basicResourcePort, "completeClose", completeClose);
  Behavon.useExport(basicResourcePort, "completeClose");

  const requestAbort = Behavon.useCallback(() => {
    session.abort("forced");
  }, [session]);
  Behavon.useSignal(basicResourcePort, "requestAbort", requestAbort);
  Behavon.useExport(basicResourcePort, "requestAbort");

  return snapshot.phase;
};
