# Meta-circular interpreter & Reflective Tower

A meta-circular interpreter example that interprets other rewrite rules using only the pure `rl` rewrite rules of `useMachine`, and with the same rule set interprets itself (Level 2). If machines are new to you, read [Handling state with machines](../../../docs/en/machines.md) first.

The code is shared with the Korean example: [interpreter.ts](./interpreter.ts) re-exports `../../ko/reflective-interpreter/interpreter.ts` and `../../ko/reflective-interpreter/interpreter-demo.ts`, and only the screen text in [interpreter-view.tsx](./interpreter-view.tsx) is separate.

## Problem and design choice

Applying pair(X, X) when the two positions differ would be incorrect. Encode rules and terms as data and interpret matching and application with pure rl rules to observe repeated-variable checks and application paths. Expressing matching as interpreter rules exposes structural comparison of repeated variables. dup turns pair(k, k) into same(k), but rejects pair(x, y), which other turns into diff(x, y). Fuel distinguishes a bounded run.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `reflective-interpreter` · **Tier**: Showcase · Domain theme · **Topic**: Language implementation and verification
- **When to read**: When interpreting rules and terms as data to observe repeated-variable checks, subterm application paths, and fuel limits
- **Keywords**: `#Logic, constraints & PL`
<!-- catalog-meta:end -->

1. **Purpose** — An interpreter of rewriting rules, written with pure rl rules only. The two rules and the initial term on the screen are encoded and run on the interpreter machine.
2. **APIs used** — `createMachine`, `useMachine`, `rl`, `term`, `v`
3. **Prerequisites** — [Basic: Rule-based state machine (useMachine)](../basic-machine/), [Peano structural arithmetic](../peano-arithmetic/), [Meta-rule safety checker & inverse compiler](../rule-compiler/)
4. **Run and observe** — Press 'Run with fuel 10'. The status is stuck and the result term is wrap(same(k), diff(x, y)). The order of application lists dup @ [0], then other @ [1]. Press 'Run with fuel 1'. It applies once and the status is limit.
5. **Try changing** — Challenge: Change the subject term to `wrap(pair(a, a), pair(b, b))` and verify the trace records `dup @ [0]` followed by `dup @ [1]`.
6. **Related examples** — [Meta-rule safety checker & inverse compiler](../rule-compiler/), [Rewrite strategy DSL & optimizer](../strategy-language/), [Lolli linear-logic proof search interpreter](../lolli-interpreter/)

## What it shows

- **Pure fixed-arity `rl` implementation**: without any `crl`, `bag`, `q` or `meta*`, it implements matching, environment lookup, structural comparison for repeated variables, substitution, position-first (zipper) subterm search and fuel control with only fixed-arity lists (`nil`/`cons`) and Peano naturals (`zero`/`succ`).
- **Differential testing**: runs the same first-order rules and initial term on both the native `useMachine` and the interpreter, and checks that the final term, the status (`stuck`/`limit`), the application count and the `(label, path)` order match.
- **Reflective Tower (Level 2)**: encodes the actual Level 1 `interpreterRules` unchanged and feeds them to `interpreterRules` again, reproducing the Level 0 result.
- Distinct results: when the interpreter runs to the end, `stuck` or `limit` (object fuel used up); syntax that cannot be encoded is `unsupported`; a wrong rule (the same label twice and so on) is `invalid`; and when the interpreter machine itself does not finish within `driverMaxSteps` (default 50,000), `driver-limit`.

## Steps per level

The same computation (rule `ab: a → b`, initial term `"a"`, object fuel 2) run at each level. Outer steps are the `rewrite` steps of the native `useMachine` that actually runs that level.

| Level | What runs | Object-level result | Outer steps | Time (indicative) |
| --- | --- | --- | --- | --- |
| Level 0 | The native `useMachine` runs `ab` directly | `stuck`, `"b"`, 1 application | 1 | - |
| Level 1 | `interpreterRules` (69 rules) interprets the Level 0 rules | `stuck`, `"b"`, 1 application | 29 | 7–16 ms |
| Level 2 | `interpreterRules` interprets the Level 1 run state and its own 69 rules | decoding the Level 1 result gives `stuck`, `"b"`, 1 application (`ab`, path `[]`) | 21,047 | 0.9–1.1 s |

