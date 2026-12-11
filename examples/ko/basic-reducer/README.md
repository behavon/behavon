# 기초: 리듀서 전이 (useReducer)

`useReducer(reducer, initialArg, init)`로 초기 상태를 만들고 명시적인 액션 규칙에 따라 잔액과 마지막 처리 결과를 전이합니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-reducer` · **분류**: Basic · 기능별 기초 · **주제**: 상태와 파생
- **언제 보는가**: 여러 명령의 상태 변경과 유효성 불변식을 하나의 순수 reducer 함수로 모으고 싶을 때
- **테마 키워드**: `#상태와 파생 계산`
<!-- catalog-meta:end -->

1. **목적** — 여러 필드가 함께 바뀌거나 거절 조건이 있는 상태 전이를 순수 `reducer`와 초기값 변환 함수(`init`)로 모으는 방법을 확인합니다.
2. **사용 기능** — [`useReducer`](../../../docs/ko/api/useReducer.md)에 `ledgerReducer`, 초기 인자 `startingBalance`, 초기화 함수 `initLedgerState`를 전달해 상태를 관리합니다. 명령은 `useSignal`, `useCallback`으로 받습니다.
3. **선행 지식** — [`basic-state`](../basic-state/)의 상태 갱신과 재평가 흐름을 먼저 보면 비교하기 쉽습니다.
4. **실행과 관찰** — 초기 잔액 `10`에서 **10 입금**을 누르면 `20`, **5 출금**을 누르면 `15`가 됩니다. 이어서 **20 출금**을 누르면 잔액은 `15`로 유지되고 마지막 처리 상태만 잔액 부족 거부로 바뀝니다. **초기화**는 처음 잔액 `10`으로 되돌립니다.
5. **직접 해보기** — `ledgerReducer`에서 잔액 부족 시 `0`까지 부분 출금하도록 규칙을 바꾸거나, `Behavon.createModel(BasicReducer, -5)`를 전달해 `initLedgerState`가 음수 입력을 `0`으로 정규화하는지 확인합니다.
6. **관련 예제** — 단순 값 교체는 [`basic-state`](../basic-state/)에서, 여러 항목 목록을 다루는 통합 사례는 [`todo-list`](../todo-list/)와 [`vending-machine`](../vending-machine/)에서 볼 수 있습니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '기초: 리듀서 전이 (useReducer)' 사례를 열고 다음을 해 봅니다.

1. '10 입금'을 눌러 잔액이 20이 되는지 확인합니다.
2. '5 출금'을 눌러 잔액이 15가 되는지 확인합니다.
3. '20 출금'을 눌러 잔액 부족으로 거부되고 잔액 15가 유지되는지 확인합니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [basic-reducer.ts](./basic-reducer.ts) | `initLedgerState`, `ledgerReducer`, `BasicReducer` Model과 `BasicReducerPort`. |
| [basic-reducer-view.tsx](./basic-reducer-view.tsx) | `BasicReducerScreen` React 컴포넌트. 잔액, 마지막 액션, 입출금 버튼을 표시합니다. |
| [basic-reducer.test.ts](./basic-reducer.test.ts) | 초기화 정규화와 입금·출금·거부·초기화 액션 전이를 검증합니다. |
| [basic-reducer-view.test.tsx](./basic-reducer-view.test.tsx) | 화면 버튼으로 각 액션을 보냈을 때 잔액과 상태 문구를 확인합니다. |

## 사용

```tsx
const model = Behavon.createModel(BasicReducer, 10)
root.render(<BasicReducerScreen model={model} />)
// 화면을 내린 뒤
model.dispose()
```
