# Media player

A player that has play, pause, and stop only while the power is on. The power can be turned off from any mode, and turning it on again starts from stopped. If machines are new to you, read [Handling state with machines](../../../docs/en/machines.md) first.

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
