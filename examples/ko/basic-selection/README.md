# 기초: D3 행렬과 SVG 원 조인 (useSelection)

[D3의 데이터 조인](https://d3js.org/d3-selection/joining)에서 표 예제의 4×4 입력을 사용하고 원 예제에는 키와 위치 변경을 추가했습니다. Model이 조인하고 React가 `useSyncExternalStore`로 읽어 그립니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-selection` · **분류**: Basic · 기능별 기초 · **주제**: 상태와 파생
- **언제 보는가**: 배열 데이터를 키 또는 중첩 행렬 위치 기준으로 화면 대상과 연결(Enter·Update·Exit)하는 기초를 볼 때
- **테마 키워드**: `#데이터 시각화·D3 조인` `#React 화면 연결`
<!-- catalog-meta:end -->

1. **목적** 같은 B의 좌표를 바꾸고 A를 제거한다.
2. **사용 기능** [useSelection](../../../docs/ko/api/useSelection.md), `useSnapshot`, `useSignal`
3. **선행 지식** [기초: 비반응 가변 버퍼 (useMutable)](../basic-mutable/)
4. **실행과 관찰** 데모에서 A, B → 발행 → B, C → 발행 순서로 눌러 B가 10에서 20으로 바뀌는지 본다.
5. **직접 해보기** 발행을 건너뛰고 마지막 목록만 표시한다. 다른 렌더가 끼면 공유된 항목을 먼저 읽을 수 있다.
6. **관련 예제** [기초: Port 공개와 부분 Snapshot (createPort · useSnapshot)](../basic-port-snapshot/)

`examples`에서 `npm run demo:ko`를 실행하고 열린 주소 뒤에 `#basic-selection`을 붙입니다. [Model과 React 뷰](./demo.tsx) · [DOM 검증](./demo.test.tsx)

`useSelection<Row, Row, Circle>()`에서 입력은 Row이고 대상은 `enter.append(() => new Circle())`로 만든 인스턴스입니다. `property`가 B의 선택 플래그를 켜고 `each`가 `this.x`를 갱신합니다. React는 같은 객체의 `cx` getter에서 새 좌표를 읽습니다. 표에서는 `table.children(row)`로 행의 셀을 찾아 `cell.__data__`를 표시합니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '기초: D3 행렬과 SVG 원 조인 (useSelection)' 사례를 열고 다음을 해 봅니다.

1. A, B → 발행 → B, C → 발행 순서로 누르면 A가 사라지고 B가 이동합니다.
2. C, B를 누르고 발행하면 B가 두 번째로 이동하고 값이 25가 됩니다.
3. 셀 변경을 누르면 두 번째 행이 비고 마지막 행에 7이 추가됩니다. 원본 복원으로 4×4 표를 되돌립니다.
<!-- demo-guide:end -->
