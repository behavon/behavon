# 신호등

빨강, 초록, 노랑을 차례로 도는 신호등입니다. 어느 색에서든 고장 나면 점멸하고, 수리하면 빨강부터 다시 시작합니다. 머신을 처음 본다면 [머신으로 상태 다루기](../../../docs/ko/machines.md)를 먼저 읽으세요.

## 보여 주는 기능

- [`createMachine` / `useMachine`](../../../docs/ko/api/useMachine.md)로 유한 상태기계 만들기: 상태 하나와, 바뀌는 길마다 규칙 하나
- `step()`은 맞는 규칙 중 먼저 적은 것을 적용
- `v`를 쓴 규칙 하나로 모든 색의 고장을 처리
- 맞지 않는 규칙을 `apply`하면 아무 일도 일어나지 않음

## 규칙 읽기

```ts
rl("go", term("light", "red"), term("light", "green"))
rl("fail", term("light", v("Color")), "blinking")
```

`go`는 빨강일 때만 맞습니다. `fail`은 `v("Color")` 자리에 어떤 색이 와도 맞으므로, 색마다 고장 규칙을 따로 적지 않아도 됩니다. 점멸 중인 신호등은 `light(...)` 모양이 아니라서 `fail`도 색 규칙도 맞지 않습니다.

## 구성

| 파일 | 역할 |
| --- | --- |
| [traffic-light.ts](./traffic-light.ts) | `TrafficLight` Model과 `TrafficLightPort`. |
| [traffic-light-view.tsx](./traffic-light-view.tsx) | `TrafficLightView` React 컴포넌트. |
| [traffic-light.test.ts](./traffic-light.test.ts) | 색이 도는 순서와 고장·수리를 확인합니다. |
| [traffic-light-view.test.tsx](./traffic-light-view.test.tsx) | 화면에서 버튼을 눌러 같은 흐름을 확인합니다. |

## 사용

```tsx
const light = Behavon.createModel(TrafficLight, undefined)
root.render(<TrafficLightView light={light} />)
// 화면을 내린 뒤
light.dispose()
```
