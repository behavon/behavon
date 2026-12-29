# 메타 규칙 검증기·역규칙 컴파일러

`useMachine`의 리라이팅 규칙만으로 다른 규칙을 검사하고 바꿔서 새 실행 규칙을 만드는 예제입니다. 컴파일러 머신이 입력 규칙을 받아 결과 규칙을 만들고, 호스트가 그 규칙을 대상 머신에 설치합니다. 머신을 처음 본다면 [머신으로 상태 다루기](../../../docs/ko/machines.md)를 먼저 읽으세요.

## 문제와 설계 선택

규칙을 뒤집어도 잃어버린 입력을 복원할 수 있는지가 문제입니다. 규칙을 데이터 항으로 검사한 뒤 안전한 역규칙만 대상 머신에 설치합니다. 처음 항은 g(42)입니다. 검사와 역변환을 별도 컴파일러 머신에 두어 대상 머신에는 검증된 undo만 설치합니다. f(X) → g(X)는 g(42)를 f(42)로 되돌리지만, f(X, Y) → g(X)는 역방향에서 Y를 결정할 수 없어 거부합니다.

## 학습 가이드

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `rule-compiler` · **분류**: Showcase · 테마별 응용 · **주제**: 규칙 변경과 제약 해결
- **언제 보는가**: 규칙을 뒤집을 때 잃어버린 입력을 복원할 수 있는지 검사하고, 미결정 변수가 없는 역규칙만 대상 머신에 설치할 때
- **테마 키워드**: `#논리·제약 해결·언어 구현`
<!-- catalog-meta:end -->

1. **목적** — 규칙을 검사하고 뒤집는 일도 리라이팅 규칙이 합니다. 만든 규칙은 대상 머신에 설치됩니다. 대상 머신의 처음 항은 g(42)입니다.
2. **사용 기능** — `createMachine`, `useMachine`, `rl`, `term`, `v`
3. **선행 지식** — [기초: 규칙 기반 상태기계 (useMachine)](../basic-machine/), [부울 논리식 자동 간소화기](../boolean-simplifier/)
4. **실행과 관찰** — 'f(X) → g(X) 반전'을 누릅니다. undo 규칙이 생성되어 설치되고, 대상 머신의 규칙에 undo가 나옵니다. '대상 한 단계'를 누릅니다. 대상 머신의 항이 f(42)가 됩니다. 'f(X, Y) → g(X) 반전'을 누릅니다. 뒤집으면 Y가 어디서 오는지 알 수 없어 거부됩니다.
5. **직접 해보기** — 과제: 두 규칙 `f(X) -> g(X)`와 `g(X) -> h(X)`를 합성해 한 번에 `f(X) -> h(X)`를 설치하는 합성 버튼과 대상 항 전이를 시험해 보세요.
6. **관련 예제** — [런타임 규칙 컴파일 주문 워크플로우](../reflective-workflow/), [메타 순환 인터프리터와 Reflective Tower](../reflective-interpreter/), [재작성 실행 전략 DSL과 최적화기](../strategy-language/)

## 보여 주는 기능

- 순수 `rl` 변수 검사: `Vars(rhs) ⊆ Vars(lhs)`와 역방향 `Vars(lhs) ⊆ Vars(rhs)`를 `crl` 없이 검사합니다. 루트 전용 상태 생성자 `cm(...)`와, 규칙 순서로 갈리는 `member-hit`/`member-miss`를 씁니다.
- 세 가지 규칙 변환
  - `compileReverse`: 방향을 뒤집습니다(`f(X) → g(X)` ⇒ `undo: g(X) → f(X)`). 뒤집으면 바인딩되지 않는 변수가 생기는 규칙(`f(X, Y) → g(X)`)은 거부합니다.
  - `compileSpecialize`: 규칙의 변수 하나를 값으로 바꾼 규칙을 만듭니다.
  - `compileCompose`: 중간 항이 같은 두 규칙 `A → B`, `B → C`에서 `A → C`를 만듭니다.
- 호스트 브리지 경계: 호스트는 first-order 구문을 고정 arity `nil/cons` 리스트로 인코딩합니다([encoding.ts](./encoding.ts)). 컴파일러 결과가 `compiled(...)`일 때만 디코딩하고, label 중복을 검사한 뒤 대상 머신에 `addRule` 또는 `replaceRule`로 설치합니다.
- 컴파일러 머신을 `notify: "manual"`로 두고 `rewrite(500)`로 한 번에 실행하기
- 결과 구분: `compiled`, `rejected`(규칙이 조건을 어김), `unsupported`(인코딩할 수 없는 구문)

## 결과 사유

