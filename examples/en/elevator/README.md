# Elevator floor-selection strategy

An elevator in a building with four floors. It moves one floor at a time to a called floor, and with several calls it goes to the nearest one first. If machines are new to you, read [Handling state with machines](../../../docs/en/machines.md) first.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `elevator` · **Tier**: Integrated · Small flow · **Topic**: State transitions and rule selection
- **When to read**: When combining conditional rules (crl) with a custom selection strategy to pick the nearest called floor
- **Keywords**: `#State machines & workflows`
<!-- catalog-meta:end -->

1. **Purpose** — The elevator of a four-floor building. It moves one floor at a time toward the floors that were called.
2. **APIs used** — `createMachine`, `useMachine`, `bag`, `term`, `v`, `rl`, `crl`
3. **Prerequisites** — [Basic: Rule-based state machine (useMachine)](../basic-machine/)
4. **Run and observe** — Click Call floor 3. The calls show 3 and the elevator does not move yet. Click Move one step twice to reach floor 3. Click it once more: it stops at floor 3 and the call is cleared. Click Call floor 1 and Call floor 4, then move. It goes to the nearer floor 4 first. Calling the floor it is at only clears the call without moving. Calling the same floor twice makes two calls and two stops.
5. **Try changing** — Change the machine's strategy function from nearest-floor-first to upward-sweep priority and compare the floor visit order.
6. **Related examples** — [Traffic light state machine](../traffic-light/), [Media player nested states](../media-player/), [Rewrite strategy DSL & optimizer](../strategy-language/)

## What it shows

- Keeping only the possible directions with the condition of `crl`
- Finding "a call for the floor it is at" by writing the same `v` twice
- Choosing the nearest call by passing a choosing function to `step` when several rules match
- The choosing function reads the rule name of each candidate and the values at its `v` places

## Reading the rules

```ts
rl("arrive", bag(at(v("Floor")), call(v("Floor"))), at(v("Floor")))
crl("up-2", bag(at(2), call(v("Target"))), bag(at(3), call(v("Target"))), (bindings) => target(bindings) > 2)
```

`arrive` matches only when the floor of the elevator and the called floor are the same, and it takes that call out. `up-2` matches only at floor 2 with a call for a higher floor. At floor 3 with calls for floors 1 and 4, both an up rule and a down rule match, and the choosing function picks the nearer one.

The new shape of a rule cannot calculate (floor + 1), so there is one rule for each floor.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Elevator floor-selection strategy' in the demo app (`npm run demo:en`) and try the following.

1. Click Call floor 3. The calls show 3 and the elevator does not move yet.
2. Click Move one step twice to reach floor 3.
3. Click it once more: it stops at floor 3 and the call is cleared.
4. Click Call floor 1 and Call floor 4, then move. It goes to the nearer floor 4 first.
5. Calling the floor it is at only clears the call without moving. Calling the same floor twice makes two calls and two stops.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [elevator.ts](./elevator.ts) | The `Elevator` Model and `ElevatorPort`. |
| [elevator-view.tsx](./elevator-view.tsx) | The `ElevatorView` React component. |
| [elevator.test.ts](./elevator.test.ts) | Checks moving, arriving, and serving the nearest call first. |
| [elevator-view.test.tsx](./elevator-view.test.tsx) | Checks the same flow by clicking buttons on the screen. |

## Usage

```tsx
const elevator = Behavon.createModel(Elevator, undefined)
root.render(<ElevatorView elevator={elevator} />)
// after unmounting the screen
elevator.dispose()
```
