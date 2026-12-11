# 기초: Signal·Slot 배선과 수신 규칙 (useConnect · useListen · useRules)

발신 Model(`PingSender`)의 `ping` Signal과 수신 Model(`PingReceiver`)의 `onPing` Slot을 배선 Model(`PingWiring`)이 `usePort`·`useConnect`로 연결하고, 반환된 `disconnect()`로 연결을 직접 끊습니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-connect` · **분류**: Basic · 기능별 기초 · **주제**: 모델 조립과 배열
- **언제 보는가**: 서로 모르는 두 Model을 바깥에서 이벤트로 연결하거나 수신한 Signal 이력으로 규칙을 판단할 때
- **테마 키워드**: `#다중 모델 조립·배선`
<!-- catalog-meta:end -->

1. **목적**: [`useSignal`](../../../docs/ko/api/useSignal.md)·[`useSlot`](../../../docs/ko/api/useSlot.md)을 선언하고, 다른 instance의 엔드포인트를 [`usePort`](../../../docs/ko/api/usePort.md)로 꺼내 [`useConnect`](../../../docs/ko/api/useConnect.md)로 잇는 방법, 반환된 `disconnect()` 함수로 수동 해제하는 방법, 그리고 [`getInterface`](../../../docs/ko/api/getInterface.md)로 등록된 Signal·Slot을 확인하는 방법을 익힙니다.
2. **사용 기능**: [`useSignal`](../../../docs/ko/api/useSignal.md), [`useSlot`](../../../docs/ko/api/useSlot.md), [`usePort`](../../../docs/ko/api/usePort.md), [`useConnect`](../../../docs/ko/api/useConnect.md), [`getInterface`](../../../docs/ko/api/getInterface.md), [`createPort`](../../../docs/ko/api/createPort.md), [useListen](../../../docs/ko/api/useListen.md), `createRules`, `Fact`, `useRules`.
3. **선행 지식**: [카운터](../counter/)에서 `createPort`와 `useSignal`, [`basic-model-hierarchy`](../basic-model-hierarchy/)에서 두 Model을 함께 다루는 기본 흐름을 먼저 익힙니다.
4. **실행과 관찰** 핑을 한 번 보내면 Slot 목록에 `ping-1`이 표시되고 비공개 수신 횟수는 1입니다. 연결을 끊고 다시 보내면 목록은 그대로이고 수신 횟수는 2가 됩니다.
5. **직접 해보기**: `PingWiring`에서 `Behavon.useConnect(src.ping, dst.onPing)`을 두 줄로 두 번 등록해 보면, 한 번의 `ping` 호출에 Slot이 연결 수만큼 두 번 불리는 동작을 확인할 수 있습니다.
6. **관련 예제**: 상하 결과값 관찰 구조인 [`basic-model-hierarchy`](../basic-model-hierarchy/), 다차원 격자 이벤트를 `useConnect`로 주고받는 [격자 변경 이벤트 배선](../grid-events/).

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '기초: Signal·Slot 배선과 수신 규칙 (useConnect · useListen · useRules)' 사례를 열고 다음을 해 봅니다.

1. '핑 보내기'를 눌러 발신 Signal이 수신 Slot으로 전달되어 목록에 쌓이는지 확인합니다.
2. '연결 끊기' 뒤 다시 핑을 보내세요. Slot 목록은 ping-1에 머물고 useListen 수신 횟수는 1에서 2로 늘어납니다.
3. '처음부터 다시'를 누르면 새 연결로 다시 시작합니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [basic-connect.ts](./basic-connect.ts) | `PingSender`, `PingReceiver`, `PingWiring` Model과 조립·해제 도우미 `createConnectedPair`. |
| [basic-connect-view.tsx](./basic-connect-view.tsx) | `BasicConnectView` React 컴포넌트. 연결 상태, 발신·수신 내역, `getInterface` 결과를 표시합니다. |
| [basic-connect.test.ts](./basic-connect.test.ts) | `getInterface` 조회, 연결 중 전달, `sever` 이후 비공개 수신 유지을 검증합니다. |
| [rules.ts](./rules.ts) · [rules.test.ts](./rules.test.ts) | [규칙](../../../docs/ko/api/useRules.md)과 함께 사용하는 별도 결제 예제입니다. 핑 수신에는 규칙이 필요하지 않습니다. |
| [basic-connect-view.test.tsx](./basic-connect-view.test.tsx) | 화면 버튼으로 핑 전송과 연결 끊기를 검증합니다. |

## 사용

```tsx
const pair = createConnectedPair()
root.render(
  <BasicConnectView sender={pair.sender} receiver={pair.receiver} wiring={pair.wiring} />,
)
// 화면을 내린 뒤
pair.dispose()
```

## 비공개 수신과 판단

[주문과 편집기](rules.ts) · [실행 시험](rules.test.ts). 5만 원 주문에 5천 원 쿠폰을 넣고 세 번 실패하면 차단 → 45,000원 → 재진입 50,000원 순서입니다. 편집기는 잠금 중 b를 무시해 a와 c만 저장합니다. 처음부터 잠그면 저장하지 않습니다.
