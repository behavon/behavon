# 격자 부분 합계 집계

숫자 격자 `Cells`의 행별 합계를 그룹 표 `Groups`가 읽습니다. 셀을 바꾸면 그 행만 다시 더하고, 그룹 이름을 바꾸면 `Cells`는 다시 평가되지 않습니다. 그룹을 더하면 `Groups`가 `Cells`의 행 개수를 함께 늘립니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `grid-rollup` · **분류**: Integrated · 간단한 통합 · **주제**: 모델 조립과 데이터 전달
- **언제 보는가**: 2차원 표에서 한 칸만 고쳤을 때 전체 행을 다시 더하지 않고 바뀐 행만 재계산해 상위 그룹 합계로 올릴 때
- **테마 키워드**: `#대규모 배열·고속 계산` `#다중 모델 조립·배선`
<!-- catalog-meta:end -->

1. **목적** — 숫자 격자(Cells)의 행별 합계를 그룹 표(Groups)가 읽습니다. 바뀐 행만 다시 더하고, 합계가 그대로면 그룹 표는 다시 평가되지 않습니다.
2. **사용 기능** — `useArrayState`, `useModel`, `useMemo`, `useEffect`
3. **선행 지식** — [기초: 배열 경로 갱신과 dirty 추적 (useArrayState)](../basic-array-state/), [기초: 하위 Model 관찰과 입력 전달 (useModel)](../basic-model-hierarchy/)
4. **실행과 관찰** — 셀 표에서 1행 1열을 누릅니다. 1행 합계와 전체가 1이 되고, '다시 더한 행'에 1행만 나옵니다. 이름에 매출을 넣고 행에서 2행을 고른 뒤 '이름 바꾸기'를 누릅니다. 2행 이름만 바뀌고 '다시 더한 행'은 그대로입니다. 이름에 비용을 넣고 '그룹 추가'를 누릅니다. 두 표에 3행이 생기고 '다시 더한 행'에 3행이 나옵니다.
5. **직접 해보기** — 행 합계 대신 행 최댓값을 집계하도록 sumRow를 바꾸고, 다른 칸을 수정해도 최댓값이 같으면 상위 Groups가 재평가되지 않는 것을 확인해 보세요.
6. **관련 예제** — [격자 변경 이벤트 배선](../grid-events/), [ECS 물리·군집 시뮬레이션 실험실](../ecs/), [Behavon · Zustand · RTK 실행 경계 벤치마크](../benchmark/)

## 보여 주는 기능

- [`useArrayState`](../../../docs/ko/api/useArrayState.md)로 2차원 배열을 state로 두고 `setAt([row, col], value)`로 한 자리만 바꾸기
- 확정 뒤 Effect에서 `dirty.indices()`가 알려 주는 행만 다시 더하기. 처음 평가는 `dirty.isInitial`로 건너뜀
- 합계가 모두 그대로면 이전 배열을 돌려줘 결과값을 바꾸지 않기. 결과값이 `Object.is`로 같으면 `useModel`로 읽는 쪽은 다시 평가되지 않음
- `Groups`가 [`useModel`](../../../docs/ko/api/useModel.md)로 `Cells`의 결과값을 읽고, 행 개수가 바뀌는 변경에만 `setInput`을 불러 하향 전달을 제어
- `Cells`가 input의 `seq`가 바뀐 평가에서 자기 `setAt`을 불러 행 개수를 맞추기
- 그룹 표는 `Groups`의 snapshot만, 셀 표는 `Cells`의 snapshot만 읽는 화면
- 정리 순서: 관찰하는 `Groups`를 먼저, 대상 `Cells`를 나중에 `dispose()`

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '격자 부분 합계 집계' 사례를 열고 다음을 해 봅니다.

1. 셀 표에서 1행 1열을 누릅니다. 1행 합계와 전체가 1이 되고, '다시 더한 행'에 1행만 나옵니다.
2. 이름에 매출을 넣고 행에서 2행을 고른 뒤 '이름 바꾸기'를 누릅니다. 2행 이름만 바뀌고 '다시 더한 행'은 그대로입니다.
3. 이름에 비용을 넣고 '그룹 추가'를 누릅니다. 두 표에 3행이 생기고 '다시 더한 행'에 3행이 나옵니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [cells.ts](./cells.ts) | `Cells`. `n × 3` 숫자 격자. 결과값은 행별 합계이고, 마지막에 다시 더한 행을 snapshot으로 보여 줍니다. |
| [groups.ts](./groups.ts) | `Groups`. 그룹 이름과 `Cells`의 합계를 묶어 snapshot으로 보여 줍니다. 그룹을 더하면 `Cells`의 행 개수를 함께 늘립니다. |
| [grid.ts](./grid.ts) | 조립 함수 `createGrid`. 정리는 `Groups` 먼저, `Cells` 나중입니다. |
| [grid-view.tsx](./grid-view.tsx) | `GridView`. 그룹 표와 셀 표. 셀을 누르면 1이 더해집니다. |
| [grid-rollup.test.ts](./grid-rollup.test.ts) | 바뀐 행만 다시 더하기, 합계가 그대로일 때 `Groups` snapshot 유지, 이름 바꾸기가 `Cells`에 닿지 않음, 그룹 추가로 행이 늘어남을 확인합니다. |
| [grid-view.test.tsx](./grid-view.test.tsx) | 화면에서 같은 흐름을 따라 합니다. |

```text
React ──editCell──▶ Cells ──행별 합계(결과값)──▶ Groups (useModel) ──▶ React
React ──addGroup──▶ Groups ──setInput({ seq, rowCount })──▶ Cells
```

## 사용

```tsx
const grid = createGrid(["A", "B"])
root.render(<GridView cells={grid.cells} groups={grid.groups} />)
// 화면을 내린 뒤
grid.dispose()
```
