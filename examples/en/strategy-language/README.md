# Rewrite strategy DSL & optimizer

An example that writes execution strategies (`apply`, `step`, `seq`, `orElse`, `try`, `repeat`, `limit`, `skip`) as Terms and interprets them with pure `rl` rules and `metaApply`/`metaStep`. Strategy Terms are optimized by another rewriting machine. If machines are new to you, read [Handling state with machines](../../../docs/en/machines.md) first.

The code is shared with the Korean example: [strategy.ts](./strategy.ts) re-exports `../../ko/strategy-language/strategy.ts` and `../../ko/strategy-language/strategy-demo.ts`, and only the screen text in [strategy-view.tsx](./strategy-view.tsx) is separate.

## Problem and design choice

The same a ? b ? c rules can yield different results under different orders and budgets. Separate execution policy into a strategy Term and optimize it in another machine to compare results and exhaustion. Separating strategy as data changes order, repetition, and budget without changing domain rules. Preserve limit bodies because each constructor entry spends budget: limit(1, seq(skip, apply(ab))) yields exhausted: a, while removing skip and seq to get limit(1, apply(ab)) yields success: b.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `strategy-language` · **Tier**: Showcase · Domain theme · **Topic**: Language implementation and verification
- **When to read**: When separating domain rules from execution policy and comparing whether strategy optimization preserves order, results, and budget exhaustion
- **Keywords**: `#Logic, constraints & PL`
<!-- catalog-meta:end -->

1. **Purpose** — A strategy Term says which rule to apply when, and rules interpret it. Optimizing is a separate machine that rewrites the strategy Term. The target machine is a → b → c.
2. **APIs used** — `createMachine`, `useMachine`, `rl`, `term`, `v`
3. **Prerequisites** — [Basic: Rule-based state machine (useMachine)](../basic-machine/), [Untyped lambda calculus & step budgets](../lambda-calculus/), [Meta-circular interpreter & Reflective Tower](../reflective-interpreter/)
4. **Run and observe** — Press 'repeat(step)'. It applies until nothing is left: success: c, applied 2 times. Press 'seq(skip, seq(apply(ab), skip))'. The optimized strategy is apply(ab), and both runs give success: b. Press 'limit(1, seq(skip, apply(ab)))'. The optimized strategy is the same as written, and both runs run out of budget before apply: exhausted: a.
5. **Try changing** — Challenge: Run a fallback strategy `choice(apply(bc), apply(ab))` on initial term `a` and verify identical results before and after optimization.
6. **Related examples** — [Meta-circular interpreter & Reflective Tower](../reflective-interpreter/), [Meta-rule safety checker & inverse compiler](../rule-compiler/), [Elevator floor-selection strategy](../elevator/)

## What it shows

- Writing strategies as Terms: `sApply(label)`, `sStep()`, `sSeq(a, b)`, `sOrElse(a, b)`, `sTry(a)`, `sRepeat(a)`, `sLimit(n, a)`, `sSkip()`
- The strategy machine takes the target machine through `modules: { target }` and changes it one step at a time with `metaApply("target", label)` and `metaStep("target")`.
- The interpreter state `sm(command, budgets, applied count, continuation)` and continuation terms write the flow of `seq`, `orElse`, `try`, `repeat` and `limit` with rules only.
- Optimizing strategy Terms with rewrite rules (`strategyOptimizerRules`)
- Getting different execution paths on the same target machine by changing only the strategy

## Core contract

