# 신호등 상태기계

빨강, 초록, 노랑을 차례로 도는 신호등입니다. 어느 색에서든 고장 나면 점멸하고, 수리하면 빨강부터 다시 시작합니다. 머신을 처음 본다면 [머신으로 상태 다루기](../../../docs/ko/machines.md)를 먼저 읽으세요.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `traffic-light` · **분류**: Integrated · 간단한 통합 · **주제**: 상태 전이와 규칙 선택
- **언제 보는가**: 순환 상태 전이와 '어떤 색에서든 고장 상태로 즉시 이동'하는 와일드카드 규칙을 유한 상태기계로 짤 때
- **테마 키워드**: `#상태기계·업무 워크플로우`
<!-- catalog-meta:end -->

1. **목적** — 빨강, 초록, 노랑을 도는 신호등입니다. 어느 색에서든 고장 날 수 있습니다.
2. **사용 기능** — `createMachine`, `useMachine`, `term`, `v`, `rl`
3. **선행 지식** — [기초: 규칙 기반 상태기계 (useMachine)](../basic-machine/)
4. **실행과 관찰** — 다음을 세 번 눌러 한 바퀴 돕니다. '고장 내기'를 누릅니다. 어느 색이었든 점멸이 됩니다. 점멸 중에는 다음과 '고장 내기'가 눌리지 않습니다. 화면이 고장 상태에서 두 버튼을 막고, Model의 `next`도 점멸 상태에서는 `step()`을 부르지 않습니다. 수리를 누르면 빨강부터 다시 시작합니다.
5. **직접 해보기** — 초록과 빨강 사이에 보행자 전용 신호('walk') 단계를 규칙 한 줄로 추가해 순환 순서가 바뀌고 고장 규칙은 그대로 모든 색에서 동작하는지 확인해 보세요.
6. **관련 예제** — [기초: 규칙 기반 상태기계 (useMachine)](../basic-machine/), [개찰구 토큰 상태기계](../turnstile/), [미디어 플레이어 중첩 상태](../media-player/)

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

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '신호등 상태기계' 사례를 열고 다음을 해 봅니다.

1. 다음을 세 번 눌러 한 바퀴 돕니다.
2. '고장 내기'를 누릅니다. 어느 색이었든 점멸이 됩니다.
3. 점멸 중에는 다음과 '고장 내기'가 눌리지 않습니다. 화면이 고장 상태에서 두 버튼을 막고, Model의 `next`도 점멸 상태에서는 `step()`을 부르지 않습니다.
4. 수리를 누르면 빨강부터 다시 시작합니다.
<!-- demo-guide:end -->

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
