# 재작성 실행 전략 DSL과 최적화기

실행 전략(`apply`, `step`, `seq`, `orElse`, `try`, `repeat`, `limit`, `skip`)을 Term으로 적고, 순수 `rl` 규칙과 `metaApply`/`metaStep`으로 해석하는 예제입니다. 전략 Term은 다른 리라이팅 머신으로 최적화합니다. 머신을 처음 본다면 [머신으로 상태 다루기](../../../docs/ko/machines.md)를 먼저 읽으세요.

## 문제와 설계 선택

같은 a → b → c 규칙도 적용 순서와 예산에 따라 결과가 달라집니다. 실행 정책을 전략 Term으로 분리하고 별도 머신에서 최적화해 결과와 예산 소진 여부를 비교합니다. 전략을 데이터로 분리하면 규칙을 바꾸지 않고 순서·반복·예산을 바꿀 수 있습니다. limit 내부는 생성자 진입마다 예산을 쓰므로 그대로 보존합니다. limit(1, seq(skip, apply(ab)))는 exhausted: a지만 skip과 seq를 제거한 limit(1, apply(ab))는 success: b입니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `strategy-language` · **분류**: Showcase · 테마별 응용 · **주제**: 언어 구현과 검증
- **언제 보는가**: 도메인 규칙과 실행 정책을 분리하고 전략 최적화가 적용 순서·결과·예산 소진 여부를 보존하는지 비교할 때
- **테마 키워드**: `#논리·제약 해결·언어 구현`
<!-- catalog-meta:end -->

1. **목적** — 어떤 규칙을 언제 적용할지를 전략 Term으로 적고 규칙으로 해석합니다. 최적화도 전략 Term을 리라이팅하는 별도 머신입니다. 대상 머신은 a → b → c입니다.
2. **사용 기능** — `createMachine`, `useMachine`, `rl`, `term`, `v`
3. **선행 지식** — [기초: 규칙 기반 상태기계 (useMachine)](../basic-machine/), [람다 대수 β-축약과 발산 제어](../lambda-calculus/), [메타 순환 인터프리터와 Reflective Tower](../reflective-interpreter/)
4. **실행과 관찰** — 'repeat(step)'을 누릅니다. 더 적용할 것이 없을 때까지 적용해 success: c, 2번 적용입니다. 'seq(skip, seq(apply(ab), skip))'을 누릅니다. 최적화한 전략은 apply(ab)이고, 두 실행 모두 success: b입니다. 'limit(1, seq(skip, apply(ab)))'을 누릅니다. 최적화한 전략이 적은 것과 같고, 두 실행 모두 apply 전에 예산이 바닥나 exhausted: a입니다.
5. **직접 해보기** — 과제: 첫 전략이 실패하면 대안 전략을 실행하는 `choice(apply(bc), apply(ab))` 전략 항을 실행해 최적화 전후 결과가 일치하는지 확인해 보세요.
6. **관련 예제** — [메타 순환 인터프리터와 Reflective Tower](../reflective-interpreter/), [메타 규칙 검증기·역규칙 컴파일러](../rule-compiler/), [엘리베이터 층 선택 전략](../elevator/)

## 보여 주는 기능

- 전략을 Term으로 적기: `sApply(label)`, `sStep()`, `sSeq(a, b)`, `sOrElse(a, b)`, `sTry(a)`, `sRepeat(a)`, `sLimit(n, a)`, `sSkip()`
- 전략 머신이 `modules: { target }`로 대상 머신을 받아 `metaApply("target", 라벨)`, `metaStep("target")`으로 대상 머신을 한 번씩 바꾸기
- 해석기 상태 `sm(명령, 예산들, 적용 횟수, 계속)`과 계속(continuation) 항으로 `seq`, `orElse`, `try`, `repeat`, `limit`의 흐름을 규칙만으로 적기
- 전략 Term을 리라이팅 규칙(`strategyOptimizerRules`)으로 최적화하기
- 같은 대상 머신에서 전략만 바꿔 다른 실행 경로를 얻기

## 핵심 계약

