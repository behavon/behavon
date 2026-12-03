# Vending machine

Buys a cola with two coins and a water with one. Nothing can be bought without enough coins or stock, and the remaining coins are given back. If machines are new to you, read [Handling state with machines](../../../docs/en/machines.md) first.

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
