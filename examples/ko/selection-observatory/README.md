# 선택 지점 관측소

`npm run demo:ko` 후 `#selection-observatory`를 엽니다. [D3 데이터 조인 5종 학습](../selection-lab/)와 별도 수명으로 실행됩니다.

A·B는 북부, C·D는 남부입니다. 값은 무단위 합성 시연 점수이며 실제 측정이나 건강 판단 자료가 아닙니다. 40점 이상만 순위·지역 합계·관계망에 참여합니다. 결측(null)은 0점과 다르며 순위와 합계에서 제외하고 시계열에 간격으로 표시합니다.

|시점|A|B|C|D|순위|북부·남부|활성 인접선|
|---|---|---|---|---|---|---|---|
|0ms|90|70|50|10|ABC|160·50|AB·BC|
|1200ms|45|95|15|80|BDA|140·80|AB|
|2400ms|10|60|50|90|DBC|60·140|BC·CD|
|3600ms|45|결측|50|80|DCA|45·130|CD|
|4800ms|45|70|15|80|DBA|115·80|AB|

순위·지역 트리·관계망에서 B를 선택합니다. 다음 관측을 눌러 2→1→2→없음→2위와 70→95→60→결측→70을 확인합니다. 결측·비활성에도 선택 ID는 유지하며 사용자 해제만 선택을 지웁니다. 인접선 AB·BC·CD는 고정 무방향 시연 관계이며 인과나 전파를 뜻하지 않습니다.

연속 재생은 1200ms마다 진행하고 표시는 400ms 전환합니다. 정지는 자동 진행만 멈추며 수동 다음 관측·선택은 허용합니다. 다섯 시점 후 처음으로 반복하며 시연 시간이 초기화됩니다. 시계열은 고정 입력의 현재 위치까지 읽으며 별도 이력을 저장하지 않습니다.

[Model](../../selection-lab.ts) · [입력](../../selection-observatory-data.ts) · [화면](../../selection-observatory-screen.tsx) · [테스트](./lab.test.tsx)

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `selection-observatory` · **분류**: Integrated · 간단한 통합 · **주제**: 상태와 화면
- **언제 보는가**: 같은 시점의 순위·지역 합계·인접 관계와 선택 지점의 추이를 추적할 때
- **테마 키워드**: `#데이터 시각화·D3 조인` `#React 화면 연결`
<!-- catalog-meta:end -->

1. **목적** — 검증·실험: Synchronized ranking, regions, adjacency and selected site history · 선택 지점 관측소
2. **사용 기능** — `useSelection`, `useMutable`, `useSignal`, `useSnapshot`, `useEffect`
3. **선행 지식** — [기초: D3 행렬과 SVG 원 조인 (useSelection)](../basic-selection/)
4. **실행과 관찰** — Select B · B 선택: 70→95, rank 2→1 Next to reading 4: missing · 4번째 결측; reading 5: reentry · 재진입 Play, pause, resume and clear selection · 재생·정지·재개·선택 해제
5. **직접 해보기** — B를 선택하고 결측·재진입·정지·재개를 확인하세요.
6. **관련 예제** — [D3 데이터 조인 5종 학습](../selection-lab/), [격자 부분 합계 집계](../grid-rollup/)

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '선택 지점 관측소' 사례를 열고 다음을 해 봅니다.

1. 순위·트리·관계망에서 B를 선택하고 다음 관측을 눌러 70→95와 2→1위를 확인합니다.
2. 네 번째 관측의 결측과 다섯 번째 재진입에도 B 선택이 유지되는지 확인합니다.
3. 연속 재생·일시정지·재개를 누른 뒤 선택을 해제합니다. 정지 중에도 다음 관측은 가능합니다.
<!-- demo-guide:end -->
