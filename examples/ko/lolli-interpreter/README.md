# 선형논리(Lolli) 목표 지향 증명 탐색기

직관주의 선형논리 단편(Lolli)의 목표 지향적 증명 탐색 의미론을 `useMachine`의 순수 `rl` 리라이팅 규칙만으로 구현한 예제입니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `lolli-interpreter` · **분류**: Showcase · 테마별 응용 · **주제**: 언어 구현과 검증
- **언제 보는가**: 선형 함의(-o)·곱(tensor)·선택(with)을 갖춘 Lolli 선형논리 언어를 순수 rl 규칙으로 증명 탐색하고 레시피를 확장할 때
- **테마 키워드**: `#논리·제약 해결·언어 구현`
<!-- catalog-meta:end -->

1. **목적** — 레시피(지속 문맥 Γ)와 재료(선형 문맥 Δ)로 목표를 증명할 수 있는지 순수 rl 규칙으로 찾습니다. 재료는 한 번 쓰면 없어집니다.
2. **사용 기능** — `createMachine`, `useMachine`, `rl`, `term`, `v`
3. **선행 지식** — [기초: 규칙 기반 상태기계 (useMachine)](../basic-machine/), [선형논리 자원 소비 레시피 추론](../linear-logic-kitchen/)
4. **실행과 관찰** — '질의 실행'을 누릅니다. 결과가 '증명 성공'이고, 탐색 이력에 첫 해가 415번째 이력이라고 나옵니다. '탐색 전략 전환'을 누르고 '질의 실행'을 누릅니다. 전략이 bfs가 되고, 해는 같지만 첫 해가 478번째 이력으로 바뀝니다. 'bread에 inspect 요구 추가'를 누른 뒤 '질의 실행'을 누릅니다. bread를 만드는 데 inspect가 필요해져 '증명 실패'가 됩니다. '초기화'를 누르고 '질의 실행'을 누르면 다시 '증명 성공'입니다.
5. **직접 해보기** — 과제: 선형 재료(Δ)에 달걀을 하나 더 추가하면 이전에는 동시에 만들 수 없던 두 요리의 곱 목표(`tensor`) 증명이 성공으로 바뀌는지 확인해 보세요.
6. **관련 예제** — [선형논리 해석기 대조 검증(Differential Testing)](../lolli-verification/), [선형논리 자원 소비 레시피 추론](../linear-logic-kitchen/), [메타 순환 인터프리터와 Reflective Tower](../reflective-interpreter/)

## 지원 범위 (A~F 단계)

- **A/B 단계**: Ground atom, 선형/지속 문맥(`Δ`/`Γ`), `1`, `⊤`, `⊗`, `&`, `⊕`, `!`, 스코프 한정 `⊸`/`⇒`, 백트래킹 frontier.
- **C 단계**: 일차 함수항, 논리 변수, 순수 `rl` unification + occurs check + `∀`/`∃` eigenconstant 직·간접 유출 방지(level lowering).
- **D 단계**: Clause 위치의 `&`, `∀`, `:-`, `<=`(intuitionistic body), 복합 `D`(`⊗`, `!`).
- **E 단계**: Lolli 프로그램 Term 리라이팅(`requireBefore`), 탐색 전략 Term 리라이팅(`dfs` ↔ `bfs`), 선형 메타 권한, 인터프리터 규칙 `up`/`down` 반사적 변환.
- **검증**: 40개 의미론 회귀 행렬, 독립 exact-context 오라클과 465건 전수 비교(Γ 3개 × Δ 5개 × 목표 31개, `lolli.test.ts`), 일차 단편 독립 오라클과 1,020건 전수 비교(Γ 4개 × Δ 5개 × 목표 51개, 답 치환까지 비교, [first-order-oracle.test.ts](./first-order-oracle.test.ts)), 계획서 10.2절의 성질 검사 10개(seed 기반 생성 입력, [properties.test.ts](./properties.test.ts)), Recipe Query React View 테스트. 일차 오라클은 [first-order-oracle.ts](./first-order-oracle.ts), 비교할 질의 모음은 [first-order-family.ts](./first-order-family.ts), 성질 정의는 [properties.ts](./properties.ts)에 있고, [선형논리 해석기 대조 검증(Differential Testing)](../lolli-verification/) 예제가 같은 코드를 화면에서 실행합니다. 이 두 검사가 결함을 실제로 잡는지는 [interpreter-mutants.test.ts](./interpreter-mutants.test.ts)가 확인합니다. 해석기 규칙 하나를 일부러 틀리게 바꾼 고장 해석기 12개([interpreter-mutants.ts](./interpreter-mutants.ts))를 두 검사에 돌려, 어느 검사가 어느 고장을 잡는지를 표로 고정합니다. 12개 모두 잡힙니다. `!`가 선형 문맥이 남아도 통과시키는 고장은 처음에 두 검사 모두 잡지 못해서, `!` 성질(9번째)을 더해 잡게 했습니다.