- Level 2 gets object fuel 34 (the Level 1 outer step count plus 5) and ends `stuck` after 29 of them. At Level 2 the "object level" is the steps of the Level 1 interpreter.
- Measured on 2026-12-11 on Windows with Node by running `runInterpreter` twice from `examples` and recording `steps` and `driverSteps`. The step counts were the same both times; times depend on the machine. The ko example's `interpreter.test.ts` "Reflective Tower" test checks the same computation.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Meta-circular interpreter & Reflective Tower' in the demo app (`npm run demo:en`) and try the following.

1. Press 'Run with fuel 10'. The status is stuck and the result term is wrap(same(k), diff(x, y)).
2. The order of application lists dup @ [0], then other @ [1].
3. Press 'Run with fuel 1'. Only dup @ [0] applies: status limit, result wrap(same(k), pair(x, y)). This starts again from the initial term, not the previous result.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [interpreter.ts](./interpreter.ts) | Re-exports the interpreter rules `interpreterRules`, `InterpreterMachine`, `runInterpreter`, `buildInterpreterInput`, `decodeInterpreterOutput`, the Peano helpers `ZERO`, `succ`, `encodeNat` and `decodeNat`, the result types `InterpretResult` and `StepTrace`, and from `interpreter-demo.ts` `InterpreterDemo`, `InterpreterDemoPort`, `InterpreterDemoView` and `InterpreterRun`. |
| [interpreter-view.tsx](./interpreter-view.tsx) | The `InterpreterPanel` React component. It runs the rules `dup: pair(X, X) → same(X)` and `other: pair(X, Y) → diff(X, Y)` on the first term `wrap(pair(k, k), pair(x, y))` with fuel 10 or 1, and shows the status, the result term and the application order (rule @ position). |

The Korean folder also holds these files:

| File | Role |
| --- | --- |
| [interpreter.ts](../../ko/reflective-interpreter/interpreter.ts) | `interpreterRules`, `InterpreterMachine`, the run function `runInterpreter(rules, first term, object fuel, driverMaxSteps)`, the input encoding `buildInterpreterInput`, the result decoding `decodeInterpreterOutput`, the Peano helpers and the result types. Lists and term encoding come from [rule-compiler/encoding.ts](../../ko/rule-compiler/encoding.ts). |
| [interpreter-demo.ts](../../ko/reflective-interpreter/interpreter-demo.ts) | The `InterpreterDemo` Model and `InterpreterDemoPort` for the screen. `run(rules, first term, fuel)` runs the interpreter once and keeps the last result. |
| [interpreter.test.ts](../../ko/reflective-interpreter/interpreter.test.ts) | Compares with the native `useMachine`: ground rewriting, `stuck`, fuel 0 and cyclic `limit`; variables, repeated variables, different arities and subterm positions; object variables and operators named like the interpreter's own names; Peano arithmetic and Boolean simplification. It also checks that `unsupported`, `invalid` and `driver-limit` are told apart, and the Level 2 computation in the table above. |

## Caveats

- A variable on the right side of a rule that is not on its left side is not filtered out in advance; the run becomes `invalid` when that rule matches. Its `reason` then names the variable, as in `"unbound-rhs-variable:Z"`.
- Reaching the normal form with the last unit of fuel still gives `limit`. The native `useMachine` does the same.

## Usage

```tsx
runInterpreter([rl("ab", "a", "b")], "a", 5) // { status: "stuck", term: "b", steps: 1, trace: [{ label: "ab", path: [] }], ... }

const demo = Behavon.createModel(InterpreterDemo, undefined)
root.render(<InterpreterPanel demo={demo} />)
demo.run([rl("ab", "a", "b")], "a", 5)
// after unmounting the screen
demo.dispose()
```
