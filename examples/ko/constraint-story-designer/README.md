# 유한 도메인 제약 전파 이야기 설계기

유한 도메인 제약 전파(Arc Consistency)와 반사적 규칙 전환을 `useMachine`으로 구현한 서사 설계 예제입니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `constraint-story-designer` · **분류**: Showcase · 테마별 응용 · **주제**: 규칙 변경과 제약 해결
- **언제 보는가**: 인물·장소·결말 후보들 사이의 양립 불가 조건을 아크 일관성(Arc Consistency)으로 자동 가지치기하고 장르 규칙을 바꿀 때
- **테마 키워드**: `#논리·제약 해결·언어 구현`
<!-- catalog-meta:end -->

1. **목적** — 목표·해결 방식·결말 사이의 제약을 전파해, 고를 수 없는 값은 끄고 하나만 남은 값은 자동 확정합니다. 설계 모드를 바꾸면 장르 제약이 바뀝니다.
2. **사용 기능** — `createMachine`, `useMachine`, `metaAddRule`, `metaDelRule`, `q`, `bag`, `term`, `crl`
3. **선행 지식** — [기초: 규칙 기반 상태기계 (useMachine)](../basic-machine/), [기초: 런타임 머신 규칙 교체와 리플렉션 (meta*)](../basic-machine-meta/), [전방향 추론(Forward Chaining) 엔진](../forward-chaining/)
4. **실행과 관찰** — 목표에서 '탈출'을 누릅니다. 해결 방식의 '대결'이 꺼집니다. 결말에서 '진실 공개'를 누릅니다. 해결 방식이 '협상 [자동 확정]'이 되고 '잠입'이 꺼집니다. '진실 공개 [선택]'을 눌러 선택을 풉니다. '잠입'이 다시 켜집니다. '비극적 서사'를 누릅니다. 결말이 '진실 공개 [자동 확정]'이 됩니다.
5. **직접 해보기** — 과제: 새로운 장르 모드('코미디') 규칙 묶음을 정의해 선택 시 특정 결말 조합만 남도록 아크 일관성 전파 규칙을 교체해 보세요.
6. **관련 예제** — [전방향 추론(Forward Chaining) 엔진](../forward-chaining/), [정책 머신 기반 실시간 주문 규칙 변경](../reflective-order/), [런타임 규칙 컴파일 주문 워크플로우](../reflective-workflow/)

## 핵심 구조

- **StoryMachine**: `bag(domain("goal", ...), domain("method", ...), domain("ending", ...))` 상태를 대상으로 양방향 제약 전파 규칙을 `rewrite(100)` 고정점(`stuck`)까지 실행합니다.
- **ModePolicyMachine**: `modules: { story }`를 통해 `free` / `tragic` / `optimistic` 설계 모드 전환 시 장르 제약 규칙을 `metaAddRule` / `metaDelRule`로 런타임에 교체합니다.
- **명시적 선택과 자동 확정 분리**: 사용자가 고른 값(`selected`)과 제약 전파로 도출된 자동 확정(`forced`)을 구분하여, 선택 해제 시 제거되었던 선택지가 다시 활성화됩니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '유한 도메인 제약 전파 이야기 설계기' 사례를 열고 다음을 해 봅니다.

1. 목표에서 '탈출'을 누릅니다. 해결 방식의 '대결'이 꺼집니다.
2. 결말에서 '진실 공개'를 누릅니다. 해결 방식이 '협상 [자동 확정]'이 되고 '잠입'이 꺼집니다.
3. '진실 공개 [선택]'을 눌러 선택을 풉니다. '잠입'이 다시 켜집니다.
4. '비극적 서사'를 누릅니다. 결말이 '진실 공개 [자동 확정]'이 됩니다.
<!-- demo-guide:end -->

## 구현 설명

### 파일 배치

| 파일 | 내용 |
| --- | --- |
| `story.ts` | 도메인·관계 제약, 규칙 컴파일, 두 Machine, `StoryDesigner` Model |
| `story-view.tsx` | 화면(`StoryDesignerPanel`) |
| `story.test.ts` | Model·Machine 동작 테스트 |
| `story-view.test.tsx` | 화면 테스트 |

영어판 `examples/en/constraint-story-designer/`의 `story.ts`는 이 폴더의 `story.ts`를 그대로 다시 내보냅니다. 화면 문구만 영어판 `story-view.tsx`가 따로 가집니다. 예제 목록([../README.md](../README.md))과 데모(`../demo/cases.tsx`의 `constraint-story-designer`)에 ko/en 모두 등록되어 있습니다.

### 상태 Term과 기본 제약

상태는 `bag(domain("goal", bag(...)), domain("method", bag(...)), domain("ending", bag(...)))`입니다(`initialTerm`). 명시적으로 고른 값이 있으면 그 변수의 도메인은 처음부터 그 값 하나입니다.

`compileConstraints`는 두 관계(goal–method, method–ending)를 양방향으로 펼쳐, "왼쪽 도메인 부분집합 × 오른쪽 도메인 부분집합" 가운데 왼쪽을 줄일 수 있는 조합마다 `prune:*` 규칙을 하나씩 만듭니다. 규칙의 왼쪽은 최상위 bag 패턴이라 상태 bag의 일부(두 domain)만 맞추고 나머지는 그대로 둡니다. `propagate`가 `rewrite(100)`을 부르고, 결과가 `stuck`이 아니면 오류를 던집니다.