## 탐색 이력

`runLolliQuery`는 해석 머신을 `trace: true`로 돌리고, 그 trace에서 두 가지 규칙만 골라 `events`로 돌려줍니다.

| 이력 | 읽는 규칙 | 뜻 |
| --- | --- | --- |
| `branch` | `next-branch-pop` | frontier에서 분기 하나를 꺼냈다. `goal`은 그 분기가 풀기 시작하는 목표다. |
| `answer` | `cont-done` | 해를 하나 기록했다. `index`는 `answers` 안의 순서다. |

- `gFocus(D, A)`는 "clause `D`로 atom `A`를 증명하는 분기"입니다.
- 커널 전이 하나가 증명의 한 단계는 아닙니다. 레시피 질의 하나는 6,818스텝이지만 분기 선택은 481번입니다. 그래서 화면에는 전이가 아니라 이 이력을 보여 줍니다.
- 탐색 전략을 바꾸면 이력이 달라집니다. 레시피 질의는 dfs에서 첫 해가 415번째 이력, bfs에서 478번째 이력에 나옵니다(`lolli-view.test.tsx`). 변수가 있는 질의 `(p(X) ⊗ r(X)) ⊕ q(X)`는 dfs에서 해가 `a`, `b` 순서로, bfs에서 `b`, `a` 순서로 나옵니다. 해의 집합은 같습니다(`reflection.test.ts`).
- 화면은 요약 한 줄과 앞의 12개만 보여 줍니다. 전체는 `view.events`에 있습니다.

## 재료를 쓰는 부엌과의 차이

[재료를 쓰는 부엌](../linear-logic-kitchen/README.md)도 재료를 쓰면 없어지는 선형 자원으로 다룹니다. 두 예제는 계산하는 방향과 규칙의 자리가 다릅니다.

| | 재료를 쓰는 부엌 | 이 예제 |
| --- | --- | --- |
| 방향 | 전방. 가진 재료에서 출발해 규칙을 적용해 본다. | 목표 지향. 목표 `meal`에서 출발해 그 목표를 만드는 clause를 찾는다. |
| 레시피의 자리 | 머신의 규칙이다(`rl("dough", bag("flour", "egg"), "dough")`). 레시피를 바꾸면 머신의 규칙이 바뀐다. | 데이터다. 레시피는 지속 문맥 Γ의 clause Term이고, 180개의 공통 해석 규칙이 아무 clause나 해석한다. |
| 선택 | 어느 규칙을 먼저 적용할지 사용자가 버튼으로 고른다. 잘못 고르면 되돌리지 않는다. | 해석기가 대안을 frontier에 쌓아 두고, 실패하면 다음 대안으로 돌아간다(백트래킹). |
| 결과 | 지금 가진 것의 bag. | 증명 성공·실패와 해의 목록, 탐색 이력. |
| 커널 기능 | `bag` 부분 매칭으로 재료를 꺼낸다. | `bag`·`crl`·`q`·`meta*`를 쓰지 않는다. 문맥은 `cons` 리스트이고 분할을 직접 나열한다. |

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '선형논리(Lolli) 목표 지향 증명 탐색기' 사례를 열고 다음을 해 봅니다.

1. '질의 실행'을 누릅니다. 결과가 '증명 성공'이고, 탐색 이력에 첫 해가 415번째 이력이라고 나옵니다.
2. '탐색 전략 전환'을 누르고 '질의 실행'을 누릅니다. 전략이 bfs가 되고, 해는 같지만 첫 해가 478번째 이력으로 바뀝니다.
3. 'bread에 inspect 요구 추가'를 누른 뒤 '질의 실행'을 누릅니다. bread를 만드는 데 inspect가 필요해져 '증명 실패'가 됩니다.
4. '초기화'를 누르고 '질의 실행'을 누르면 다시 '증명 성공'입니다.
<!-- demo-guide:end -->

## 제한 사항

아래는 코드와 실행으로 확인한 것입니다(2026-12-11).

