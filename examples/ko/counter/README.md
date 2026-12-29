# 카운터

숫자를 올리고 내리고, 원하는 만큼 더하고, 처음 값으로 되돌립니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `counter` · **분류**: Integrated · 간단한 통합 · **주제**: 상태와 화면
- **언제 보는가**: Model 하나를 만들어 Port·Snapshot으로 React 버튼 화면에 연결하는 가장 작은 끝단 흐름을 볼 때
- **테마 키워드**: `#상태와 파생 계산` `#React 화면 연결`
<!-- catalog-meta:end -->

1. **목적** — 숫자 하나를 올리고 내리는 가장 작은 Model입니다.
2. **사용 기능** — `useState`, `createPort`, `useSignal`, `useExport`, `useSnapshot`, `subscribe`, `getSnapshot`
3. **선행 지식** — [기초: 상태 갱신 (useState)](../basic-state/), [기초: Port 공개와 부분 Snapshot (createPort · useSnapshot)](../basic-port-snapshot/)
4. **실행과 관찰** — +1과 -1을 눌러 숫자를 바꿉니다. +5를 누르면 한 번에 5가 오릅니다. 초기화를 누르면 처음 값 0으로 돌아갑니다.
5. **직접 해보기** — +5 버튼이 넘기는 증가량이나 초기값을 바꾸거나, 0 미만으로 내려가지 않도록 decrement 콜백의 조건을 수정해 보세요.
6. **관련 예제** — [기초: 상태 갱신 (useState)](../basic-state/), [할 일 목록](../todo-list/), [MVP · MVVM · MVA 뷰 아키텍처 대조](../mv-patterns/)

## 보여 주는 기능

- [`useState`](../../../docs/ko/api/useState.md)로 값 관리
- [`createPort`](../../../docs/ko/api/createPort.md)로 공개할 snapshot과 Signal을 선언하고 [`useExport`](../../../docs/ko/api/useExport.md)로 공개
- 화면에 필요한 값(`count`, `isZero`)을 [`useSnapshot`](../../../docs/ko/api/useSnapshot.md)으로 한 번에 발행
- React는 [`subscribe` / `getSnapshot`](../../../docs/ko/api/subscribe.md)으로 읽고, 버튼은 공개 Signal만 호출

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '카운터' 사례를 열고 다음을 해 봅니다.

1. +1을 누르면 0에서 1, -1을 누르면 다시 0이 됩니다.
2. +5를 누르면 0에서 5가 됩니다.
3. 초기화를 누르면 처음 값 0으로 돌아갑니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [counter.ts](./counter.ts) | `Counter` Model과 `CounterPort`. input은 처음 값입니다. |
| [counter-view.tsx](./counter-view.tsx) | `CounterView` React 컴포넌트. `TypedModelRef<CounterPort>`를 받습니다. |
| [counter.test.ts](./counter.test.ts) | 명령마다 snapshot이 바뀌는지 확인합니다. |
| [counter-view.test.tsx](./counter-view.test.tsx) | 화면에서 버튼을 눌러 값이 바뀌는지 확인합니다. |

## 사용

```tsx
const counter = Behavon.createModel(Counter, 0)
root.render(<CounterView counter={counter} />)
// 화면을 내린 뒤
counter.dispose()
```
