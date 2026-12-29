# 팀 보드

팀원과 할 일을 따로 관리하고, 선택한 팀원을 새 할 일의 담당자로 지정합니다. 할 일은 서버에 저장합니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `team-board` · **분류**: Integrated · 간단한 통합 · **주제**: 모델 조립과 데이터 전달
- **언제 보는가**: 팀원·작업·요약처럼 역할이 다른 여러 Model을 Signal·Slot으로 조립하고 변경 시 비동기 저장까지 이을 때
- **테마 키워드**: `#다중 모델 조립·배선` `#React 화면 연결` `#비동기·네트워크·자원`
<!-- catalog-meta:end -->

1. **목적** — 팀원을 고르고 그 사람에게 할 일을 주는 보드입니다. 팀원, 할 일, 진행률이 서로 다른 Model입니다.
2. **사용 기능** — `useModel`, `usePort`, `useSignal`, `useSlot`, `useConnect`, `useEffect`
3. **선행 지식** — [기초: 하위 Model 관찰과 입력 전달 (useModel)](../basic-model-hierarchy/), [기초: Signal·Slot 배선과 수신 규칙 (useConnect · useListen · useRules)](../basic-connect/), [기초: 부수효과와 정리 순서 (useEffect)](../basic-effect/)
4. **실행과 관찰** — 팀원 이름을 누릅니다. 추가 버튼의 글자가 '김에게 추가'로 바뀝니다. 한 번 고르면 고르지 않은 상태로는 돌아갈 수 없습니다. 할 일을 적고 추가합니다. 체크하면 아래 진행률이 바뀝니다. '서버에서 다시 불러오기'를 누르면 서버에 저장된 목록으로 돌아갑니다. 체크는 서버에 저장되지 않아서 모두 풀립니다.
5. **직접 해보기** — 선택된 팀원을 다시 누르면 선택이 해제되도록 Members Model의 토글 규칙을 바꾸거나, 완료 체크 상태도 서버 전송 데이터에 포함해 보세요.
6. **관련 예제** — [할 일 목록](../todo-list/), [격자 변경 이벤트 배선](../grid-events/), [다중 공급자 병렬 견적 비교](../quote-request/)

## 보여 주는 기능

- 여러 Model을 [`createModel`](../../../docs/ko/api/createModel.md)로 조립하고 input으로 서로를 넘김
- Members가 Port에 선언하고 공개한 `selected` Signal을 Tasks의 Slot에 [`useConnect`](../../../docs/ko/api/useConnect.md)로 연결
- Summary가 Tasks의 결과를 [`useModel`](../../../docs/ko/api/useModel.md)로 관찰해 진행률을 계산하는 파생 Model
- 보고(`reportTo`)를 [`useEffect`](../../../docs/ko/api/useEffect.md)로 바깥에 알리고, 다음 보고 전과 종료 때 정리 함수 실행
- 서버를 거치는 비동기 명령. 진행 중 여부와 오류를 state로 두고 snapshot으로 보여 줌
- 각 화면 컴포넌트가 자기 관심사의 Model ref(`members`, `tasks`, `summary`)만 받아 필요한 snapshot과 명령에 연결

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '팀 보드' 사례를 열고 다음을 해 봅니다.

1. 김을 누르면 추가 버튼이 '김에게 추가'로 바뀝니다. 한 번 고르면 고르지 않은 상태로는 돌아갈 수 없습니다.
2. 할 일을 적고 추가하면 김에게 배정된 할 일 한 개와 진행률 0/1 완료 (0%)가 나옵니다.
3. 체크하면 진행률이 1/1 완료 (100%)가 됩니다.
4. '서버에서 다시 불러오기'를 누르면 서버에 저장된 목록으로 돌아갑니다. 체크는 서버에 저장되지 않아서 모두 풀립니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [members.ts](./members.ts) | `Members`. 팀원 목록과 선택. 선택하면 `selected`로 Tasks에 알립니다. |
| [tasks.ts](./tasks.ts) | `Tasks`. 할 일, 담당자, 진행 중 여부, 오류. 추가와 불러오기는 `TaskTransport`를 거칩니다. |
| [summary.ts](./summary.ts) | `Summary`. Tasks 결과로 전체·완료·진행률을 계산합니다. |
| [board.ts](./board.ts) | 조립 함수 `createTeamBoard`. 세 Model을 만들어 화면용 ref로 돌려주고, 정리는 만든 순서의 역순입니다. |
| [board-view.tsx](./board-view.tsx) | 팀원·할 일·진행률 컴포넌트. |
| [fake-transport.ts](./fake-transport.ts) | 테스트와 데모용 메모리 서버. 응답을 잡아 두거나 실패시킬 수 있습니다. |
| [team-board.test.ts](./team-board.test.ts) | 담당자 지정, 진행 중·오류, 불러오기, 진행률, 보고 정리, 종료를 확인합니다. |
| [board-view.test.tsx](./board-view.test.tsx) | 화면에서 팀원 선택, 추가, 완료, 진행률을 확인합니다. |

```text
React ──▶ Members ──selected (Signal)──▶ Tasks.memberSelected (Slot)
      ├──▶ Tasks ──결과──▶ Summary (useModel)
      └──▶ Summary
```

## 주의

Signal에 등록된 callback은 마지막으로 평가가 확정된 시점의 값을 씁니다. 팀원을 선택하고 같은 흐름에서 바로 `add`를 부르면, 다시 평가되기 전이라 이전 담당자가 쓰입니다. React의 이벤트 핸들러가 이전 렌더의 값을 쓰는 것과 같습니다.

## 사용

```tsx
declare const members: readonly Member[] // 팀원 목록
declare const transport: TaskTransport // 할 일 서버 연결
const team = createTeamBoard({ members, transport })
root.render(<BoardView members={team.members} tasks={team.tasks} summary={team.summary} />)
// 화면을 내린 뒤
team.dispose()
```
