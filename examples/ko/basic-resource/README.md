# 기초: 외부 자원 열기·정상 닫기·강제 중단 (useResource)

타이머 없이 단계를 수동으로 진행하는 세션 자원으로 `closed → opening → open → closing` 상태 전이와 정상 `close()` 대 강제 `abort()`의 action 처리 차이를 확인합니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-resource` · **분류**: Basic · 기능별 기초 · **주제**: 수명 관리와 자원
- **언제 보는가**: 소켓·DB 연결처럼 열고 닫는 자원에서 진행 중 작업을 기다려 닫기(close)와 즉시 중단(abort)을 구분할 때
- **테마 키워드**: `#비동기·네트워크·자원` `#서버·백엔드·세션`
<!-- catalog-meta:end -->

1. **목적**: [`createResource`](../../../docs/ko/api/useResource.md)·[`useResource`](../../../docs/ko/api/useResource.md)로 외부 자원의 열기(`open`), 정상 닫기(`close`), 강제 중단(`abort`), 관리형 `actions`를 선언하고, 정상 `close()`는 진행 중인 action이 끝날 때까지 기다리는 반면 `abort()`는 진행 중인 action을 `ResourceActionSupersededError`로 즉시 격리함을 익힙니다.
2. **사용 기능**: [`createResource`](../../../docs/ko/api/useResource.md), [`useResource`](../../../docs/ko/api/useResource.md), `ResourceActionSupersededError`, [`useState`](../../../docs/ko/api/useState.md), [`useEffect`](../../../docs/ko/api/useEffect.md), [`useSnapshot`](../../../docs/ko/api/useSnapshot.md).
3. **선행 지식**: [`basic-effect`](../basic-effect/)에서 확정 뒤 외부 작업과 정리 수명의 기본 개념을 먼저 확인합니다.
4. **실행과 관찰**: '열기 시작' → '열기 완료'로 `phase`를 `open`으로 만든 뒤 '작업 시작'을 누릅니다. 이어서 '정상 닫기 (close)'를 누르면 `phase`가 `closing`이 되지만 작업이 끝날 때까지 닫기 드라이버는 실행되지 않으며, '작업 완료' → '닫기 완료'를 누르면 작업 결과가 반영된 뒤 `closedBy: "close"`로 닫힙니다. 반대로 다시 열고 '작업 시작' 뒤 '강제 중단 (abort)'을 누르면 `closedBy: "abort"`와 함께 작업이 `ResourceActionSupersededError`로 무효 처리됩니다.
5. **직접 해보기**: `createManualResourceHarness`의 `runTask`에서 `actionSignal.addEventListener("abort", ...)`를 빼고, `abort()` 뒤에 `finishTask()`를 늦게 불러도 Behavon이 여전히 그 응답을 `ResourceActionSupersededError`로 격리하는 것을 확인해 봅니다.
6. **관련 예제**: 데이터베이스 연결과 취소 신호를 조합하는 실전 예제 [DB 세션과 진행 중 쿼리 정리](../db-session/).

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '기초: 외부 자원 열기·정상 닫기·강제 중단 (useResource)' 사례를 열고 다음을 해 봅니다.

1. '열기 시작' → '열기 완료'를 차례로 눌러 상태를 open으로 만듭니다.
2. '작업 시작' 뒤 '정상 닫기 (close)'를 누르고 '작업 완료' → '닫기 완료'를 눌러 작업이 끝난 뒤 닫히는지 확인합니다.
3. 다시 '열기 시작' → '열기 완료' → '작업 시작' 뒤 '강제 중단 (abort)'을 눌러 작업이 ResourceActionSupersededError로 즉시 취소되는지 확인합니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [basic-resource.ts](./basic-resource.ts) | `SteppedSession` Resource, `BasicResourceDemo` Model, 수동 단계 제어기 `createManualResourceHarness`. |
| [basic-resource-view.tsx](./basic-resource-view.tsx) | `BasicResourceView` React 컴포넌트. 단계별 열기·작업·정상 닫기·강제 중단 버튼을 제공합니다. |
| [basic-resource.test.ts](./basic-resource.test.ts) | `close()`의 진행 중 작업 대기와 `abort()`의 `ResourceActionSupersededError` 격리를 검증합니다. |
| [basic-resource-view.test.tsx](./basic-resource-view.test.tsx) | 화면 버튼으로 전체 상태 전이와 작업 결과를 검증합니다. |

## 사용

```tsx
const harness = createManualResourceHarness()
const resourceDemo = Behavon.createModel(BasicResourceDemo, harness)
root.render(<BasicResourceView resourceDemo={resourceDemo} />)
// 화면을 내린 뒤
resourceDemo.dispose()
```
