# D3 데이터 조인 5종과 관측소

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `selection-lab` · **분류**: Integrated · 간단한 통합 · **주제**: 상태와 화면
- **언제 보는가**: D3 대표 시각화 5종(문자·순위·트리·포스 그래프·호라이즌 차트)과 실시간 전환을 React+useSelection으로 구현할 때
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

아래의 관측소는 별도로 만든 통합 실습입니다.

## 실행 방법

examples에서 `npm run demo:ko` 실행 후 주소 끝에 `#selection-lab`을 붙입니다. A–D 네 지점의 고정된 관측 세 세트를 1.2초마다 반복합니다. 실제 외부 데이터 연결은 없습니다.

[Model](../../selection-lab.ts) · [React](../../selection-lab-screen.tsx) · [Test](./lab.test.tsx)

관측마다 모델이 한 번 계산합니다. React는 현재 표시 위치에서 다음 위치까지 점·간선·점수 막대를 400ms 동안 함께 움직입니다.

40점 이상만 남기고 정렬합니다. 두 번째 관측에서 C는 빠지고 D가 들어옵니다. B는 2위에서 1위로 올라가며 연속 횟수가 2가 됩니다. 북부 140, 남부 80입니다. 세 번째에는 남부 140, 북부 60으로 바뀌어 보이지 않는 인력 중심이 오른쪽으로 이동합니다. 네트워크는 고정 강도에서 관측마다 한 단계씩 계산합니다.

[D3 General Update Pattern](https://observablehq.com/@d3/general-update-pattern) · [Object Constancy](https://bost.ocks.org/mike/constancy/) · [Link force](https://d3js.org/d3-force/link) · [Position forces](https://d3js.org/d3-force/position)

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 'D3 데이터 조인 5종과 관측소' 사례를 열고 다음을 해 봅니다.

1. Object Constancy의 연령을 바꾸고 Collapsible Tree에서 analytics를 펼칩니다.
2. Force-Directed Graph에서 인물을 드래그하고 Realtime Horizon Chart의 밴드 수를 바꿉니다.
<!-- demo-guide:end -->