- **결과 구분**: `success`, `failure`, `exhausted`, `error`, `driver-limit`.
- **중첩 연료 예산**: Peano 자연수 스택으로 활성화된 모든 `limit`과 최상위 예산을 동시에 차감합니다. `exhausted`는 `orElse`/`try`/`repeat`의 실패 분기로 흡수되지 않습니다.
- **대상 예외**: `metaApply`/`metaStep`이 대상 예외를 그대로 전파하므로 호스트 드라이버의 `try/catch` 경계에서 `error`로 보고합니다.
- **전략 최적화**: `seq(skip, S) → S`, `seq(S, skip) → S`, `try(skip) → skip`, `orElse(skip, S) → skip`을 별도 리라이팅 머신으로 수행합니다. 최상위 예산이 충분하면 결과(상태·대상 Term·적용 횟수)가 바뀌지 않습니다. `limit` 본문 안은 고치지 않습니다. 그 안에서 들어가는 생성자마다 그 `limit`의 예산이 차감되므로, 하나를 없애면 결과가 달라집니다(예: `limit(1, seq(skip, apply("ab")))`는 `exhausted`인데 `limit(1, apply("ab"))`는 `success`). `optimizeStrategy`는 각 `limit` 본문을 `q(...)`로 감싸 규칙이 들어가지 못하게 한 뒤 최적화하고 다시 풉니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '재작성 실행 전략 DSL과 최적화기' 사례를 열고 다음을 해 봅니다.

1. 'repeat(step)'을 누릅니다. 더 적용할 것이 없을 때까지 적용해 success: c, 2번 적용입니다.
2. 'seq(skip, seq(apply(ab), skip))'을 누릅니다. 최적화한 전략은 apply(ab)이고, 두 실행 모두 success: b입니다.
3. 'limit(1, seq(skip, apply(ab)))'을 누릅니다. 최적화한 전략이 적은 것과 같고, 두 실행 모두 apply 전에 예산이 바닥나 exhausted: a입니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [strategy.ts](./strategy.ts) | 전략 생성자(`sApply` 등), 해석기 규칙 `strategyRules`, 최적화 규칙 `strategyOptimizerRules`, 실행 함수 `runStrategy(대상 규칙, 처음 항, 전략, { topFuel, driverMaxSteps })`와 `optimizeStrategy(전략)`, 결과 타입 `StrategyOutcome`. 리스트는 [rule-compiler/encoding.ts](../rule-compiler/encoding.ts), Peano 자연수는 [reflective-interpreter/interpreter.ts](../reflective-interpreter/interpreter.ts)에서 가져옵니다. |
| [strategy-demo.ts](./strategy-demo.ts) | 화면용 `StrategyDemo` Model과 `StrategyDemoPort`. 대상 규칙 `demoRules`(`ab: a → b`, `bc: b → c`)와 처음 항 `a`에서 전략을 적은 그대로와 최적화한 뒤로 한 번씩 실행합니다. |
| [strategy-view.tsx](./strategy-view.tsx) | `StrategyPanel` React 컴포넌트. 전략 세 개(`repeat(step)`, `seq(skip, seq(apply(ab), skip))`, `limit(1, seq(skip, apply(ab)))`) 버튼과 두 실행 결과를 보여 줍니다. |
| [strategy.test.ts](./strategy.test.ts) | `seq` 순서와 실패 단락, 실패한 왼쪽의 효과가 남는 `orElse`, `try`와 `repeat`의 종료, `repeat(skip)`·`limit(0, A)`·중첩 `limit`의 예산 소진과 `exhausted` 비흡수, 대상 예외의 `error` 보고, 전략에 따른 다른 경로, 최적화 전후 결과 동일, `limit` 본문을 최적화하지 않음을 확인합니다. |

## 주의

- 최적화 규칙에 `repeat(skip) → skip`은 없습니다. `repeat(skip)`은 성공하지 않고 예산을 다 써서 `exhausted`가 되므로, 이 규칙은 결과를 바꿉니다.
- `runStrategy`의 기본값은 `topFuel: 50`, `driverMaxSteps: 5_000`입니다. 생성자에 들어갈 때마다 예산이 1씩 줄어서, 긴 전략은 기본 예산으로는 `exhausted`가 될 수 있습니다.

## 사용

```tsx
runStrategy(demoRules, "a", sRepeat(sStep())) // { status: "success", term: "c", appliedCount: 2 }

const demo = Behavon.createModel(StrategyDemo, undefined)
root.render(<StrategyPanel demo={demo} />)
demo.run(sLimit(1, sSeq(sSkip(), sApply("ab"))))
// 화면을 내린 뒤
demo.dispose()
```
