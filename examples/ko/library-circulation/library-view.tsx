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
    ? "대출 가능"
    : bookView.status === "borrowed"
      ? `대출 중 (${bookView.borrowerId})`
      : `예약 배정 (${bookView.assignedMemberId})`;
  const queueText = reservationView.queue.length > 0 ? ` · 대기열: ${reservationView.queue.join(", ")}` : "";

  return (
    <li data-book={bookView.id}>
      {bookView.id} {bookView.title}: {statusText}{queueText}
    </li>
  );
}

function MemberRow({ member }: { readonly member: TypedModelRef<Pick<MemberPort, "view">> }) {
  const view = useSyncExternalStore(Behavon.subscribe(member.view), Behavon.getSnapshot(member.view));
  if (view === undefined) return null;
  const loans = view.borrowedBookIds.length > 0 ? view.borrowedBookIds.join(", ") : "없음";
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
          도서{" "}
          <select aria-label="도서" value={bookId} onChange={(event) => setBookId(event.target.value)}>
            {bookIds.map((id) => <option key={id} value={id}>{id}</option>)}
          </select>
        </label>{" "}
        <label>
          회원{" "}
          <select aria-label="회원" value={memberId} onChange={(event) => setMemberId(event.target.value)}>
            {memberIds.map((id) => <option key={id} value={id}>{id}</option>)}
          </select>
        </label>
        <div>
          <button type="button" onClick={() => library.borrowBook(bookId, memberId)}>대출</button>{" "}
          <button type="button" onClick={() => library.reserveBook(bookId, memberId)}>예약</button>{" "}
          <button type="button" onClick={() => library.returnBook(bookId, memberId)}>반납</button>{" "}
          <button type="button" onClick={() => library.cancelReservation(bookId, memberId)}>예약 취소</button>{" "}
          <button type="button" onClick={() => library.borrowReservedBook(bookId, memberId)}>예약 대출</button>
        </div>
        <div>
          <button type="button" disabled={!historyView.canUndo} onClick={() => history.undo()}>Undo</button>{" "}
          <button type="button" disabled={!historyView.canRedo} onClick={() => history.redo()}>Redo</button>
        </div>
      </section>

      {lastFailure !== null && (
        <p role="alert">실패 {lastFailure.id}: {lastFailure.message}</p>
      )}

      <h3>도서 상태</h3>
      <ul aria-label="도서">
        {bookIds.map((id) => <BookRow key={id} book={books[id]} reservation={reservations[id]} />)}
      </ul>

      <h3>회원 대출 현황</h3>
      <ul aria-label="회원">
        {memberIds.map((id) => <MemberRow key={id} member={members[id]} />)}
      </ul>

      <h3>작업 이력 (Undo: {historyView.undoStack.length}, Redo: {historyView.redoStack.length})</h3>
      <ol aria-label="작업 이력">
        {historyView.undoStack.map((entry) => (
          <li key={entry.id}>
            {entry.label} [{entry.targets.join(", ")}]
          </li>
        ))}
      </ol>
    </main>
  );
}
