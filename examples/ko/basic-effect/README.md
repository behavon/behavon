# 기초: 부수효과와 정리 순서 (useEffect)

외부 부수 효과를 Model 본문이 아닌 확정 뒤 `useEffect(setup, deps)`에서 실행하고, 의존성 변경과 `dispose()` 시 정리 함수(`cleanup`)가 불리는 순서를 확인합니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-effect` · **분류**: Basic · 기능별 기초 · **주제**: 수명 관리와 자원
- **언제 보는가**: 상태 확정 뒤 외부 구독을 열고 의존성 변경이나 Model 종료 때 이전 구독을 먼저 정리하고 싶을 때
- **테마 키워드**: `#비동기·네트워크·자원` `#상태와 파생 계산`
<!-- catalog-meta:end -->

1. **목적**: [`useEffect`](../../../docs/ko/api/useEffect.md)가 첫 확정 직후 `setup`을 실행하고, 의존성(`channelName`)이 바뀔 때 이전 `cleanup`을 먼저 부른 뒤 새 `setup`을 실행하며, 무관한 상태(`localCount`)가 바뀔 때는 건너뛰고, `dispose()` 시 마지막 `cleanup`을 실행하는 전체 수명을 익힙니다.
2. **사용 기능**: [`useEffect`](../../../docs/ko/api/useEffect.md), [`useState`](../../../docs/ko/api/useState.md), [`useSnapshot`](../../../docs/ko/api/useSnapshot.md), [`createPort`](../../../docs/ko/api/createPort.md).
3. **선행 지식**: [카운터](../counter/)에서 `useState`와 `useSnapshot`의 기본 사용법을 먼저 확인합니다.
4. **실행과 관찰**: 처음 열면 `["connect:general"]`이 기록됩니다. '로컬 카운터 +1'을 눌러도 `channelName`이 그대로이므로 Effect가 다시 돌지 않고, 'alerts 채널'을 누르면 `disconnect:general` 뒤에 `connect:alerts`가 순서대로 기록됩니다.
5. **직접 해보기**: `log.push(...)`를 `useEffect` 바깥인 Model 본문으로 옮겨 보면 `behavon-hooks/evaluation-purity` 린트 규칙이 평가 순수성 위반을 즉시 잡아내는 것을 확인할 수 있습니다.
6. **관련 예제**: 열고 닫는 비동기 외부 자원의 수명과 action 격리를 전용으로 다루는 [`basic-resource`](../basic-resource/).

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '기초: 부수효과와 정리 순서 (useEffect)' 사례를 열고 다음을 해 봅니다.

1. 처음 열리면 로그에 'connect:general' 한 줄이 기록되어 있습니다.
2. 'alerts 채널'을 누르면 'disconnect:general' 뒤에 'connect:alerts'가 순서대로 기록됩니다.
3. '로컬 카운터 +1'을 눌러도 채널 의존성이 같으므로 Effect 로그가 늘어나지 않는지 확인합니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [basic-effect.ts](./basic-effect.ts) | `ChannelEffect` Model과 `ChannelEffectPort`. 채널 전환 Effect와 snapshot 발행 Effect를 차례로 실행합니다. |
| [basic-effect-view.tsx](./basic-effect-view.tsx) | `BasicEffectView` React 컴포넌트. 채널 전환 버튼과 실시간 생명주기 기록을 표시합니다. |
| [basic-effect.test.ts](./basic-effect.test.ts) | 초기 `setup`, 무관한 상태 갱신 시 미실행, 의존성 변경 시 `cleanup → setup`, `dispose()` 시 최종 `cleanup`을 검증합니다. |
| [basic-effect-view.test.tsx](./basic-effect-view.test.tsx) | 화면 버튼으로 채널 전환과 로컬 카운터 갱신을 검증합니다. |

## 사용

```tsx
const log: string[] = []
const channel = Behavon.createModel(ChannelEffect, { initialChannel: "general", log })
root.render(<BasicEffectView channel={channel} />)
// 화면을 내린 뒤(마지막 disconnect:general 또는 현재 채널 정리가 실행됨)
channel.dispose()
```
