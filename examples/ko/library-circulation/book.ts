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
 * 도서 한 권의 대출 가능 상태를 관리합니다.
 * 각 명령은 자체 transaction으로 동작하며, 바깥 transaction 안에서 불리면 그 transaction에 합류합니다.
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
        throw new LibraryError(`도서 ${id}는 현재 대출할 수 없습니다`);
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
        throw new LibraryError(`도서 ${id}는 회원 ${memberId}에게 예약 배정되어 있지 않습니다`);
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
        throw new LibraryError(`도서 ${id}는 회원 ${memberId}가 대출 중이 아닙니다`);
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
        throw new LibraryError(`도서 ${id}는 회원 ${memberId}가 대출 중이 아닙니다`);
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
        throw new LibraryError(`도서 ${id}는 회원 ${fromMemberId}에게 예약 배정되어 있지 않습니다`);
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
        throw new LibraryError(`대출 가능한 도서 ${id}는 예약할 수 없습니다`);
      }
      if (current.status === "borrowed" && current.borrowerId === memberId) {
        throw new LibraryError(`회원 ${memberId}가 이미 대출 중인 도서 ${id}는 예약할 수 없습니다`);
      }
      if (current.status === "reserved" && current.assignedMemberId === memberId) {
        throw new LibraryError(`도서 ${id}는 이미 회원 ${memberId}에게 예약 배정되어 있습니다`);
      }
    });
    Behavon.transaction.commit(txId);
  }, [id]);
  Behavon.useSignal(bookPort, "assertReservable", assertReservable);
  Behavon.useExport(bookPort, "assertReservable");

  return book.status;
};
