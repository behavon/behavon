# 기초: 원자적 상태 확정과 롤백 (transaction)

여러 `useLabelState`를 잠그고 한 번에 확정(`commit`)하거나 통째로 취소(`rollback`)하며, 확정된 `(before, after)` 쌍으로 Undo/Redo를 수행합니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-transaction` · **분류**: Basic · 기능별 기초 · **주제**: 일관성과 이력
- **언제 보는가**: 두 개 이상의 상태를 함께 바꿀 때 조건 위반 시 변경 전으로 즉시 되돌리고 확정분만 Undo/Redo할 때
- **테마 키워드**: `#트랜잭션·롤백·실행 취소`
<!-- catalog-meta:end -->

1. **목적** — `transaction.run` 안에서 `get`이 확정 전 변경값을 즉시 읽는 동작, 조건 위반 시 `rollback`으로 두 잔액이 모두 원래대로 남는 동작, 그리고 Undo/Redo 스택까지 하나의 트랜잭션으로 원자적으로 갱신하는 방법을 확인합니다.
2. **사용 기능** — [`createId`](../../../docs/ko/api/createId.md)(`StateType<T>()`로 `StateId` 생성, 무인자 `createId()`로 `TransactionId` 생성), [`useLabelState`](../../../docs/ko/api/transaction.md), `Behavon.transaction`(`start`, `run`, `commit`, `rollback`).
3. **선행 지식** — [`useState`](../../../docs/ko/api/useState.md)의 기본 상태 읽기와 [`useCallback`](../../../docs/ko/api/useCallback.md) 안에서 명령을 실행하는 흐름만 알면 바로 실행할 수 있습니다.
4. **실행과 관찰** — 처음 값은 `left: 100 / right: 0`입니다. `30 이동 (commit)`을 누르면 즉시 `70 / 30`으로 확정되고 Undo가 활성화됩니다. 이어서 `200 이동 시도 (rollback)`을 누르면 `run` 안에서 `stagedLeft=-130`을 확인한 뒤 되돌리므로 잔액은 `70 / 30` 그대로 유지됩니다. `Undo`와 `Redo`로 확정 이력을 앞뒤로 이동합니다.
5. **직접 해보기** — [basic-transaction.ts](./basic-transaction.ts)에서 `nextLeft < 0` 조건을 `nextLeft < 50`으로 바꾸어 최소 잔액 50 규칙을 적용해 보거나, 초기값 `100`을 `50`으로 바꿔 두 번째 `30 이동 (commit)`이 롤백되는지 확인합니다.
6. **관련 예제** — 여러 Model이 하나의 트랜잭션에 합류하는 예제는 [`bank-transfer`](../bank-transfer/README.md)와 [`library-circulation`](../library-circulation/README.md)에서 이어서 살펴봅니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '기초: 원자적 상태 확정과 롤백 (transaction)' 사례를 열고 다음을 해 봅니다.

1. '30 이동 (commit)'을 눌러 왼쪽 70, 오른쪽 30으로 함께 바뀌고 이력이 남는지 확인합니다.
2. '200 이동 시도 (rollback)'를 눌러 잔액 부족으로 롤백되고 두 값이 70, 30 그대로인지 확인합니다.
3. 'Undo'와 'Redo'를 눌러 확정된 변경이 한 묶음으로 되돌려지고 다시 적용되는지 확인합니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [basic-transaction.ts](./basic-transaction.ts) | `StateId` 선언, `transaction` 기반 이동 및 Undo/Redo를 담은 `BasicTransaction` Model. |
| [basic-transaction-view.tsx](./basic-transaction-view.tsx) | `left`/`right` 잔액과 `commit`/`rollback`/Undo/Redo 버튼을 그리는 React 화면. |
| [basic-transaction.test.ts](./basic-transaction.test.ts) | 동기 `commit`, 잔액 부족 `rollback`, Undo/Redo 이력을 검증합니다. |
| [basic-transaction-view.test.tsx](./basic-transaction-view.test.tsx) | 버튼 클릭에 따른 잔액과 결과 문구를 검증합니다. |

## 사용

```tsx
const model = Behavon.createModel(BasicTransaction, 100)
root.render(<BasicTransactionView model={model} />)
// 화면을 내린 뒤
model.dispose()
```
