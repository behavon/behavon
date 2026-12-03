# 재료를 쓰는 부엌

재료로 요리를 합니다. 재료는 쓰면 없어지므로, 달걀 하나로 반죽과 팬케이크 반죽을 둘 다 만들 수는 없습니다. 머신을 처음 본다면 [머신으로 상태 다루기](../../../docs/ko/machines.md)를 먼저 읽으세요.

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
