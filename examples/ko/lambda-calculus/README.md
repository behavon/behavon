# 람다 대수 β-축약과 발산 제어

타입 없는 람다 항을 줄입니다. 함수에 인자를 넣는 일(베타 축약)과, 본문에서 매개변수를 인자로 바꾸는 일(치환)을 모두 규칙으로 적었습니다. 머신을 처음 본다면 [머신으로 상태 다루기](../../../docs/ko/machines.md)를 먼저 읽으세요.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `lambda-calculus` · **분류**: Showcase · 테마별 응용 · **주제**: 식 계산과 추론
- **언제 보는가**: 타입 없는 람다 항의 변수 포획 방지 치환과 끝나지 않는 식의 최대 단계 제한(rewrite budget)을 구현할 때
- **테마 키워드**: `#논리·제약 해결·언어 구현`
<!-- catalog-meta:end -->

1. **목적** — 타입 없는 람다 항을 줄입니다. \x.본문은 x를 받는 함수, (f a)는 f에 a를 넣는 것, 본문[x:=a]는 본문의 x를 a로 바꾸는 중이라는 뜻입니다. 처음 항은 첫째 인자를 돌려주는 함수에 \x.x와 z를 차례로 넣은 것입니다.
2. **사용 기능** — `createMachine`, `useMachine`, `term`, `v`, `rl`, `crl`
3. **선행 지식** — [기초: 규칙 기반 상태기계 (useMachine)](../basic-machine/), [페아노 구조적 자연수 산술](../peano-arithmetic/)
4. **실행과 관찰** — '한 단계'를 누를 때마다 치환이 한 겹씩 안으로 들어갑니다. '50단계'를 누르면 \x.x가 남습니다. '여기까지 줄였습니다'는 더 줄일 것이 남았는지 아직 모른다는 뜻입니다. 한 번 더 누르면 알 수 있습니다.
5. **직접 해보기** — 과제: 끝나지 않는 항 `(\x. x x) (\x. x x)`을 입력으로 넣어 `rewrite(50)`의 단계 제한(`status: 'limit'`)이 무한 루프를 안전하게 멈추는지 확인해 보세요.
6. **관련 예제** — [부울 논리식 자동 간소화기](../boolean-simplifier/), [페아노 구조적 자연수 산술](../peano-arithmetic/), [재작성 실행 전략 DSL과 최적화기](../strategy-language/)

## 보여 주는 기능

- 치환 같은 보조 계산도 규칙으로 적기: `subst(본문, 이름, 값)`을 한 노드씩 밀어 내림
- `crl` 조건으로 두 값이 같은지에 따라 규칙 고르기
- 끝나지 않는 항이 있으므로 `rewrite`에 횟수 제한을 두고 `"limit"`와 `"stuck"`을 구분
- 규칙의 `v("N")`과 항 안의 `ref("x")` 구분: 앞은 규칙의 자리, 뒤는 데이터

## 규칙 읽기

```ts
rl("beta", app(term("lam", v("N"), v("B")), v("A")), subst(v("B"), v("N"), v("A")))
```

함수 `\N.B`에 인자 `A`를 넣으면 "본문 `B`에서 `N`을 `A`로 바꾼 것"이 됩니다. 나머지 다섯 규칙이 그 바꾸기를 수행합니다.

이 예제의 치환은 같은 이름의 안쪽 매개변수는 지키지만, 인자 안의 자유 변수가 안쪽 매개변수에 잡히는 경우(이름 바꾸기가 필요한 경우)는 다루지 않습니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '람다 대수 β-축약과 발산 제어' 사례를 열고 다음을 해 봅니다.

1. '한 단계'를 누를 때마다 치환이 한 겹씩 안으로 들어갑니다.
2. '50단계'를 누르면 \x.x가 남습니다.
3. '여기까지 줄였습니다'는 더 줄일 것이 남았는지 아직 모른다는 뜻입니다. 한 번 더 누르면 알 수 있습니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [lambda.ts](./lambda.ts) | `Lambda` Model과 `LambdaPort`. input은 줄일 항입니다. 항을 만드는 `lam`·`app`·`ref`도 내보냅니다. |
| [lambda-view.tsx](./lambda-view.tsx) | `LambdaView` React 컴포넌트. |
| [lambda.test.ts](./lambda.test.ts) | 축약, 같은 이름의 안쪽 매개변수, 끝나지 않는 항을 확인합니다. |
| [lambda-view.test.tsx](./lambda-view.test.tsx) | 화면에서 버튼을 눌러 같은 흐름을 확인합니다. |

## 사용

```tsx
const identity = lam("x", ref("x"))
const constant = lam("x", lam("y", ref("x")))
const lambda = Behavon.createModel(Lambda, app(app(constant, identity), ref("z")))
lambda.reduce(50)
// view의 term: "\\x.x", status: "stuck"
lambda.dispose()
```
