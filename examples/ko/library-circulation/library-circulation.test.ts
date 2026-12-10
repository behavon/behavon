import { describe, expect, it, vi } from "vitest";
import Behavon from "behavon";
import { BookModel } from "./book";
import { createLibrary } from "./library";

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function openLibrary() {
  const created = createLibrary({
    books: {
      b1: "컴퓨터 구조",
      b2: "운영체제",
      b3: "데이터베이스",
    },
    members: {
      A: { name: "회원 A" },
      B: { name: "회원 B" },
      C: { name: "회원 C" },
    },
  });

  const bookView = (id: string) => Behavon.getSnapshot(created.books[id].view)();
  const memberView = (id: string) => Behavon.getSnapshot(created.members[id].view)();
  const reservationView = (id: string) => Behavon.getSnapshot(created.reservations[id].view)();
  const historyView = () => Behavon.getSnapshot(created.history.view)();
  const libraryView = () => Behavon.getSnapshot(created.library.view)();

  return {
    ...created,
    bookView,
    memberView,
    reservationView,
    historyView,
    libraryView,
  };
}

describe("library-circulation", () => {
  it("restores Book and Member together on Undo and Redo of a regular borrow", async () => {
    const { library, history, bookView, memberView, historyView, dispose } = openLibrary();

    library.borrowBook("b1", "A");
    await settle();

    expect(bookView("b1")).toMatchObject({ status: "borrowed", borrowerId: "A", assignedMemberId: null });
    expect(memberView("A")?.borrowedBookIds).toEqual(["b1"]);
    expect(historyView()?.undoStack).toEqual([
      { id: 1, label: "대출:b1:A", targets: ["book:b1", "member:A"] },
    ]);
    expect(historyView()?.canUndo).toBe(true);
    expect(historyView()?.canRedo).toBe(false);

    history.undo();
    await settle();

    expect(bookView("b1")).toMatchObject({ status: "available", borrowerId: null, assignedMemberId: null });
    expect(memberView("A")?.borrowedBookIds).toEqual([]);
    expect(historyView()?.canUndo).toBe(false);
    expect(historyView()?.canRedo).toBe(true);

    history.redo();
    await settle();

    expect(bookView("b1")).toMatchObject({ status: "borrowed", borrowerId: "A", assignedMemberId: null });
    expect(memberView("A")?.borrowedBookIds).toEqual(["b1"]);

    dispose();
  });

  it("records a return with waiters as one History entry and restores cascaded state on Undo/Redo", async () => {
    const { library, history, bookView, memberView, reservationView, historyView, dispose } = openLibrary();

    library.borrowBook("b1", "A");
    library.reserveBook("b1", "B");
    library.reserveBook("b1", "C");
    await settle();

    expect(bookView("b1")?.status).toBe("borrowed");
    expect(memberView("A")?.borrowedBookIds).toEqual(["b1"]);
    expect(reservationView("b1")).toEqual({ bookId: "b1", assignedMemberId: null, queue: ["B", "C"] });

    // A가 도서를 반납하면 Member, Reservation, Book이 한 Transaction 안에서 연쇄 변경된다.
    library.returnBook("b1", "A");
    await settle();

    expect(bookView("b1")).toMatchObject({ status: "reserved", borrowerId: null, assignedMemberId: "B" });
    expect(memberView("A")?.borrowedBookIds).toEqual([]);
    expect(reservationView("b1")).toEqual({ bookId: "b1", assignedMemberId: "B", queue: ["C"] });
    expect(historyView()?.undoStack.at(-1)).toEqual({
      id: 4,
      label: "반납:b1:A",
      targets: ["member:A", "reservation:b1", "book:b1"],
    });

    // Undo: 반납 이전 상태로 한 번에 복원
    history.undo();
    await settle();

    expect(bookView("b1")).toMatchObject({ status: "borrowed", borrowerId: "A", assignedMemberId: null });
    expect(memberView("A")?.borrowedBookIds).toEqual(["b1"]);
    expect(reservationView("b1")).toEqual({ bookId: "b1", assignedMemberId: null, queue: ["B", "C"] });

    // Redo: 반납 이후 상태로 한 번에 재적용
    history.redo();
    await settle();

    expect(bookView("b1")).toMatchObject({ status: "reserved", borrowerId: null, assignedMemberId: "B" });
    expect(memberView("A")?.borrowedBookIds).toEqual([]);
    expect(reservationView("b1")).toEqual({ bookId: "b1", assignedMemberId: "B", queue: ["C"] });

    dispose();
  });

  it("reassigns or releases on cancelling an assigned reservation and restores queue order on Undo", async () => {
    const { library, history, bookView, reservationView, historyView, dispose } = openLibrary();

    library.borrowBook("b1", "A");
    library.reserveBook("b1", "B");
    library.reserveBook("b1", "C");
    library.returnBook("b1", "A");
    await settle();

    // B가 배정된 예약을 취소 → C에게 배정
    library.cancelReservation("b1", "B");
    await settle();

    expect(bookView("b1")).toMatchObject({ status: "reserved", assignedMemberId: "C" });
    expect(reservationView("b1")).toEqual({ bookId: "b1", assignedMemberId: "C", queue: [] });
    expect(historyView()?.undoStack.at(-1)).toEqual({
      id: 5,
      label: "예약취소:b1:B",
      targets: ["reservation:b1", "book:b1"],
    });

    // C도 배정된 예약을 취소 → 예약자 없음 → 일반 대출 가능 상태
    library.cancelReservation("b1", "C");
    await settle();

    expect(bookView("b1")).toMatchObject({ status: "available", borrowerId: null, assignedMemberId: null });
    expect(reservationView("b1")).toEqual({ bookId: "b1", assignedMemberId: null, queue: [] });

    // Undo 1: C 배정 상태로 복원
    history.undo();
    await settle();
    expect(bookView("b1")).toMatchObject({ status: "reserved", assignedMemberId: "C" });
    expect(reservationView("b1")).toEqual({ bookId: "b1", assignedMemberId: "C", queue: [] });

    // Undo 2: B 배정, 대기열 [C] 상태로 복원
    history.undo();
    await settle();
    expect(bookView("b1")).toMatchObject({ status: "reserved", assignedMemberId: "B" });
    expect(reservationView("b1")).toEqual({ bookId: "b1", assignedMemberId: "B", queue: ["C"] });

    dispose();
  });

  it("updates Book, Member, and Reservation on borrowing a reserved book and restores them on Undo", async () => {
    const { library, history, bookView, memberView, reservationView, historyView, dispose } = openLibrary();

    library.borrowBook("b1", "A");
    library.reserveBook("b1", "B");
    library.reserveBook("b1", "C");
    library.returnBook("b1", "A");
    library.borrowReservedBook("b1", "B");
    await settle();

    expect(bookView("b1")).toMatchObject({ status: "borrowed", borrowerId: "B", assignedMemberId: null });
    expect(memberView("B")?.borrowedBookIds).toEqual(["b1"]);
    expect(reservationView("b1")).toEqual({ bookId: "b1", assignedMemberId: null, queue: ["C"] });
    expect(historyView()?.undoStack.at(-1)).toEqual({
      id: 5,
      label: "예약대출:b1:B",
      targets: ["reservation:b1", "book:b1", "member:B"],
    });

    history.undo();
    await settle();

    expect(bookView("b1")).toMatchObject({ status: "reserved", borrowerId: null, assignedMemberId: "B" });
    expect(memberView("B")?.borrowedBookIds).toEqual([]);
    expect(reservationView("b1")).toEqual({ bookId: "b1", assignedMemberId: "B", queue: ["C"] });

    dispose();
  });

  it("handles consecutive Undo and Redo across multiple operations in order", async () => {
    const { library, history, bookView, memberView, reservationView, historyView, dispose } = openLibrary();

    library.borrowBook("b1", "A");
    library.reserveBook("b1", "B");
    library.returnBook("b1", "A");
    library.borrowReservedBook("b1", "B");
    await settle();

    expect(historyView()?.undoStack).toHaveLength(4);

    // 4번 모두 Undo
    history.undo();
    history.undo();
    history.undo();
    history.undo();
    await settle();

    expect(bookView("b1")).toMatchObject({ status: "available", borrowerId: null, assignedMemberId: null });
    expect(memberView("A")?.borrowedBookIds).toEqual([]);
    expect(memberView("B")?.borrowedBookIds).toEqual([]);
    expect(reservationView("b1")).toEqual({ bookId: "b1", assignedMemberId: null, queue: [] });
    expect(historyView()?.undoStack).toHaveLength(0);
    expect(historyView()?.redoStack).toHaveLength(4);

    // 4번 모두 Redo
    history.redo();
    history.redo();
    history.redo();
    history.redo();
    await settle();

    expect(bookView("b1")).toMatchObject({ status: "borrowed", borrowerId: "B", assignedMemberId: null });
    expect(memberView("A")?.borrowedBookIds).toEqual([]);
    expect(memberView("B")?.borrowedBookIds).toEqual(["b1"]);
    expect(reservationView("b1")).toEqual({ bookId: "b1", assignedMemberId: null, queue: [] });
    expect(historyView()?.undoStack).toHaveLength(4);
    expect(historyView()?.redoStack).toHaveLength(0);

    dispose();
  });

  it("discards the Redo stack when a new operation runs after Undo", async () => {
    const { library, history, bookView, memberView, historyView, dispose } = openLibrary();

    library.borrowBook("b1", "A");
    library.borrowBook("b2", "A");
    await settle();

    history.undo();
    await settle();
    expect(historyView()?.canRedo).toBe(true);
    expect(historyView()?.redoStack.map((entry) => entry.label)).toEqual(["대출:b2:A"]);

    library.borrowBook("b3", "B");
    await settle();

    expect(bookView("b2")?.status).toBe("available");
    expect(bookView("b3")).toMatchObject({ status: "borrowed", borrowerId: "B" });
    expect(memberView("A")?.borrowedBookIds).toEqual(["b1"]);
    expect(memberView("B")?.borrowedBookIds).toEqual(["b3"]);
    expect(historyView()?.canRedo).toBe(false);
    expect(historyView()?.redoStack).toEqual([]);
    expect(historyView()?.undoStack.map((entry) => entry.label)).toEqual(["대출:b1:A", "대출:b3:B"]);

    dispose();
  });

  it("rolls back the transaction and excludes it from History when the borrow limit is exceeded", async () => {
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { library, bookView, memberView, reservationView, historyView, libraryView, dispose } = openLibrary();

    library.borrowBook("b1", "A");
    library.borrowBook("b2", "A");
    // 3번째 대출 시도: BookModel.borrow가 먼저 실행된 뒤 MemberModel.addLoan에서 한도 초과 오류 발생
    library.borrowBook("b3", "A");
    await settle();

    expect(bookView("b3")).toMatchObject({ status: "available", borrowerId: null });
    expect(memberView("A")?.borrowedBookIds).toEqual(["b1", "b2"]);
    expect(historyView()?.undoStack).toHaveLength(2);
    expect(libraryView()?.failures).toEqual([
      { id: 1, label: "대출:b3:A", message: "회원 A의 대출 한도(2권)를 초과했습니다" },
    ]);

    // 예약 도서 대출에서도 한도 초과가 나면 Reservation과 Book 모두 되돌려지고 History에 남지 않는다.
    library.borrowBook("b3", "B");
    library.reserveBook("b3", "A");
    library.returnBook("b3", "B");
    await settle();

    const beforeCount = historyView()?.undoStack.length ?? 0;
    library.borrowReservedBook("b3", "A");
    await settle();

    expect(bookView("b3")).toMatchObject({ status: "reserved", assignedMemberId: "A" });
    expect(reservationView("b3")).toEqual({ bookId: "b3", assignedMemberId: "A", queue: [] });
    expect(memberView("A")?.borrowedBookIds).toEqual(["b1", "b2"]);
    expect(historyView()?.undoStack).toHaveLength(beforeCount);
    expect(libraryView()?.failures).toHaveLength(2);
    expect(warnings).not.toHaveBeenCalled();

    dispose();
  });

  it("records distinct participating Models per transaction across different books", async () => {
    const { library, history, bookView, memberView, historyView, dispose } = openLibrary();

    library.borrowBook("b1", "A");
    library.borrowBook("b2", "B");
    library.returnBook("b1", "A");
    await settle();

    // 예약자가 없는 반납은 ReservationModel을 건드리지 않는다.
    expect(historyView()?.undoStack).toEqual([
      { id: 1, label: "대출:b1:A", targets: ["book:b1", "member:A"] },
      { id: 2, label: "대출:b2:B", targets: ["book:b2", "member:B"] },
      { id: 3, label: "반납:b1:A", targets: ["member:A", "book:b1"] },
    ]);

    // 반납만 Undo → b1만 대출 중으로 돌아가고 b2는 그대로 B가 대출 중
    history.undo();
    await settle();

    expect(bookView("b1")).toMatchObject({ status: "borrowed", borrowerId: "A" });
    expect(bookView("b2")).toMatchObject({ status: "borrowed", borrowerId: "B" });
    expect(memberView("A")?.borrowedBookIds).toEqual(["b1"]);
    expect(memberView("B")?.borrowedBookIds).toEqual(["b2"]);

    // b2 대출 Undo → b2만 대출 가능으로 돌아가고 b1은 그대로 A가 대출 중
    history.undo();
    await settle();

    expect(bookView("b1")).toMatchObject({ status: "borrowed", borrowerId: "A" });
    expect(bookView("b2")).toMatchObject({ status: "available", borrowerId: null });
    expect(memberView("A")?.borrowedBookIds).toEqual(["b1"]);
    expect(memberView("B")?.borrowedBookIds).toEqual([]);

    dispose();
  });

  it("allows domain Models to run standalone without History", async () => {
    const book = Behavon.createModel(BookModel, { id: "b1", title: "컴퓨터 구조" });
    book.borrow("A");
    await settle();
    expect(Behavon.getSnapshot(book.view)()).toEqual({
      id: "b1",
      title: "컴퓨터 구조",
      status: "borrowed",
      borrowerId: "A",
      assignedMemberId: null,
    });
    book.returnToAvailable("A");
    await settle();
    expect(Behavon.getSnapshot(book.view)()?.status).toBe("available");
    book.dispose();
  });
});
