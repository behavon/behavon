# Vending machine coin & stock rules

Buys a cola with two coins and a water with one. Nothing can be bought without enough coins or stock, and the remaining coins are given back. If machines are new to you, read [Handling state with machines](../../../docs/en/machines.md) first.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `vending-machine` · **Tier**: Integrated · Small flow · **Topic**: State transitions and rule selection
- **When to read**: When modeling coins and inventory as multiset tokens for declarative purchase, depletion, and refund rules
- **Keywords**: `#State machines & workflows`
<!-- catalog-meta:end -->

1. **Purpose** — A vending machine where the coins, the stock, and the drinks that came out are all tokens in one bag. A cola costs two coins and a water one.
2. **APIs used** — `createMachine`, `useMachine`, `bag`, `rl`
3. **Prerequisites** — [Basic: Rule-based state machine (useMachine)](../basic-machine/), [Turnstile token machine](../turnstile/)
4. **Run and observe** — Insert one coin and click Cola. Nothing happens. The reason is shown below. Insert one more coin and click Cola. Two coins and one cola in stock are gone, and a cola comes out. Buy one more cola and the stock is 0. After that no cola can be bought, even with coins. Refund gives back all the coins left. With no coins nothing happens.
5. **Try changing** — Add a 'juice' drink costing three coins as bag tokens and a single buy-juice rule, testing stock depletion and coin refund.
6. **Related examples** — [Turnstile token machine](../turnstile/), [Linear-logic resource consumption kitchen](../linear-logic-kitchen/), [Lolli linear-logic proof search interpreter](../lolli-interpreter/)

## What it shows

- Keeping coins, stock, and the drinks that came out as tokens in one `bag` (a Petri net)
- A rule applies only when every token it names is there: naming a token twice needs two of them
- Building the starting state from the input (the stock) with `initial` as a function
- Applying one rule again and again until it no longer matches (refund)

## Reading the rules

```ts
rl("buy-cola", bag("coin", "coin", "cola-stock"), "cola")
```

It takes out two coins and one cola in stock, and puts in one cola. If any of the three is missing the rule does not match and nothing changes. There is no separate code that checks "is there enough money" or "is it in stock".

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Vending machine coin & stock rules' in the demo app (`npm run demo:en`) and try the following.

1. Insert one coin and click Cola. Nothing happens. The reason is shown below.
2. Insert one more coin and click Cola. Two coins and one cola in stock are gone, and a cola comes out.
3. Buy one more cola and the stock is 0. After that no cola can be bought, even with coins.
4. Refund gives back all the coins left. With no coins nothing happens.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [vending-machine.ts](./vending-machine.ts) | The `VendingMachine` Model and `VendingPort`. The input is the stock. |
| [vending-machine-view.tsx](./vending-machine-view.tsx) | The `VendingMachineView` React component. |
| [vending-machine.test.ts](./vending-machine.test.ts) | Checks buying, being out of stock, and refunds. |
| [vending-machine-view.test.tsx](./vending-machine-view.test.tsx) | Checks the same flow by clicking buttons on the screen. |

## Usage

```tsx
const vending = Behavon.createModel(VendingMachine, { cola: 3, water: 5 })
root.render(<VendingMachineView vending={vending} />)
// after unmounting the screen
vending.dispose()
```
