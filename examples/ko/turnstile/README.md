# 개찰구 토큰 상태기계

동전을 넣으면 열리고, 한 사람이 지나가면 다시 잠기는 개찰구입니다. 잠긴 채로 밀면 아무 일도 없고, 열린 채로 동전을 더 넣으면 돌려줍니다. 머신을 처음 본다면 [머신으로 상태 다루기](../../../docs/ko/machines.md)를 먼저 읽으세요.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `turnstile` · **분류**: Integrated · 간단한 통합 · **주제**: 상태 전이와 규칙 선택
- **언제 보는가**: 동전 투입과 통과 같은 외부 입력을 토큰 묶음(bag)에 넣고 규칙이 이를 소비하며 잠금·해제를 전환할 때
- **테마 키워드**: `#상태기계·업무 워크플로우`
<!-- catalog-meta:end -->

1. **목적** — 동전을 넣으면 열리고, 한 사람이 지나가면 다시 잠기는 개찰구입니다.
2. **사용 기능** — `createMachine`, `useMachine`, `bag`, `rl`
3. **선행 지식** — [기초: 규칙 기반 상태기계 (useMachine)](../basic-machine/)
4. **실행과 관찰** — 잠긴 채 밀기를 누릅니다. 지나가지 못합니다. '동전 넣기'를 누르고 밀기를 누릅니다. 통과가 1명이 되고 다시 잠깁니다. '동전 넣기'를 두 번 누릅니다. 두 번째 동전은 돌려줍니다. 맨 아래 줄은 방금 누른 입력이 어떻게 처리됐는지 보여 줍니다.
5. **직접 해보기** — 동전 1개 대신 동전 2개가 모여야 열리도록 unlock 규칙의 왼쪽 bag을 바꾸고 동전 반환 조건을 확인해 보세요.
6. **관련 예제** — [신호등 상태기계](../traffic-light/), [자판기 동전·재고 규칙](../vending-machine/), [선형논리 자원 소비 레시피 추론](../linear-logic-kitchen/)

## 보여 주는 기능

- 들어온 입력(동전, 밀기)을 상태에 넣고 규칙이 꺼내 쓰게 하기
- `bag` 규칙은 적은 것만 꺼내 쓰고 나머지는 그대로 둠
- `replaceTerm`으로 상태에 값을 더하고 `rewrite`로 처리
- 규칙이 내놓은 것(`passed`, `refund`)을 세어 화면에 표시
- 방금 들어온 입력을 어느 규칙이 처리했는지 `trace`에서 읽어 화면에 표시

## 규칙 읽기

```ts
rl("unlock", bag("locked", "coin"), "unlocked")
rl("pass", bag("unlocked", "push"), bag("locked", "passed"))
```

`unlock`은 `"locked"`와 `"coin"`을 함께 꺼내고 `"unlocked"`를 넣습니다. 동전이 없으면 맞지 않습니다. 입력 하나는 규칙 하나에 한 번만 쓰이므로, 동전 하나로 두 번 열 수 없습니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '개찰구 토큰 상태기계' 사례를 열고 다음을 해 봅니다.

1. 잠긴 채 밀기를 누릅니다. 지나가지 못합니다.
2. '동전 넣기'를 누르고 밀기를 누릅니다. 통과가 1명이 되고 다시 잠깁니다.
3. '동전 넣기'를 두 번 누릅니다. 두 번째 동전은 돌려줍니다.
4. 맨 아래 줄은 방금 누른 입력이 어떻게 처리됐는지 보여 줍니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [turnstile.ts](./turnstile.ts) | `Turnstile` Model과 `TurnstilePort`. |
| [turnstile-view.tsx](./turnstile-view.tsx) | `TurnstileView` React 컴포넌트. |
| [turnstile.test.ts](./turnstile.test.ts) | 잠금·통과·반환, 마지막 입력을 처리한 규칙과 입력 수를 확인합니다. |
| [turnstile-view.test.tsx](./turnstile-view.test.tsx) | 화면에서 버튼을 눌러 같은 흐름을 확인합니다. |

## 사용

```tsx
const turnstile = Behavon.createModel(Turnstile, undefined)
root.render(<TurnstileView turnstile={turnstile} />)
// 화면을 내린 뒤
turnstile.dispose()
```
