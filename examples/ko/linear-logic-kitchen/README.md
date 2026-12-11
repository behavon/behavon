# 선형논리 자원 소비 레시피 추론

재료로 요리를 합니다. 재료는 쓰면 없어지므로, 달걀 하나로 반죽과 팬케이크 반죽을 둘 다 만들 수는 없습니다. 머신을 처음 본다면 [머신으로 상태 다루기](../../../docs/ko/machines.md)를 먼저 읽으세요.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `linear-logic-kitchen` · **분류**: Showcase · 테마별 응용 · **주제**: 식 계산과 추론
- **언제 보는가**: 한 번 쓰면 사라지는 재료(선형 자원)와 계속 남는 도구를 구분해 가능한 조합 경로를 규칙으로 탐색할 때
- **테마 키워드**: `#논리·제약 해결·언어 구현` `#상태기계·업무 워크플로우`
<!-- catalog-meta:end -->

1. **목적** — 재료는 쓰면 없어지는 부엌입니다. 달걀 하나로 반죽과 팬케이크 반죽을 둘 다 만들 수는 없습니다.
2. **사용 기능** — `createMachine`, `useMachine`, `bag`, `rl`
3. **선행 지식** — [기초: 규칙 기반 상태기계 (useMachine)](../basic-machine/), [자판기 동전·재고 규칙](../vending-machine/)
4. **실행과 관찰** — 반죽을 누릅니다. 밀가루와 달걀이 하나씩 줄고 반죽이 생깁니다. '팬케이크 반죽'을 누릅니다. 달걀이 없어 못 만듭니다. 빵을 누릅니다. 반죽은 없어지고 오븐은 남습니다. '처음부터 다시'를 누르고 이번에는 '팬케이크 반죽'부터 만듭니다. 이번에는 반죽을 못 만듭니다.
5. **직접 해보기** — 과제: 버터와 빵을 소비해 토스트를 만드는 규칙(팬은 보존)을 추가하고, 초기 재료 배분에 따라 만들 수 있는 조합이 어떻게 달라지는지 확인해 보세요.
6. **관련 예제** — [자판기 동전·재고 규칙](../vending-machine/), [선형논리(Lolli) 목표 지향 증명 탐색기](../lolli-interpreter/), [전방향 추론(Forward Chaining) 엔진](../forward-chaining/)

## 보여 주는 기능

- "A와 B가 있으면 C를 만든다"를 쓰면 없어지는 것으로 읽기(선형 논리)
- 어느 규칙을 먼저 적용하느냐에 따라 그 뒤에 할 수 있는 일이 달라짐
- 쓰고도 남는 것(도구)은 규칙의 양쪽에 적기
- `apply(이름)`이 돌려주는 값으로 만들 수 있었는지 알기

## 규칙 읽기

```ts
rl("dough", bag("flour", "egg"), "dough")
rl("bread", bag("oven", "dough"), bag("oven", "bread"))
```

`dough`는 밀가루와 달걀을 꺼내 쓰고 반죽을 넣습니다. `bread`는 오븐을 꺼냈다가 다시 넣으므로, 오븐이 있어야 하지만 없어지지는 않습니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '선형논리 자원 소비 레시피 추론' 사례를 열고 다음을 해 봅니다.

1. 반죽을 누릅니다. 밀가루와 달걀이 하나씩 줄고 반죽이 생깁니다.
2. '팬케이크 반죽'을 누릅니다. 달걀이 없어 못 만듭니다.
3. 빵을 누릅니다. 반죽은 없어지고 오븐은 남습니다.
4. '처음부터 다시'를 누르고 이번에는 '팬케이크 반죽'부터 만듭니다. 이번에는 반죽을 못 만듭니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [kitchen.ts](./kitchen.ts) | `Kitchen` Model과 `KitchenPort`. input은 처음 가진 것의 목록입니다. |
| [kitchen-view.tsx](./kitchen-view.tsx) | `KitchenView` React 컴포넌트. |
| [kitchen.test.ts](./kitchen.test.ts) | 재료가 줄고 도구가 남는지, 달걀 하나를 두 번 쓸 수 없는지 확인합니다. |
| [kitchen-view.test.tsx](./kitchen-view.test.tsx) | 화면에서 버튼을 눌러 같은 흐름을 확인합니다. |

## 사용

```tsx
const kitchen = Behavon.createModel(Kitchen, ["flour", "flour", "egg", "milk", "butter", "oven", "pan"])
kitchen.cook("batter")
kitchen.cook("dough")
// view의 cooked: false. 달걀을 batter에 썼습니다
kitchen.dispose()
```
