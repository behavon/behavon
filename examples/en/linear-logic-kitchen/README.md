# Linear logic kitchen

Cooks from ingredients. An ingredient is gone once it is used, so one egg cannot make both dough and batter. If machines are new to you, read [Handling state with machines](../../../docs/en/machines.md) first.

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
