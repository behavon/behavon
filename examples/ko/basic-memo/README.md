# 기초: 파생 값 메모이제이션 (useMemo · useCallback)

`useMemo`와 `useCallback`이 의존성(`catalog`, `query`)이 바뀔 때만 파생 목록 참조를 새로 만들고, 무관한 상태 변경에서는 이전 참조를 그대로 유지하는지 확인합니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-memo` · **분류**: Basic · 기능별 기초 · **주제**: 상태와 파생
- **언제 보는가**: 관련 상태가 바뀔 때만 파생 목록을 다시 계산하고 불필요한 참조 변경을 막고 싶을 때
- **테마 키워드**: `#상태와 파생 계산`
<!-- catalog-meta:end -->

1. **목적** — Model이 다시 평가되더라도 `useMemo`의 의존성이 그대로면 같은 배열 참조(`Object.is`)가 유지되고, 그 결과에 의존하는 하위 `useEffect`가 불필요하게 실행되지 않음을 확인합니다.
2. **사용 기능** — [`useMemo`](../../../docs/ko/api/useMemo.md)로 필터링된 목록 `matches`를 계산하고, [`useCallback`](../../../docs/ko/api/useCallback.md)으로 Signal 핸들러 참조를 고정합니다. 검색어는 `useState`로 둡니다.
3. **선행 지식** — [`basic-state`](../basic-state/)의 상태 변경과 Model 재평가 흐름을 먼저 봅니다.
4. **실행과 관찰** — 처음 목록 재계산 횟수는 `1`입니다. **무관한 상태 변경**을 여러 번 눌러도 메모 클릭 수만 오르고 재계산 횟수는 `1`로 유지됩니다. **'ap'로 필터**나 **'be'로 필터**를 누를 때만 `matches` 참조가 바뀌어 재계산 횟수가 증가합니다.
5. **직접 해보기** — `useMemo`의 의존성 배열에 `noteCount`를 추가하거나 `useMemo` 없이 매번 `catalog.filter(...)`를 호출해 무관한 상태 변경에서도 `listRevisions`가 매번 오르는지 비교해 봅니다.
6. **관련 예제** — 재평가 없이 내부 버퍼만 바꾸는 [`basic-mutable`](../basic-mutable/)과 비교하고, 목록 필터링 통합 사례인 [`todo-list`](../todo-list/)와 [`team-board`](../team-board/)로 이어집니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '기초: 파생 값 메모이제이션 (useMemo · useCallback)' 사례를 열고 다음을 해 봅니다.

1. "'ap'로 필터"를 누르면 목록이 apple, apricot으로 바뀌고 목록 변경 횟수가 한 번 증가합니다.
2. '무관한 상태 변경'을 여러 번 눌러도 목록 변경 횟수는 그대로인지 확인합니다.
3. "'be'로 필터"를 누르면 berry만 남고 목록 변경 횟수가 한 번 더 증가합니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [basic-memo.ts](./basic-memo.ts) | `BasicMemo` Model과 `BasicMemoPort`. `useMemo`로 파생 목록 참조를 유지합니다. |
| [basic-memo-view.tsx](./basic-memo-view.tsx) | `BasicMemoScreen` React 컴포넌트. 재계산 횟수, 무관한 클릭 수, 필터 결과를 렌더링합니다. |
| [basic-memo.test.ts](./basic-memo.test.ts) | 무관한 상태 변경 시 `Object.is(prev, next)` 참조 보존을 검증합니다. |
| [basic-memo-view.test.tsx](./basic-memo-view.test.tsx) | 필터 버튼과 무관한 상태 버튼에 따른 화면 변화를 검증합니다. |

## 사용

```tsx
const model = Behavon.createModel(BasicMemo, ["apple", "apricot", "berry"])
root.render(<BasicMemoScreen model={model} />)
// 화면을 내린 뒤
model.dispose()
```
