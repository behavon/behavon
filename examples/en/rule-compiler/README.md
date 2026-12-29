# Meta-rule safety checker & inverse compiler

An example that checks and transforms other rules using only the rewrite rules of `useMachine`, and produces new rules to run. A compiler machine takes an input rule and produces a result rule, and the host installs that rule into a target machine. If machines are new to you, read [Handling state with machines](../../../docs/en/machines.md) first.

The code is shared with the Korean example: [compiler.ts](./compiler.ts) re-exports `../../ko/rule-compiler/compiler.ts` and `../../ko/rule-compiler/encoding.ts`, and only the screen text in [compiler-view.tsx](./compiler-view.tsx) is separate.

## Problem and design choice

Reversing a rule may require input that was lost. Inspect rules as data terms and install only safe inverse rules into the target machine, initially at g(42). A separate compiler machine checks inversion before installing undo in the target machine. f(X) ? g(X) can restore g(42) to f(42); f(X, Y) ? g(X) is rejected because its inverse cannot determine Y.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `rule-compiler` · **Tier**: Showcase · Domain theme · **Topic**: Rule rewriting and constraint solving
- **When to read**: When checking whether inversion can recover lost input and installing only inverse rules without undetermined variables
- **Keywords**: `#Logic, constraints & PL`
<!-- catalog-meta:end -->

1. **Purpose** — Rewriting rules also check and reverse rules. A generated rule is installed into the target machine, whose initial term is g(42).
2. **APIs used** — `createMachine`, `useMachine`, `rl`, `term`, `v`
3. **Prerequisites** — [Basic: Rule-based state machine (useMachine)](../basic-machine/), [Boolean expression simplifier](../boolean-simplifier/)
4. **Run and observe** — Press 'Reverse f(X) → g(X)'. An undo rule is generated and installed, and undo appears in the target machine's rules. Press 'Step the target'. The target machine's term becomes f(42). Press 'Reverse f(X, Y) → g(X)'. Reversed, nothing says where Y comes from, so it is rejected.
5. **Try changing** — Challenge: Compose `f(X) -> g(X)` with `g(X) -> h(X)` into a single `f(X) -> h(X)` rule and install it onto the target machine.
6. **Related examples** — [Live-compiled order approval workflow](../reflective-workflow/), [Meta-circular interpreter & Reflective Tower](../reflective-interpreter/), [Rewrite strategy DSL & optimizer](../strategy-language/)

## What it shows

- Pure `rl` variable checks: `Vars(rhs) ⊆ Vars(lhs)` and the reverse `Vars(lhs) ⊆ Vars(rhs)` are checked without `crl`. They use a root-only state constructor `cm(...)` and `member-hit`/`member-miss`, which are decided by rule order.
- Three rule transformations
  - `compileReverse`: reverses the direction (`f(X) → g(X)` ⇒ `undo: g(X) → f(X)`). A rule that would leave an unbound variable once reversed (`f(X, Y) → g(X)`) is rejected.
  - `compileSpecialize`: makes a rule with one variable replaced by a value.
  - `compileCompose`: from two rules `A → B` and `B → C` with the same middle term, makes `A → C`.
- The host bridge boundary: the host encodes first-order syntax as fixed-arity `nil/cons` lists ([encoding.ts](../../ko/rule-compiler/encoding.ts)). It decodes the compiler result only when it is `compiled(...)`, checks for a duplicate label, and installs the rule into the target machine with `addRule` or `replaceRule`.
- The compiler machine uses `notify: "manual"` and runs in one go with `rewrite(500)`.
- Distinct results: `compiled`, `rejected` (the rule breaks a condition), and `unsupported` (syntax that cannot be encoded).

## Result reasons

| Result | Reason | When |
| --- | --- | --- |
| `rejected` | `unbound-source-rhs-variable` | The right side of the input rule has a variable not on its left side |
| `rejected` | `unbound-reversed-variable` | Once reversed, the right side would have a variable not on the left side |
| `rejected` | `composition-middle-mismatch` | The right side of the first rule differs from the left side of the second |
| `rejected` | `duplicate-label` | The target machine already has a rule with the label and `replace` was not given |
| `rejected` | `compiler-step-limit` | The compiler does not finish within 500 steps |
| `rejected` | `unexpected-compiler-state` | The compiler result has an unexpected form |
| `unsupported` | `conditional-rule-unsupported` | A `crl` rule |
| `unsupported` | `bag-unsupported`, `quote-unsupported`, `native-condition-unsupported` | It contains a bag, a quote or a native condition |
| `unsupported` | `meta-operation-unsupported` | It uses a Behavon machine internal reserved operator (`__bag__`, `__quote__`, `__meta-step__`, etc.) |
| `unsupported` | `invalid-rule-shape` | It is not a rule term |

When a rule is rejected or unsupported, the rules of the target machine do not change.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Meta-rule safety checker & inverse compiler' in the demo app (`npm run demo:en`) and try the following.

1. Press 'Reverse f(X) → g(X)'. An undo rule is generated and installed, and undo appears in the target machine's rules.
2. Press 'Step the target'. The target machine's term becomes f(42).
3. Press 'Reverse f(X, Y) → g(X)'. Reversed, nothing says where Y comes from, so it is rejected. The target stays f(42) and the rule list stays undo; undo-lossy is not installed.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [compiler.ts](./compiler.ts) | Re-exports the compiler rules `compilerRules`, the `RuleCompilerModel` Model and `RuleCompilerPort`, the result types `CompileOutcome` and `CompilerView`, and everything in `encoding.ts`. The Model input is the first term of the target machine. |
| [compiler-view.tsx](./compiler-view.tsx) | The `RuleCompilerPanel` React component. It has buttons that reverse `forward` (`f(X) → g(X)`) and `lossy` (`f(X, Y) → g(X)`) and a button that steps the target machine once, and shows the result and the target state. |

The Korean folder also holds these files:

| File | Role |
| --- | --- |
| [encoding.ts](../../ko/rule-compiler/encoding.ts) | `nil/cons` lists (`NIL`, `cons`, `listFromArray`, `arrayFromList`) and encoding and decoding of first-order terms and rules. Other examples (reflective-workflow, strategy-language, reflective-interpreter, lolli-interpreter) use this file too. |
| [compiler.test.ts](../../ko/rule-compiler/compiler.test.ts) | Checks reversing `f(X) → g(X)` into `undo` and running it on the target, transforming a rule that uses the same variable names as the compiler (`L`, `R`), rejecting `f(X, Y) → g(X)` and an unbound right-side variable, telling `crl`, bag and quote apart as `unsupported`, reusing the compiler with `duplicate-label` and `replace`, and specialization and composition (with a middle-term mismatch rejected). |

## Caveats

- Only `compileReverse` checks variables. `compileSpecialize` and `compileCompose` do not check the variables of the input rules or the value. A value containing variables is substituted as it is.
- `compileCompose` does not unify the middle terms; it only checks that they have the same structure. Variable names must match too (`q(X)` and `q(Y)` count as different).
- Only `compileReverse` has the `replace` option. Specialization and composition always reject an existing label with `duplicate-label`.

## Usage

```tsx
const compiler = Behavon.createModel(RuleCompilerModel, term("g", 42))
root.render(<RuleCompilerPanel compiler={compiler} />)
compiler.compileReverse(rl("forward", term("f", v("X")), term("g", v("X"))), "undo")
compiler.stepTarget() // g(42) -> f(42)
// after unmounting the screen
compiler.dispose()
```
