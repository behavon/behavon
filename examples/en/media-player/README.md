# Media player nested states

A player that has play, pause, and stop only while the power is on. The power can be turned off from any mode, and turning it on again starts from stopped. If machines are new to you, read [Handling state with machines](../../../docs/en/machines.md) first.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `media-player` · **Tier**: Integrated · Small flow · **Topic**: State transitions and rule selection
- **When to read**: When nesting sub-modes inside an outer power state so powering off resets inner state in one rule
- **Keywords**: `#State machines & workflows`
<!-- catalog-meta:end -->

1. **Purpose** — A player that has play, pause, and stop only while the power is on.
2. **APIs used** — `createMachine`, `useMachine`, `term`, `v`, `rl`
3. **Prerequisites** — [Basic: Rule-based state machine (useMachine)](../basic-machine/), [Traffic light state machine](../traffic-light/)
4. **Run and observe** — With the power off, Play and Stop are disabled. Click Power on. It comes on stopped. Click Play, Pause, and Resume in turn. It is one button whose name follows the state. Click Power off while playing and turn it on again. It starts stopped.
5. **Try changing** — Nest a playback speed term inside on(playing, speed(1)) and verify that the single power-off rule still resets the entire nested state cleanly.
6. **Related examples** — [Traffic light state machine](../traffic-light/), [Policy-driven live order rule hot-swapping](../reflective-order/), [Boolean expression simplifier](../boolean-simplifier/)

## What it shows

- A state inside a state: `"off"` or `on(mode)`
- A rule that names only a mode is applied to the mode inside `on(...)` (rules apply to parts of the state)
- One rule with a `v` turns the power off from every mode
- Several rules behind one button: `apply` until one matches

## Reading the rules

```ts
rl("power-off", term("on", v("Mode")), "off")
rl("play", "stopped", "playing")
```

`power-off` matches whenever the power is on, whatever the mode. `play` names only `"stopped"`, but rules are applied inside the state too, so it changes `on("stopped")` into `on("playing")`. The off state `"off"` has no mode inside it, so `play` does not match.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Media player nested states' in the demo app (`npm run demo:en`) and try the following.

1. With the power off, Play and Stop are disabled.
2. Click Power on. It comes on stopped.
3. Click Play, Pause, and Resume in turn. It is one button whose name follows the state.
4. Click Power off while playing and turn it on again. It starts stopped.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [media-player.ts](./media-player.ts) | The `MediaPlayer` Model and `MediaPlayerPort`. |
| [media-player-view.tsx](./media-player-view.tsx) | The `MediaPlayerView` React component. |
| [media-player.test.ts](./media-player.test.ts) | Checks the order of the modes and the power. |
| [media-player-view.test.tsx](./media-player-view.test.tsx) | Checks the same flow by clicking buttons on the screen. |

## Usage

```tsx
const player = Behavon.createModel(MediaPlayer, undefined)
root.render(<MediaPlayerView player={player} />)
// after unmounting the screen
player.dispose()
```
