# 다중 계좌 원자적 이체

계좌 사이에 금액을 옮기고 수수료를 받습니다. 잔액이 모자라면 이체 전체가 없던 일이 됩니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `bank-transfer` · **분류**: Integrated · 간단한 통합 · **주제**: 여러 모델의 변경과 복구
- **언제 보는가**: 출금·입금·수수료 계좌처럼 여러 독립 Model의 잔액을 한 트랜잭션으로 묶어 잔액 부족 시 전체 롤백할 때
- **테마 키워드**: `#트랜잭션·롤백·실행 취소` `#다중 모델 조립·배선`
<!-- catalog-meta:end -->

1. **목적** — 계좌 사이에 돈을 옮깁니다. 출금, 입금, 수수료, 기록이 한 묶음으로 확정되거나 한꺼번에 되돌려집니다.
2. **사용 기능** — `useLabelState`, `StateType`, `createId`, `transaction`, `createModel`
3. **선행 지식** — [기초: 원자적 상태 확정과 롤백 (transaction)](../basic-transaction/)
4. **실행과 관찰** — 김에서 이로 1000원을 보냅니다. 김은 1500원(금액과 수수료 500원)이 줄고 수수료 계좌가 500원 늡니다. 김에서 이로 10000원을 보냅니다. 수수료까지 내기에는 잔액이 모자라 실패하고, 세 계좌 모두 그대로입니다. 다시 1000원을 보냅니다. 성공하면 실패 알림이 사라집니다. 수수료 계좌는 보내는 계좌나 받는 계좌로 쓸 수 없습니다. 고르면 이체가 거절됩니다.
5. **직접 해보기** — 이체 수수료를 고정 500원 대신 금액의 5%로 바꾸고, 잔액이 수수료만큼 부족할 때 세 계좌와 이체 기록이 모두 롤백되는지 확인해 보세요.
6. **관련 예제** — [기초: 원자적 상태 확정과 롤백 (transaction)](../basic-transaction/), [도서관 대출·반납·예약과 실행 취소](../library-circulation/), [역할 지향(ROP) 동적 계좌 컨텍스트](../role-oriented-bank/), [다중 투자자 거래소 시뮬레이션](../market-simulation/)

## 보여 주는 기능

- [`useLabelState`와 `transaction`](../../../docs/ko/api/transaction.md)으로 출금·입금·수수료·기록을 한 번에 확정
- 계좌(`Account`)의 입금·출금은 각자 transaction을 시작합니다. 혼자 불리면 바로 확정되고, `Bank`의 `transaction.run` 안에서 불리면 `Bank`의 transaction에 합류합니다.
- 출금이 잔액 부족 오류를 던지면 오류가 `run` 밖으로 나가면서 transaction 전체가 되돌려짐. 먼저 실행한 다른 계좌의 입금과 이체 기록도 함께 되돌려집니다.
- 되돌려지면 안 되는 실패 기록은 `useState`로 따로 두고 `run` 밖에서 기록

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '다중 계좌 원자적 이체' 사례를 열고 다음을 해 봅니다.

1. 김에서 이로 1000원을 보냅니다. 김은 1500원(금액과 수수료 500원)이 줄고 수수료 계좌가 500원 늡니다.
2. 김에서 이로 10000원을 보냅니다. 수수료까지 내기에는 잔액이 모자라 실패하고, 세 계좌 모두 그대로입니다.
3. 다시 1000원을 보냅니다. 성공하면 실패 알림이 사라집니다.
4. 수수료 계좌는 보내는 계좌나 받는 계좌로 쓸 수 없습니다. 고르면 이체가 거절됩니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [account.ts](./account.ts) | `Account` Model. 잔액은 `useLabelState`, 명령은 `deposit`·`withdraw`. 잔액 부족은 `InsufficientFundsError`. |
| [bank.ts](./bank.ts) | `Bank` Model(명령 `transfer`)과 조립 함수 `createBank`. |
| [bank-view.tsx](./bank-view.tsx) | 계좌 잔액, 이체 폼, 마지막 실패, 이체 기록. |
| [bank-transfer.test.ts](./bank-transfer.test.ts) | 이체, 잔액 부족 시 전체 되돌림, 같은 tick의 두 이체, 잘못된 입력, 계좌 단독 사용을 확인합니다. |
| [bank-view.test.tsx](./bank-view.test.tsx) | 화면에서 이체하고, 거절된 이체를 확인합니다. |

## 주의

- 바깥 transaction에 합류한 계좌의 변경은 `Bank`가 `commit`해야 확정됩니다. 계좌 쪽의 `commit`은 끝났다는 표시만 합니다.

## 사용

```tsx
const { bank, accounts, dispose } = createBank({
  accounts: { kim: { name: "김", balance: 10_000 }, lee: { name: "이", balance: 0 }, bank: { name: "수수료", balance: 0 } },
  feeAccount: "bank",
  fee: 500,
})
root.render(<BankView bank={bank} accounts={accounts} />)
// 화면을 내린 뒤
dispose()
```
