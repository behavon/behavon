import Behavon, {
  type Model,
  type Signal,
  type SnapshotRootId,
} from "behavon";

export interface ReadOnlyInput {
  readonly docId: string;
  readonly initialLocked?: boolean;
}

export interface ReadOnlyState {
  readonly docId: string;
  readonly locked: boolean;
  readonly blockedActions: readonly string[];
}

export interface ReadOnlyPort {
  view: SnapshotRootId<ReadOnlyState>;
  lock: Signal;
  unlock: Signal;
  recordBlocked: Signal<[action: string]>;
  guard: Signal<[action: string, onAllowed: () => void]>;
}

export const readOnlyPort = Behavon.createPort<ReadOnlyPort>({
  view: Behavon.SnapshotType(),
  lock: Behavon.SignalType(),
  unlock: Behavon.SignalType(),
  recordBlocked: Behavon.SignalType(),
  guard: Behavon.SignalType(),
});

/**
 * Subject 3: Read-only access restriction concern only.
 * Knows nothing about document text or version history.
 */
export const ReadOnlySubject: Model<ReadOnlyInput, ReadOnlyState, ReadOnlyPort> = (input) => {
  const viewId = Behavon.useExport(readOnlyPort, "view");
  const initialLocked = input.initialLocked ?? false;
  const [locked, setLocked] = Behavon.useState(initialLocked);
  const [blockedActions, setBlockedActions] = Behavon.useState<readonly string[]>([]);
  const lockedRef = Behavon.useMutable(initialLocked);

  const state: ReadOnlyState = Behavon.useMemo(
    () => ({
      docId: input.docId,
      locked,
      blockedActions,
    }),
    [input.docId, locked, blockedActions],
  );

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish(state);
  }, [state, publish]);

  const lock = Behavon.useCallback(() => {
    lockedRef.set(true);
    setLocked(true);
  }, [lockedRef, setLocked]);
  Behavon.useSignal(readOnlyPort, "lock", lock);
  Behavon.useExport(readOnlyPort, "lock");

  const unlock = Behavon.useCallback(() => {
    lockedRef.set(false);
    setLocked(false);
  }, [lockedRef, setLocked]);
  Behavon.useSignal(readOnlyPort, "unlock", unlock);
  Behavon.useExport(readOnlyPort, "unlock");

  const recordBlocked = Behavon.useCallback(
    (action: string) => setBlockedActions((prev) => [...prev, action]),
    [setBlockedActions],
  );
  Behavon.useSignal(readOnlyPort, "recordBlocked", recordBlocked);
  Behavon.useExport(readOnlyPort, "recordBlocked");

  const guard = Behavon.useCallback(
    (action: string, onAllowed: () => void) => {
      if (lockedRef.get()) {
        setBlockedActions((prev) => [...prev, action]);
        return;
      }
      onAllowed();
    },
    [lockedRef, setBlockedActions],
  );
  Behavon.useSignal(readOnlyPort, "guard", guard);
  Behavon.useExport(readOnlyPort, "guard");

  return state;
};
