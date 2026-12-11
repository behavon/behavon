# 기초: 외부 JS 스토어 구독 (useSyncExternalStore)

Behavon 바깥에 있는 일반 JavaScript 스토어(`{ subscribe, getSnapshot }`)를 `Behavon.useSyncExternalStore`로 구독해 외부 설정이 바뀔 때마다 Model이 자동으로 다시 평가되고 종료 시 구독이 해제되는지 확인합니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-external-store` · **분류**: Basic · 기능별 기초 · **주제**: 외부 인터페이스
- **언제 보는가**: 기존 외부 상태 저장소나 브라우저 API 변화를 Behavon Model 안으로 끌어와 반응시키고 싶을 때
- **테마 키워드**: `#React 화면 연결` `#상태와 파생 계산`
<!-- catalog-meta:end -->

1. **목적** — 브라우저 이벤트, 전역 설정 객체, 서드파티 상태 저장소 등 Behavon 바깥의 값을 Model 안으로 안전하게 끌어오고 `model.dispose()` 시 구독을 자동 정리하는 방법을 확인합니다.
2. **사용 기능** — [`useSyncExternalStore`](../../../docs/ko/api/useSyncExternalStore.md)에 `store.subscribe`와 `store.getSnapshot`을 전달해 온도 단위(`"C" | "F"`)를 읽습니다. 읽은 값은 `useSnapshot`으로 공개합니다.
3. **선행 지식** — [`basic-state`](../basic-state/)와 [`basic-port-snapshot`](../basic-port-snapshot/)의 내부 상태·snapshot 발행을 먼저 보면 외부 스토어와의 역할 차이가 분명해집니다.
4. **실행과 관찰** — 처음 표시 온도는 `20°C`입니다. Model의 Signal을 부르지 않고 `store.setUnit("F")`(**외부 스토어: 화씨(F)**)만 호출해도 Model이 다시 평가되어 `68°F`를 발행합니다. 이어서 **+5°C**를 누르면 내부 `celsius` 상태와 외부 단위 `F`가 결합되어 `77°F`가 됩니다.
5. **직접 해보기** — 같은 `store` 인스턴스를 두 개의 `BasicExternalStore` Model에 넘긴 뒤 `store.setUnit("F")`를 한 번 호출해 두 Model이 동시에 갱신되고 각각 `dispose()`될 때 `store.subscriberCount()`가 `0`으로 줄어드는지 확인합니다.
6. **관련 예제** — 반대로 React가 Behavon snapshot을 읽는 방향은 [`basic-port-snapshot`](../basic-port-snapshot/)과 [`counter`](../counter/)에서, 외부 상태 라이브러리와의 아키텍처 비교는 [`mv-patterns`](../mv-patterns/)에서 볼 수 있습니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '기초: 외부 JS 스토어 구독 (useSyncExternalStore)' 사례를 열고 다음을 해 봅니다.

1. '외부 스토어: 화씨(F)'를 눌러 Model Signal 호출 없이도 20°C가 68°F로 바뀌는지 확인합니다.
2. '+5°C'를 눌러 내부 온도와 외부 단위가 결합된 77°F가 되는지 확인합니다.
3. '외부 스토어: 섭씨(C)'와 '온도 초기화'를 눌러 20°C로 돌아가는지 확인합니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [basic-external-store.ts](./basic-external-store.ts) | `createPreferenceStore` 외부 스토어와 이를 구독하는 `BasicExternalStore` Model. |
| [basic-external-store-view.tsx](./basic-external-store-view.tsx) | `BasicExternalStoreScreen` React 컴포넌트. 외부 스토어 변경 버튼과 Model Signal 버튼을 함께 제공합니다. |
| [basic-external-store.test.ts](./basic-external-store.test.ts) | 외부 스토어 변경 시 재평가와 `model.dispose()` 후 구독자 수(`0`) 정리를 검증합니다. |
| [basic-external-store-view.test.tsx](./basic-external-store-view.test.tsx) | 외부 단위 전환과 내부 온도 조절이 화면에 반영되는지 확인합니다. |

## 사용

```tsx
const store = createPreferenceStore("C")
const model = Behavon.createModel(BasicExternalStore, store)
root.render(<BasicExternalStoreScreen model={model} store={store} />)
// 화면을 내린 뒤
model.dispose()
```
