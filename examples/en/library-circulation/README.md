# Library circulation & Undo/Redo history

Handles borrowing, reserving, returning, cancelling reservations, and borrowing reserved books across independent Models in transactions, with Undo/Redo per committed operation.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `library-circulation` · **Tier**: Integrated · Small flow · **Topic**: Multi-Model changes and recovery
- **When to read**: When coordinating cascading book/member/reservation transactions with operation-level Undo/Redo history
- **Keywords**: `#Transactions & Undo/Redo` `#Model assembly & wiring`
<!-- catalog-meta:end -->

1. **Purpose** — Handles borrowing, reserving, returning, cancelling reservations, and borrowing reserved books across multiple Models in transactions, with Undo/Redo per committed operation.
2. **APIs used** — `useLabelState`, `transaction`, `createId`, `useSignal`
3. **Prerequisites** — [Basic: Atomic commit, rollback & Undo (transaction)](../basic-transaction/)
4. **Run and observe** — Borrow b1 as member A, then reserve b1 as member B and member C. Return b1 as member A. The loan is removed from A, B is assigned automatically, and the whole cascade is recorded as one history entry. Click Undo to restore the state before the return (borrowed by A, queue B and C), and click Redo to reapply the assignment to B. Click Start over, borrow b1 and b2 as member A, then try to borrow b3 as A. The borrow limit error rolls back the transaction, leaving b3 available and the history unchanged.
5. **Try changing** — Raise the per-member borrow limit from 2 books to 3, or change the return rule to prioritize VIP reservations while preserving single-step Undo/Redo.
6. **Related examples** — [Atomic multi-account bank transfer](../bank-transfer/), [Role-Oriented (ROP) dynamic bank context](../role-oriented-bank/), [Subject-Oriented (SOP) document editor](../subject-oriented-editor/)

## What it shows

- Committing or rolling back `BookModel`, `MemberModel`, `ReservationModel`, and `HistoryModel` together with [`useLabelState` and `transaction`](../../../docs/en/api/transaction.md)
- Varying transaction participation by condition:
  - Return with no waiters: updates only `Member` and `Book`
  - Return with waiters: cascades across `Member`, `Reservation`, and `Book` in a single History entry
  - Reserve book: updates only `Reservation` (`Book` is checked without mutating it)
- Failed business rules (such as exceeding the 2-book borrow limit) roll back the entire transaction and leave no History entry
- Undo and Redo each run inside a single transaction to restore all participating Models atomically
- Shows the minimal surface each domain Model (`BookModel`, `MemberModel`, `ReservationModel`) needs to support History (`restore` Signal and optional `recorder`)

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Library circulation & Undo/Redo history' in the demo app (`npm run demo:en`) and try the following.

1. Borrow b1 as member A, then reserve b1 as member B and member C.
2. Return b1 as member A. The loan is removed from A, B is assigned automatically, and the whole cascade is recorded as one history entry.
3. Click Undo to restore the state before the return (borrowed by A, queue B and C), and click Redo to reapply the assignment to B.
4. Click Start over, borrow b1 and b2 as member A, then try to borrow b3 as A. The borrow limit error rolls back the transaction, leaving b3 available and the history unchanged.
<!-- demo-guide:end -->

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
