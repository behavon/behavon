# 역할 지향(ROP) 동적 계좌 컨텍스트

Role-Oriented Programming(ROP / Compartment-Role-Player)의 동적 역할 바인딩·언바인딩, 다중 Context 참여, 역할 전환과 원자적 행위 합성을 Behavon의 Context Weaving Model로 구현한 은행 계좌 예제입니다. 계좌(Player)는 역할을 모르고, Context가 역할 Model을 만들고 없애며 계좌에 붙입니다.

## 문제와 설계 선택

저축 역할을 해제해도 계좌와 잔액은 살아 있어야 합니다. Account와 Role의 수명을 분리하고 BankContext가 저축 역할, 일시적인 TransactionContext가 이체 역할을 관리합니다. Context가 Role을 생성·해제하고 Account는 잔액을 유지합니다. 10% 이자로 1000→1100, 300 이체로 800/800을 확인한 뒤 저축 해제로 역할만 사라지는지 관찰합니다. 이체 역할은 작업 동안만 존재하며 한도 위반은 원자적으로 롤백됩니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `role-oriented-bank` · **분류**: Showcase · 테마별 응용 · **주제**: 편집기와 역할 합성
- **언제 보는가**: 계좌와 잔액을 유지하면서 Context에서 저축 역할을 붙였다 떼고 이체 역할의 수명을 작업 단위로 제한할 때
- **테마 키워드**: `#아키텍처·합성·벤치마크` `#트랜잭션·롤백·실행 취소`
<!-- catalog-meta:end -->

1. **목적** — 순수 계좌(Player)는 역할을 모르고, BankContext와 TransactionContext가 저축·출금·입금 Role을 동적으로 바인딩·전환합니다.
2. **사용 기능** — `useLabelState`, `transaction`, `useMutable`, `subscribe`, `getSnapshot`, `createModel`
3. **선행 지식** — [기초: 원자적 상태 확정과 롤백 (transaction)](../basic-transaction/), [기초: 비반응 가변 버퍼 (useMutable)](../basic-mutable/), [다중 계좌 원자적 이체](../bank-transfer/)
4. **실행과 관찰** — '저축 바인딩 (10%)' 뒤 '이자 지급'을 눌러 A-1 계좌 잔액이 1000에서 1100으로 오르는지 확인합니다. '역할 이체 실행'을 눌러 A-1에서 B-1로 300을 이체하고 두 계좌가 800, 800이 되는지 확인합니다. 한도를 100으로 낮춘 뒤 '역할 이체 실행'을 누르면 한도 초과로 원자적 롤백되고, '저축 해제'를 눌러도 잔액은 유지됩니다.
5. **직접 해보기** — 과제: 이체 금액의 1%를 적립하는 `CashbackRole`을 새로 정의해 `Account` 코어를 수정하지 않고 `BankContext`에서 동적으로 바인딩해 보세요.
6. **관련 예제** — [다중 계좌 원자적 이체](../bank-transfer/), [주체 지향(SOP) 문서 편집기 합성](../subject-oriented-editor/), [MVP · MVVM · MVA 뷰 아키텍처 대조](../mv-patterns/)

## 보여 주는 기능

- **Player (`Account`)**: 고유 정체성(`id`, `owner`)과 핵심 잔액(`balance`)만 보유하며 어떤 Role이나 Context도 알지 못합니다. `deposit`과 `withdraw`는 각각 `Behavon.transaction` 하나로 잔액을 바꿉니다.
- **Roles (`SourceRole`, `TargetRole`, `SavingsRole`)**: Player의 공개 `Snapshot`(`Behavon.subscribe` / `Behavon.getSnapshot`)을 구독하며 역할 고유 상태(일일 한도, 수취 통계, 이자율)와 행위를 제공합니다.
- **Contexts (`BankContext`, `TransactionContext`)**
  - `BankContext`: `bindSavings` / `unbindSavings`로 `SavingsRole`을 동적 바인딩·언바인딩(`createModel` / `dispose`)합니다. `transfer` 때마다 `TransactionContext`로 `SourceRole`/`TargetRole`을 일시 바인딩해 역할 전환을 수행합니다.
  - `TransactionContext`: `SourceRole`과 `TargetRole`을 하나의 `Behavon.transaction`으로 합성합니다. 한도 초과(`DailyLimitExceededError`)나 잔액 부족(`InsufficientFundsError`)이면 입금까지 모두 원자적으로 롤백합니다.
  - 동일 `Account` Player가 `BankContext`의 `SavingsRole`과 `TransactionContext`의 `SourceRole`에 동시에 참여해도 정체성과 잔액이 일관되게 유지됩니다.
- `BankContext`가 dispose되면 바인딩한 `SavingsRole`을 모두 dispose합니다. `Account`는 그대로 남습니다.

## Behavon API 경계

