# 할 일 목록

할 일을 추가·완료·삭제하고 필터로 걸러 봅니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `todo-list` · **분류**: Integrated · 간단한 통합 · **주제**: 상태와 화면
- **언제 보는가**: 도메인 리듀서와 Presenter Model을 분리하고 헤더·목록·하단 요약 영역별로 필요한 부분만 갱신할 때
- **테마 키워드**: `#상태와 파생 계산` `#React 화면 연결` `#다중 모델 조립·배선`
<!-- catalog-meta:end -->

1. **목적** — 할 일을 더하고, 끝내고, 걸러 보는 목록입니다.
2. **사용 기능** — `useReducer`, `useMemo`, `createPort`, `usePort`, `useExport`, `useSnapshot`
3. **선행 지식** — [기초: 리듀서 전이 (useReducer)](../basic-reducer/), [기초: 파생 값 메모이제이션 (useMemo · useCallback)](../basic-memo/), [기초: Port 공개와 부분 Snapshot (createPort · useSnapshot)](../basic-port-snapshot/)
4. **실행과 관찰** — 글을 적고 추가를 누릅니다. 체크 상자를 눌러 끝냅니다. 아래의 'n개 남음'이 줄어듭니다. '남은 일'과 '완료'를 눌러 목록을 걸러 봅니다. '완료'를 켠 채 새 할 일을 추가하면 목록에는 보이지 않고 'n개 남음'만 늘어납니다. '전체'를 누르면 보입니다. '완료 항목 정리'로 끝낸 것을 지웁니다.
5. **직접 해보기** — '모두 완료로 표시' 명령을 TodoDomain의 reducer와 TodoApp Port에 추가하고, footer 스냅샷만 구독하는 영역이 어떻게 갱신되는지 확인해 보세요.
6. **관련 예제** — [카운터](../counter/), [팀 보드](../team-board/), [MVP · MVVM · MVA 뷰 아키텍처 대조](../mv-patterns/)

## 보여 주는 기능

- [`useReducer`](../../../docs/ko/api/useReducer.md)로 상태 전이
- [`useMemo`](../../../docs/ko/api/useMemo.md)로 파생 값(남은 개수, 필터 결과)
- [`useSnapshot`](../../../docs/ko/api/useSnapshot.md)의 하위 항목으로 목록·하단·입력 영역을 따로 발행. 입력창에 글자를 쳐도 목록과 하단은 다시 그려지지 않습니다.
- 상태를 가진 Domain과 화면용 값을 만드는 Presenter를 나누고, Domain이 자기 Signal을 Presenter의 Slot에 [`useConnect`](../../../docs/ko/api/useConnect.md)로 연결
- 화면에는 App 하나만 넘기고 Domain과 Presenter는 숨김. App은 명령을 Domain에 전달하고 Presenter의 snapshot id를 [`useExport`](../../../docs/ko/api/useExport.md)의 세 번째 인자로 다시 공개

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '할 일 목록' 사례를 열고 다음을 해 봅니다.

1. 글을 적고 추가를 누릅니다.
2. 체크 상자를 눌러 끝냅니다. 아래의 'n개 남음'이 줄어듭니다.
3. '남은 일'과 '완료'를 눌러 목록을 걸러 봅니다.
4. '완료'를 켠 채 새 할 일을 추가하면 목록에는 보이지 않고 'n개 남음'만 늘어납니다. '전체'를 누르면 보입니다.
5. '완료 항목 정리'로 끝낸 것을 지웁니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [todo-domain.ts](./todo-domain.ts) | `TodoDomain`. reducer로 상태를 바꾸고, 바뀔 때마다 `changed` Signal로 Presenter에 보냅니다. |
| [todo-presenter.ts](./todo-presenter.ts) | `TodoPresenter`. 받은 상태로 목록·하단·입력 값을 만들고, 값이 바뀐 영역만 발행합니다. |
| [todo-app.ts](./todo-app.ts) | `TodoApp`과 조립 함수 `createTodoList`. 정리는 만든 순서의 역순입니다. |
| [todo-view.tsx](./todo-view.tsx) | 입력·목록·하단 컴포넌트가 각자 자기 snapshot만 구독합니다. |
| [todo-list.test.ts](./todo-list.test.ts) | 명령, 영역별 알림, 숨긴 Model, 정리를 확인합니다. |
| [todo-view.test.tsx](./todo-view.test.tsx) | 화면에서 추가·완료·필터·정리를 확인합니다. |

```text
React ──명령──▶ TodoApp ──명령──▶ TodoDomain
  ▲                                  │ changed (Signal)
  │                                  ▼
  └──── snapshot ◀──── TodoPresenter.show (Slot)
```

## 왜 `TodoApp`을 두는가

`TodoDomain`(명령)과 `TodoPresenter`(표시값)는 서로 다른 도메인 관심사가 아니라, 하나의 할 일 목록 관심사를 내부적으로 쓰기와 읽기로 나눈 구조입니다. 입력·목록·하단 컴포넌트가 모두 양쪽을 함께 쓰기 때문에, `TodoApp`이 이 내부 분리를 감추고 화면에는 하나의 경계만 내놓습니다. 반대로 서로 다른 관심사가 각자의 화면 영역과 짝을 이루는 경우에는 [team-board](../team-board/README.md)처럼 별도 전달 Model 없이 각 컴포넌트가 자기 관심사의 Model ref만 받습니다.

## 사용

```tsx
const todos = createTodoList(["우유 사기"])
root.render(<TodoView app={todos.app} />)
// 화면을 내린 뒤
todos.dispose()
```
