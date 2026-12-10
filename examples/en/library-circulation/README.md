# Library circulation

Handles borrowing, reserving, returning, cancelling reservations, and borrowing reserved books across independent Models in transactions, with Undo/Redo per committed operation.

## What it shows

- Committing or rolling back `BookModel`, `MemberModel`, `ReservationModel`, and `HistoryModel` together with [`useLabelState` and `transaction`](../../../docs/en/api/transaction.md)
- Varying transaction participation by condition:
  - Return with no waiters: updates only `Member` and `Book`
  - Return with waiters: cascades across `Member`, `Reservation`, and `Book` in a single History entry
  - Reserve book: updates only `Reservation` (`Book` is checked without mutating it)
- Failed business rules (such as exceeding the 2-book borrow limit) roll back the entire transaction and leave no History entry
- Undo and Redo each run inside a single transaction to restore all participating Models atomically
- Shows the minimal surface each domain Model (`BookModel`, `MemberModel`, `ReservationModel`) needs to support History (`restore` Signal and optional `recorder`)

## Files

| File | Role |
| --- | --- |
| [errors.ts](./errors.ts) | Business rule errors (`LibraryError`, `BorrowLimitExceededError`). |
| [history.ts](./history.ts) | `HistoryModel` (operation log, Undo/Redo) and `createHistoryCollector` for per-transaction change collection. |
| [book.ts](./book.ts) | `BookModel`. Circulation status (`available`, `borrowed`, `reserved`) for one book. |
| [member.ts](./member.ts) | `MemberModel`. Active loans and borrow limit (default 2) for one member. |
| [reservation.ts](./reservation.ts) | `ReservationModel`. Waiting queue and active assignment for one book. |
| [library.ts](./library.ts) | `LibraryModel` (operation orchestration and transactions) and `createLibrary`. |
| [library-view.tsx](./library-view.tsx) | Screen showing books, members, reservations, actions, and Undo/Redo history. |
| [library-circulation.test.ts](./library-circulation.test.ts) | Checks regular borrow, cascaded return, reservation cancellation, reserved borrow, consecutive Undo/Redo, Redo discard, borrow-limit rollback, per-book history separation, and standalone domain Model usage. |
| [library-view.test.tsx](./library-view.test.tsx) | Checks borrow, reserve, cascaded return, and Undo/Redo on screen. |

## Note

- Changes made by `BookModel`, `MemberModel`, `ReservationModel`, and `HistoryModel` inside an outer transaction are committed together only when `LibraryModel` calls `commit`.
- Failure records (`failures`) must survive a rollback, so they are kept in `useState` and recorded outside `run`.
- This is an example. Persistence, overdue handling, and notifications are not covered; everything runs in memory.

## Usage

```tsx
const { library, history, books, members, reservations, dispose } = createLibrary({
  books: { b1: "Computer Architecture", b2: "Operating Systems", b3: "Database Systems" },
  members: { A: { name: "Member A" }, B: { name: "Member B" }, C: { name: "Member C" } },
})
root.render(
  <LibraryView
    library={library}
    history={history}
    books={books}
    members={members}
    reservations={reservations}
  />,
)
// after unmounting the screen
dispose()
```