### 장르 제약(모드별 규칙)

| 모드 | 규칙 | 하는 일 |
| --- | --- | --- |
| `free` | 없음 | 기본 제약만 씁니다. |
| `tragic` | `genre:tragic`, `genre:tragic-single` | ending 도메인에서 `escaped`를 뺍니다. |
| `optimistic` | `genre:optimistic`, `genre:optimistic-single` | method 도메인에서 `confront`를 뺍니다. |

규칙마다 두 개인 이유: 최상위가 아닌 자리의 bag 패턴은 대상 bag 전체와 맞아야 합니다(`src/internal/machine/match.ts`의 `matchTerm`이 부르는 `matchBag(..., true)`). 이때 마지막 변수는 남은 원소를 모두 가져가되 하나 이상이어야 합니다(`matchBag` 안 `matchVariables`의 `takeAll`). 그래서 `bag("escaped", Rest)`는 `bag("escaped")`처럼 원소가 하나뿐인 도메인과 맞지 않고, 그 경우를 `-single` 규칙이 빈 도메인으로 바꿉니다.

### 모드 전환 Machine(`ModePolicyMachine`)

- 상태 Term: 평소에는 `state(mode)`이고 처음은 `state("free")`입니다.
- `setMode(next)`는 현재 모드와 같으면 아무것도 하지 않습니다. 다르면 Term을 `transition(current, next)`로 바꾸고 `rewrite(10)`을 부릅니다.
- 전환 규칙 6개(`to-<next>-from-<current>`)가 `transition`을 `done(next, metaSeq(...))`로 바꿉니다. 오른쪽을 만들 때 `metaDelRule`·`metaAddRule`이 실행되어 StoryMachine의 장르 규칙을 빼고 넣습니다. 이전 모드의 규칙을 먼저 빼므로 라벨이 겹치지 않습니다.
- `finish-mode`가 `done(Next, Result)`를 `state(Next)`로 바꾸고, 그다음은 맞는 규칙이 없어 `stuck`입니다.
- 규칙이 바뀌어도 StoryMachine이 저절로 다시 rewrite하지는 않습니다. 그래서 `setMode`는 끝에 현재 선택으로 `propagate`를 다시 부릅니다.

### `modules` 배선과 `q(rule)`

- `ModePolicyMachine`은 `useMachine(..., { modules: { story: storyRef } })`로 StoryMachine을 `story`라는 이름으로 받습니다. `storyRef`는 `[storyMachine.get, storyMachine]` 쌍입니다. 메타 연산의 첫 인수 `"story"`가 이 이름입니다.
- `metaAddRule`의 규칙 인수는 `q(rule)`이어야 합니다. 그렇지 않으면 `Behavon meta operation requires its rule argument as q(rule)` 오류를 던집니다(`src/internal/machine/reflection.ts`의 `quotedRule`, 이를 부르는 `metaAddRule`). 오른쪽을 만드는 `instantiate`는 quote 안을 건드리지 않으므로, 넣을 규칙의 `Rest` 같은 변수가 전환 규칙의 바인딩으로 치환되지 않습니다.

### Port·Signal·Snapshot

`StoryDesignerPort`는 Snapshot `view` 하나와 Signal 다섯 개(`select`, `clear`, `setSelection`, `setMode`, `reset`)로 이루어지고, 모두 `useExport`로 공개됩니다. `view`는 두 Machine의 상태, 명시적 선택, StoryMachine의 trace(`rule-added`, `rule-removed`, `apply: ...`)로 effect에서 만들어 publish합니다. StoryMachine은 `notify: "manual"`이라 전파가 끝난 뒤 `publish()`를 한 번 부릅니다. `select`·`setSelection`에 선택지 밖의 값을 주면 `Invalid selection` 오류를 던지고 선택 상태는 그대로 둡니다.

### 동시 지정(`setSelection`)

화면은 지워진 선택지를 끄므로 `escape`와 `confront`를 차례로 고를 수 없습니다. `setSelection({ goal: "escape", method: "confront" })`는 선택 전체를 한 번에 바꾸므로 두 값을 동시에 지정할 수 있고, 전파가 도메인을 비워 `conflict`가 됩니다(테스트 "detects constraint conflicts...").

### 모드 전환 시나리오

`story.test.ts`의 "switches genre constraints..." 테스트가 확인하는 순서입니다.

1. `tragic`: 장르 규칙이 `genre:tragic`, `genre:tragic-single`이 되고, ending이 `revealed`로 자동 확정되며 method는 `bargain`, `confront`만 남습니다.
2. goal에서 `escape` 선택: method가 `bargain`으로 자동 확정됩니다.
3. `optimistic`: tragic 규칙이 빠지고 optimistic 규칙이 들어갑니다. method는 `stealth`, `bargain`, ending은 `escaped`, `revealed`입니다.
4. 같은 모드를 다시 고름: 아무것도 바뀌지 않습니다.
5. `free`: 장르 규칙이 모두 빠집니다.

전파가 끝난 뒤 다시 rewrite하면 적용할 규칙이 없어 바로 `stuck`이고 Term이 그대로입니다(테스트 "reports stuck with no further transition...").
