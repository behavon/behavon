# 기초: 비반응 가변 버퍼 (useMutable)

`useMutable`의 `get()`과 `set()`으로 Model 재평가 없이 내부 버퍼에 값을 쌓아 두었다가, `useState`를 갱신하는 순간 한꺼번에 화면에 반영합니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-mutable` · **분류**: Basic · 기능별 기초 · **주제**: 상태와 파생
- **언제 보는가**: Model 재평가를 일으키지 않고 중간 기록·캐시·인스턴스 참조를 조용히 담아 두어야 할 때
- **테마 키워드**: `#상태와 파생 계산`
<!-- catalog-meta:end -->

1. **목적** — 바뀔 때마다 화면을 다시 그릴 필요가 없는 내부 카운터나 임시 버퍼를 `useMutable`에 담으면 Model 재평가와 snapshot 발행이 일어나지 않음을 확인합니다.
2. **사용 기능** — [`useMutable`](../../../docs/ko/api/useMutable.md)로 `draftLog`와 `nextSeq`를 유지하고, [`useState`](../../../docs/ko/api/useState.md)의 `setFlushTick`으로 원하는 시점에만 재평가를 일으킵니다. 명령 핸들러는 `useCallback`으로 고정합니다.
3. **선행 지식** — [`basic-state`](../basic-state/)에서 `useState` setter가 즉시 다음 microtask 재평가를 예약하는 동작을 먼저 확인합니다.
4. **실행과 관찰** — **버퍼에 기록 (재평가 없음)**을 두세 번 눌러도 반영 횟수(`0`)와 목록은 그대로입니다. 이어서 **화면에 반영 (재평가)**을 누르면 그동안 쌓인 `#1:event`, `#2:event`가 한 번에 화면에 나타납니다.
5. **직접 해보기** — `draftLog`를 `useMutable` 대신 `useState`로 바꾸면 기록 버튼을 누를 때마다 즉시 화면이 갱신되는 차이를 확인할 수 있습니다.
6. **관련 예제** — 재평가 중 참조 보존을 다루는 [`basic-memo`](../basic-memo/)와 비교하고, 실제 작업 핸들이나 내부 시퀀스를 보관하는 [`upload-queue`](../upload-queue/)와 [`chat`](../chat/)을 참고합니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '기초: 비반응 가변 버퍼 (useMutable)' 사례를 열고 다음을 해 봅니다.

1. '버퍼에 기록 (재평가 없음)'을 두 번 누릅니다. 아직 화면 목록은 바뀌지 않습니다.
2. '화면에 반영 (재평가)'을 누르면 버퍼에 쌓인 두 항목이 한꺼번에 나타납니다.
3. '초기화'로 버퍼와 화면을 비웁니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [basic-mutable.ts](./basic-mutable.ts) | `BasicMutable` Model과 `BasicMutablePort`. `useMutable` 버퍼와 `flush` Signal을 구현합니다. |
| [basic-mutable-view.tsx](./basic-mutable-view.tsx) | `BasicMutableScreen` React 컴포넌트. 반영 횟수와 반영된 항목 목록을 표시합니다. |
| [basic-mutable.test.ts](./basic-mutable.test.ts) | `recordDraft` 호출 중에는 구독 알림이 발생하지 않고 `flush` 시점에만 발행되는지 검증합니다. |
| [basic-mutable-view.test.tsx](./basic-mutable-view.test.tsx) | 화면에서 기록 후 반영 버튼을 눌렀을 때 항목이 나타나는지 확인합니다. |

## 사용

```tsx
const model = Behavon.createModel(BasicMutable, undefined)
root.render(<BasicMutableScreen model={model} />)
// 화면을 내린 뒤
model.dispose()
```
