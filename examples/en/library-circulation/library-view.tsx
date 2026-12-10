import { useState, useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { BookPort } from "./book";
import type { HistoryPort } from "./history";
import type { LibraryPort } from "./library";
import type { MemberPort } from "./member";
import type { ReservationPort } from "./reservation";

export interface LibraryViewProps {
  readonly library: TypedModelRef<LibraryPort>;
  readonly history: TypedModelRef<HistoryPort>;
  readonly books: Readonly<Record<string, TypedModelRef<Pick<BookPort, "view">>>>;
  readonly members: Readonly<Record<string, TypedModelRef<Pick<MemberPort, "view">>>>;
  readonly reservations: Readonly<Record<string, TypedModelRef<Pick<ReservationPort, "view">>>>;
}

function BookRow({
  book,
  reservation,
}: {
  readonly book: TypedModelRef<Pick<BookPort, "view">>;
  readonly reservation: TypedModelRef<Pick<ReservationPort, "view">>;
}) {
  const bookView = useSyncExternalStore(Behavon.subscribe(book.view), Behavon.getSnapshot(book.view));
  const reservationView = useSyncExternalStore(Behavon.subscribe(reservation.view), Behavon.getSnapshot(reservation.view));
  if (bookView === undefined || reservationView === undefined) return null;

  const statusText = bookView.status === "available"
    ? "Available"
    : bookView.status === "borrowed"
      ? `Borrowed (${bookView.borrowerId})`
      : `Reserved (${bookView.assignedMemberId})`;
  const queueText = reservationView.queue.length > 0 ? ` · Queue: ${reservationView.queue.join(", ")}` : "";

  return (
    <li data-book={bookView.id}>
      {bookView.id} {bookView.title}: {statusText}{queueText}
    </li>
  );
}

function MemberRow({ member }: { readonly member: TypedModelRef<Pick<MemberPort, "view">> }) {
  const view = useSyncExternalStore(Behavon.subscribe(member.view), Behavon.getSnapshot(member.view));
  if (view === undefined) return null;
  const loans = view.borrowedBookIds.length > 0 ? view.borrowedBookIds.join(", ") : "None";
  return (
    <li data-member={view.id}>
      {view.name} ({view.borrowedBookIds.length}/{view.maxLoans}): {loans}
    </li>
  );
}

export function LibraryView({ library, history, books, members, reservations }: LibraryViewProps) {
  const libraryView = useSyncExternalStore(Behavon.subscribe(library.view), Behavon.getSnapshot(library.view));
  const historyView = useSyncExternalStore(Behavon.subscribe(history.view), Behavon.getSnapshot(history.view));

  const bookIds = Object.keys(books);
  const memberIds = Object.keys(members);
  const [bookId, setBookId] = useState(bookIds[0] ?? "");
  const [memberId, setMemberId] = useState(memberIds[0] ?? "");

  if (libraryView === undefined || historyView === undefined) return null;
  const { lastFailure } = libraryView;

  return (
    <main>
      <section>
        <label>
          Book{" "}
          <select aria-label="Book" value={bookId} onChange={(event) => setBookId(event.target.value)}>
            {bookIds.map((id) => <option key={id} value={id}>{id}</option>)}
          </select>
        </label>{" "}
        <label>
          Member{" "}
          <select aria-label="Member" value={memberId} onChange={(event) => setMemberId(event.target.value)}>
            {memberIds.map((id) => <option key={id} value={id}>{id}</option>)}
          </select>
        </label>
        <div>
          <button type="button" onClick={() => library.borrowBook(bookId, memberId)}>Borrow</button>{" "}
          <button type="button" onClick={() => library.reserveBook(bookId, memberId)}>Reserve</button>{" "}
          <button type="button" onClick={() => library.returnBook(bookId, memberId)}>Return</button>{" "}
          <button type="button" onClick={() => library.cancelReservation(bookId, memberId)}>Cancel reservation</button>{" "}
          <button type="button" onClick={() => library.borrowReservedBook(bookId, memberId)}>Borrow reserved</button>
        </div>
        <div>
          <button type="button" disabled={!historyView.canUndo} onClick={() => history.undo()}>Undo</button>{" "}
          <button type="button" disabled={!historyView.canRedo} onClick={() => history.redo()}>Redo</button>
        </div>
      </section>

      {lastFailure !== null && (
        <p role="alert">Failure {lastFailure.id}: {lastFailure.message}</p>
      )}

      <h3>Books</h3>
      <ul aria-label="Books">
        {bookIds.map((id) => <BookRow key={id} book={books[id]} reservation={reservations[id]} />)}
      </ul>

      <h3>Members</h3>
      <ul aria-label="Members">
        {memberIds.map((id) => <MemberRow key={id} member={members[id]} />)}
      </ul>

      <h3>History (Undo: {historyView.undoStack.length}, Redo: {historyView.redoStack.length})</h3>
      <ol aria-label="History">
        {historyView.undoStack.map((entry) => (
          <li key={entry.id}>
            {entry.label} [{entry.targets.join(", ")}]
          </li>
        ))}
      </ol>
    </main>
  );
}
