import Behavon, { type Model, type Signal, type SnapshotRootId } from "behavon";

export interface HistoryChange {
  readonly target: string;
  readonly undo: () => void;
  readonly redo: () => void;
}

export interface HistoryRecorder {
  record(change: HistoryChange): void;
}

export interface HistoryCollector {
  readonly recorder: HistoryRecorder;
  begin(): void;
  finish(): readonly HistoryChange[];
  discard(): void;
}

/**
 * Collects changes emitted by domain Models during a single Library transaction.
 * Discarded on rollback, or committed as one entry to HistoryModel on success.
 */
export function createHistoryCollector(): HistoryCollector {
  let active: HistoryChange[] | null = null;
  const recorder: HistoryRecorder = {
    record(change) {
      if (active !== null) active.push(change);
    },
  };
  return {
    recorder,
    begin() {
      active = [];
    },
    finish() {
      const collected = active ?? [];
      active = null;
      return collected;
    },
    discard() {
      active = null;
    },
  };
}

interface HistoryEntry {
  readonly id: number;
  readonly label: string;
  readonly targets: readonly string[];
  readonly changes: readonly HistoryChange[];
}

interface HistoryState {
  readonly nextId: number;
  readonly undoStack: readonly HistoryEntry[];
  readonly redoStack: readonly HistoryEntry[];
}

export interface HistoryEntryView {
  readonly id: number;
  readonly label: string;
  readonly targets: readonly string[];
}

export interface HistoryView {
  readonly undoStack: readonly HistoryEntryView[];
  readonly redoStack: readonly HistoryEntryView[];
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}

export interface HistoryPort {
  view: SnapshotRootId<HistoryView>;
  record: Signal<[label: string, changes: readonly HistoryChange[]]>;
  undo: Signal;
  redo: Signal;
}

const historyPort = Behavon.createPort<HistoryPort>({
  view: Behavon.SnapshotType(),
  record: Behavon.SignalType(),
  undo: Behavon.SignalType(),
  redo: Behavon.SignalType(),
});

const states = Behavon.createId({
  history: Behavon.StateType<HistoryState>(),
});

const INITIAL_HISTORY: HistoryState = {
  nextId: 1,
  undoStack: [],
  redoStack: [],
};

function toEntryView(entry: HistoryEntry): HistoryEntryView {
  return { id: entry.id, label: entry.label, targets: entry.targets };
}

/**
 * Records committed operations and performs Undo/Redo.
 * Each Undo or Redo restores all participating Models atomically inside one transaction.
 */
export const HistoryModel: Model<undefined, number, HistoryPort> = () => {
  const viewId = Behavon.useExport(historyPort, "view");
  const [history] = Behavon.useLabelState(states.history, INITIAL_HISTORY);

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish({
      undoStack: history.undoStack.map(toEntryView),
      redoStack: history.redoStack.map(toEntryView),
      canUndo: history.undoStack.length > 0,
      canRedo: history.redoStack.length > 0,
    });
  }, [history, publish]);

  const record = Behavon.useCallback((label: string, changes: readonly HistoryChange[]) => {
    if (changes.length === 0) return;
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, [states.history]);
    Behavon.transaction.run(txId, ({ get, set }) => {
      const current = get(states.history);
      const entry: HistoryEntry = {
        id: current.nextId,
        label,
        targets: changes.map((change) => change.target),
        changes,
      };
      set(states.history, {
        nextId: current.nextId + 1,
        undoStack: [...current.undoStack, entry],
        redoStack: [],
      });
    });
    Behavon.transaction.commit(txId);
  }, []);
  Behavon.useSignal(historyPort, "record", record);
  Behavon.useExport(historyPort, "record");

  const undo = Behavon.useCallback(() => {
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, [states.history]);
    Behavon.transaction.run(txId, ({ get, set }) => {
      const current = get(states.history);
      if (current.undoStack.length === 0) return;
      const entry = current.undoStack[current.undoStack.length - 1];
      for (const change of entry.changes.toReversed()) {
        change.undo();
      }
      set(states.history, {
        nextId: current.nextId,
        undoStack: current.undoStack.slice(0, -1),
        redoStack: [...current.redoStack, entry],
      });
    });
    Behavon.transaction.commit(txId);
  }, []);
  Behavon.useSignal(historyPort, "undo", undo);
  Behavon.useExport(historyPort, "undo");

  const redo = Behavon.useCallback(() => {
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, [states.history]);
    Behavon.transaction.run(txId, ({ get, set }) => {
      const current = get(states.history);
      if (current.redoStack.length === 0) return;
      const entry = current.redoStack[current.redoStack.length - 1];
      for (const change of entry.changes) {
        change.redo();
      }
      set(states.history, {
        nextId: current.nextId,
        undoStack: [...current.undoStack, entry],
        redoStack: current.redoStack.slice(0, -1),
      });
    });
    Behavon.transaction.commit(txId);
  }, []);
  Behavon.useSignal(historyPort, "redo", redo);
  Behavon.useExport(historyPort, "redo");

  return history.undoStack.length;
};
