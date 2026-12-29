# 메타 순환 인터프리터와 Reflective Tower

`useMachine`의 순수 `rl` 리라이팅 규칙만으로 다른 리라이팅 규칙을 해석하고, 동일한 규칙 집합으로 자기 자신(Level 2)까지 해석하는 메타 순환 인터프리터 예제입니다. 머신을 처음 본다면 [머신으로 상태 다루기](../../../docs/ko/machines.md)를 먼저 읽으세요.

## 문제와 설계 선택

pair(X, X)의 두 자리가 다를 때 규칙을 적용하면 잘못된 결과가 됩니다. 규칙과 항을 데이터로 인코딩하고 순수 rl 규칙으로 매칭·적용을 해석해 반복 변수 비교와 적용 경로를 관찰합니다. 매칭을 인터프리터 규칙으로 표현해 반복 변수의 구조 비교를 관찰합니다. pair(k, k)에는 dup이 적용되어 same(k)가 되고, pair(x, y)는 dup이 거부된 뒤 other로 diff(x, y)가 됩니다. 연료는 실행 한도를 구분합니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `reflective-interpreter` · **분류**: Showcase · 테마별 응용 · **주제**: 언어 구현과 검증
- **언제 보는가**: 규칙과 항을 데이터로 해석해 반복 변수의 구조 비교, 하위 항 적용 경로와 연료 한도를 관찰할 때
- **테마 키워드**: `#논리·제약 해결·언어 구현`
<!-- catalog-meta:end -->

1. **목적** — 리라이팅 규칙을 해석하는 인터프리터를 순수 rl 규칙만으로 만들었습니다. 화면의 규칙 두 개와 처음 항을 인코딩해 인터프리터 머신에서 실행합니다.
2. **사용 기능** — `createMachine`, `useMachine`, `rl`, `term`, `v`
3. **선행 지식** — [기초: 규칙 기반 상태기계 (useMachine)](../basic-machine/), [페아노 구조적 자연수 산술](../peano-arithmetic/), [메타 규칙 검증기·역규칙 컴파일러](../rule-compiler/)
4. **실행과 관찰** — '연료 10으로 실행'을 누릅니다. 상태가 stuck이고 결과 항이 wrap(same(k), diff(x, y))입니다. 적용 순서에 dup @ [0], other @ [1]이 차례로 나옵니다. '연료 1로 실행'을 누릅니다. 한 번만 적용하고 상태가 limit이 됩니다.
5. **직접 해보기** — 과제: 대상 항을 `wrap(pair(a, a), pair(b, b))`로 바꾸어 `dup` 규칙이 두 하위 위치 `[0]`과 `[1]`에 차례로 적용되는지 추적해 보세요.
6. **관련 예제** — [메타 규칙 검증기·역규칙 컴파일러](../rule-compiler/), [재작성 실행 전략 DSL과 최적화기](../strategy-language/), [선형논리(Lolli) 목표 지향 증명 탐색기](../lolli-interpreter/)

## 보여 주는 기능

- **고정 arity 순수 `rl` 구현**: `crl`, `bag`, `q`, `meta*`를 일절 사용하지 않고 고정 arity 리스트(`nil`/`cons`)와 Peano 자연수(`zero`/`succ`)만으로 매칭, 환경 조회, 반복 변수 구조 비교, 치환, 위치 우선(Zipper) 부분항 탐색, 연료 제어를 구현합니다.
- **Differential Testing**: 동일한 first-order 규칙과 초기 항을 네이티브 `useMachine`과 인터프리터 양쪽에서 실행해 최종 항, 상태(`stuck`/`limit`), 적용 횟수, `(label, path)` 실행 순서가 일치함을 검증합니다.
- **Reflective Tower (Level 2)**: Level 1의 실제 `interpreterRules`를 변경 없이 그대로 인코딩해 다시 `interpreterRules`에 입력하여 Level 0 계산 결과를 재현합니다.
- 결과 구분: 인터프리터가 끝까지 돌면 `stuck` 또는 `limit`(객체 연료 소진), 인코딩할 수 없는 구문은 `unsupported`, 잘못된 규칙(같은 label 두 번 등)은 `invalid`, 인터프리터 머신 자체가 `driverMaxSteps`(기본 50,000) 안에 끝나지 않으면 `driver-limit`입니다.

## 레벨별 실행 스텝 수

같은 계산(규칙 `ab: a → b`, 처음 항 `"a"`, 객체 연료 2)을 레벨마다 실행했을 때의 결과입니다. 외부 스텝은 그 레벨을 실제로 돌린 네이티브 `useMachine`의 `rewrite` 스텝 수입니다.

