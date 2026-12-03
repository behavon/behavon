# 엘리베이터

4층 건물의 엘리베이터입니다. 호출된 층으로 한 층씩 움직이고, 호출이 여럿이면 가까운 층부터 갑니다. 머신을 처음 본다면 [머신으로 상태 다루기](../../../docs/ko/machines.md)를 먼저 읽으세요.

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
