# 기초: 배열 경로 갱신과 dirty 추적 (useArrayState)

2×3 숫자 격자를 `useArrayState`로 두고 경로별 안전한 갱신(`setAt`)과 확정마다 기록되는 `dirty` 메타데이터를 확인합니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-array-state` · **분류**: Basic · 기능별 기초 · **주제**: 모델 조립과 배열
- **언제 보는가**: 큰 배열이나 표에서 전체를 다시 돌지 않고 방금 바뀐 행·칸 인덱스만 찾아 처리하고 싶을 때
- **테마 키워드**: `#대규모 배열·고속 계산` `#상태와 파생 계산`
<!-- catalog-meta:end -->

1. **목적**: [`useArrayState`](../../../docs/ko/api/useArrayState.md)의 경로 갱신(`setAt([row, col], fn)`, `setAt([], fn)`), 변경되지 않은 하위 배열 참조 보존(`Object.is`), 그리고 `dirty.isInitial`·`dirty.isEmpty`·`dirty.has`·`dirty.indices`·`dirty.lengthChanged`를 익힙니다.
2. **사용 기능**: [`useArrayState`](../../../docs/ko/api/useArrayState.md), [`useState`](../../../docs/ko/api/useState.md), [`useEffect`](../../../docs/ko/api/useEffect.md), [`useSnapshot`](../../../docs/ko/api/useSnapshot.md), [`createPort`](../../../docs/ko/api/createPort.md).
3. **선행 지식**: [카운터](../counter/)에서 `useState`의 함수형 갱신과 `useSnapshot` 발행을 먼저 익힙니다.
4. **실행과 관찰**: '(0, 1) +1'을 누르면 `dirty.indices()`가 `[0]`이고 바뀐 칸만 `(0,1)`로 기록되며 1번 행 참조는 그대로 유지됩니다. '행 추가'를 누르면 새로 붙은 행 인덱스만 `dirty.indices()`에 나오고 `dirty.lengthChanged()`가 `true`가 되며, 배열과 무관한 '메모 변경'을 누르면 `dirty.isEmpty`가 `true`가 됩니다.
5. **직접 해보기**: 같은 Signal 처리기 안에서 `setAt([0, 1], n => n + 1)`을 두 번 연속 부르는 경우와 일반 값 `setAt([0, 1], grid[0][1] + 1)`을 섞어 부르는 경우의 최종값을 비교해 함수형 갱신 누적을 확인합니다.
6. **관련 예제**: 제자리 수정으로 복사 비용을 줄이는 [`basic-array-unsafe`](../basic-array-unsafe/), 바뀐 행 합계만 다시 구해 상위 Model로 올리는 [격자 부분 합계 집계](../grid-rollup/).

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '기초: 배열 경로 갱신과 dirty 추적 (useArrayState)' 사례를 열고 다음을 해 봅니다.

1. '(0, 1) +1'을 눌러 0번 행만 dirty로 기록되고 길이 변화는 false인지 확인합니다.
2. '행 추가'를 눌러 새 행 인덱스와 lengthChanged: true가 표시되는지 확인합니다.
3. '메모 변경'을 눌러 배열을 건드리지 않은 재평가에서는 dirty가 비어 있는지 확인합니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [basic-array-state.ts](./basic-array-state.ts) | `BasicArrayGrid` Model과 `ArrayStatePort`. 격자와 `dirty` 정보를 함께 발행합니다. |
| [basic-array-state-view.tsx](./basic-array-state-view.tsx) | `BasicArrayStateView` React 컴포넌트. 격자와 `dirty` 상태를 표시합니다. |
| [basic-array-state.test.ts](./basic-array-state.test.ts) | 초기 `dirty`, 단건 수정 시 행 참조 보존(`Object.is`), 행 추가, 무관한 상태 갱신 시 `dirty.isEmpty`를 검증합니다. |
| [basic-array-state-view.test.tsx](./basic-array-state-view.test.tsx) | 화면 버튼으로 칸 증가, 행 추가, 메모 변경을 검증합니다. |

## 사용

```tsx
const gridModel = Behavon.createModel(BasicArrayGrid, undefined)
root.render(<BasicArrayStateView gridModel={gridModel} />)
// 화면을 내린 뒤
gridModel.dispose()
```
