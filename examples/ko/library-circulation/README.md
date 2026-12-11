# 도서관 대출·반납·예약과 실행 취소

도서 대출·예약·반납·예약 취소·예약 도서 대출을 여러 독립 Model에 걸친 transaction으로 처리하고, 확정된 작업 단위로 Undo/Redo를 제공합니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `library-circulation` · **분류**: Integrated · 간단한 통합 · **주제**: 여러 모델의 변경과 복구
- **언제 보는가**: 도서·회원·예약 대기열에 걸친 연쇄 변경을 한 트랜잭션으로 확정하고 작업 단위로 Undo/Redo를 지원할 때
- **테마 키워드**: `#트랜잭션·롤백·실행 취소` `#다중 모델 조립·배선`
<!-- catalog-meta:end -->

1. **목적** — 도서 대출·예약·반납·예약 취소·예약 대출을 여러 Model에 걸친 transaction으로 처리하고, 확정된 작업 단위로 Undo/Redo합니다.
2. **사용 기능** — `useLabelState`, `transaction`, `createId`, `useSignal`
3. **선행 지식** — [기초: 원자적 상태 확정과 롤백 (transaction)](../basic-transaction/)
4. **실행과 관찰** — 도서 b1, 회원 A로 '대출'을 누릅니다. 이어서 회원 B와 C로 각각 '예약'을 누릅니다. 회원 A로 '반납'을 누릅니다. A의 대출에서 빠지고 첫 번째 예약자 B에게 자동 배정되며, 작업 이력에 하나의 항목으로 남습니다. 'Undo'를 누르면 반납 이전(A 대출 중, 대기열 B·C)으로 한 번에 돌아가고, 'Redo'를 누르면 다시 B 배정 상태가 됩니다. '처음부터 다시'를 누른 뒤 회원 A로 b1·b2를 대출하고 b3을 대출하면 한도 초과로 실패하고, b3 상태와 작업 이력은 변하지 않습니다.
5. **직접 해보기** — 회원당 최대 대출 권수를 2권에서 3권으로 늘리거나, 예약 대기열의 첫 사람 대신 우선순위 회원을 먼저 배정하도록 반납 규칙을 바꿔 보세요.
6. **관련 예제** — [다중 계좌 원자적 이체](../bank-transfer/), [역할 지향(ROP) 동적 계좌 컨텍스트](../role-oriented-bank/), [주체 지향(SOP) 문서 편집기 합성](../subject-oriented-editor/)

## 보여 주는 기능

- [`useLabelState`와 `transaction`](../../../docs/ko/api/transaction.md)으로 `BookModel`, `MemberModel`, `ReservationModel`, `HistoryModel`의 변경을 한 번에 확정하거나 되돌리기
- 조건에 따라 달라지는 transaction 참여 범위:
  - 예약자가 없는 반납: `Member`, `Book`만 변경
  - 예약자가 있는 반납: `Member`, `Reservation`, `Book`이 연쇄 변경되어 하나의 History Entry로 기록
  - 도서 예약: `Reservation`만 변경 (`Book`은 상태 확인만 하고 변경하지 않음)
- 실패한 업무 규칙(회원당 최대 2권 대출 한도 초과 등)은 transaction 전체를 되돌리고 History 이력에서 제외
- Undo/Redo도 각자 하나의 transaction 안에서 대상 Model들의 상태를 한 번에 복원
- 각 업무 Model(`BookModel`, `MemberModel`, `ReservationModel`)이 History 지원을 위해 필요로 하는 최소 침투 지점(`restore` Signal과 선택적 `recorder`) 확인

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '도서관 대출·반납·예약과 실행 취소' 사례를 열고 다음을 해 봅니다.

1. 도서 b1, 회원 A로 '대출'을 누릅니다. 이어서 회원 B와 C로 각각 '예약'을 누릅니다.
2. 회원 A로 '반납'을 누릅니다. A의 대출에서 빠지고 첫 번째 예약자 B에게 자동 배정되며, 작업 이력에 하나의 항목으로 남습니다.
3. 'Undo'를 누르면 반납 이전(A 대출 중, 대기열 B·C)으로 한 번에 돌아가고, 'Redo'를 누르면 다시 B 배정 상태가 됩니다.
4. '처음부터 다시'를 누른 뒤 회원 A로 b1·b2를 대출하고 b3을 대출하면 한도 초과로 실패하고, b3 상태와 작업 이력은 변하지 않습니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [errors.ts](./errors.ts) | 업무 규칙 위반 오류(`LibraryError`, `BorrowLimitExceededError`). |
| [history.ts](./history.ts) | `HistoryModel`(작업 기록, Undo/Redo)과 transaction 단위 변경 수집기 `createHistoryCollector`. |
| [book.ts](./book.ts) | `BookModel`. 도서 한 권의 상태(`available`·`borrowed`·`reserved`). |
| [member.ts](./member.ts) | `MemberModel`. 회원 한 명의 대출 목록과 최대 대출 한도(기본 2권). |
| [reservation.ts](./reservation.ts) | `ReservationModel`. 도서 한 권의 예약 대기열과 예약 배정. |
| [library.ts](./library.ts) | `LibraryModel`(업무 처리·transaction 조합)과 조립 함수 `createLibrary`. |
| [library-view.tsx](./library-view.tsx) | 도서·회원·예약 상태, 대출·예약·반납·취소·Undo/Redo 화면. |
| [library-circulation.test.ts](./library-circulation.test.ts) | 일반 대출·연쇄 반납·배정 취소·예약 대출·연속 Undo/Redo·Redo 폐기·대출 한도 초과 롤백·도서별 이력 분리·업무 Model 단독 실행을 확인합니다. |
| [library-view.test.tsx](./library-view.test.tsx) | 화면에서 대출·예약·연쇄 반납과 Undo/Redo를 확인합니다. |

## 주의

- 바깥 transaction에 합류한 `BookModel`·`MemberModel`·`ReservationModel`·`HistoryModel`의 변경은 `LibraryModel`이 `commit`해야 함께 확정됩니다.
- 실패 기록(`failures`)은 transaction이 되돌려져도 남아야 하므로 `useState`로 따로 두고 `run` 밖에서 기록합니다.
- 예제입니다. 영속화, 연체 처리, 알림 발송은 다루지 않고 메모리에서 실행합니다.

## 사용

```tsx
const { library, history, books, members, reservations, dispose } = createLibrary({
  books: { b1: "컴퓨터 구조", b2: "운영체제", b3: "데이터베이스" },
  members: { A: { name: "회원 A" }, B: { name: "회원 B" }, C: { name: "회원 C" } },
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
// 화면을 내린 뒤
dispose()
```
