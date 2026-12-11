# Turnstile token machine

A turnstile that unlocks with a coin and locks again after one person passes. Pushing while it is locked does nothing, and a coin put in while it is unlocked is given back. If machines are new to you, read [Handling state with machines](../../../docs/en/machines.md) first.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `turnstile` · **Tier**: Integrated · Small flow · **Topic**: State transitions and rule selection
- **When to read**: When feeding external inputs as bag tokens consumed by state-transition rules
- **Keywords**: `#State machines & workflows`
<!-- catalog-meta:end -->

1. **Purpose** — A turnstile that unlocks with a coin and locks again after one person passes.
2. **APIs used** — `createMachine`, `useMachine`, `bag`, `rl`
3. **Prerequisites** — [Basic: Rule-based state machine (useMachine)](../basic-machine/)
4. **Run and observe** — Click Push while it is locked. Nobody gets through. Click Insert coin and then Push. One person has passed and it is locked again. Click Insert coin twice. The second coin is returned. The last line shows what happened to the input you just sent.
5. **Try changing** — Change the unlock rule's left-hand bag so two coins are required instead of one, and observe how extra coins are handled.
6. **Related examples** — [Traffic light state machine](../traffic-light/), [Vending machine coin & stock rules](../vending-machine/), [Linear-logic resource consumption kitchen](../linear-logic-kitchen/)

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

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Turnstile token machine' in the demo app (`npm run demo:en`) and try the following.

1. Click Push while it is locked. Nobody gets through.
2. Click Insert coin and then Push. One person has passed and it is locked again.
3. Click Insert coin twice. The second coin is returned.
4. The last line shows what happened to the input you just sent.
<!-- demo-guide:end -->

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
