# 반사적 주문

주문의 진행 단계를 재작성 규칙으로 두고, 주문이 실행되는 동안 정책이 그 규칙을 더하거나 뺍니다.

## 보여 주는 기능

- [`createMachine`과 `useMachine`](../../../docs/ko/api/useMachine.md)으로 항과 규칙을 가진 머신을 Model 안에 두기
- `bag` 패턴으로 상태 항 하나만 소비하고 나머지(`item(...)`)는 그대로 두기
- 머신 참조(`[get, controller]`)를 Model의 output으로 내보내고, 다른 머신의 `modules`로 받기
- 규칙의 결과 항에 넣은 `metaAddRule`·`metaDelRule`로 실행 중인 다른 머신의 규칙 바꾸기
- `crl` 조건에서 대상 머신의 최신 규칙을 읽어 같은 규칙을 한 번만 설치
- `trace`로 어떤 규칙이 무엇을 소비했는지 화면에 표시

## 구성

| 파일 | 역할 |
| --- | --- |
| [order.ts](./order.ts) | `Order` Model과 `OrderPort`. input은 상품과 수량이고, output은 머신 참조입니다. |
| [policy.ts](./policy.ts) | `Policy` Model과 `PolicyPort`. input은 주문 인스턴스입니다. |
| [format.ts](./format.ts) | 항을 화면에 보일 글자로 바꿉니다. |
| [order-view.tsx](./order-view.tsx) | `OrderPanel` React 컴포넌트. 두 Model의 `TypedModelRef`를 받습니다. |
| [order.test.ts](./order.test.ts) | 화면 없이 규칙 추가·제거와 주문 진행을 확인합니다. |
| [order-view.test.tsx](./order-view.test.tsx) | 화면에서 버튼을 눌러 같은 흐름을 확인합니다. |

## 사용

```tsx
const order = Behavon.createModel(Order, { itemId: "book", quantity: 1 })
const policy = Behavon.createModel(Policy, order)
root.render(<OrderPanel order={order} policy={policy} />)
// 화면을 내린 뒤
policy.dispose()
order.dispose()
```

처음에는 `refund` 규칙이 없어서 환불 버튼을 눌러도 주문이 바뀌지 않습니다. 환불 허용을 누르면 정책이 주문 머신에 `refund` 규칙을 설치하고, 그 뒤에는 결제된 주문을 환불할 수 있습니다.
