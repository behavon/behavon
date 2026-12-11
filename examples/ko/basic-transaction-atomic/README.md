# 기초: 반환값으로 이체 확정·되돌리기 (transaction.atomic)

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-transaction-atomic` · **분류**: Basic · 기능별 기초 · **주제**: 일관성과 이력
- **언제 보는가**: 여러 Model의 동기 응답을 받아 이체 전체의 확정 여부를 정할 때
- **테마 키워드**: `#트랜잭션·롤백·실행 취소`
<!-- catalog-meta:end -->

1. **목적** — 조정자가 상태를 직접 잠그지 않고 두 계좌의 응답을 모아 이체를 확정하거나 되돌립니다.
2. **사용 기능** — [`transaction.atomic`](../../../docs/ko/api/transaction.md), `useLabelState`, `useSignal`, `useSnapshot`, `createModel`.
3. **선행 지식** — [기초: 상태 갱신 (useState)](../basic-state/) 와 동기 Signal 호출을 알아두세요.
4. **실행과 관찰** — '30 이체'를 눌러 두 잔액이 100과 0에서 70과 30으로 바뀌는지 확인합니다. '200 이체'를 누릅니다. 입금은 true를 반환하지만 출금은 false를 반환해 두 잔액이 70과 30으로 유지됩니다. 응답이 없으면 ok는 false로 남습니다. 합류한 입금의 true는 입금 본문이 성공했다는 뜻이며 바깥 범위가 false를 반환하면 입금도 취소됩니다.
5. **직접 해보기** — 출금 조건을 get(states.balance) >= 50으로 바꾸고 30 이체를 두 번 시도해 보세요.
6. **관련 예제** — [기초: 원자적 상태 확정과 롤백 (transaction)](../basic-transaction/), [다중 계좌 원자적 이체](../bank-transfer/).

## 사용

```tsx
const model = createTransfer()
root.render(<AtomicTransferView model={model} />)
// 화면을 제거한 뒤
model.dispose()
```

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '기초: 반환값으로 이체 확정·되돌리기 (transaction.atomic)' 사례를 열고 다음을 해 봅니다.

1. '30 이체'를 눌러 두 잔액이 100과 0에서 70과 30으로 바뀌는지 확인합니다.
2. '200 이체'를 누릅니다. 입금은 true를 반환하지만 출금은 false를 반환해 두 잔액이 70과 30으로 유지됩니다.
<!-- demo-guide:end -->
