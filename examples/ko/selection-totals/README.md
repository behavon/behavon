# Selection 그룹 합과 비율

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `selection-totals` · **분류**: Integrated · 간단한 통합 · **주제**: 상태와 화면
- **언제 보는가**: 그룹 이동과 필터에 따른 합계·분모 및 실행 경로를 확인할 때
- **테마 키워드**: `#데이터 시각화·D3 조인` `#React 화면 연결` `#상태와 파생 계산`
<!-- catalog-meta:end -->

1. **목적** — 그룹 합을 표시와 비율 계산에 함께 사용합니다.
2. **사용 기능** — `useSelection`, `useMemo`, `useCallback`, `useSignal`, `useExport`, `useSnapshot`, `useEffect`
3. **선행 지식** — [기초: D3 행렬과 SVG 원 조인 (useSelection)](../basic-selection/)
4. **실행과 관찰** — 20을 B로 이동해 10/50과 전체 60을 확인하세요.
5. **직접 해보기** — B만 표시하고 분모를 전환한 뒤 이동을 복원하세요.
6. **관련 예제** — [D3 데이터 조인 5종 학습](../selection-lab/), [격자 부분 합계 집계](../grid-rollup/)

## 실행

examples에서 `npm run demo:ko` 후 `#selection-totals`를 여세요.

A의 10·20과 B의 30에서 20을 B로 옮기면 30/30 → 10/50이며 전체 60은 유지됩니다. B만 표시할 때 전체 분모는 50/60, 표시 분모는 50/50입니다. 다시 이동해 복원하거나 빠르게 연속 전환해 최신 결과를 확인하세요. 화면을 떠나면 진행 중 결과를 발행하지 않습니다.

요청 경로와 실제 경로·대체 사유를 구분합니다. 강제 wasm/webgpu 미지원은 오류로 표시됩니다. f32 정밀도를 사용하며 이 세 행은 성능 비교가 아닙니다.

[Model](../../selection-totals.ts) · [화면](../../selection-totals-screen.tsx) · [테스트](../../selection-totals.test.ts)

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 'Selection 그룹 합과 비율' 사례를 열고 다음을 해 봅니다.

1. '20 이동 → B'를 누르면 A=10, B=50, 전체 60입니다. A는 10/60 (16.7%), B는 50/60 (83.3%)입니다.
2. 'B만 표시'를 선택해도 B는 50/60 (83.3%)입니다. '표시된 합계를 분모로 사용'을 선택하면 B는 50/50 (100.0%)이고 전체는 60 그대로입니다. 두 선택을 해제하고 '20 이동 → A'를 누르면 A와 B가 각각 30/60 (50.0%)으로 돌아옵니다.
<!-- demo-guide:end -->
