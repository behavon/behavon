# Peano arithmetic

Writes natural numbers as `zero` and `s(number)` (2 is `s(s(zero))`) and calculates addition and multiplication with four rules. It does not use the number operations of the language. If machines are new to you, read [Handling state with machines](../../../docs/en/machines.md) first.

## What it shows

- Representing values as structure and calculating with rules
- A calculation proceeds as rules apply again to their own results
- Counting applications with the `steps` returned by `rewrite(maxSteps)`
- When the count runs out the calculation stops unfinished, and calling again continues it

## Reading the rules

```ts
rl("plus-zero", term("plus", "zero", v("N")), v("N"))
rl("plus-succ", term("plus", succ(v("M")), v("N")), succ(term("plus", v("M"), v("N"))))
```

0 + N is N. (M + 1) + N is (M + N) + 1. The second rule lowers the left number by one each time, and when it reaches 0 the first rule finishes.

## Files

| File | Role |
| --- | --- |
| [arithmetic.ts](./arithmetic.ts) | The `Arithmetic` Model and `ArithmeticPort`. The input is two numbers and an operator. |
| [arithmetic-view.tsx](./arithmetic-view.tsx) | The `ArithmeticView` React component. |
| [arithmetic.test.ts](./arithmetic.test.ts) | Checks addition, multiplication, and a calculation stopped partway. |
| [arithmetic-view.test.tsx](./arithmetic-view.test.tsx) | Checks the same flow by clicking buttons on the screen. |

## Usage

```tsx
const sum = Behavon.createModel(Arithmetic, { left: 2, right: 3, operator: "plus" })
sum.calculate(100)
// view: { expression: "2 + 3", term: "s(s(s(s(s(zero)))))", result: 5, steps: 3 }
sum.dispose()
```
