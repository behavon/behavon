# Turnstile

A turnstile that unlocks with a coin and locks again after one person passes. Pushing while it is locked does nothing, and a coin put in while it is unlocked is given back. If machines are new to you, read [Handling state with machines](../../../docs/en/machines.md) first.

## What it shows

- Putting inputs (a coin, a push) into the state and letting rules consume them
- A `bag` rule takes out only what it names and leaves the rest
- Adding a value to the state with `replaceTerm` and handling it with `rewrite`
- Counting what the rules give out (`passed`, `refund`) for the screen
- Reading from the `trace` which rule handled the latest input, for the screen

## Reading the rules

```ts
rl("unlock", bag("locked", "coin"), "unlocked")
rl("pass", bag("unlocked", "push"), bag("locked", "passed"))
```

`unlock` takes out `"locked"` and `"coin"` together and puts in `"unlocked"`. Without a coin it does not match. One input is used once, by one rule, so one coin cannot unlock twice.

## Files

| File | Role |
| --- | --- |
| [turnstile.ts](./turnstile.ts) | The `Turnstile` Model and `TurnstilePort`. |
| [turnstile-view.tsx](./turnstile-view.tsx) | The `TurnstileView` React component. |
| [turnstile.test.ts](./turnstile.test.ts) | Checks locking, passing, refunds, the rule that handled the latest input, and the number of inputs. |
| [turnstile-view.test.tsx](./turnstile-view.test.tsx) | Checks the same flow by clicking buttons on the screen. |

## Usage

```tsx
const turnstile = Behavon.createModel(Turnstile, undefined)
root.render(<TurnstileView turnstile={turnstile} />)
// after unmounting the screen
turnstile.dispose()
```
