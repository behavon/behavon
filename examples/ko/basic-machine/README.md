# 기초: 규칙 기반 상태기계 (useMachine)

`bag`과 `term`으로 구조화된 상태를 두고 조건부 규칙(`crl`), 이름 지정 적용(`apply`), 한 단계 실행(`step`), 연속 재작성(`rewrite`), 이력(`trace.read()`)을 실행합니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-machine` · **분류**: Basic · 기능별 기초 · **주제**: 머신과 규칙
- **언제 보는가**: if/switch 분기 대신 패턴 매칭 규칙(rl·crl)으로 상태 전이와 실행 이력(trace)을 다루는 법을 처음 볼 때
- **테마 키워드**: `#상태기계·업무 워크플로우`
<!-- catalog-meta:end -->

1. **목적** — `rl`과 조건부 `crl` 규칙이 `bag` 부분 매칭 및 변수 `v("C")` 바인딩으로 동작하는 방식과, `apply(label)`·`step()`·`rewrite(maxSteps)`의 실행 차이 및 `trace.read()` 이력을 확인합니다.
2. **사용 기능** — [`createMachine` / `useMachine`](../../../docs/ko/api/useMachine.md)(`trace: true`), `term`, `bag`, `v`, `rl`, `crl`, `machine.apply`, `machine.step`, `machine.rewrite`, `machine.trace.read()`.
3. **선행 지식** — [`useState`](../../../docs/ko/api/useState.md)와 [`useCallback`](../../../docs/ko/api/useCallback.md)의 기본 흐름만 알면 다른 머신 예제 없이 바로 시작할 수 있습니다.
4. **실행과 관찰** — 크레딧이 `0`일 때 `문 열기 시도 (apply open-gate)`를 누르면 조건 `C >= 2`가 맞지 않아 `stuck`이 됩니다. `크레딧 추가 (apply)`를 두 번 눌러 `2`로 만든 뒤 `문 열기 시도`를 누르면 개찰구가 `open`이 되고, `통과 (apply pass)`로 다시 `closed`가 되며 `trace`에 각 전이가 기록됩니다. 통과 뒤에는 맞는 규칙이 없어 모든 버튼이 `stuck`입니다. '처음부터 다시'를 누른 뒤 `연속 실행 (rewrite 10)`을 누르면 네 규칙(`add-credit-0`, `add-credit-1`, `open-gate`, `pass`)이 한 번에 적용되고 `stuck`으로 멈춥니다.
5. **직접 해보기** — [basic-machine.ts](./basic-machine.ts)의 `open-gate` 조건 `current >= 2`를 `current >= 1`로 바꾸면 크레딧 1개만으로 개찰구가 열리는 것을 바로 확인할 수 있습니다.
6. **관련 예제** — 실행 중 규칙 교체와 메타 연산은 [`basic-machine-meta`](../basic-machine-meta/README.md)에서 이어지고, 응용 예제는 [`turnstile`](../turnstile/README.md)과 [`vending-machine`](../vending-machine/README.md)에서 살펴봅니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '기초: 규칙 기반 상태기계 (useMachine)' 사례를 열고 다음을 해 봅니다.

1. '크레딧 추가 (apply)'를 한 번 누르고 '문 열기 시도 (apply open-gate)'를 누르면 크레딧이 1개라 열리지 않습니다.
2. '크레딧 추가 (apply)'를 한 번 더 누른 뒤 '문 열기 시도 (apply open-gate)'를 누르면 크레딧 2개가 조건을 통과해 열립니다.
3. '통과 (apply pass)'를 누르고 아래 전이 trace에 기록된 적용 규칙 이름을 확인합니다.
4. '처음부터 다시'를 누른 뒤 '연속 실행 (rewrite 10)'을 누르면 네 규칙(add-credit-0, add-credit-1, open-gate, pass)이 한 번에 적용되고 stuck으로 멈춥니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [basic-machine.ts](./basic-machine.ts) | `TicketGateMachine` 정의와 `apply`/`step`/`rewrite`/`trace`를 다루는 `BasicMachine` Model. |
| [basic-machine-view.tsx](./basic-machine-view.tsx) | 현재 `Term`, 개찰구 요약, 실행 버튼, `trace` 기록을 보여 주는 React 화면. |
| [basic-machine.test.ts](./basic-machine.test.ts) | `crl` 조건 검사, `apply` vs `step` vs `rewrite`, `trace.read()`를 검증합니다. |
| [basic-machine-view.test.tsx](./basic-machine-view.test.tsx) | 버튼 클릭으로 개찰구 전이와 이력 출력을 검증합니다. |

## 사용

```tsx
const model = Behavon.createModel(BasicMachine, 0)
root.render(<BasicMachineView model={model} />)
// 화면을 내린 뒤
model.dispose()
```
