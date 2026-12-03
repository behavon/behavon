# Forward chaining

Derives every ancestor relation from facts of the form "who is a parent of whom". Two rules are applied again and again until nothing new comes out. If machines are new to you, read [Handling state with machines](../../../docs/en/machines.md) first.

## What it shows

- Keeping facts in a `bag` and letting rules make new facts from them
- Writing the facts a rule used again in its result, so that facts do not disappear
- A `bag` inside a `term` matches as a whole, so `v("Rest")` receives every other fact
- Looking at `Rest` in the condition so that a fact that is already there is not made again (without it, it never finishes)
- Adding a fact later and inferring again

## Reading the rules

```ts
crl(
  "ancestor-step",
  term("kb", bag(ancestor(v("X"), v("Y")), parent(v("Y"), v("Z")), v("Rest"))),
  term("kb", bag(ancestor(v("X"), v("Y")), parent(v("Y"), v("Z")), ancestor(v("X"), v("Z")), v("Rest"))),
  (b) => !hasAncestor(b.get("Rest"), b.get("X"), b.get("Z")),
)
```

If X is an ancestor of Y and Y is a parent of Z, then X is an ancestor of Z. The `v("Y")` in the middle is written in both facts, so only facts that connect match. The condition is `true` only while `ancestor(X, Z)` is not there yet.

## Files

| File | Role |
| --- | --- |
| [family.ts](./family.ts) | The `Family` Model and `FamilyPort`. The input is a list of `[parent, child]` pairs. |
| [family-view.tsx](./family-view.tsx) | The `FamilyView` React component. |
| [family.test.ts](./family.test.ts) | Checks that every ancestor is derived, that inferring again changes nothing, and what happens after a fact is added. |
| [family-view.test.tsx](./family-view.test.tsx) | Checks the same flow by clicking buttons on the screen. |

## Usage

```tsx
const family = Behavon.createModel(Family, [["tom", "bob"], ["bob", "ann"]])
family.infer()
// "ancestor(tom, ann)" is added to facts of view
family.dispose()
```
