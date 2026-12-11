# Linear-logic resource consumption kitchen

Cooks from ingredients. An ingredient is gone once it is used, so one egg cannot make both dough and batter. If machines are new to you, read [Handling state with machines](../../../docs/en/machines.md) first.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `linear-logic-kitchen` · **Tier**: Showcase · Domain theme · **Topic**: Symbolic computation and reasoning
- **When to read**: When modeling consumable resources vs persistent tools as linear multiset rewrite rules
- **Keywords**: `#Logic, constraints & PL` `#State machines & workflows`
<!-- catalog-meta:end -->

1. **Purpose** — A kitchen where an ingredient is gone once it is used. One egg cannot go into both the dough and the batter.
2. **APIs used** — `createMachine`, `useMachine`, `bag`, `rl`
3. **Prerequisites** — [Basic: Rule-based state machine (useMachine)](../basic-machine/), [Vending machine coin & stock rules](../vending-machine/)
4. **Run and observe** — Click Dough. One flour and the egg are gone and there is a dough. Click Batter. It cannot be made without an egg. Click Bread. The dough is gone and the oven is still there. Click Start over and make the Batter first this time. Now the Dough cannot be made.
5. **Try changing** — Challenge: Add a toast recipe that consumes bread and butter while preserving the pan, exploring mutually exclusive meal paths.
6. **Related examples** — [Vending machine coin & stock rules](../vending-machine/), [Lolli linear-logic proof search interpreter](../lolli-interpreter/), [Forward-chaining Datalog-style inference](../forward-chaining/)

## What it shows

- Reading "with A and B, make C" as something that uses A and B up (linear logic)
- Which rule is applied first changes what can be done afterwards
- What is used and still there (a tool) is written on both sides of a rule
- Knowing whether a recipe could be cooked from what `apply(name)` returns

## Reading the rules

```ts
rl("dough", bag("flour", "egg"), "dough")
rl("bread", bag("oven", "dough"), bag("oven", "bread"))
```

`dough` takes out flour and an egg and puts in dough. `bread` takes the oven out and puts it back, so the oven is needed but is not used up.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Linear-logic resource consumption kitchen' in the demo app (`npm run demo:en`) and try the following.

1. Click Dough. One flour and the egg are gone and there is a dough.
2. Click Batter. It cannot be made without an egg.
3. Click Bread. The dough is gone and the oven is still there.
4. Click Start over and make the Batter first this time. Now the Dough cannot be made.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [kitchen.ts](./kitchen.ts) | The `Kitchen` Model and `KitchenPort`. The input is the list of what it has at the start. |
| [kitchen-view.tsx](./kitchen-view.tsx) | The `KitchenView` React component. |
| [kitchen.test.ts](./kitchen.test.ts) | Checks that ingredients go down and tools stay, and that one egg cannot be used twice. |
| [kitchen-view.test.tsx](./kitchen-view.test.tsx) | Checks the same flow by clicking buttons on the screen. |

## Usage

```tsx
const kitchen = Behavon.createModel(Kitchen, ["flour", "flour", "egg", "milk", "butter", "oven", "pan"])
kitchen.cook("batter")
kitchen.cook("dough")
// cooked of view: false. The egg went into the batter
kitchen.dispose()
```
