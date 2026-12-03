# 자판기

동전 두 개로 콜라, 한 개로 물을 삽니다. 동전이나 재고가 모자라면 살 수 없고, 남은 동전은 돌려받습니다. 머신을 처음 본다면 [머신으로 상태 다루기](../../../docs/ko/machines.md)를 먼저 읽으세요.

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
