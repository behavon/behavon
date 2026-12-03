# Traffic light

A traffic light that goes through red, green, and yellow in turn. It blinks when it fails at any color, and starts again from red after a repair. If machines are new to you, read [Handling state with machines](../../../docs/en/machines.md) first.

## What it shows

- Building a finite state machine with [`createMachine` / `useMachine`](../../../docs/en/api/useMachine.md): one state, and one rule for each change
- `step()` applies the first written rule among those that match
- One rule with a `v` handles a failure at every color
- Applying a rule that does not match does nothing

## Reading the rules

```ts
rl("go", term("light", "red"), term("light", "green"))
rl("fail", term("light", v("Color")), "blinking")
```

`go` matches only at red. `fail` matches whatever color is at `v("Color")`, so there is no need for one failure rule per color. A blinking light does not have the shape `light(...)`, so neither `fail` nor the color rules match it.

## Files

| File | Role |
| --- | --- |
| [traffic-light.ts](./traffic-light.ts) | The `TrafficLight` Model and `TrafficLightPort`. |
| [traffic-light-view.tsx](./traffic-light-view.tsx) | The `TrafficLightView` React component. |
| [traffic-light.test.ts](./traffic-light.test.ts) | Checks the order of the colors, failure, and repair. |
| [traffic-light-view.test.tsx](./traffic-light-view.test.tsx) | Checks the same flow by clicking buttons on the screen. |

## Usage

```tsx
const light = Behavon.createModel(TrafficLight, undefined)
root.render(<TrafficLightView light={light} />)
// after unmounting the screen
light.dispose()
```
