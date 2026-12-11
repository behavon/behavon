# 자판기 동전·재고 규칙

동전 두 개로 콜라, 한 개로 물을 삽니다. 동전이나 재고가 모자라면 살 수 없고, 남은 동전은 돌려받습니다. 머신을 처음 본다면 [머신으로 상태 다루기](../../../docs/ko/machines.md)를 먼저 읽으세요.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `vending-machine` · **분류**: Integrated · 간단한 통합 · **주제**: 상태 전이와 규칙 선택
- **언제 보는가**: 동전과 음료 재고를 수량 토큰(multiset)으로 표현해 구매·품절·동전 반환 규칙을 선언적으로 작성할 때
- **테마 키워드**: `#상태기계·업무 워크플로우`
<!-- catalog-meta:end -->

1. **목적** — 동전, 재고, 나온 음료가 모두 한 묶음 안의 토큰인 자판기입니다. 콜라는 동전 둘, 물은 동전 하나입니다.
2. **사용 기능** — `createMachine`, `useMachine`, `bag`, `rl`
3. **선행 지식** — [기초: 규칙 기반 상태기계 (useMachine)](../basic-machine/), [개찰구 토큰 상태기계](../turnstile/)
4. **실행과 관찰** — 동전 하나를 넣고 콜라를 누릅니다. 아무 일도 없습니다. 아래에 까닭이 나옵니다. 동전을 하나 더 넣고 콜라를 누릅니다. 동전 둘과 재고 하나가 줄고 콜라가 나옵니다. 콜라를 한 번 더 사면 재고가 0이 됩니다. 그 뒤에는 동전이 있어도 콜라를 살 수 없습니다. 반환을 누르면 남은 동전을 모두 돌려받습니다. 동전이 없으면 아무 일도 없습니다.
5. **직접 해보기** — 동전 3개로 살 수 있는 새 음료('juice') 토큰과 구매 규칙을 추가해 재고 소진과 동전 반환이 그대로 맞물리는지 확인해 보세요.
6. **관련 예제** — [개찰구 토큰 상태기계](../turnstile/), [선형논리 자원 소비 레시피 추론](../linear-logic-kitchen/), [선형논리(Lolli) 목표 지향 증명 탐색기](../lolli-interpreter/)

## 보여 주는 기능

- 동전·재고·나온 음료를 모두 한 `bag` 안의 토큰으로 두기(Petri net)
- 규칙이 적은 토큰이 모두 있어야 적용: 같은 토큰을 두 번 적으면 두 개가 필요
- `initial`을 함수로 적어 input(재고 수)으로 처음 상태 만들기
- 한 규칙을 맞지 않을 때까지 되풀이해 적용(반환)

## 규칙 읽기

```ts
rl("buy-cola", bag("coin", "coin", "cola-stock"), "cola")
```

동전 두 개와 콜라 재고 하나를 꺼내고 콜라 하나를 넣습니다. 셋 중 하나라도 모자라면 규칙이 맞지 않아 아무것도 바뀌지 않습니다. "돈이 충분한가", "재고가 있는가"를 따로 검사하는 코드가 없습니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '자판기 동전·재고 규칙' 사례를 열고 다음을 해 봅니다.

1. 동전 하나를 넣고 콜라를 누릅니다. 아무 일도 없습니다. 아래에 까닭이 나옵니다.
2. 동전을 하나 더 넣고 콜라를 누릅니다. 동전 둘과 재고 하나가 줄고 콜라가 나옵니다.
3. 콜라를 한 번 더 사면 재고가 0이 됩니다. 그 뒤에는 동전이 있어도 콜라를 살 수 없습니다.
4. 반환을 누르면 남은 동전을 모두 돌려받습니다. 동전이 없으면 아무 일도 없습니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [vending-machine.ts](./vending-machine.ts) | `VendingMachine` Model과 `VendingPort`. input은 재고 수입니다. |
| [vending-machine-view.tsx](./vending-machine-view.tsx) | `VendingMachineView` React 컴포넌트. |
| [vending-machine.test.ts](./vending-machine.test.ts) | 구매, 품절, 반환을 확인합니다. |
| [vending-machine-view.test.tsx](./vending-machine-view.test.tsx) | 화면에서 버튼을 눌러 같은 흐름을 확인합니다. |

## 사용

```tsx
const vending = Behavon.createModel(VendingMachine, { cola: 3, water: 5 })
root.render(<VendingMachineView vending={vending} />)
// 화면을 내린 뒤
vending.dispose()
```
