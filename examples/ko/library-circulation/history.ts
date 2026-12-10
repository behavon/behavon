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
 * 한 번의 Library transaction 동안 각 업무 Model이 남긴 변경을 모읍니다.
 * transaction이 실패하면 버리고, 성공하면 HistoryModel에 하나의 항목으로 넘깁니다.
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
 * 작업 이력을 쌓고 Undo/Redo를 실행합니다.
 * Undo와 Redo는 각자 하나의 transaction 안에서 모든 대상 Model의 상태를 함께 되돌리거나 다시 적용합니다.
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
