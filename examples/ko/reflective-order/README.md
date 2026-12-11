# 정책 머신 기반 실시간 주문 규칙 변경

주문의 진행 단계를 재작성 규칙으로 두고, 주문이 실행되는 동안 정책이 그 규칙을 더하거나 뺍니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `reflective-order` · **분류**: Showcase · 테마별 응용 · **주제**: 규칙 변경과 제약 해결
- **언제 보는가**: 정책 머신이 실행 중인 주문 머신의 환불·배송 가능 규칙을 운영 중 실시간으로 켜고 끄게 만들 때
- **테마 키워드**: `#상태기계·업무 워크플로우` `#논리·제약 해결·언어 구현`
<!-- catalog-meta:end -->

1. **목적** — 주문의 단계(결제, 배송, 환불)가 규칙이고, 정책이 실행 중인 주문의 규칙을 더하거나 뺍니다. '머신의 상태'의 {...}는 묶음이고 item(book, 1)은 책 1권입니다.
2. **사용 기능** — `createMachine`, `useMachine`, `useModel`, `metaAddRule`, `metaDelRule`, `q`, `bag`, `rl`, `crl`
3. **선행 지식** — [기초: 규칙 기반 상태기계 (useMachine)](../basic-machine/), [기초: 런타임 머신 규칙 교체와 리플렉션 (meta*)](../basic-machine-meta/)
4. **실행과 관찰** — 결제를 누릅니다. 상태가 '결제됨'이 됩니다. '환불 (규칙 없음)'을 누릅니다. 아무 일도 없습니다. 지금 있는 규칙에 refund가 없기 때문입니다. '환불 허용'을 누릅니다. 지금 있는 규칙에 refund가 생깁니다. 이미 허용돼 있으면 아무 일도 없습니다. 환불을 누릅니다. 이제 됩니다. '처음부터 다시'를 누르고, 결제 뒤에 '배송 보류'를 누릅니다. 규칙에서 ship이 사라지고 배송이 듣지 않습니다.
5. **직접 해보기** — 과제: 배송된 주문에도 반품을 허용하는 `allow-return` 정책 규칙을 `PolicyMachine`에 추가해 실행 중인 주문 머신을 확장해 보세요.
6. **관련 예제** — [기초: 런타임 머신 규칙 교체와 리플렉션 (meta*)](../basic-machine-meta/), [런타임 규칙 컴파일 주문 워크플로우](../reflective-workflow/), [메타 규칙 검증기·역규칙 컴파일러](../rule-compiler/)

## 보여 주는 기능

- [`createMachine`과 `useMachine`](../../../docs/ko/api/useMachine.md)으로 항과 규칙을 가진 머신을 Model 안에 두기
- `bag` 패턴으로 상태 항 하나만 소비하고 나머지(`item(...)`)는 그대로 두기
- 머신 참조(`[get, controller]`)를 Model의 output으로 내보내고, 다른 머신의 `modules`로 받기
- 규칙의 결과 항에 넣은 `metaAddRule`·`metaDelRule`로 실행 중인 다른 머신의 규칙 바꾸기
- `crl` 조건에서 대상 머신의 최신 규칙을 읽어 같은 규칙을 한 번만 설치
- `trace`로 어떤 규칙이 무엇을 소비했는지 화면에 표시

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '정책 머신 기반 실시간 주문 규칙 변경' 사례를 열고 다음을 해 봅니다.

1. 결제를 누릅니다. 상태가 '결제됨'이 됩니다.
2. '환불 (규칙 없음)'을 누릅니다. 아무 일도 없습니다. 지금 있는 규칙에 refund가 없기 때문입니다.
3. '환불 허용'을 누릅니다. 지금 있는 규칙에 refund가 생깁니다. 이미 허용돼 있으면 아무 일도 없습니다.
4. 환불을 누릅니다. 이제 됩니다.
5. '처음부터 다시'를 누르고, 결제 뒤에 '배송 보류'를 누릅니다. 규칙에서 ship이 사라지고 배송이 듣지 않습니다.
<!-- demo-guide:end -->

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
