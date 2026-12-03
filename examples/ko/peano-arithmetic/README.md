# 페아노 산술

자연수를 `zero`와 `s(수)`로 적고(2는 `s(s(zero))`), 덧셈과 곱셈을 규칙 네 개로 계산합니다. 언어의 숫자 연산을 쓰지 않습니다. 머신을 처음 본다면 [머신으로 상태 다루기](../../../docs/ko/machines.md)를 먼저 읽으세요.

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
