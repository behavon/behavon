import Behavon, { type Model, type Signal, type SnapshotRootId } from "behavon";
import { LibraryError } from "./errors";
import type { HistoryRecorder } from "./history";

export type BookStatus = "available" | "borrowed" | "reserved";

export type BookState =
  | { readonly status: "available" }
  | { readonly status: "borrowed"; readonly borrowerId: string }
  | { readonly status: "reserved"; readonly assignedMemberId: string };

export interface BookView {
  readonly id: string;
  readonly title: string;
  readonly status: BookStatus;
  readonly borrowerId: string | null;
  readonly assignedMemberId: string | null;
}

export interface BookPort {
  view: SnapshotRootId<BookView>;
  borrow: Signal<[memberId: string]>;
  borrowReserved: Signal<[memberId: string]>;
  returnToAvailable: Signal<[memberId: string]>;
  returnToReserved: Signal<[memberId: string, assignedMemberId: string]>;
  reassignReservation: Signal<[fromMemberId: string, toMemberId: string | null]>;
  assertReservable: Signal<[memberId: string]>;
  restore: Signal<[state: BookState]>;
}

const bookPort = Behavon.createPort<BookPort>({
  view: Behavon.SnapshotType(),
  borrow: Behavon.SignalType(),
  borrowReserved: Behavon.SignalType(),
  returnToAvailable: Behavon.SignalType(),
  returnToReserved: Behavon.SignalType(),
  reassignReservation: Behavon.SignalType(),
  assertReservable: Behavon.SignalType(),
  restore: Behavon.SignalType(),
});

const states = Behavon.createId({
  book: Behavon.StateType<BookState>(),
});

const INITIAL_BOOK: BookState = { status: "available" };

export interface BookInput {
  readonly id: string;
  readonly title: string;
  readonly recorder?: HistoryRecorder;
}

/**
 * Manages the circulation state of one book.
 * Each command runs its own transaction and joins an outer transaction when called inside one.
 */
export const BookModel: Model<BookInput, BookStatus, BookPort> = (input) => {
  const { id, title, recorder } = input;
  const viewId = Behavon.useExport(bookPort, "view");
  const [book] = Behavon.useLabelState(states.book, INITIAL_BOOK);

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish({
      id,
      title,
      status: book.status,
      borrowerId: book.status === "borrowed" ? book.borrowerId : null,
      assignedMemberId: book.status === "reserved" ? book.assignedMemberId : null,
    });
  }, [book, id, publish, title]);

  const restore = Behavon.useCallback((next: BookState) => {
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, [states.book]);
    Behavon.transaction.run(txId, ({ set }) => set(states.book, next));
    Behavon.transaction.commit(txId);
  }, []);
  Behavon.useSignal(bookPort, "restore", restore);
  Behavon.useExport(bookPort, "restore");

  const recordChange = Behavon.useCallback((before: BookState, after: BookState) => {
    recorder?.record({
      target: `book:${id}`,
      undo: () => restore(before),
      redo: () => restore(after),
    });
  }, [id, recorder, restore]);

  const borrow = Behavon.useCallback((memberId: string) => {
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, [states.book]);
    Behavon.transaction.run(txId, ({ get, set }) => {
      const current = get(states.book);
      if (current.status !== "available") {
        throw new LibraryError(`Book ${id} is not available to borrow`);
      }
      const next: BookState = { status: "borrowed", borrowerId: memberId };
      set(states.book, next);
      recordChange(current, next);
    });
    Behavon.transaction.commit(txId);
  }, [id, recordChange]);
  Behavon.useSignal(bookPort, "borrow", borrow);
  Behavon.useExport(bookPort, "borrow");

  const borrowReserved = Behavon.useCallback((memberId: string) => {
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, [states.book]);
    Behavon.transaction.run(txId, ({ get, set }) => {
      const current = get(states.book);
      if (current.status !== "reserved" || current.assignedMemberId !== memberId) {
        throw new LibraryError(`Book ${id} is not assigned to member ${memberId}`);
      }
      const next: BookState = { status: "borrowed", borrowerId: memberId };
      set(states.book, next);
      recordChange(current, next);
    });
    Behavon.transaction.commit(txId);
  }, [id, recordChange]);
  Behavon.useSignal(bookPort, "borrowReserved", borrowReserved);
  Behavon.useExport(bookPort, "borrowReserved");

  const returnToAvailable = Behavon.useCallback((memberId: string) => {
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, [states.book]);
    Behavon.transaction.run(txId, ({ get, set }) => {
      const current = get(states.book);
      if (current.status !== "borrowed" || current.borrowerId !== memberId) {
        throw new LibraryError(`Book ${id} is not borrowed by member ${memberId}`);
      }
      const next: BookState = { status: "available" };
      set(states.book, next);
      recordChange(current, next);
    });
    Behavon.transaction.commit(txId);
  }, [id, recordChange]);
  Behavon.useSignal(bookPort, "returnToAvailable", returnToAvailable);
  Behavon.useExport(bookPort, "returnToAvailable");

  const returnToReserved = Behavon.useCallback((memberId: string, assignedMemberId: string) => {
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, [states.book]);
    Behavon.transaction.run(txId, ({ get, set }) => {
      const current = get(states.book);
      if (current.status !== "borrowed" || current.borrowerId !== memberId) {
        throw new LibraryError(`Book ${id} is not borrowed by member ${memberId}`);
      }
      const next: BookState = { status: "reserved", assignedMemberId };
      set(states.book, next);
      recordChange(current, next);
    });
    Behavon.transaction.commit(txId);
  }, [id, recordChange]);
  Behavon.useSignal(bookPort, "returnToReserved", returnToReserved);
  Behavon.useExport(bookPort, "returnToReserved");

  const reassignReservation = Behavon.useCallback((fromMemberId: string, toMemberId: string | null) => {
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, [states.book]);
    Behavon.transaction.run(txId, ({ get, set }) => {
      const current = get(states.book);
      if (current.status !== "reserved" || current.assignedMemberId !== fromMemberId) {
        throw new LibraryError(`Book ${id} is not assigned to member ${fromMemberId}`);
      }
      const next: BookState = toMemberId === null
        ? { status: "available" }
        : { status: "reserved", assignedMemberId: toMemberId };
      set(states.book, next);
      recordChange(current, next);
    });
    Behavon.transaction.commit(txId);
  }, [id, recordChange]);
  Behavon.useSignal(bookPort, "reassignReservation", reassignReservation);
  Behavon.useExport(bookPort, "reassignReservation");

  const assertReservable = Behavon.useCallback((memberId: string) => {
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, [states.book]);
    Behavon.transaction.run(txId, ({ get }) => {
      const current = get(states.book);
      if (current.status === "available") {
        throw new LibraryError(`Available book ${id} cannot be reserved`);
      }
      if (current.status === "borrowed" && current.borrowerId === memberId) {
        throw new LibraryError(`Member ${memberId} already borrowed book ${id}`);
      }
      if (current.status === "reserved" && current.assignedMemberId === memberId) {
        throw new LibraryError(`Book ${id} is already assigned to member ${memberId}`);
      }
    });
    Behavon.transaction.commit(txId);
  }, [id]);
  Behavon.useSignal(bookPort, "assertReservable", assertReservable);
  Behavon.useExport(bookPort, "assertReservable");

  return book.status;
};
