import Behavon, { type Model, type Signal, type SnapshotRootId, type TypedModelRef } from "behavon";
import { BookModel, type BookPort } from "./book";
import { LibraryError } from "./errors";
import { createHistoryCollector, HistoryModel, type HistoryCollector, type HistoryPort } from "./history";
import { MemberModel, type MemberPort } from "./member";
import { ReservationModel, type ReservationCancelResult, type ReservationPort } from "./reservation";

export interface LibraryFailure {
  readonly id: number;
  readonly label: string;
  readonly message: string;
}

export interface LibraryView {
  readonly failures: readonly LibraryFailure[];
  readonly lastFailure: LibraryFailure | null;
}

export interface LibraryPort {
  view: SnapshotRootId<LibraryView>;
  borrowBook: Signal<[bookId: string, memberId: string]>;
  reserveBook: Signal<[bookId: string, memberId: string]>;
  returnBook: Signal<[bookId: string, memberId: string]>;
  cancelReservation: Signal<[bookId: string, memberId: string]>;
  borrowReservedBook: Signal<[bookId: string, memberId: string]>;
}

const libraryPort = Behavon.createPort<LibraryPort>({
  view: Behavon.SnapshotType(),
  borrowBook: Behavon.SignalType(),
  reserveBook: Behavon.SignalType(),
  returnBook: Behavon.SignalType(),
  cancelReservation: Behavon.SignalType(),
  borrowReservedBook: Behavon.SignalType(),
});

export interface LibraryInput {
  readonly books: Readonly<Record<string, TypedModelRef<BookPort>>>;
  readonly members: Readonly<Record<string, TypedModelRef<MemberPort>>>;
  readonly reservations: Readonly<Record<string, TypedModelRef<ReservationPort>>>;
  readonly history: TypedModelRef<Pick<HistoryPort, "record">>;
  readonly historyCollector: HistoryCollector;
}

/**
 * Coordinates Book, Member, and Reservation Models in a single transaction per operation,
 * recording committed changes as one History entry.
 */
