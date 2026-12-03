# 참·거짓 식 줄이기

`and`, `or`, `not`으로 된 식을 논리 법칙으로 줄입니다. 값을 모르는 명제(`"p"`)는 그대로 남습니다. 머신을 처음 본다면 [머신으로 상태 다루기](../../../docs/ko/machines.md)를 먼저 읽으세요.

## 보여 주는 기능

- 논리 법칙 하나를 규칙 하나로 적기
- 규칙이 식 전체뿐 아니라 안쪽 부분에도 적용됨
- `step()`으로 한 번씩, `rewrite()`로 더 줄일 것이 없을 때까지
- `trace`로 어떤 법칙이 적용됐는지 차례로 보기

## 규칙 읽기

```ts
rl("not-not", not(not(v("P"))), v("P"))
rl("and-same", and(v("P"), v("P")), v("P"))
```

`not-not`은 "아닌 것이 아니다"를 원래 것으로 바꿉니다. `and-same`은 같은 `v`를 두 번 적었으므로 양쪽이 같은 식일 때만 맞습니다.

## 구성

| 파일 | 역할 |
| --- | --- |
| [simplifier.ts](./simplifier.ts) | `Simplifier` Model과 `SimplifierPort`. input은 줄일 식입니다. 식을 만드는 `and`·`or`·`not`도 내보냅니다. |
| [simplifier-view.tsx](./simplifier-view.tsx) | `SimplifierView` React 컴포넌트. |
| [simplifier.test.ts](./simplifier.test.ts) | 한 단계씩 줄이는 과정과 끝까지 줄인 결과를 확인합니다. |
| [simplifier-view.test.tsx](./simplifier-view.test.tsx) | 화면에서 버튼을 눌러 같은 흐름을 확인합니다. |

## 사용

```tsx
const simplifier = Behavon.createModel(Simplifier, and(or(false, "p"), not(not(true))))
simplifier.simplify()
// view의 expression: "p"
// view의 steps: ["or-false-left: (p & !!true)", "not-not: (p & true)", "and-true-right: p"]
simplifier.dispose()
```
