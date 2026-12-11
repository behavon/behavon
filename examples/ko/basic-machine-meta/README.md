# 기초: 런타임 머신 규칙 교체와 리플렉션 (meta*)

실행 중인 머신의 규칙과 상태를 컨트롤러 메서드 및 감독자 머신의 `meta*` 연산으로 바꾸고, `q`/`unquote`와 `up`/`down` 왕복 변환을 확인합니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-machine-meta` · **분류**: Basic · 기능별 기초 · **주제**: 머신과 규칙
- **언제 보는가**: 실행 중인 머신의 규칙을 다른 감독 머신이 실시간으로 추가·삭제·교체하는 메타 리플렉션 기초를 볼 때
- **테마 키워드**: `#논리·제약 해결·언어 구현` `#상태기계·업무 워크플로우`
<!-- catalog-meta:end -->

1. **목적** — 대상 머신(`GreetingTarget`)을 `modules: { target }`로 연결한 감독자 머신(`MetaSupervisor`)에서 `metaReplaceRule`·`metaAddRule`·`metaDelRule`·`metaSeq(metaReplaceTerm, metaStep)`로 대상의 규칙과 상태를 바꾸는 방법과 `q(rule)` 인용 규칙을 익힙니다.
2. **사용 기능** — [`useMachine`](../../../docs/ko/api/useMachine.md)(`modules`, `notify: "on-commit"`, `addRule`, `delRule`, `replaceRule`, `replaceTerm`, `get`, `publish`), `q`, `unquote`, `up`, `down`, `metaStep`, `metaApply`, `metaAddRule`, `metaDelRule`, `metaReplaceRule`, `metaReplaceTerm`, `metaSeq`.
3. **선행 지식** — [`basic-machine`](../basic-machine/README.md)에서 `createMachine`, `rl`, `apply`, `step`을 먼저 확인하면 메타 연산의 역할을 바로 이해할 수 있습니다.
4. **실행과 관찰** — 처음에 `승인 실행 (metaApply)`을 누르면 `"draft"`가 `"ready"`로 바뀝니다. 이어서 `VIP 승인 규칙 교체 (metaReplaceRule)` 후 `초안 복귀 후 1단계 (metaSeq)`를 누르면 `"approve"` 규칙이 교체되어 `"draft"`에서 `"vip-ready"`로 바뀝니다. `보관 규칙 추가`와 `보관 규칙 제거`로 대상 규칙 목록이 실시간으로 변하는 것도 확인합니다.
5. **직접 해보기** — [basic-machine-meta.ts](./basic-machine-meta.ts)에서 `vipApproveRule`의 결과 `"vip-ready"`를 `term("ready", "priority")`로 바꿔 구조화된 Term으로 규칙을 교체해 보거나, `q(vipApproveRule)`에서 `q(...)`를 빼면 런타임이 왜 인용을 요구하는지 테스트로 확인해 봅니다.
6. **관련 예제** — 기초 머신 규칙은 [`basic-machine`](../basic-machine/README.md)에서 복습하고, 주문 정책 리플렉션 응용은 [`reflective-order`](../reflective-order/README.md)와 [`reflective-workflow`](../reflective-workflow/README.md)에서 살펴봅니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '기초: 런타임 머신 규칙 교체와 리플렉션 (meta*)' 사례를 열고 다음을 해 봅니다.

1. '승인 실행 (metaApply)'을 눌러 draft가 ready로 바뀌는지 확인합니다.
2. 'VIP 승인 규칙 교체 (metaReplaceRule)' 뒤 '초안 복귀 후 1단계 (metaSeq)'를 눌러 vip-ready가 되는지 확인합니다.
3. '보관 규칙 추가 (metaAddRule)'와 '보관 규칙 제거 (metaDelRule)', '기본 규칙·초안 복원 (controller)'을 차례로 눌러 규칙 목록 변화를 관찰합니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [basic-machine-meta.ts](./basic-machine-meta.ts) | 대상 `GreetingTarget`, 감독자 `MetaSupervisor`, `q`/`unquote`·`up`/`down` 왕복 검사 도우미. |
| [basic-machine-meta-view.tsx](./basic-machine-meta-view.tsx) | 대상 상태·규칙, 감독자 메타 결과, 리플렉션 요약을 그리는 React 화면. |
| [basic-machine-meta.test.ts](./basic-machine-meta.test.ts) | `meta*` 규칙 조작, 컨트롤러 복원, `q`/`unquote` 및 `up`/`down` 왕복을 검증합니다. |
| [basic-machine-meta-view.test.tsx](./basic-machine-meta-view.test.tsx) | 화면 조작으로 VIP 규칙 교체와 `metaSeq` 실행을 검증합니다. |

## 사용

```tsx
const target = Behavon.createModel(GreetingTarget, undefined)
const supervisor = Behavon.createModel(MetaSupervisor, target)
root.render(<BasicMachineMetaView supervisor={supervisor} />)
// 화면을 내린 뒤
supervisor.dispose()
target.dispose()
```