export const LibraryModel: Model<LibraryInput, number, LibraryPort> = (input) => {
  const { books, members, reservations, history, historyCollector } = input;
  const viewId = Behavon.useExport(libraryPort, "view");
  const [failures, setFailures] = Behavon.useState<readonly LibraryFailure[]>([]);
  const [lastFailure, setLastFailure] = Behavon.useState<LibraryFailure | null>(null);
  const lastFailureId = Behavon.useMutable(0);

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => publish({ failures, lastFailure }), [failures, lastFailure, publish]);

  const runCommand = Behavon.useCallback((label: string, body: () => void) => {
    const txId = Behavon.createId();
    Behavon.transaction.start(txId, []);
    historyCollector.begin();
    try {
      Behavon.transaction.run(txId, () => {
        body();
        const changes = historyCollector.finish();
        if (changes.length > 0) {
          history.record(label, changes);
        }
      });
    } catch (reason) {
      historyCollector.discard();
      if (!(reason instanceof LibraryError)) throw reason;
      const id = lastFailureId.get() + 1;
      lastFailureId.set(id);
      const failure: LibraryFailure = { id, label, message: reason.message };
      setFailures((previous) => [...previous, failure]);
      setLastFailure(failure);
      return;
    }
    Behavon.transaction.commit(txId);
    setLastFailure(null);
  }, [history, historyCollector, lastFailureId, setFailures, setLastFailure]);

  const requireBook = Behavon.useCallback((bookId: string) => {
    const book = books[bookId];
    if (book === undefined) throw new LibraryError(`Unknown book: ${bookId}`);
    return book;
  }, [books]);

  const requireMember = Behavon.useCallback((memberId: string) => {
    const member = members[memberId];
    if (member === undefined) throw new LibraryError(`Unknown member: ${memberId}`);
    return member;
  }, [members]);

  const requireReservation = Behavon.useCallback((bookId: string) => {
    const reservation = reservations[bookId];
    if (reservation === undefined) throw new LibraryError(`Unknown book: ${bookId}`);
    return reservation;
  }, [reservations]);

  const borrowBook = Behavon.useCallback((bookId: string, memberId: string) => {
    runCommand(`borrow:${bookId}:${memberId}`, () => {
      const book = requireBook(bookId);
      const member = requireMember(memberId);
      book.borrow(memberId);
      member.addLoan(bookId);
    });
  }, [requireBook, requireMember, runCommand]);
  Behavon.useSignal(libraryPort, "borrowBook", borrowBook);
  Behavon.useExport(libraryPort, "borrowBook");

  const reserveBook = Behavon.useCallback((bookId: string, memberId: string) => {
    runCommand(`reserve:${bookId}:${memberId}`, () => {
      const book = requireBook(bookId);
      requireMember(memberId);
      const reservation = requireReservation(bookId);
      book.assertReservable(memberId);
      reservation.enqueue(memberId);
    });
  }, [requireBook, requireMember, requireReservation, runCommand]);
  Behavon.useSignal(libraryPort, "reserveBook", reserveBook);
  Behavon.useExport(libraryPort, "reserveBook");

  const returnBook = Behavon.useCallback((bookId: string, memberId: string) => {
    runCommand(`return:${bookId}:${memberId}`, () => {
      const book = requireBook(bookId);
      const member = requireMember(memberId);
      const reservation = requireReservation(bookId);
      member.removeLoan(bookId);
      let assignedMemberId: string | null = null;
      reservation.assignNext((next) => {
        assignedMemberId = next;
      });
      if (assignedMemberId !== null) {
        book.returnToReserved(memberId, assignedMemberId);
      } else {
        book.returnToAvailable(memberId);
      }
    });
  }, [requireBook, requireMember, requireReservation, runCommand]);
  Behavon.useSignal(libraryPort, "returnBook", returnBook);
  Behavon.useExport(libraryPort, "returnBook");

  const cancelReservation = Behavon.useCallback((bookId: string, memberId: string) => {
    runCommand(`cancelReservation:${bookId}:${memberId}`, () => {
      const book = requireBook(bookId);
      requireMember(memberId);
      const reservation = requireReservation(bookId);
      let cancelResult: ReservationCancelResult | undefined;
      reservation.cancel(memberId, (result) => {
        cancelResult = result;
      });
      if (cancelResult?.kind === "reassigned") {
        book.reassignReservation(memberId, cancelResult.nextMemberId);
      } else if (cancelResult?.kind === "released") {
        book.reassignReservation(memberId, null);
      }
    });
  }, [requireBook, requireMember, requireReservation, runCommand]);
  Behavon.useSignal(libraryPort, "cancelReservation", cancelReservation);
  Behavon.useExport(libraryPort, "cancelReservation");

  const borrowReservedBook = Behavon.useCallback((bookId: string, memberId: string) => {
    runCommand(`borrowReserved:${bookId}:${memberId}`, () => {
      const book = requireBook(bookId);
      const member = requireMember(memberId);
      const reservation = requireReservation(bookId);
      reservation.claim(memberId);
      book.borrowReserved(memberId);
      member.addLoan(bookId);
    });
  }, [requireBook, requireMember, requireReservation, runCommand]);
  Behavon.useSignal(libraryPort, "borrowReservedBook", borrowReservedBook);
  Behavon.useExport(libraryPort, "borrowReservedBook");

  return failures.length;
};

export interface LibraryOptions {
  readonly books: Readonly<Record<string, string>>;
  readonly members: Readonly<Record<string, { readonly name: string; readonly maxLoans?: number }>>;
}

/** Creates the Book, Member, Reservation, History, and Library Models. `dispose` releases them in reverse order. */
export function createLibrary(options: LibraryOptions) {
  const historyCollector = createHistoryCollector();
  const history = Behavon.createModel(HistoryModel, undefined);

  const bookEntries = Object.entries(options.books).map(
    ([id, title]) => [id, Behavon.createModel(BookModel, { id, title, recorder: historyCollector.recorder })] as const,
  );
  const memberEntries = Object.entries(options.members).map(
    ([id, member]) => [id, Behavon.createModel(MemberModel, { id, name: member.name, maxLoans: member.maxLoans, recorder: historyCollector.recorder })] as const,
  );
  const reservationEntries = Object.keys(options.books).map(
    (bookId) => [bookId, Behavon.createModel(ReservationModel, { bookId, recorder: historyCollector.recorder })] as const,
  );

  const books = Object.fromEntries(bookEntries);
  const members = Object.fromEntries(memberEntries);
  const reservations = Object.fromEntries(reservationEntries);

  const library = Behavon.createModel(LibraryModel, {
    books,
    members,
    reservations,
    history,
    historyCollector,
  });

  return {
    library,
    history,
    books,
    members,
    reservations,
    dispose() {
      library.dispose();
      for (const [, reservation] of reservationEntries.toReversed()) reservation.dispose();
      for (const [, member] of memberEntries.toReversed()) member.dispose();
      for (const [, book] of bookEntries.toReversed()) book.dispose();
      history.dispose();
    },
  };
}