| 결과 | 사유 | 경우 |
| --- | --- | --- |
| `rejected` | `unbound-source-rhs-variable` | 입력 규칙의 오른쪽에 왼쪽에 없는 변수가 있음 |
| `rejected` | `unbound-reversed-variable` | 뒤집으면 오른쪽에 왼쪽에 없는 변수가 생김 |
| `rejected` | `composition-middle-mismatch` | 첫 규칙의 오른쪽과 둘째 규칙의 왼쪽이 다름 |
| `rejected` | `duplicate-label` | 대상 머신에 같은 label 규칙이 있고 `replace`를 주지 않음 |
| `rejected` | `compiler-step-limit` | 컴파일러가 500스텝 안에 끝나지 않음 |
| `rejected` | `unexpected-compiler-state` | 컴파일러 결과가 예상한 모양이 아님 |
| `unsupported` | `conditional-rule-unsupported` | `crl` 규칙 |
| `unsupported` | `bag-unsupported`, `quote-unsupported`, `native-condition-unsupported` | bag, quote, native 조건이 들어 있음 |
| `unsupported` | `meta-operation-unsupported` | Behavon 머신 내부 예약 연산자(`__bag__`, `__quote__`, `__meta-step__` 등)를 씀 |
| `unsupported` | `invalid-rule-shape` | 규칙 항의 모양이 아님 |

거부되거나 지원하지 않으면 대상 머신의 규칙은 바뀌지 않습니다.

## 데모에서 해 볼 것

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
데모 앱(`npm run demo:ko`)에서 '메타 규칙 검증기·역규칙 컴파일러' 사례를 열고 다음을 해 봅니다.

1. 'f(X) → g(X) 반전'을 누릅니다. undo 규칙이 생성되어 설치되고, 대상 머신의 규칙에 undo가 나옵니다.
2. '대상 한 단계'를 누릅니다. 대상 머신의 항이 f(42)가 됩니다.
3. 'f(X, Y) → g(X) 반전'을 누릅니다. 뒤집으면 Y가 어디서 오는지 알 수 없어 거부됩니다. 대상은 f(42), 규칙 목록은 undo 그대로이며 undo-lossy는 설치되지 않습니다.
<!-- demo-guide:end -->

## 구성

| 파일 | 역할 |
| --- | --- |
| [compiler.ts](./compiler.ts) | 컴파일러 규칙 `compilerRules`, `RuleCompilerModel` Model과 `RuleCompilerPort`, 결과 타입 `CompileOutcome`과 `CompilerView`. Model 입력은 대상 머신의 처음 항입니다. |
| [encoding.ts](./encoding.ts) | `nil/cons` 리스트(`NIL`, `cons`, `listFromArray`, `arrayFromList`)와 first-order 항·규칙의 인코딩·디코딩. 다른 예제(reflective-workflow, strategy-language, reflective-interpreter, lolli-interpreter)도 이 파일을 씁니다. |
| [compiler-view.tsx](./compiler-view.tsx) | `RuleCompilerPanel` React 컴포넌트. `forward`(`f(X) → g(X)`)와 `lossy`(`f(X, Y) → g(X)`)를 뒤집는 버튼, 대상 머신 한 스텝 버튼, 결과와 대상 상태를 보여 줍니다. |
| [compiler.test.ts](./compiler.test.ts) | `f(X) → g(X)`를 `undo`로 뒤집어 대상에서 실행, 컴파일러 변수 이름(`L`, `R`)과 같은 이름을 쓴 규칙의 변환, `f(X, Y) → g(X)`와 오른쪽 미바인딩 변수 거부, `crl`·bag·quote의 `unsupported` 구분, 컴파일러 재사용과 `duplicate-label`·`replace`, 특수화와 합성(중간 항 불일치 거부)을 확인합니다. |

## 주의

- 변수 검사는 `compileReverse`만 합니다. `compileSpecialize`와 `compileCompose`는 입력 규칙과 값의 변수를 검사하지 않습니다. 변수가 든 값을 넣어도 그대로 치환합니다.
- `compileCompose`는 중간 항을 단일화하지 않고 구조가 같은지만 봅니다. 변수 이름까지 같아야 합니다(`q(X)`와 `q(Y)`는 다르다고 봅니다).
- `replace` 옵션은 `compileReverse`에만 있습니다. 특수화와 합성은 같은 label이 있으면 항상 `duplicate-label`로 거부합니다.

## 사용

```tsx
const compiler = Behavon.createModel(RuleCompilerModel, term("g", 42))
root.render(<RuleCompilerPanel compiler={compiler} />)
compiler.compileReverse(rl("forward", term("f", v("X")), term("g", v("X"))), "undo")
compiler.stepTarget() // g(42) -> f(42)
// 화면을 내린 뒤
compiler.dispose()
```
