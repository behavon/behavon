# Traffic light state machine

A traffic light that goes through red, green, and yellow in turn. It blinks when it fails at any color, and starts again from red after a repair. If machines are new to you, read [Handling state with machines](../../../docs/en/machines.md) first.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `traffic-light` · **Tier**: Integrated · Small flow · **Topic**: State transitions and rule selection
- **When to read**: When modeling cyclic FSM transitions plus a single wildcard fault rule matching every active state
- **Keywords**: `#State machines & workflows`
<!-- catalog-meta:end -->

1. **Purpose** — A traffic light that cycles red, green, yellow. It can break at any color.
2. **APIs used** — `createMachine`, `useMachine`, `term`, `v`, `rl`
3. **Prerequisites** — [Basic: Rule-based state machine (useMachine)](../basic-machine/)
4. **Run and observe** — Click Next three times to go around once. Click Break it. Whatever the color was, it becomes Blinking. While blinking, Next and Break it are disabled: the screen disables both while out of order, and the Model's `next` also skips `step()` while blinking. Click Repair and it starts again from red.
5. **Try changing** — Add a 'walk' phase rule into the light cycle and verify that the single wildcard fail rule still matches every color without modification.
6. **Related examples** — [Basic: Rule-based state machine (useMachine)](../basic-machine/), [Turnstile token machine](../turnstile/), [Media player nested states](../media-player/)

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

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Traffic light state machine' in the demo app (`npm run demo:en`) and try the following.

1. Click Next three times to go around once.
2. Click Break it. Whatever the color was, it becomes Blinking.
3. While blinking, Next and Break it are disabled: the screen disables both while out of order, and the Model's `next` also skips `step()` while blinking.
4. Click Repair and it starts again from red.
<!-- demo-guide:end -->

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
