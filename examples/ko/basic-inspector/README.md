# 기초: 변경 원인 추적과 Hook 린트 (inspector · eslint)

`behavon/inspector`로 평가 원인·외부 인과·출력 Diff·오프라인 세션 재생을 조회하고, `behavon/eslint`의 공개 Hook 목록과 규칙 구성을 확인합니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-inspector` · **분류**: Basic · 기능별 기초 · **주제**: 개발 도구
- **언제 보는가**: 상태가 왜 바뀌었는지 인과 이력·Diff·오프라인 재생으로 추적하고 ESLint Hook 검사 규칙을 확인할 때
- **테마 키워드**: `#디버깅·검증·린트`
<!-- catalog-meta:end -->

1. **목적** — 개발 모드에서 `createInspectionCollector`와 `withInspectionReason`·`recordExternalEvent`·`withExternalCause`로 변경 원인을 추적하고, 내보낸 세션을 `createOfflineInspectionCollector`·`diffInspectionValues`·`lookupInspectionPath`·`executeInspectionQuery`로 분석하며(운영 빌드에서는 라이브 계측만 자동 제거되고 오프라인 분석은 유지됨), `behavon/eslint`의 22개 공개 Hook 및 5개 규칙을 확인합니다.
2. **사용 기능** — [`behavon/inspector`](../../../docs/ko/api/inspector.md)(`runtimeInspector`, `createInspectionCollector`, `createOfflineInspectionCollector`, `withInspectionReason`, `withExternalCause`, `recordExternalEvent`, `diffInspectionValues`, `lookupInspectionPath`, `executeInspectionQuery`), [`behavon/eslint`](../../../docs/ko/lint.md)(`behavonPublicHookNames`, `behavonHooksPlugin`).
3. **선행 지식** — [`counter`](../counter/README.md)의 기본 Model·Signal 흐름을 알면 인스펙터가 기록하는 평가 이력과 Diff를 바로 해석할 수 있습니다.
4. **실행과 관찰** — `원인 태그 증가 (withInspectionReason)`와 `세션 재집계 (exportSession)`를 누르면 `user-click` 원인과 출력 Diff가 기록됩니다. 이어서 `외부 인과 기록 (+5, recordExternalEvent)` 후 `세션 재집계`를 누르면 외부 이벤트 수와 `external-sync` 원인이 추가됩니다. 운영 빌드(`dist/prod`)에서는 `runtimeInspector.enabled`가 `false`가 되며 샘플 세션을 통한 오프라인 재생 결과가 표시됩니다.
5. **직접 해보기** — [basic-inspector.ts](./basic-inspector.ts)에서 `withInspectionReason("user-click", ...)`의 문자열을 다른 이름으로 바꾸거나 `lookupInspectionPath` 경로를 `"output.tag"`로 바꾸어 조회 결과가 어떻게 달라지는지 확인합니다.
6. **관련 예제** — 여러 Model 사이의 변경 전파를 추적할 때는 [`counter`](../counter/README.md)부터 [`market-simulation`](../market-simulation/README.md)까지 인스펙터를 연결해 비교해 봅니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '기초: 변경 원인 추적과 Hook 린트 (inspector · eslint)' 사례를 열고 다음을 해 봅니다.

1. '원인 태그 증가 (withInspectionReason)' 뒤 '세션 재집계 (exportSession)'를 눌러 user-click 원인과 Diff를 확인합니다.
2. '외부 인과 기록 (+5, recordExternalEvent)' 뒤 '세션 재집계 (exportSession)'를 눌러 외부 이벤트와 인과 기록을 확인합니다.
3. 하단에 공개 Hook 22개와 ESLint 규칙 5개가 함께 표시되는지 확인합니다.
4. 개발 모드에서 '장기 통계 수집 및 병합'을 눌러 A(1, 1ms)와 B(10ms)를 합친 3건의 평균이 4ms이고 각 구간에 2건과 1건이 표시되는지 확인합니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [basic-inspector.ts](./basic-inspector.ts) | 관찰 대상 `SubjectCounter`, 인스펙터 수집·오프라인 재생·Diff 요약 도우미, `BasicInspector` Model. |
| [basic-inspector-view.tsx](./basic-inspector-view.tsx) | 라이브/운영 모드 표시, 원인·Diff·경로 조회, ESLint 메타데이터를 보여 주는 React 화면. |
| [basic-inspector.test.ts](./basic-inspector.test.ts) | 라이브 인과 기록, 오프라인 재생, Diff/경로 조회, 22개 Hook 및 5개 규칙을 검증합니다. |
| [basic-inspector-view.test.tsx](./basic-inspector-view.test.tsx) | 화면 조작으로 원인 기록과 요약 출력을 검증합니다. |

## 사용

```tsx
const driver = createInspectorDriver()
const model = Behavon.createModel(BasicInspector, driver)
const eslintMeta = getEslintPluginMetadata()
void eslintMeta.eslintRuleNames
root.render(<BasicInspectorView model={model} />)
// 화면을 내린 뒤
model.dispose()
driver.dispose()
```
