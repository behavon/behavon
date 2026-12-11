# 엘리베이터 층 선택 전략

4층 건물의 엘리베이터입니다. 호출된 층으로 한 층씩 움직이고, 호출이 여럿이면 가까운 층부터 갑니다. 머신을 처음 본다면 [머신으로 상태 다루기](../../../docs/ko/machines.md)를 먼저 읽으세요.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `elevator` · **분류**: Integrated · 간단한 통합 · **주제**: 상태 전이와 규칙 선택
- **언제 보는가**: 여러 호출 층 후보 중 조건부 규칙(crl)과 사용자 정의 우선순위(strategy)로 가장 가까운 층부터 이동할 때
- **테마 키워드**: `#상태기계·업무 워크플로우`
<!-- catalog-meta:end -->

1. **목적** — 4층 건물의 엘리베이터입니다. 호출된 층으로 한 층씩 움직입니다.
2. **사용 기능** — `createMachine`, `useMachine`, `bag`, `term`, `v`, `rl`, `crl`
3. **선행 지식** — [기초: 규칙 기반 상태기계 (useMachine)](../basic-machine/)
4. **실행과 관찰** — '3층 호출'을 누릅니다. 호출에 3이 생기고 엘리베이터는 아직 움직이지 않습니다. '한 단계 진행'을 두 번 눌러 3층으로 갑니다. 한 번 더 누르면 3층에 멈추고 호출이 지워집니다. '1층 호출'과 '4층 호출'을 누르고 진행합니다. 가까운 4층부터 갑니다. 지금 있는 층을 호출하면 움직이지 않고 호출만 지워집니다. 같은 층을 두 번 호출하면 호출이 둘 쌓여 두 번 멈춥니다.
5. **직접 해보기** — 가장 가까운 층 우선 전략 대신 가장 먼저 호출된 층이나 위쪽 방향을 우선하도록 strategy 함수를 바꿔 이동 순서를 비교해 보세요.
6. **관련 예제** — [신호등 상태기계](../traffic-light/), [미디어 플레이어 중첩 상태](../media-player/), [재작성 실행 전략 DSL과 최적화기](../strategy-language/)

## 보여 주는 기능

- `crl`의 조건으로 갈 수 있는 방향만 남기기
- 같은 `v`를 두 번 적어 "지금 있는 층의 호출"을 찾기
- 맞는 규칙이 여럿일 때 `step`에 고르는 함수를 넘겨 가까운 호출을 고르기
- 고르는 함수는 후보의 규칙 이름과 `v` 자리의 값을 읽음

## 규칙 읽기

```ts
rl("arrive", bag(at(v("Floor")), call(v("Floor"))), at(v("Floor")))
crl("up-2", bag(at(2), call(v("Target"))), bag(at(3), call(v("Target"))), (bindings) => target(bindings) > 2)
```

`arrive`는 엘리베이터가 있는 층과 호출된 층이 같을 때만 맞고, 그 호출을 꺼내 없앱니다. `up-2`는 2층에 있고 더 위층의 호출이 있을 때만 맞습니다. 3층에서 1층과 4층이 모두 호출되면 올라가는 규칙과 내려가는 규칙이 둘 다 맞고, 고르는 함수가 가까운 쪽을 고릅니다.

규칙의 "바꿀 모양"에서는 계산을 할 수 없어서(층 + 1) 층마다 규칙을 적었습니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '엘리베이터 층 선택 전략' 사례를 열고 다음을 해 봅니다.

1. '3층 호출'을 누릅니다. 호출에 3이 생기고 엘리베이터는 아직 움직이지 않습니다.
2. '한 단계 진행'을 두 번 눌러 3층으로 갑니다.
3. 한 번 더 누르면 3층에 멈추고 호출이 지워집니다.
4. '1층 호출'과 '4층 호출'을 누르고 진행합니다. 가까운 4층부터 갑니다.
5. 지금 있는 층을 호출하면 움직이지 않고 호출만 지워집니다. 같은 층을 두 번 호출하면 호출이 둘 쌓여 두 번 멈춥니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [elevator.ts](./elevator.ts) | `Elevator` Model과 `ElevatorPort`. |
| [elevator-view.tsx](./elevator-view.tsx) | `ElevatorView` React 컴포넌트. |
| [elevator.test.ts](./elevator.test.ts) | 이동, 도착, 가까운 호출 우선을 확인합니다. |
| [elevator-view.test.tsx](./elevator-view.test.tsx) | 화면에서 버튼을 눌러 같은 흐름을 확인합니다. |

## 사용

```tsx
const elevator = Behavon.createModel(Elevator, undefined)
root.render(<ElevatorView elevator={elevator} />)
// 화면을 내린 뒤
elevator.dispose()
```
