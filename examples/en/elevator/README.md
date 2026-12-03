# Elevator

An elevator in a building with four floors. It moves one floor at a time to a called floor, and with several calls it goes to the nearest one first. If machines are new to you, read [Handling state with machines](../../../docs/en/machines.md) first.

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
