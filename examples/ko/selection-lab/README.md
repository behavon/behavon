# D3 데이터 조인 5종 학습

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `selection-lab` · **분류**: Integrated · 간단한 통합 · **주제**: 상태와 화면
- **언제 보는가**: D3 대표 시각화 5종(문자·순위·트리·포스 그래프·호라이즌 차트)을 React+useSelection으로 학습할 때
- **테마 키워드**: `#데이터 시각화·D3 조인` `#React 화면 연결`
<!-- catalog-meta:end -->

1. **목적** — 원본 데이터로 문자 조인, 연령 순위, 트리, 관계망, 시계열을 비교합니다.
2. **사용 기능** — `useSelection`, `useMutable`, `useSignal`, `useSnapshot`, `useEffect`
3. **선행 지식** — [기초: D3 행렬과 SVG 원 조인 (useSelection)](../basic-selection/)
4. **실행과 관찰** — Object Constancy의 연령을 바꾸고 Collapsible Tree에서 analytics를 펼칩니다. Force-Directed Graph에서 인물을 드래그하고 Realtime Horizon Chart의 밴드 수를 바꿉니다.
5. **직접 해보기** — 북부 목록을 펼치고 B의 순위와 연속 횟수를 따라가세요.
6. **관련 예제** — [기초: D3 행렬과 SVG 원 조인 (useSelection)](../basic-selection/), [격자 부분 합계 집계](../grid-rollup/)

## 원본별 검증 범위

[모델](../../d3-originals.ts)은 데이터와 조인을 관리하고 [React 뷰](../../d3-originals-screen.tsx)는 화면 좌표와 전환을 관리합니다. 예제를 전환하면 이전 뷰의 애니메이션을 취소하고 해당 모델을 정리합니다. [원본 입력](../../d3-data/) · [테스트](../../d3-originals.test.ts)

| 원본 | 직접 확인할 동작과 한계 |
|---|---|
| [General Update Pattern](https://observablehq.com/@d3/general-update-pattern) · [selection.join](https://observablehq.com/@d3/selection-join) | ABC 다음 BCD를 누르면 B와 C는 같은 노드로 유지되고 A는 이탈하며 D가 진입합니다. 자동 재생은 2.5초마다 알파벳을 다시 뽑습니다. 진입·갱신·이탈 문자를 표시합니다. React가 750ms 동안 새 문자를 위에서 내려오게 하고 기존 문자를 새 위치로 옮깁니다. 빠진 문자는 갈색으로 아래로 이동한 뒤 화면에서 사라집니다. [모델](../../selection-letters-model.ts)에서 A가 빠진 뒤 BCD를 다시 눌러도 [뷰](../../selection-letters.tsx)는 A의 퇴장을 마칩니다. |
| [Object Constancy](https://bost.ocks.org/mike/constancy/) | 모델은 51개 지역의 연령별 인구 비율로 상위 10곳을 정합니다. 18–24세에서 14–17세로 바꾸면 [뷰](../../selection-states.tsx)가 Alaska를 5위에서 1위로 옮기며 막대 길이와 축을 750ms 동안 조정합니다. Alt를 누르면 7.5초입니다. |
| [Collapsible Tree](https://observablehq.com/@d3/collapsible-tree) | 모델이 접힘 상태와 보이는 노드·간선의 조인을 관리합니다. analytics를 누르면 [뷰](../../selection-tree.tsx)가 [배치](../../tree-positions.ts)를 계산하고 250ms 동안 가지를 펼치거나 접습니다. Alt 클릭은 2.5초입니다. |
| [Force-Directed Graph](https://observablehq.com/@d3/force-directed-graph) | Les Misérables의 77명과 254개 관계를 모두 표시합니다. Model이 인물 간 반발력과 연결선을 따라 작용하는 힘을 계산합니다. 원본과 좌표는 다릅니다. [뷰](../../selection-force.tsx)가 프레임마다 물리 계산을 요청하고 드래그 좌표를 변환합니다. |
| [Realtime Horizon Chart](https://observablehq.com/@d3/realtime-horizon-chart) | 20개 행에 각 964개 표본을 두고 250ms마다 갱신합니다. TypedArray는 행의 datum입니다. TypedArray를 `data()`에 직접 넘기면 각 표본이 개별 대상이 됩니다. Canvas는 React가 관리하고 [뷰](../../selection-horizon.tsx)가 15초 간격 눈금을 그리고 갱신을 건너뛰면 모델의 이력으로 복원합니다. |

## 학습 질문과 실행

`npm run demo:ko` 후 `#selection-lab`을 엽니다. 다섯 탭의 질문과 예상 변화를 비교합니다.

- 문자: ABC→BCD에서 B/C 유지, A 이탈, D 진입을 확인합니다.
- 순위: 연령 18–24→14–17에서 Alaska 5위→1위를 확인합니다.
- 트리: analytics를 클릭해 35→42→35개와 부모 유지를 확인합니다.
- 관계망: 77명·254개 관계에서 드래그 후 해제해 움직임을 확인합니다.
- 시계열: 밴드 수를 바꾸고 20행의 250ms 갱신을 확인합니다.

[선택 지점 관측소](../selection-observatory/)는 별도 사례입니다. [React 갤러리](../../selection-lab-screen.tsx) · [화면 테스트](../../d3-originals-screen.test.tsx)

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 'D3 데이터 조인 5종 학습' 사례를 열고 다음을 해 봅니다.

1. General Update Pattern에서 ABC 뒤 BCD를 누르면 B/C 노드 유지, D 추가, 750ms 뒤 A 제거를 확인합니다.
2. Object Constancy에서 18–24를 14–17로 바꾸면 Alaska가 5위에서 1위로 이동합니다. Collapsible Tree에서 analytics를 두 번 누르면 부모를 유지하며 노드 수가 35→42→35로 바뀝니다.
3. Force-Directed Graph의 77명·254개 관계에서 인물을 드래그한 뒤 놓으면 물리 이동이 재개됩니다. Realtime Horizon Chart에서 밴드를 3으로 바꾸면 Bands 3 표시와 20행의 250ms 갱신을 확인합니다.
<!-- demo-guide:end -->
