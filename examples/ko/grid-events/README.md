# 격자 변화 알리기

숫자 격자 `Cells`와 그룹 표 `Groups`는 서로를 모릅니다. 바깥의 `Wiring`이 두 Model의 Signal을 상대의 Slot에 [`useConnect`](../../../docs/ko/api/useConnect.md)로 잇습니다. `Cells`는 확정 뒤 합계가 달라진 행만 묶어 알리고, `Groups`는 받은 행의 합계만 고칩니다. `Groups`에 그룹이 늘면 `Cells`에 행이 하나 늡니다.

## 보여 주는 기능

- [`useArrayState`](../../../docs/ko/api/useArrayState.md)의 `dirty`를 확정 뒤 [`useEffect`](../../../docs/ko/api/useEffect.md)에서 읽어, 바뀐 행만 다시 더하고 합계가 달라진 행만 묶음 Signal로 알리기
- 받는 쪽 Slot이 `setAt([row], ...)`으로 자기 배열의 그 자리만 고치기
- Signal을 보내는 Model과 Slot을 가진 Model이 서로의 이름을 모르고, 바깥 Model이 연결만 맡기
- 마지막으로 알린 합계를 [`useMutable`](../../../docs/ko/api/useMutable.md)에 두어 다시 평가를 일으키지 않기
- 그룹 표는 `Groups`의 snapshot만, 셀 표는 `Cells`의 snapshot만 읽는 화면
- 연결에 위계가 없어 `dispose()` 순서에 제약이 없음

## 구성

| 파일 | 역할 |
| --- | --- |
| [row-delta.ts](./row-delta.ts) | `RowDelta`. 합계가 바뀐 행 하나. 알림의 단위입니다. |
| [cells.ts](./cells.ts) | `Cells`. `n × 3` 숫자 격자. `rowsChanged` Signal로 알리고 `allocateRow` Slot으로 행을 늘립니다. |
| [groups.ts](./groups.ts) | `Groups`. 그룹 이름과 합계. `groupAdded` Signal로 알리고 `applyRowDeltas` Slot으로 합계를 받습니다. 받은 알림을 모두 보여 줍니다. |
| [wiring.ts](./wiring.ts) | `Wiring`과 조립 함수 `createGrid`. `groupAdded → allocateRow`, `rowsChanged → applyRowDeltas`를 잇습니다. |
| [grid-view.tsx](./grid-view.tsx) | `GridView`. 그룹 표, 받은 알림, 셀 표. 셀을 누르면 1이 더해집니다. |
| [grid-events.test.ts](./grid-events.test.ts) | 그룹 추가로 행이 늘어남, 바뀐 행만 알림, 합계가 그대로면 알림 없음, 두 행이 한 알림에 담김을 확인합니다. |
| [grid-view.test.tsx](./grid-view.test.tsx) | 화면에서 같은 흐름을 따라 합니다. |

```text
Groups ──groupAdded (Signal)────▶ Cells.allocateRow (Slot)
Cells ──rowsChanged (Signal)────▶ Groups.applyRowDeltas (Slot)
                 ▲ 두 연결 모두 Wiring의 useConnect
```

## 사용

```tsx
const grid = createGrid(["A", "B"])
root.render(<GridView cells={grid.cells} groups={grid.groups} />)
// 화면을 내린 뒤
grid.dispose()
```
