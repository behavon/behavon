# Peano structural arithmetic

Writes natural numbers as `zero` and `s(number)` (2 is `s(s(zero))`) and calculates addition and multiplication with four rules. It does not use the number operations of the language. If machines are new to you, read [Handling state with machines](../../../docs/en/machines.md) first.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `peano-arithmetic` · **Tier**: Showcase · Domain theme · **Topic**: Symbolic computation and reasoning
- **When to read**: When computing addition and multiplication purely by structural term rewriting over zero and s(N)
- **Keywords**: `#Logic, constraints & PL`
<!-- catalog-meta:end -->

1. **Purpose** — Writes a number as zero wrapped in s that many times (2 is s(s(zero))) and computes addition and multiplication with four rules. The numbers of the language are not used.
2. **APIs used** — `createMachine`, `useMachine`, `term`, `v`, `rl`
3. **Prerequisites** — [Basic: Rule-based state machine (useMachine)](../basic-machine/), [Boolean expression simplifier](../boolean-simplifier/)
4. **Run and observe** — Click One step a few times. The current term changes in one place at a time. Calculate runs to the end and shows 3 * 4 = 12. Once the result is there, the buttons are disabled.
5. **Try changing** — Challenge: Add two exponentiation rules (`pow(M, zero)` and `pow(M, s(N))`) to compute `2 ^ 3 = 8` purely by term rewriting.
6. **Related examples** — [Boolean expression simplifier](../boolean-simplifier/), [Untyped lambda calculus & step budgets](../lambda-calculus/), [Meta-circular interpreter & Reflective Tower](../reflective-interpreter/)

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

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Peano structural arithmetic' in the demo app (`npm run demo:en`) and try the following.

1. Click One step a few times. The current term changes in one place at a time.
2. Calculate runs to the end and shows 3 * 4 = 12.
3. Once the result is there, the buttons are disabled.
<!-- demo-guide:end -->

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
