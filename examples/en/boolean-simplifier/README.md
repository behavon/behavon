# Boolean simplifier

Simplifies an expression made of `and`, `or`, and `not` with logic laws. A proposition whose value is not known (`"p"`) is left as it is. If machines are new to you, read [Handling state with machines](../../../docs/en/machines.md) first.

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
