# 미디어 플레이어 중첩 상태

전원이 켜져 있을 때만 재생·일시정지·정지가 있는 플레이어입니다. 어느 모드에서든 전원을 끌 수 있고, 다시 켜면 정지 상태에서 시작합니다. 머신을 처음 본다면 [머신으로 상태 다루기](../../../docs/ko/machines.md)를 먼저 읽으세요.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `media-player` · **분류**: Integrated · 간단한 통합 · **주제**: 상태 전이와 규칙 선택
- **언제 보는가**: 전원 켜짐(on) 안에 재생·일시정지 하위 상태를 중첩하고 전원 꺼짐 규칙 하나로 하위 상태를 통째로 정리할 때
- **테마 키워드**: `#상태기계·업무 워크플로우`
<!-- catalog-meta:end -->

1. **목적** — 전원이 켜져 있을 때만 재생, 일시정지, 정지가 있는 플레이어입니다.
2. **사용 기능** — `createMachine`, `useMachine`, `term`, `v`, `rl`
3. **선행 지식** — [기초: 규칙 기반 상태기계 (useMachine)](../basic-machine/), [신호등 상태기계](../traffic-light/)
4. **실행과 관찰** — 전원이 꺼져 있으면 재생과 정지가 눌리지 않습니다. '전원 켜기'를 누릅니다. 정지 상태로 켜집니다. 재생, 일시정지, '이어서 재생'을 차례로 누릅니다. 버튼 하나가 상태에 따라 이름이 바뀝니다. 재생 중에 '전원 끄기'를 누르고 다시 켭니다. 정지 상태에서 시작합니다.
5. **직접 해보기** — on(playing) 안에 배속 상태(예: speed(1), speed(2))를 중첩 항으로 넣고, 전원을 끄면 배속과 재생 모드가 한꺼번에 초기화되는지 확인해 보세요.
6. **관련 예제** — [신호등 상태기계](../traffic-light/), [정책 머신 기반 실시간 주문 규칙 변경](../reflective-order/), [부울 논리식 자동 간소화기](../boolean-simplifier/)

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

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '미디어 플레이어 중첩 상태' 사례를 열고 다음을 해 봅니다.

1. 전원이 꺼져 있으면 재생과 정지가 눌리지 않습니다.
2. '전원 켜기'를 누릅니다. 정지 상태로 켜집니다.
3. 재생, 일시정지, '이어서 재생'을 차례로 누릅니다. 버튼 하나가 상태에 따라 이름이 바뀝니다.
4. 재생 중에 '전원 끄기'를 누르고 다시 켭니다. 정지 상태에서 시작합니다.
<!-- demo-guide:end -->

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