- **단일 관찰자(`useModel`) 제약**: `Behavon.useModel(child)`는 하나의 `ModelInstance`를 동시에 둘 이상의 부모 모델이 관찰하는 것을 금지합니다(`already observed`). 따라서 동일 Player가 여러 Context/Role에 동시에 참여하려면 `useModel` 대신 다중 구독을 지원하는 `Snapshot`(`Behavon.subscribe`/`Behavon.getSnapshot`)과 `TypedModelRef`로 연결해야 합니다.
- **정적 Port 표면**: `ModelInstance`는 생성 시 선언된 Port 멤버만 노출하므로, 런타임에 `Account` 객체 자체에 `applyInterest()` 메서드를 동적으로 부착·제거할 수 없습니다. 대신 Context Weaving Model이 바인딩을 관리하고 역할 행위를 위임합니다.
- **정적 Hook 순서**: `useModel`은 동적 개수로 조건부 호출할 수 없으므로, 동적으로 추가·제거되는 Role 인스턴스 집합(`SavingsRole`)은 Context 내부에서 `createModel` + `dispose()`로 생명주기를 관리합니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '역할 지향(ROP) 동적 계좌 컨텍스트' 사례를 열고 다음을 해 봅니다.

1. '저축 바인딩 (10%)' 뒤 '이자 지급'을 눌러 A-1 계좌 잔액이 1000에서 1100으로 오르는지 확인합니다.
2. '역할 이체 실행'을 눌러 A-1에서 B-1로 300을 이체하고 두 계좌가 800, 800이 되는지 확인합니다.
3. 한도를 100으로 낮춘 뒤 '역할 이체 실행'을 누르면 transfer-failed가 표시되고 잔액 800/800, 확정 이력 한 건이 유지됩니다. '저축 해제'를 누르면 저축 표시만 사라지고 A-1과 B-1은 각각 800 그대로입니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [account.ts](./account.ts) | Player `Account` Model과 `AccountPort`(`view`, `deposit`, `withdraw`), `InsufficientFundsError` |
| [roles.ts](./roles.ts) | `SourceRole`(일일 한도 안에서 출금), `TargetRole`(입금과 수취 횟수·합계), `SavingsRole`(이자 적용), `DailyLimitExceededError`, `AccountRef` 타입 |
| [transaction-context.ts](./transaction-context.ts) | `TransactionContext` Model과, 두 역할과 Context를 함께 만들고 함께 없애는 `createTransactionContext(출금 계좌, 입금 계좌, { dailyLimit, onOutcome })` |
| [bank-context.ts](./bank-context.ts) | `BankContext` Model과 `BankContextPort`(`bindSavings`, `unbindSavings`, `applyInterest`, `transfer`). 결과는 `view`의 `lastMessage`, `savingsAccounts`, `transfers`에 남습니다. |
| [bank-view.tsx](./bank-view.tsx) | `RoleBankView` React 컴포넌트. 저축 바인딩·이자 지급·역할 전환 이체 화면. |
| [bank.test.ts](./bank.test.ts) | `SavingsRole` 바인딩 전후의 이자 적용과 언바인딩 뒤 잔액 유지, 같은 계좌가 `SavingsRole`과 `SourceRole`에 동시에 참여, 같은 계좌의 역할 전환과 한도 초과·잔액 부족 때 롤백(성공한 이체만 기록)을 확인합니다. |
| [bank-view.test.tsx](./bank-view.test.tsx) | 화면 조작으로 저축 바인딩과 한도 초과 롤백을 확인합니다. |

## 주의

- 일일 한도는 `SourceRole` 인스턴스마다 셉니다. `BankContext.transfer`는 이체마다 `SourceRole`을 새로 만들므로, 한도는 하루 누적이 아니라 이체 한 번에 적용됩니다.
- 화면에서 한도 빈칸은 한도 없음이고, 0 이하는 모든 이체가 거부됩니다.
- 이자는 `Math.floor(잔액 × 이자율)`입니다. 0 이하면 입금하지 않지만, `lastMessage`는 그래도 `interest-applied:<id>`가 됩니다.
- 이체 금액이 0 이하이거나 `NaN`이면 `Account.deposit`이 `Error("Deposit amount must be positive")`를 던집니다. `TransactionContext`는 이 오류를 잡지 않으므로 `transfer-failed`로 남지 않고 `bank.transfer(...)` 호출 밖으로 나옵니다.

## 사용

```ts
const alice = Behavon.createModel(Account, { id: "A-1", owner: "Alice", initialBalance: 1000 })
const bob = Behavon.createModel(Account, { id: "B-1", owner: "Bob", initialBalance: 500 })
const bank = Behavon.createModel(BankContext, { accounts: { "A-1": alice, "B-1": bob } })

bank.bindSavings("A-1", 0.1)
bank.transfer("A-1", "B-1", 300, 400) // 출금 계좌, 입금 계좌, 금액, 일일 한도
bank.applyInterest("A-1")

bank.dispose()
bob.dispose()
alice.dispose()
```
