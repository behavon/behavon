import Behavon, { type Model, type Signal, type SnapshotRootId } from "behavon";

export interface BalancePair {
  readonly left: number;
  readonly right: number;
}

export interface CommittedHistoryEntry {
  readonly before: BalancePair;
  readonly after: BalancePair;
}

export interface BasicTransactionViewData {
  readonly left: number;
  readonly right: number;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly undoDepth: number;
  readonly redoDepth: number;
  readonly lastOutcome: string;
}

const walletStates = Behavon.createId({
  left: Behavon.StateType<number>(),
  right: Behavon.StateType<number>(),
  undoStack: Behavon.StateType<readonly CommittedHistoryEntry[]>(),
  redoStack: Behavon.StateType<readonly CommittedHistoryEntry[]>(),
  lastOutcome: Behavon.StateType<string>(),
});

const allLockedStates = [
  walletStates.left,
  walletStates.right,
  walletStates.undoStack,
  walletStates.redoStack,
  walletStates.lastOutcome,
] as const;

export interface BasicTransactionPort {
  view: SnapshotRootId<BasicTransactionViewData>;
  move: Signal<[amount: number]>;
  undo: Signal;
  redo: Signal;
}

const transactionPort = Behavon.createPort<BasicTransactionPort>({
  view: Behavon.SnapshotType(),
  move: Behavon.SignalType(),
  undo: Behavon.SignalType(),
  redo: Behavon.SignalType(),
});

export const BasicTransaction: Model<number, BalancePair, BasicTransactionPort> = (initialLeft) => {
  const viewId = Behavon.useExport(transactionPort, "view");
  const [left] = Behavon.useLabelState(walletStates.left, initialLeft);
  const [right] = Behavon.useLabelState(walletStates.right, 0);
  const [undoStack] = Behavon.useLabelState<readonly CommittedHistoryEntry[]>(walletStates.undoStack, []);
  const [redoStack] = Behavon.useLabelState<readonly CommittedHistoryEntry[]>(walletStates.redoStack, []);
  const [lastOutcome] = Behavon.useLabelState(walletStates.lastOutcome, "initial");

  const view = Behavon.useMemo<BasicTransactionViewData>(
    () => ({
      left,
      right,
      canUndo: undoStack.length > 0,
      canRedo: redoStack.length > 0,
      undoDepth: undoStack.length,
      redoDepth: redoStack.length,
      lastOutcome,
    }),
    [lastOutcome, left, redoStack.length, right, undoStack.length],
  );
  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish(view);
  }, [publish, view]);

  const move = Behavon.useCallback((amount: number) => {
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, allLockedStates);
    const staged = Behavon.transaction.run(txId, ({ get, set }) => {
      const before: BalancePair = { left: get(walletStates.left), right: get(walletStates.right) };
      set(walletStates.left, (prev) => prev - amount);
      set(walletStates.right, (prev) => prev + amount);
      // `get` inside `transaction.run` immediately sees the uncommitted writes above.
      const nextLeft = get(walletStates.left);
      const nextRight = get(walletStates.right);
      if (nextLeft < 0) return { ok: false as const, nextLeft };
      const after: BalancePair = { left: nextLeft, right: nextRight };
      set(walletStates.undoStack, (prev) => [...prev, { before, after }]);
      set(walletStates.redoStack, []);
      set(walletStates.lastOutcome, `commit:${amount}`);
      return { ok: true as const, nextLeft };
    });

    if (staged.ok) {
      Behavon.transaction.commit(txId);
    } else {
      Behavon.transaction.rollback(txId);
      const noteTx = Behavon.createId();
      Behavon.transaction.start(noteTx, [walletStates.lastOutcome]);
      Behavon.transaction.run(noteTx, ({ set }) => {
        set(walletStates.lastOutcome, `rollback:${amount}(stagedLeft=${staged.nextLeft})`);
      });
      Behavon.transaction.commit(noteTx);
    }
  }, []);
  Behavon.useSignal(transactionPort, "move", move);
  Behavon.useExport(transactionPort, "move");

  const undo = Behavon.useCallback(() => {
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, allLockedStates);
    const applied = Behavon.transaction.run(txId, ({ get, set }) => {
      const stack = get(walletStates.undoStack);
      const entry = stack[stack.length - 1];
      if (entry === undefined) return false;
      set(walletStates.left, entry.before.left);
      set(walletStates.right, entry.before.right);
      set(walletStates.undoStack, stack.slice(0, -1));
      set(walletStates.redoStack, (prev) => [...prev, entry]);
      set(walletStates.lastOutcome, "undo");
      return true;
    });
    if (applied) Behavon.transaction.commit(txId);
    else Behavon.transaction.rollback(txId);
  }, []);
  Behavon.useSignal(transactionPort, "undo", undo);
  Behavon.useExport(transactionPort, "undo");

  const redo = Behavon.useCallback(() => {
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, allLockedStates);
    const applied = Behavon.transaction.run(txId, ({ get, set }) => {
      const stack = get(walletStates.redoStack);
      const entry = stack[stack.length - 1];
      if (entry === undefined) return false;
      set(walletStates.left, entry.after.left);
      set(walletStates.right, entry.after.right);
      set(walletStates.redoStack, stack.slice(0, -1));
      set(walletStates.undoStack, (prev) => [...prev, entry]);
      set(walletStates.lastOutcome, "redo");
      return true;
    });
    if (applied) Behavon.transaction.commit(txId);
    else Behavon.transaction.rollback(txId);
  }, []);
  Behavon.useSignal(transactionPort, "redo", redo);
  Behavon.useExport(transactionPort, "redo");

  return { left, right };
};