| 레벨 | 실행하는 것 | 객체 수준 결과 | 외부 스텝 | 시간(참고) |
| --- | --- | --- | --- | --- |
| Level 0 | 네이티브 `useMachine`이 `ab`를 직접 실행 | `stuck`, `"b"`, 1회 적용 | 1 | - |
| Level 1 | `interpreterRules`(규칙 69개)가 Level 0의 규칙을 해석 | `stuck`, `"b"`, 1회 적용 | 29 | 7~16ms |
| Level 2 | `interpreterRules`가 Level 1의 실행 상태와 자기 규칙 69개를 해석 | Level 1 결과를 디코딩하면 `stuck`, `"b"`, 1회 적용(`ab`, 경로 `[]`) | 21,047 | 0.9~1.1초 |

- Level 2의 객체 연료는 Level 1의 외부 스텝 수에 5를 더한 34이고, 그중 29스텝을 써서 `stuck`으로 끝납니다. Level 2에서 "객체 수준"은 Level 1 인터프리터의 스텝입니다.
- 측정: 2026-12-11, Windows·Node, `examples`에서 `runInterpreter`를 두 번 실행해 `steps`·`driverSteps`를 기록했습니다. 스텝 수는 두 번 모두 같았고, 시간은 실행 환경에 따라 달라집니다. 같은 계산은 `interpreter.test.ts`의 "Reflective Tower" 테스트가 확인합니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '메타 순환 인터프리터와 Reflective Tower' 사례를 열고 다음을 해 봅니다.

1. '연료 10으로 실행'을 누릅니다. 상태가 stuck이고 결과 항이 wrap(same(k), diff(x, y))입니다.
2. 적용 순서에 dup @ [0], other @ [1]이 차례로 나옵니다.
3. '연료 1로 실행'을 누르면 dup @ [0]만 적용해 상태 limit, 결과 wrap(same(k), pair(x, y))가 됩니다. 이전 결과가 아닌 초기 항에서 다시 실행합니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [interpreter.ts](./interpreter.ts) | 인터프리터 규칙 `interpreterRules`, `InterpreterMachine`, 실행 함수 `runInterpreter(규칙, 처음 항, 객체 연료, driverMaxSteps)`, 입력 인코딩 `buildInterpreterInput`과 결과 디코딩 `decodeInterpreterOutput`, Peano 도우미 `ZERO`·`succ`·`encodeNat`·`decodeNat`, 결과 타입 `InterpretResult`·`StepTrace`. 리스트와 항 인코딩은 [rule-compiler/encoding.ts](../rule-compiler/encoding.ts)를 씁니다. |
| [interpreter-demo.ts](./interpreter-demo.ts) | 화면용 `InterpreterDemo` Model과 `InterpreterDemoPort`. `run(규칙, 처음 항, 연료)`으로 인터프리터를 한 번 돌리고 마지막 결과를 보여 줍니다. |
| [interpreter-view.tsx](./interpreter-view.tsx) | `InterpreterPanel` React 컴포넌트. 규칙 `dup: pair(X, X) → same(X)`, `other: pair(X, Y) → diff(X, Y)`와 처음 항 `wrap(pair(k, k), pair(x, y))`를 연료 10이나 1로 실행하고, 상태, 결과 항, 적용 순서(규칙 @ 위치)를 보여 줍니다. |
| [interpreter.test.ts](./interpreter.test.ts) | 네이티브 `useMachine`과 비교해 ground 리라이팅·`stuck`·연료 0·순환 `limit`, 변수·반복 변수·다른 arity·부분항 위치, 인터프리터 이름과 같은 이름의 객체 변수·연산자, Peano 산술과 Boolean 단순화가 같은지 확인합니다. `unsupported`·`invalid`·`driver-limit` 구분과 위 표의 Level 2 계산도 확인합니다. |

## 주의

- 규칙 오른쪽에 왼쪽에 없는 변수가 있으면 미리 거르지 않고, 그 규칙이 맞을 때 `invalid`가 됩니다. 이때 `reason`은 `"unbound-rhs-variable:Z"`처럼 변수 이름을 담습니다.
- 마지막 연료로 정규형에 닿아도 결과는 `limit`입니다. 네이티브 `useMachine`도 같습니다.

## 사용

```tsx
runInterpreter([rl("ab", "a", "b")], "a", 5) // { status: "stuck", term: "b", steps: 1, trace: [{ label: "ab", path: [] }], ... }

const demo = Behavon.createModel(InterpreterDemo, undefined)
root.render(<InterpreterPanel demo={demo} />)
demo.run([rl("ab", "a", "b")], "a", 5)
// 화면을 내린 뒤
demo.dispose()
```
