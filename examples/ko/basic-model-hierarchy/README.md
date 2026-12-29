# 기초: 하위 Model 관찰과 입력 전달 (useModel)

상위 Model(`PriceCalculator`)이 하위 Model(`TaxRate`)을 `useModel`로 관찰하며 input을 내려보내고 반환값을 읽어 최종 금액을 계산합니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-model-hierarchy` · **분류**: Basic · 기능별 기초 · **주제**: 모델 조립과 배열
- **언제 보는가**: 상위 Model이 하위 Model들의 반환값을 읽어 합산하거나 하위 입력을 갱신하고 싶을 때
- **테마 키워드**: `#다중 모델 조립·배선`
<!-- catalog-meta:end -->

1. **목적**: [`useModel`](../../../docs/ko/api/useModel.md)로 상위·하위 Model 사이의 하향 입력(`setChildInput`)과 상향 결과값 전파, 그리고 해제 순서(관찰하는 상위 먼저, 관찰 대상 하위 나중)를 익힙니다.
2. **사용 기능**: [`createModel`](../../../docs/ko/api/createModel.md), [`useModel`](../../../docs/ko/api/useModel.md), [`useState`](../../../docs/ko/api/useState.md), [`createPort`](../../../docs/ko/api/createPort.md), [`useSignal`](../../../docs/ko/api/useSignal.md), [`useExport`](../../../docs/ko/api/useExport.md), [`useSnapshot`](../../../docs/ko/api/useSnapshot.md).
3. **선행 지식**: [카운터](../counter/)에서 `useState`, `createPort`, `useSnapshot`으로 단일 Model을 만들고 React 화면에 연결하는 법을 먼저 확인합니다.
4. **실행과 관찰**: '기본 세율 20%'를 누르면 상위 Model이 `setChildRate(20)`을 불러 하위 `TaxRate`의 input을 바꾸고, 하위에서 '가산율 +1%'를 누르면 하위 반환값(`effectiveRate`)이 바뀌어 상위 `totalPrice`가 자동으로 다시 계산됩니다.
5. **직접 해보기**: `createPriceCalculator`의 `dispose()`에서 `taxRate.dispose()`를 `calculator.dispose()`보다 먼저 불러 보면 관찰 중 대상 종료 오류가 보고되는 이유를 확인할 수 있습니다.
6. **관련 예제**: 배열 집계를 계층으로 나누는 [격자 부분 합계 집계](../grid-rollup/), 상하 소유 없이 이벤트만 배선하는 [`basic-connect`](../basic-connect/).

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '기초: 하위 Model 관찰과 입력 전달 (useModel)' 사례를 열고 다음을 해 봅니다.

1. '기본 금액 +50'을 누르면 기본 금액 150, 세율 10%로 총액 165가 됩니다.
2. '기본 세율 20%'를 누르면 하위 입력이 20으로 바뀌고 상위 총액은 180이 됩니다.
3. '가산율 +1%'를 누르면 하위 실효 세율은 21, 상위 총액은 181.5가 됩니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [basic-model-hierarchy.ts](./basic-model-hierarchy.ts) | 하위 `TaxRate`, 상위 `PriceCalculator`, 해제 순서를 지키는 `createPriceCalculator`. |
| [basic-model-hierarchy-view.tsx](./basic-model-hierarchy-view.tsx) | `BasicModelHierarchyView` React 컴포넌트. 상위·하위 snapshot을 각각 구독합니다. |
| [basic-model-hierarchy.test.ts](./basic-model-hierarchy.test.ts) | 하향 `setRate`와 상향 `bumpSurcharge` 전파를 검증합니다. |
| [basic-model-hierarchy-view.test.tsx](./basic-model-hierarchy-view.test.tsx) | 화면 버튼으로 세율·가산율·기본 금액 변경을 검증합니다. |

## 사용

```tsx
const pair = createPriceCalculator(10)
root.render(<BasicModelHierarchyView calculator={pair.calculator} taxRate={pair.taxRate} />)
// 화면을 내린 뒤(상위 먼저, 하위 나중)
pair.dispose()
```
