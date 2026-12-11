# Forward-chaining Datalog-style inference

Derives every ancestor relation from facts of the form "who is a parent of whom". Two rules are applied again and again until nothing new comes out. If machines are new to you, read [Handling state with machines](../../../docs/en/machines.md) first.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `forward-chaining` · **Tier**: Showcase · Domain theme · **Topic**: Symbolic computation and reasoning
- **When to read**: When deriving transitive facts to a fixed point without duplicates using guarded multiset rules
- **Keywords**: `#Logic, constraints & PL`
<!-- catalog-meta:end -->

1. **Purpose** — Derives every ancestor relation from facts of the form 'someone is the parent of someone'.
2. **APIs used** — `createMachine`, `useMachine`, `bag`, `term`, `v`, `crl`
3. **Prerequisites** — [Basic: Rule-based state machine (useMachine)](../basic-machine/), [Elevator floor-selection strategy](../elevator/)
4. **Run and observe** — Click Infer. Six ancestor relations appear under Derived facts. Click it again. Nothing changes. Type joe as the parent and kim as the child, click Add fact, then Infer. The four ancestors of kim are added. A fact that is already there cannot be added again.
5. **Try changing** — Challenge: Add a `sibling(X, Y)` derivation rule with a duplicate-guard `crl` condition and run inference to its fixed point.
6. **Related examples** — [Linear-logic resource consumption kitchen](../linear-logic-kitchen/), [Arc-consistency constraint story designer](../constraint-story-designer/), [Lolli linear-logic proof search interpreter](../lolli-interpreter/)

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

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Forward-chaining Datalog-style inference' in the demo app (`npm run demo:en`) and try the following.

1. Click Infer. Six ancestor relations appear under Derived facts.
2. Click it again. Nothing changes.
3. Type joe as the parent and kim as the child, click Add fact, then Infer. The four ancestors of kim are added.
4. A fact that is already there cannot be added again.
<!-- demo-guide:end -->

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
