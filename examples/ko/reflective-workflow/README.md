# 런타임 규칙 컴파일 주문 워크플로우

진행 중인 주문 워크플로우(`order → pay → ship`)의 단계 구성 자체를 정책 명령(`insertBefore`, `removeStage`)으로 바꾸는 예제입니다. 정책 명령은 컴파일러 머신이 순수 `rl` 규칙으로 검사하고 새 전이 규칙 목록으로 바꿉니다. 그 규칙을 실행 중인 워크플로우 머신에 설치합니다. 머신을 처음 본다면 [머신으로 상태 다루기](../../../docs/ko/machines.md)를 먼저 읽으세요.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `reflective-workflow` · **분류**: Showcase · 테마별 응용 · **주제**: 서버와 업무 자동화
- **언제 보는가**: 운영 중인 주문·결재 파이프라인에 감사·검수 단계를 서버 재시작 없이 정책 명령으로 실시간 삽입·제거할 때
- **테마 키워드**: `#상태기계·업무 워크플로우` `#서버·백엔드·세션` `#논리·제약 해결·언어 구현`
<!-- catalog-meta:end -->

1. **목적** — 주문 워크플로우의 단계가 머신의 전이 규칙이고, 정책 명령이 실행 중에 새 전이 규칙을 컴파일해 설치합니다.
2. **사용 기능** — `createMachine`, `useMachine`, `rl`, `term`
3. **선행 지식** — [기초: 규칙 기반 상태기계 (useMachine)](../basic-machine/), [정책 머신 기반 실시간 주문 규칙 변경](../reflective-order/)
4. **실행과 관찰** — 'pay 진행'을 누릅니다. 현재 단계가 pay가 됩니다. '배송 전 검수 삽입'을 누릅니다. 프로세스가 order -> pay -> inspect -> ship이 됩니다. '배송 전 검수 삽입'을 한 번 더 누릅니다. 거부 사유에 duplicate-stage가 나옵니다. 'ship 진행'을 누릅니다. inspect를 거치지 않았으므로 현재 단계가 그대로 pay입니다. 'inspect 진행'과 'ship 진행'을 차례로 누르면 ship까지 갑니다.
5. **직접 해보기** — 과제: 이미 지나간 단계 앞에는 새 단계를 삽입할 수 없도록 컴파일러 머신의 검증 규칙을 강화하고 거부 사유를 화면에 표시해 보세요.
6. **관련 예제** — [정책 머신 기반 실시간 주문 규칙 변경](../reflective-order/), [메타 규칙 검증기·역규칙 컴파일러](../rule-compiler/), [회원 HTTP API 서버 아키텍처](../api-server/)

## 보여 주는 기능

- 워크플로우 단계 사이의 전이를 머신 규칙 하나(`to-<단계>`: `order(이전 단계, Id) → order(다음 단계, Id)`)로 두기. 규칙이 없는 전이는 일어나지 않으므로 `pay`에서 `ship`으로 바로 갈 수 없습니다.
- 정책 명령을 검사하는 컴파일러 머신(`workflowCompilerRules`): 같은 단계 중복, 없는 단계, 이미 지난 단계나 현재 단계 앞 삽입, 현재·지난 단계 제거, 마지막 단계 제거를 거부하고, 통과하면 새 단계 목록과 인접 전이 목록(`planned(단계들, edge들)`)을 만듭니다.
- 비소급 정책: 현재 단계 뒤에 남은 단계에 대해서만 삽입·제거를 허용합니다.
- 실행 중인 머신의 규칙 교체: 기존 전이 규칙을 `delRule`로 모두 지우고 새 규칙을 `addRule`로 설치합니다.
- `notify: "manual"`: 규칙을 바꾸는 동안의 중간 상태를 화면에 알리지 않고, 끝난 뒤 `publish()`를 한 번 부릅니다.
- `trace: { limit: 200 }`로 규칙 추가·삭제와 전이 기록을 화면에 보여 주기

## 거부 사유

컴파일러가 거부하면 `lastRejection`에 사유가 남고 단계와 규칙은 바뀌지 않습니다.

| 사유 | 경우 |
| --- | --- |
| `duplicate-stage` | 넣으려는 단계가 이미 있음 |
| `target-not-found` | 기준 단계가 없음 |
| `target-already-passed` | 기준 단계가 현재 단계이거나 이미 지남 |
| `stage-not-found` | 지우려는 단계가 없음 |
| `cannot-remove-active-or-passed` | 지우려는 단계가 현재 단계이거나 이미 지남 |
| `cannot-remove-final-stage` | 지우려는 단계가 마지막 단계 |

이 밖에 컴파일러가 500스텝 안에 끝나지 않으면 `compiler-step-limit`, 예상하지 못한 결과면 `unexpected-compiler-output`이 남습니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '런타임 규칙 컴파일 주문 워크플로우' 사례를 열고 다음을 해 봅니다.

1. 'pay 진행'을 누릅니다. 현재 단계가 pay가 됩니다.
2. '배송 전 검수 삽입'을 누릅니다. 프로세스가 order -> pay -> inspect -> ship이 됩니다.
3. '배송 전 검수 삽입'을 한 번 더 누릅니다. 거부 사유에 duplicate-stage가 나옵니다.
4. 'ship 진행'을 누릅니다. inspect를 거치지 않았으므로 현재 단계가 그대로 pay입니다.
5. 'inspect 진행'과 'ship 진행'을 차례로 누르면 ship까지 갑니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [workflow.ts](./workflow.ts) | 컴파일러 규칙 `workflowCompilerRules`, 처음 단계 `INITIAL_STAGES`, `ReflectiveWorkflow` Model과 `ReflectiveWorkflowPort`. 리스트 인코딩은 [rule-compiler/encoding.ts](../rule-compiler/encoding.ts)를 씁니다. |
| [workflow-view.tsx](./workflow-view.tsx) | `WorkflowPanel` React 컴포넌트. 현재 단계, 단계 목록, 설치된 규칙, 거부 사유, trace를 보여 줍니다. |
| [workflow.test.ts](./workflow.test.ts) | 처음 흐름(`pay`를 건너뛴 `ship` 거부), `ship` 앞 `inspect` 삽입 뒤 `pay → ship` 차단, 연속 삽입·제거와 거부 사유를 확인합니다. |
| [workflow-view.test.tsx](./workflow-view.test.tsx) | 화면에서 `inspect` 삽입, 중복 삽입 거부, `inspect`를 거쳐야 `ship`으로 가는 흐름을 확인합니다. |

## 주의

- 규칙을 설치하다 오류가 나면 `lastRejection`에 `partial-installation-error`가 남고 Model은 `broken` 상태가 되며, 그 뒤의 정책 명령은 `workflow-broken-restart-required`로 거부되고 `advance`도 무시됩니다. 다시 쓰려면 Model을 새로 만들어야 합니다.
- 컴파일러 상태는 `wf(명령, 계속)` 하나이고, 규칙은 모두 맨 바깥(루트)에서만 맞습니다.

## 사용

```tsx
const workflow = Behavon.createModel(ReflectiveWorkflow, "ORD-1")
root.render(<WorkflowPanel workflow={workflow} />)
workflow.advance("pay")
workflow.insertBefore("ship", "inspect") // order -> pay -> inspect -> ship
// 화면을 내린 뒤
workflow.dispose()
```
