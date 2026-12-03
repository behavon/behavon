# 개찰구

동전을 넣으면 열리고, 한 사람이 지나가면 다시 잠기는 개찰구입니다. 잠긴 채로 밀면 아무 일도 없고, 열린 채로 동전을 더 넣으면 돌려줍니다. 머신을 처음 본다면 [머신으로 상태 다루기](../../../docs/ko/machines.md)를 먼저 읽으세요.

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
