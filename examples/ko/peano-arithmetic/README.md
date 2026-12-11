# 페아노 구조적 자연수 산술

자연수를 `zero`와 `s(수)`로 적고(2는 `s(s(zero))`), 덧셈과 곱셈을 규칙 네 개로 계산합니다. 언어의 숫자 연산을 쓰지 않습니다. 머신을 처음 본다면 [머신으로 상태 다루기](../../../docs/ko/machines.md)를 먼저 읽으세요.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `peano-arithmetic` · **분류**: Showcase · 테마별 응용 · **주제**: 식 계산과 추론
- **언제 보는가**: 숫자 기본형 없이 zero와 s(N) 항 구조와 재작성 규칙 네 줄만으로 덧셈·곱셈 계산기를 정의해 볼 때
- **테마 키워드**: `#논리·제약 해결·언어 구현`
<!-- catalog-meta:end -->

1. **목적** — 숫자를 zero에 s를 몇 번 씌웠는가로 적고(2는 s(s(zero))), 덧셈과 곱셈을 규칙 네 개로 계산합니다. 언어의 숫자 연산을 쓰지 않습니다.
2. **사용 기능** — `createMachine`, `useMachine`, `term`, `v`, `rl`
3. **선행 지식** — [기초: 규칙 기반 상태기계 (useMachine)](../basic-machine/), [부울 논리식 자동 간소화기](../boolean-simplifier/)
4. **실행과 관찰** — '한 단계'를 몇 번 누릅니다. 지금 식이 한 번에 한 곳씩 바뀝니다. 계산을 누르면 끝까지 가서 3 * 4 = 12가 나옵니다. 결과가 나오면 버튼이 꺼집니다.
5. **직접 해보기** — 과제: 거듭제곱(`pow(M, zero) -> s(zero)`, `pow(M, s(N)) -> times(M, pow(M, N))`) 규칙 두 줄을 추가해 `2 ^ 3 = 8`을 규칙만으로 계산해 보세요.
6. **관련 예제** — [부울 논리식 자동 간소화기](../boolean-simplifier/), [람다 대수 β-축약과 발산 제어](../lambda-calculus/), [메타 순환 인터프리터와 Reflective Tower](../reflective-interpreter/)

## 보여 주는 기능

- 값을 구조로 표현하고 규칙으로 계산하기
- 규칙이 자기 결과에 다시 적용되며 계산이 진행됨
- `rewrite(maxSteps)`가 돌려주는 `steps`로 적용 횟수 세기
- 횟수를 다 쓰면 계산이 덜 끝난 채로 멈추고, 다시 부르면 이어서 계산

## 규칙 읽기

```ts
rl("plus-zero", term("plus", "zero", v("N")), v("N"))
rl("plus-succ", term("plus", succ(v("M")), v("N")), succ(term("plus", v("M"), v("N"))))
```

0 + N은 N입니다. (M + 1) + N은 (M + N) + 1입니다. 두 번째 규칙이 왼쪽 수를 하나씩 줄이다가 0이 되면 첫 번째 규칙이 끝냅니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '페아노 구조적 자연수 산술' 사례를 열고 다음을 해 봅니다.

1. '한 단계'를 몇 번 누릅니다. 지금 식이 한 번에 한 곳씩 바뀝니다.
2. 계산을 누르면 끝까지 가서 3 * 4 = 12가 나옵니다.
3. 결과가 나오면 버튼이 꺼집니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [arithmetic.ts](./arithmetic.ts) | `Arithmetic` Model과 `ArithmeticPort`. input은 두 수와 연산입니다. |
| [arithmetic-view.tsx](./arithmetic-view.tsx) | `ArithmeticView` React 컴포넌트. |
| [arithmetic.test.ts](./arithmetic.test.ts) | 덧셈, 곱셈, 도중에 멈춘 계산을 확인합니다. |
| [arithmetic-view.test.tsx](./arithmetic-view.test.tsx) | 화면에서 버튼을 눌러 같은 흐름을 확인합니다. |

## 사용

```tsx
const sum = Behavon.createModel(Arithmetic, { left: 2, right: 3, operator: "plus" })
sum.calculate(100)
// view: { expression: "2 + 3", term: "s(s(s(s(s(zero)))))", result: 5, steps: 3 }
sum.dispose()
```
