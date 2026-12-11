# 격자 변경 이벤트 배선

숫자 격자 `Cells`와 그룹 표 `Groups`는 서로를 모릅니다. 바깥의 `Wiring`이 두 Model의 Signal을 상대의 Slot에 [`useConnect`](../../../docs/ko/api/useConnect.md)로 잇습니다. `Cells`는 확정 뒤 합계가 달라진 행만 묶어 알리고, `Groups`는 받은 행의 합계만 고칩니다. `Groups`에 그룹이 늘면 `Cells`에 행이 하나 늡니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `grid-events` · **분류**: Integrated · 간단한 통합 · **주제**: 모델 조립과 데이터 전달
- **언제 보는가**: 서로 존재를 모르는 두 격자 Model을 바깥에서 useConnect로 이어 바뀐 행의 차이(delta)만 이벤트로 전달할 때
- **테마 키워드**: `#대규모 배열·고속 계산` `#다중 모델 조립·배선`
<!-- catalog-meta:end -->

1. **목적** — 숫자 격자(Cells)와 그룹 표(Groups)는 서로를 모릅니다. 바깥의 배선 Model이 Signal을 Slot에 이어, 합계가 바뀐 행만 묶어 알리고 받는 쪽이 자기 배열을 고칩니다.
2. **사용 기능** — `useArrayState`, `usePort`, `useSignal`, `useSlot`, `useConnect`
3. **선행 지식** — [기초: 배열 경로 갱신과 dirty 추적 (useArrayState)](../basic-array-state/), [기초: Signal·Slot 배선과 수신 규칙 (useConnect · useListen · useRules)](../basic-connect/)
4. **실행과 관찰** — 이름에 C를 넣고 '그룹 추가'를 누릅니다. 그룹 표에 C가 생기고 셀 표에도 3행이 생깁니다. 셀 표에서 3행 2열을 두 번 누릅니다. 받은 알림에 '3행 합계 1', '3행 합계 2'가 차례로 쌓이고 C의 합계가 2가 됩니다. 이름에 D를 넣고 '그룹 추가'를 누릅니다. 4행이 생기지만 합계가 0 그대로라 받은 알림은 늘지 않습니다.
5. **직접 해보기** — 합계가 일정 임계값(예: 5)을 넘은 행만 rowsChanged Signal로 알리도록 조건을 바꾸고 수신 알림 횟수를 grid-rollup과 비교해 보세요.
6. **관련 예제** — [격자 부분 합계 집계](../grid-rollup/), [팀 보드](../team-board/), [주체 지향(SOP) 문서 편집기 합성](../subject-oriented-editor/)

## 보여 주는 기능

- [`useArrayState`](../../../docs/ko/api/useArrayState.md)의 `dirty`를 확정 뒤 [`useEffect`](../../../docs/ko/api/useEffect.md)에서 읽어, 바뀐 행만 다시 더하고 합계가 달라진 행만 묶음 Signal로 알리기
- 받는 쪽 Slot이 `setAt([row], ...)`으로 자기 배열의 그 자리만 고치기
- Signal을 보내는 Model과 Slot을 가진 Model이 서로의 이름을 모르고, 바깥 Model이 연결만 맡기
- 마지막으로 알린 합계를 [`useMutable`](../../../docs/ko/api/useMutable.md)에 두어 다시 평가를 일으키지 않기
- 그룹 표는 `Groups`의 snapshot만, 셀 표는 `Cells`의 snapshot만 읽는 화면
- 연결에 위계가 없어 `dispose()` 순서에 제약이 없음

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '격자 변경 이벤트 배선' 사례를 열고 다음을 해 봅니다.

1. 이름에 C를 넣고 '그룹 추가'를 누릅니다. 그룹 표에 C가 생기고 셀 표에도 3행이 생깁니다.
2. 셀 표에서 3행 2열을 두 번 누릅니다. 받은 알림에 '3행 합계 1', '3행 합계 2'가 차례로 쌓이고 C의 합계가 2가 됩니다.
3. 이름에 D를 넣고 '그룹 추가'를 누릅니다. 4행이 생기지만 합계가 0 그대로라 받은 알림은 늘지 않습니다.
<!-- demo-guide:end -->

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
