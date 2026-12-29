# Boolean expression simplifier

Simplifies an expression made of `and`, `or`, and `not` with logic laws. A proposition whose value is not known (`"p"`) is left as it is. If machines are new to you, read [Handling state with machines](../../../docs/en/machines.md) first.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `boolean-simplifier` · **Tier**: Showcase · Domain theme · **Topic**: Symbolic computation and reasoning
- **When to read**: When simplifying symbolic Boolean ASTs step by step using declarative algebraic rewrite rules
- **Keywords**: `#Logic, constraints & PL`
<!-- catalog-meta:end -->

1. **Purpose** — Simplifies a true/false expression with the laws of logic. ! is 'not', & is 'and', | is 'or', and p and q are propositions whose value is not known.
2. **APIs used** — `createMachine`, `useMachine`, `term`, `v`, `rl`
3. **Prerequisites** — [Basic: Rule-based state machine (useMachine)](../basic-machine/)
4. **Run and observe** — Each click of One step applies one law and records 'law: the expression after it' below. To the end goes on until nothing is left to simplify. With One step alone, whether nothing is left is only known after one more click. The buttons are disabled then.
5. **Try changing** — Challenge: Add De Morgan's law (`!(P & Q) -> (!P | !Q)`) to the simplifier rules and test nested negated conjunctions.
6. **Related examples** — [Peano structural arithmetic](../peano-arithmetic/), [Untyped lambda calculus & step budgets](../lambda-calculus/), [Meta-rule safety checker & inverse compiler](../rule-compiler/)

## What it shows

- Writing one logic law as one rule
- Rules apply to the whole expression and to the parts inside it
- One at a time with `step()`, or until nothing is left with `rewrite()`
- Seeing which laws were applied, in order, with `trace`

## Reading the rules

```ts
rl("not-not", not(not(v("P"))), v("P"))
rl("and-same", and(v("P"), v("P")), v("P"))
```

`not-not` changes "not not P" into P. `and-same` writes the same `v` twice, so it matches only when both sides are the same expression.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Boolean expression simplifier' in the demo app (`npm run demo:en`) and try the following.

1. Each click of One step applies one law and records 'law: the expression after it' below.
2. To the end reduces ((false | p) & !!(q | true)) to p and disables both buttons.
3. With One step alone, whether nothing is left is only known after one more click. The buttons are disabled then.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [simplifier.ts](./simplifier.ts) | The `Simplifier` Model and `SimplifierPort`. The input is the expression. It also exports `and`, `or`, and `not` for building expressions. |
| [simplifier-view.tsx](./simplifier-view.tsx) | The `SimplifierView` React component. |
| [simplifier.test.ts](./simplifier.test.ts) | Checks simplifying step by step and the fully simplified result. |
| [simplifier-view.test.tsx](./simplifier-view.test.tsx) | Checks the same flow by clicking buttons on the screen. |

## Usage

```tsx
const simplifier = Behavon.createModel(Simplifier, and(or(false, "p"), not(not(true))))
simplifier.simplify()
// expression of view: "p"
// steps of view: ["or-false-left: (p & !!true)", "not-not: (p & true)", "and-true-right: p"]
simplifier.dispose()
```
