# 미디어 플레이어

전원이 켜져 있을 때만 재생·일시정지·정지가 있는 플레이어입니다. 어느 모드에서든 전원을 끌 수 있고, 다시 켜면 정지 상태에서 시작합니다. 머신을 처음 본다면 [머신으로 상태 다루기](../../../docs/ko/machines.md)를 먼저 읽으세요.

## 보여 주는 기능

- 상태 안에 상태 두기: `"off"` 또는 `on(모드)`
- 모드만 적은 규칙은 `on(...)` 안쪽의 모드에 적용됨(상태의 부분에 규칙 적용)
- `v`를 쓴 규칙 하나로 모든 모드에서 전원 끄기
- 버튼 하나에 규칙 여러 개: 맞는 것이 나올 때까지 `apply`

## 규칙 읽기

```ts
rl("power-off", term("on", v("Mode")), "off")
rl("play", "stopped", "playing")
```

`power-off`는 켜져 있기만 하면 모드와 상관없이 맞습니다. `play`는 `"stopped"`만 적었지만, 규칙은 상태 안쪽에도 적용되므로 `on("stopped")`를 `on("playing")`으로 바꿉니다. 꺼진 상태 `"off"` 안에는 모드가 없어서 `play`가 맞지 않습니다.

## 구성

| 파일 | 역할 |
| --- | --- |
| [media-player.ts](./media-player.ts) | `MediaPlayer` Model과 `MediaPlayerPort`. |
| [media-player-view.tsx](./media-player-view.tsx) | `MediaPlayerView` React 컴포넌트. |
| [media-player.test.ts](./media-player.test.ts) | 모드가 바뀌는 순서와 전원을 확인합니다. |
| [media-player-view.test.tsx](./media-player-view.test.tsx) | 화면에서 버튼을 눌러 같은 흐름을 확인합니다. |

## 사용

```tsx
const player = Behavon.createModel(MediaPlayer, undefined)
root.render(<MediaPlayerView player={player} />)
// 화면을 내린 뒤
player.dispose()
```