- **문맥 분할을 모두 나열합니다.** `⊗`는 선형 문맥 Δ를 나누는 모든 방법(원소 n개면 2ⁿ가지)을 분기로 만듭니다(`semantics.ts`의 `goal-tensor`, `splits-*`). I/O 자원 관리 최적화는 넣지 않았습니다. Δ가 커지면 스텝 수가 빠르게 늘어납니다.
- **해를 모두 찾은 뒤에 돌려줍니다.** 해 하나씩 꺼내는 "다음 해" 명령은 없습니다. 탐색 공간이 끝나야(`exhausted`) 해 목록이 나옵니다.
- **`limit`에서는 그때까지 찾은 해만 돌려줍니다.** `maxSteps`(기본 100,000)에 닿으면 `status: "limit"`이고, 그때까지 찾은 해가 `answers`에 들어갑니다. 해가 있으면 `provable: true`이지만 나머지 탐색은 판정하지 않은 것입니다. 해가 없으면 `provable: false`이고 화면은 "판정 못 함(스텝 제한)"을 보여 줍니다. 실패로 확정하지 않습니다(계획서 7.4절). `a ⊕ loop`(`loop :- loop`)를 5,000스텝으로 돌리면 `limit`이고 해는 하나입니다.
- **종료하지 않는 프로그램은 `limit`으로 끝납니다.** 재귀 clause의 종료 여부를 따지지 않습니다. `limit`은 실패가 아닙니다.
- **지원하지 않는 Term은 `interpreter-stuck`입니다.** 계획서 7.4절의 `invalid-program` 상태는 따로 없습니다. 예를 들어 목표 자리에 `gPar(a, b)`를 넣으면 1스텝 뒤 `interpreter-stuck`입니다. 멈추기 전에 찾은 해는 `answers`에 들어갑니다(Δ=[a], 목표 `a ⊕ (!b ⇒ b)`는 해 하나).
- **전체 고전 선형논리가 아닙니다.** `⅋`, `?`, 선형 부정은 Lolli 단편 밖이라 없습니다. Lolli 배포판의 표면 문법 전체, 산술 내장 함수, 입출력, extra-logical guard도 넣지 않았습니다(계획서 4절의 초기 비목표).
- **느립니다.** 질의는 동기로 실행되고, 레시피 질의 한 번이 Node에서 약 0.5초(실패하는 질의는 약 2초)입니다. 대부분 커널의 매칭 비용입니다.
- **오라클 비교의 범위는 작습니다.** 명제 단편은 원자 `a`, `b`, 일차 단편은 상수 `a`, `b`, 함수 `f`, 질의 변수 2개와 비재귀 프로그램만 전수 비교합니다. 성질 검사는 생성한 입력에서의 확인일 뿐 증명이 아닙니다. 실패한 경우는 메시지에 나온 seed를 `LOLLI_PROPERTY_SEED`에 넣어 다시 돌립니다. 계획서 10.2절의 IO equivalence는 I/O 최적화를 도입하지 않아 해당이 없습니다.

## 참고 Lolli 실행기와의 비교

실행하지 않았습니다. 그래서 이 예제가 원본 Lolli와 호환된다고 말하지 않습니다.

- 이유: 계획서 10.3절이 비교 대상으로 든 것은 원본 Lolli와 CMU의 Standard ML 구현입니다. 이 저장소의 개발 환경(Windows, Node)에는 SML 실행기(`sml`, `mlton`, `poly`)도 Lolli 실행 파일도 없고, 시스템 패키지를 새로 설치하지 않았습니다(2026-12-11 확인).
- 대신 쓰는 기준: [reference.test-support.ts](./reference.test-support.ts)의 독립 오라클입니다. 해석기와 매칭·분할·탐색 코드를 공유하지 않는 TypeScript 재귀 구현이고, 465건을 비교합니다. 이것은 계획서 6.1절의 exact-context 의미론에 대한 비교이지 원본 Lolli 구현과의 비교가 아닙니다.

## 반사적 인터프리터로 재현

[반사적 인터프리터](../reflective-interpreter/README.md)가 Lolli 해석 규칙 180개를 데이터로 받아 해석합니다. 가장 작은 질의 Δ = {a} ⊢ a에서 직접 실행과 결과를 비교합니다(`reflection.test.ts`).

- 최종 항(`exhausted(cons(answer(nil()), nil()))`), 객체 스텝 수(32), 32스텝의 (규칙 이름, 위치) 순서가 직접 실행과 같습니다.
- 비용: 객체 스텝 32개에 반사적 인터프리터의 스텝이 27,711개 듭니다(2026-12-24 측정). 레시피 질의(6,818스텝)는 같은 비율이면 수백만 스텝이라 시도하지 않았습니다.
