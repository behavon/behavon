import Behavon, {
  type Model,
  type Signal,
  type Slot,
  type SnapshotRootId,
} from "behavon";

export interface VersionEntry {
  readonly version: number;
  readonly content: string;
}

export interface VersioningInput {
  readonly docId: string;
  readonly initialContent: string;
}

export interface VersioningState {
  readonly docId: string;
  readonly currentVersion: number;
  readonly history: readonly VersionEntry[];
}

export interface VersioningPort {
  view: SnapshotRootId<VersioningState>;
  record: Signal<[content: string]>;
  recordSlot: Slot<[content: string]>;
  withVersion: Signal<[version: number, onFound: (entry: VersionEntry) => void]>;
}

export const versioningPort = Behavon.createPort<VersioningPort>({
  view: Behavon.SnapshotType(),
  record: Behavon.SignalType(),
  recordSlot: Behavon.SlotType(),
  withVersion: Behavon.SignalType(),
});

/**
 * Subject 2: Versioning and history concern only.
 * Knows nothing about editing buffers or read-only locks.
 */
export const VersioningSubject: Model<VersioningInput, VersioningState, VersioningPort> = (input) => {
  const viewId = Behavon.useExport(versioningPort, "view");
  const initialHistory: readonly VersionEntry[] = [
    { version: 1, content: input.initialContent },
  ];
  const [history, setHistory] = Behavon.useState<readonly VersionEntry[]>(initialHistory);
  const historyRef = Behavon.useMutable<readonly VersionEntry[]>(initialHistory);

  const state: VersioningState = Behavon.useMemo(
    () => ({
      docId: input.docId,
      currentVersion: history[history.length - 1]?.version ?? 0,
      history,
    }),
    [input.docId, history],
  );

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish(state);
  }, [state, publish]);

  const appendVersion = Behavon.useCallback(
    (content: string) => {
      const current = historyRef.get();
      const next = [...current, { version: current.length + 1, content }];
      historyRef.set(next);
      setHistory(next);
    },
    [historyRef, setHistory],
  );

  Behavon.useSignal(versioningPort, "record", appendVersion);
  Behavon.useExport(versioningPort, "record");

  Behavon.useSlot(versioningPort, "recordSlot", appendVersion);

  const withVersion = Behavon.useCallback(
    (version: number, onFound: (entry: VersionEntry) => void) => {
      const target = historyRef.get().find((entry) => entry.version === version);
      if (target !== undefined) {
        onFound(target);
      }
    },
    [historyRef],
  );
  Behavon.useSignal(versioningPort, "withVersion", withVersion);
  Behavon.useExport(versioningPort, "withVersion");

  return state;
};
