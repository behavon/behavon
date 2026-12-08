# 격자 합계 모으기

숫자 격자 `Cells`의 행별 합계를 그룹 표 `Groups`가 읽습니다. 셀을 바꾸면 그 행만 다시 더하고, 그룹 이름을 바꾸면 `Cells`는 다시 평가되지 않습니다. 그룹을 더하면 `Groups`가 `Cells`의 행 개수를 함께 늘립니다.

## 보여 주는 기능

- [`useArrayState`](../../../docs/ko/api/useArrayState.md)로 2차원 배열을 state로 두고 `setAt([row, col], value)`로 한 자리만 바꾸기
- 확정 뒤 Effect에서 `dirty.indices()`가 알려 주는 행만 다시 더하기. 처음 평가는 `dirty.isInitial`로 건너뜀
- 합계가 모두 그대로면 이전 배열을 돌려줘 결과값을 바꾸지 않기. 결과값이 `Object.is`로 같으면 `useModel`로 읽는 쪽은 다시 평가되지 않음
- `Groups`가 [`useModel`](../../../docs/ko/api/useModel.md)로 `Cells`의 결과값을 읽고, 행 개수가 바뀌는 변경에만 `setInput`을 불러 하향 전달을 제어
- `Cells`가 input의 `seq`가 바뀐 평가에서 자기 `setAt`을 불러 행 개수를 맞추기
- 그룹 표는 `Groups`의 snapshot만, 셀 표는 `Cells`의 snapshot만 읽는 화면
- 정리 순서: 관찰하는 `Groups`를 먼저, 대상 `Cells`를 나중에 `dispose()`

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
