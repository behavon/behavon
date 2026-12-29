# 기초: 상태 갱신 (useState)

`useState`로 초기값을 읽고, 일반 값 교체와 함수형 누적 갱신이 한 배치에서 어떻게 다르게 동작하는지 확인합니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-state` · **분류**: Basic · 기능별 기초 · **주제**: 상태와 파생
- **언제 보는가**: React 밖의 Model에서 상태를 선언하고 일반 값 교체와 함수형 누적 갱신의 차이를 처음 확인할 때
- **테마 키워드**: `#상태와 파생 계산`
<!-- catalog-meta:end -->

1. **목적** — `useState`의 초기값 설정, 일반 값(`setCount(initial)`) 교체, 함수형 갱신(`setCount((n) => n + step)`)의 차이를 실행 결과로 구분합니다.
2. **사용 기능** — [`useState`](../../../docs/ko/api/useState.md)로 현재 값(`count`)과 증가량(`step`)을 관리합니다. 명령은 `useSignal`, `useCallback`으로 받고 `useExport`, `useSnapshot`으로 화면에 공개합니다.
3. **선행 지식** — 선행 Basic 실습이 필요 없습니다. 처음 시작하는 기초 예제입니다.
4. **실행과 관찰** — 초기값 `0`에서 **한 번 증가**를 누르면 `1`이 되고, **증가량 2로 바꾸고 다시 시작** 후 **한 번 증가**를 누르면 `2`가 됩니다. 이어서 **일반 값 2회 호출**은 같은 스냅샷의 `count + step`으로 두 번 교체해 `step`만큼만 오르고, **함수형 2회 호출**은 앞선 결과를 이어받아 `2 * step`만큼 오릅니다.
5. **직접 해보기** — `BasicState`를 `Behavon.createModel(BasicState, 10)`으로 바꾸거나 `setStepAndRestart(5)`를 호출해 초기값과 증가량이 각각 어떻게 반영되는지 확인합니다.
6. **관련 예제** — [`basic-reducer`](../basic-reducer/)에서 액션 기반 전이를 비교하고, 통합 예제인 [`counter`](../counter/)와 [`todo-list`](../todo-list/)로 이어집니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '기초: 상태 갱신 (useState)' 사례를 열고 다음을 해 봅니다.

1. '한 번 증가'를 누르면 초기값 0에서 1이 됩니다.
2. '증가량 2로 바꾸고 다시 시작'을 누른 뒤 '한 번 증가'를 누르면 2가 됩니다.
3. '초기화'(값 0, 증가량 1) 뒤 '일반 값 2회 호출'은 값 1입니다. 다시 '초기화'한 뒤 '함수형 2회 호출'은 값 2입니다. 두 비교는 각각 0에서 시작합니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [basic-state.ts](./basic-state.ts) | `BasicState` Model과 `BasicStatePort`. 일반 값 교체와 함수형 갱신을 공개합니다. |
| [basic-state-view.tsx](./basic-state-view.tsx) | `BasicStateScreen` React 컴포넌트. 현재 값과 증가량, 비교 버튼을 렌더링합니다. |
| [basic-state.test.ts](./basic-state.test.ts) | 증가량 변경 후 재시작과 배치 내 일반 값·함수형 갱신 차이를 검증합니다. |
| [basic-state-view.test.tsx](./basic-state-view.test.tsx) | 버튼 조작에 따른 화면 출력 변화를 확인합니다. |

## 사용

```tsx
const model = Behavon.createModel(BasicState, 0)
root.render(<BasicStateScreen model={model} />)
// 화면을 내린 뒤
model.dispose()
```