- **Distinct results**: `success`, `failure`, `exhausted`, `error`, `driver-limit`.
- **Nested fuel budgets**: a stack of Peano naturals charges every active `limit` and the top-level budget at the same time. `exhausted` is not absorbed by the failure branch of `orElse`/`try`/`repeat`.
- **Target exceptions**: `metaApply`/`metaStep` pass target exceptions through unchanged, so the host driver reports them as `error` at its `try/catch` boundary.
- **Strategy optimization**: `seq(skip, S) → S`, `seq(S, skip) → S`, `try(skip) → skip` and `orElse(skip, S) → skip` run on a separate rewriting machine. When the top-level budget is sufficient, the result (status, target Term, applied count) does not change. It does not rewrite inside a `limit` body: every constructor entered there is charged to that `limit`'s budget, so removing one changes the result (for example, `limit(1, seq(skip, apply("ab")))` is `exhausted` while `limit(1, apply("ab"))` is `success`). `optimizeStrategy` wraps each `limit` body in `q(...)`, which rules do not enter, optimizes, and then unwraps it.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Rewrite strategy DSL & optimizer' in the demo app (`npm run demo:en`) and try the following.

1. Press 'repeat(step)'. It applies until nothing is left: success: c, applied 2 times.
2. Press 'seq(skip, seq(apply(ab), skip))'. The optimized strategy is apply(ab), and both runs give success: b.
3. Press 'limit(1, seq(skip, apply(ab)))'. The optimized strategy is the same as written, and both runs run out of budget before apply: exhausted: a.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [strategy.ts](./strategy.ts) | Re-exports the strategy constructors (`sApply` and the rest), the interpreter rules `strategyRules`, the optimizer rules `strategyOptimizerRules`, the run functions `runStrategy` and `optimizeStrategy`, the result type `StrategyOutcome`, and from `strategy-demo.ts` `StrategyDemo`, `demoRules`, `StrategyDemoPort`, `StrategyDemoView` and `StrategyRun`. |
| [strategy-view.tsx](./strategy-view.tsx) | The `StrategyPanel` React component. It shows buttons for three strategies (`repeat(step)`, `seq(skip, seq(apply(ab), skip))`, `limit(1, seq(skip, apply(ab)))`) and the two run results. |

The Korean folder also holds these files:

| File | Role |
| --- | --- |
| [strategy.ts](../../ko/strategy-language/strategy.ts) | The strategy constructors, `strategyRules`, `strategyOptimizerRules`, `runStrategy(target rules, first term, strategy, { topFuel, driverMaxSteps })`, `optimizeStrategy(strategy)` and `StrategyOutcome`. Lists come from [rule-compiler/encoding.ts](../../ko/rule-compiler/encoding.ts) and Peano naturals from [reflective-interpreter/interpreter.ts](../../ko/reflective-interpreter/interpreter.ts). |
| [strategy-demo.ts](../../ko/strategy-language/strategy-demo.ts) | The `StrategyDemo` Model and `StrategyDemoPort` for the screen. With the target rules `demoRules` (`ab: a → b`, `bc: b → c`) and the first term `a`, it runs a strategy once as written and once after optimizing it. |
| [strategy.test.ts](../../ko/strategy-language/strategy.test.ts) | Checks `seq` order and short-circuit on failure, `orElse` keeping the effects of a failed left branch, termination of `try` and `repeat`, budget exhaustion of `repeat(skip)`, `limit(0, A)` and nested `limit`s with `exhausted` not absorbed, target exceptions reported as `error`, different paths for different strategies, equal results before and after optimizing, and no optimization inside a `limit` body. |

## Caveats

- The optimizer rules have no `repeat(skip) → skip`. `repeat(skip)` does not succeed; it uses up the budget and becomes `exhausted`, so that rule would change the result.
- The defaults of `runStrategy` are `topFuel: 50` and `driverMaxSteps: 5_000`. The budget drops by 1 each time a constructor is entered, so a long strategy can become `exhausted` with the default budget.

## Usage

```tsx
runStrategy(demoRules, "a", sRepeat(sStep())) // { status: "success", term: "c", appliedCount: 2 }

const demo = Behavon.createModel(StrategyDemo, undefined)
root.render(<StrategyPanel demo={demo} />)
demo.run(sLimit(1, sSeq(sSkip(), sApply("ab"))))
// after unmounting the screen
demo.dispose()
```
