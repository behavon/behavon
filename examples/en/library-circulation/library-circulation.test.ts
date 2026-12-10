import { describe, expect, it, vi } from "vitest";
import Behavon from "behavon";
import { BookModel } from "./book";
import { createLibrary } from "./library";

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function openLibrary() {
  const created = createLibrary({
    books: {
      b1: "Computer Architecture",
      b2: "Operating Systems",
      b3: "Database Systems",
    },
    members: {
      A: { name: "Member A" },
      B: { name: "Member B" },
      C: { name: "Member C" },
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
      { id: 1, label: "borrow:b1:A", targets: ["book:b1", "member:A"] },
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

    library.returnBook("b1", "A");
    await settle();

    expect(bookView("b1")).toMatchObject({ status: "reserved", borrowerId: null, assignedMemberId: "B" });
    expect(memberView("A")?.borrowedBookIds).toEqual([]);
    expect(reservationView("b1")).toEqual({ bookId: "b1", assignedMemberId: "B", queue: ["C"] });
    expect(historyView()?.undoStack.at(-1)).toEqual({
      id: 4,
      label: "return:b1:A",
      targets: ["member:A", "reservation:b1", "book:b1"],
    });

    history.undo();
    await settle();

    expect(bookView("b1")).toMatchObject({ status: "borrowed", borrowerId: "A", assignedMemberId: null });
    expect(memberView("A")?.borrowedBookIds).toEqual(["b1"]);
    expect(reservationView("b1")).toEqual({ bookId: "b1", assignedMemberId: null, queue: ["B", "C"] });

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

    library.cancelReservation("b1", "B");
    await settle();

    expect(bookView("b1")).toMatchObject({ status: "reserved", assignedMemberId: "C" });
    expect(reservationView("b1")).toEqual({ bookId: "b1", assignedMemberId: "C", queue: [] });
    expect(historyView()?.undoStack.at(-1)).toEqual({
      id: 5,
      label: "cancelReservation:b1:B",
      targets: ["reservation:b1", "book:b1"],
    });

    library.cancelReservation("b1", "C");
    await settle();

    expect(bookView("b1")).toMatchObject({ status: "available", borrowerId: null, assignedMemberId: null });
    expect(reservationView("b1")).toEqual({ bookId: "b1", assignedMemberId: null, queue: [] });

    history.undo();
    await settle();
    expect(bookView("b1")).toMatchObject({ status: "reserved", assignedMemberId: "C" });
    expect(reservationView("b1")).toEqual({ bookId: "b1", assignedMemberId: "C", queue: [] });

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
      label: "borrowReserved:b1:B",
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
    expect(historyView()?.redoStack.map((entry) => entry.label)).toEqual(["borrow:b2:A"]);

    library.borrowBook("b3", "B");
    await settle();

    expect(bookView("b2")?.status).toBe("available");
    expect(bookView("b3")).toMatchObject({ status: "borrowed", borrowerId: "B" });
    expect(memberView("A")?.borrowedBookIds).toEqual(["b1"]);
    expect(memberView("B")?.borrowedBookIds).toEqual(["b3"]);
    expect(historyView()?.canRedo).toBe(false);
    expect(historyView()?.redoStack).toEqual([]);
    expect(historyView()?.undoStack.map((entry) => entry.label)).toEqual(["borrow:b1:A", "borrow:b3:B"]);

    dispose();
  });

  it("rolls back the transaction and excludes it from History when the borrow limit is exceeded", async () => {
    const warnings = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { library, bookView, memberView, reservationView, historyView, libraryView, dispose } = openLibrary();

    library.borrowBook("b1", "A");
    library.borrowBook("b2", "A");
    library.borrowBook("b3", "A");
    await settle();

    expect(bookView("b3")).toMatchObject({ status: "available", borrowerId: null });
    expect(memberView("A")?.borrowedBookIds).toEqual(["b1", "b2"]);
    expect(historyView()?.undoStack).toHaveLength(2);
    expect(libraryView()?.failures).toEqual([
      { id: 1, label: "borrow:b3:A", message: "Member A exceeded the borrow limit (2)" },
    ]);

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

    expect(historyView()?.undoStack).toEqual([
      { id: 1, label: "borrow:b1:A", targets: ["book:b1", "member:A"] },
      { id: 2, label: "borrow:b2:B", targets: ["book:b2", "member:B"] },
      { id: 3, label: "return:b1:A", targets: ["member:A", "book:b1"] },
    ]);

    history.undo();
    await settle();

    expect(bookView("b1")).toMatchObject({ status: "borrowed", borrowerId: "A" });
    expect(bookView("b2")).toMatchObject({ status: "borrowed", borrowerId: "B" });
    expect(memberView("A")?.borrowedBookIds).toEqual(["b1"]);
    expect(memberView("B")?.borrowedBookIds).toEqual(["b2"]);

    history.undo();
    await settle();

    expect(bookView("b1")).toMatchObject({ status: "borrowed", borrowerId: "A" });
    expect(bookView("b2")).toMatchObject({ status: "available", borrowerId: null });
    expect(memberView("A")?.borrowedBookIds).toEqual(["b1"]);
    expect(memberView("B")?.borrowedBookIds).toEqual([]);

    dispose();
  });

  it("allows domain Models to run standalone without History", async () => {
    const book = Behavon.createModel(BookModel, { id: "b1", title: "Computer Architecture" });
    book.borrow("A");
    await settle();
    expect(Behavon.getSnapshot(book.view)()).toEqual({
      id: "b1",
      title: "Computer Architecture",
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
