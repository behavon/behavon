import Behavon, { type Model, type Signal, type SnapshotRootId } from "behavon";
import { BorrowLimitExceededError, LibraryError } from "./errors";
import type { HistoryRecorder } from "./history";

export interface MemberView {
  readonly id: string;
  readonly name: string;
  readonly maxLoans: number;
  readonly borrowedBookIds: readonly string[];
}

export interface MemberPort {
  view: SnapshotRootId<MemberView>;
  addLoan: Signal<[bookId: string]>;
  removeLoan: Signal<[bookId: string]>;
  restore: Signal<[borrowedBookIds: readonly string[]]>;
}

const memberPort = Behavon.createPort<MemberPort>({
  view: Behavon.SnapshotType(),
  addLoan: Behavon.SignalType(),
  removeLoan: Behavon.SignalType(),
  restore: Behavon.SignalType(),
});

const states = Behavon.createId({
  borrowedBookIds: Behavon.StateType<readonly string[]>(),
});

export interface MemberInput {
  readonly id: string;
  readonly name: string;
  readonly maxLoans?: number;
  readonly recorder?: HistoryRecorder;
}

const DEFAULT_MAX_LOANS = 2;

/**
 * Manages one member's active loans and borrow limit.
 */
export const MemberModel: Model<MemberInput, number, MemberPort> = (input) => {
  const { id, name, maxLoans = DEFAULT_MAX_LOANS, recorder } = input;
  const viewId = Behavon.useExport(memberPort, "view");
  const [borrowedBookIds] = Behavon.useLabelState(states.borrowedBookIds, []);

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish({ id, name, maxLoans, borrowedBookIds });
  }, [borrowedBookIds, id, maxLoans, name, publish]);

  const restore = Behavon.useCallback((next: readonly string[]) => {
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, [states.borrowedBookIds]);
    Behavon.transaction.run(txId, ({ set }) => set(states.borrowedBookIds, next));
    Behavon.transaction.commit(txId);
  }, []);
  Behavon.useSignal(memberPort, "restore", restore);
  Behavon.useExport(memberPort, "restore");

  const recordChange = Behavon.useCallback((before: readonly string[], after: readonly string[]) => {
    recorder?.record({
      target: `member:${id}`,
      undo: () => restore(before),
      redo: () => restore(after),
    });
  }, [id, recorder, restore]);

  const addLoan = Behavon.useCallback((bookId: string) => {
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, [states.borrowedBookIds]);
    Behavon.transaction.run(txId, ({ get, set }) => {
      const current = get(states.borrowedBookIds);
      if (current.includes(bookId)) {
        throw new LibraryError(`Member ${id} already borrowed book ${bookId}`);
      }
      if (current.length >= maxLoans) {
        throw new BorrowLimitExceededError(id, maxLoans);
      }
      const next = [...current, bookId];
      set(states.borrowedBookIds, next);
      recordChange(current, next);
    });
    Behavon.transaction.commit(txId);
  }, [id, maxLoans, recordChange]);
  Behavon.useSignal(memberPort, "addLoan", addLoan);
  Behavon.useExport(memberPort, "addLoan");

  const removeLoan = Behavon.useCallback((bookId: string) => {
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, [states.borrowedBookIds]);
    Behavon.transaction.run(txId, ({ get, set }) => {
      const current = get(states.borrowedBookIds);
      if (!current.includes(bookId)) {
        throw new LibraryError(`Member ${id} has not borrowed book ${bookId}`);
      }
      const next = current.filter((item) => item !== bookId);
      set(states.borrowedBookIds, next);
      recordChange(current, next);
    });
    Behavon.transaction.commit(txId);
  }, [id, recordChange]);
  Behavon.useSignal(memberPort, "removeLoan", removeLoan);
  Behavon.useExport(memberPort, "removeLoan");

  return borrowedBookIds.length;
};
