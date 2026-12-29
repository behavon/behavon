# 부울 논리식 자동 간소화기

`and`, `or`, `not`으로 된 식을 논리 법칙으로 줄입니다. 값을 모르는 명제(`"p"`)는 그대로 남습니다. 머신을 처음 본다면 [머신으로 상태 다루기](../../../docs/ko/machines.md)를 먼저 읽으세요.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `boolean-simplifier` · **분류**: Showcase · 테마별 응용 · **주제**: 식 계산과 추론
- **언제 보는가**: 논리 대수 법칙을 항 재작성 규칙(rl)으로 적어 복합 논리식을 단계별로 줄이고 적용 법칙을 추적할 때
- **테마 키워드**: `#논리·제약 해결·언어 구현`
<!-- catalog-meta:end -->

1. **목적** — 참·거짓 식을 논리 법칙으로 줄입니다. !는 '아니다', &는 '그리고', |는 '또는'이고, p와 q는 값을 모르는 명제입니다.
2. **사용 기능** — `createMachine`, `useMachine`, `term`, `v`, `rl`
3. **선행 지식** — [기초: 규칙 기반 상태기계 (useMachine)](../basic-machine/)
4. **실행과 관찰** — '한 단계'를 누를 때마다 법칙 하나가 적용되고, 아래에 '법칙 이름: 그 뒤의 식'이 기록됩니다. '끝까지'를 누르면 더 줄일 것이 없을 때까지 갑니다. '한 단계'만 누를 때는, 더 줄일 것이 없는지를 한 번 더 눌러 봐야 알 수 있습니다. 그때 버튼이 꺼집니다.
5. **직접 해보기** — 과제: 드모르간 법칙(`!(P & Q) -> (!P | !Q)`) 규칙을 추가하고 복합 부정 논리식이 단말 변수까지 더 간단히 줄어드는지 확인해 보세요.
6. **관련 예제** — [페아노 구조적 자연수 산술](../peano-arithmetic/), [람다 대수 β-축약과 발산 제어](../lambda-calculus/), [메타 규칙 검증기·역규칙 컴파일러](../rule-compiler/)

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

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '부울 논리식 자동 간소화기' 사례를 열고 다음을 해 봅니다.

1. '한 단계'를 누를 때마다 법칙 하나가 적용되고, 아래에 '법칙 이름: 그 뒤의 식'이 기록됩니다.
2. '끝까지'를 누르면 ((false | p) & !!(q | true))가 p로 줄어들고 두 버튼이 비활성화됩니다.
3. '한 단계'만 누를 때는, 더 줄일 것이 없는지를 한 번 더 눌러 봐야 알 수 있습니다. 그때 버튼이 꺼집니다.
<!-- demo-guide:end -->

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
