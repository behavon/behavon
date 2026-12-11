# Lolli linear-logic proof search interpreter

Goal-directed intuitionistic linear logic (Lolli) proof search implemented with pure `rl` rewriting rules in `useMachine`.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `lolli-interpreter` · **Tier**: Showcase · Domain theme · **Topic**: Language implementation and verification
- **When to read**: When implementing goal-directed intuitionistic linear logic (Lolli) proof search purely as rewrite rules
- **Keywords**: `#Logic, constraints & PL`
<!-- catalog-meta:end -->

1. **Purpose** — Pure rl rules search whether the goal can be proven from recipes (persistent context Γ) and ingredients (linear context Δ). An ingredient is gone once used.
2. **APIs used** — `createMachine`, `useMachine`, `rl`, `term`, `v`
3. **Prerequisites** — [Basic: Rule-based state machine (useMachine)](../basic-machine/), [Linear-logic resource consumption kitchen](../linear-logic-kitchen/)
4. **Run and observe** — Press 'Run query'. The result is 'Provable'. The search history says the first answer is at entry 415. Press 'Switch search policy' and then 'Run query'. The policy is bfs; the answer is the same, but the first answer is now at entry 478. Press 'Require inspect for bread' and then 'Run query'. Making bread now needs inspect, so the result is 'Not provable'. Press 'Reset' and then 'Run query'. It is 'Provable' again.
5. **Try changing** — Challenge: Add a second egg to the linear context Δ and check whether a `tensor` goal requiring two egg-consuming dishes becomes provable.
6. **Related examples** — [Differential verification of Lolli interpreter](../lolli-verification/), [Linear-logic resource consumption kitchen](../linear-logic-kitchen/), [Meta-circular interpreter & Reflective Tower](../reflective-interpreter/)

## Supported Fragment (Stages A–F)

- **Stages A/B**: Ground atoms, linear/persistent contexts (`Δ`/`Γ`), `1`, `⊤`, `⊗`, `&`, `⊕`, `!`, scoped `⊸` and `⇒`, explicit backtracking frontier.
- **Stage C**: First-order function terms, logic variables, pure `rl` unification + occurs check + `∀`/`∃` eigenconstant escape prevention (direct and indirect via level lowering).
- **Stage D**: Clause-level `&`, `∀`, `:-`, `<=` (intuitionistic body), and compound `D` (`⊗`, `!`).
- **Stage E**: Lolli program Term rewriting (`requireBefore`), search policy Term rewriting (`dfs` ↔ `bfs`), linear meta-permits, and reflective `up`/`down` interpreter rule transformation.
- **Verification**: a 40-case semantic regression matrix, 465 exhaustive comparisons with an independent exact-context oracle (3 Γ × 5 Δ × 31 goals, `ko/lolli-interpreter/lolli.test.ts`), 1,020 exhaustive comparisons with an independent first-order oracle including answer substitutions (4 Γ × 5 Δ × 51 goals, [first-order-oracle.test.ts](../../ko/lolli-interpreter/first-order-oracle.test.ts)), ten property checks from section 10.2 of the plan on seeded generated queries ([properties.test.ts](../../ko/lolli-interpreter/properties.test.ts)), and Recipe Query React view tests. The first-order oracle is in [first-order-oracle.ts](../../ko/lolli-interpreter/first-order-oracle.ts), the compared query family in [first-order-family.ts](../../ko/lolli-interpreter/first-order-family.ts), and the properties in [properties.ts](../../ko/lolli-interpreter/properties.ts); the [Differential verification of Lolli interpreter](../lolli-verification/) example runs the same code on screen. Whether these two checks really catch faults is checked by [interpreter-mutants.test.ts](../../ko/lolli-interpreter/interpreter-mutants.test.ts): twelve broken interpreters ([interpreter-mutants.ts](../../ko/lolli-interpreter/interpreter-mutants.ts)), each with one rule deliberately changed, are run through both checks, and a table fixes which check catches which fault. All twelve are caught. The fault where `!` passes with linear facts left over was first caught by neither check, so a `!` property (the ninth) was added to catch it.

The code lives in [`ko/lolli-interpreter`](../../ko/lolli-interpreter); this folder re-exports it and has the English view.

## Search history

`runLolliQuery` runs the interpreter machine with `trace: true` and returns two kinds of its trace entries as `events`.

| Entry | Rule it reads | Meaning |
| --- | --- | --- |
| `branch` | `next-branch-pop` | A branch was taken from the frontier. `goal` is the goal it starts solving. |
| `answer` | `cont-done` | An answer was recorded. `index` is its position in `answers`. |

- `gFocus(D, A)` is "the branch that proves atom `A` with clause `D`".
- One kernel transition is not one proof step. The recipe query takes 6,818 steps but 481 branch selections, so the panel shows this history rather than the transitions.
- Switching the search policy changes the history. In the recipe query the first answer is at entry 415 under dfs and at entry 478 under bfs (`ko/lolli-interpreter/lolli-view.test.tsx`). The query `(p(X) ⊗ r(X)) ⊕ q(X)` gives the answers `a`, `b` under dfs and `b`, `a` under bfs; the answer set is the same (`ko/lolli-interpreter/reflection.test.ts`).
- The panel shows a summary line and the first 12 entries. All of them are in `view.events`.

## How it differs from the linear logic kitchen

The [linear logic kitchen](../linear-logic-kitchen/README.md) also treats ingredients as linear resources that are gone once used. The two examples compute in different directions and keep recipes in different places.

| | Linear logic kitchen | This example |
| --- | --- | --- |
| Direction | Forward. It starts from what you have and applies rules. | Goal-directed. It starts from the goal `meal` and looks for clauses that make it. |
| Where recipes live | They are the machine's rules (`rl("dough", bag("flour", "egg"), "dough")`). Changing a recipe changes the machine's rules. | They are data: clause Terms in the persistent context Γ, read by 180 shared interpreter rules. |
| Choice | You pick which rule to apply with a button. A wrong pick is not undone. | The interpreter keeps alternatives in a frontier and goes back to the next one when a branch fails (backtracking). |
| Result | The bag of what you have now. | Provable or not, the list of answers, and the search history. |
| Kernel features | `bag` partial matching takes ingredients out. | No `bag`, `crl`, `q`, or `meta*`. Contexts are `cons` lists and splits are enumerated explicitly. |

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Lolli linear-logic proof search interpreter' in the demo app (`npm run demo:en`) and try the following.

1. Press 'Run query'. The result is 'Provable'. The search history says the first answer is at entry 415.
2. Press 'Switch search policy' and then 'Run query'. The policy is bfs; the answer is the same, but the first answer is now at entry 478.
3. Press 'Require inspect for bread' and then 'Run query'. Making bread now needs inspect, so the result is 'Not provable'.
4. Press 'Reset' and then 'Run query'. It is 'Provable' again.
<!-- demo-guide:end -->

## Limitations

Checked against the code and by running it (2026-12-11).

- **Every context split is enumerated.** `⊗` makes a branch for every way to split the linear context Δ (2ⁿ for n items; `goal-tensor` and `splits-*` in `semantics.ts`). There is no I/O resource management optimization, so the step count grows fast with Δ.
- **Answers come back only at the end.** There is no "next answer" command; the list appears once the search space is `exhausted`.
- **At `limit` only the answers found so far are returned.** At `maxSteps` (default 100,000) the result is `status: "limit"` with the answers found so far in `answers`. With an answer, `provable` is `true`, but the rest of the search is undecided. Without one, `provable` is `false` and the screen shows "Undecided (step limit)"; it is not a failure (section 7.4 of the plan). Running `a ⊕ loop` (`loop :- loop`) with 5,000 steps ends in `limit` with one answer.
- **Programs that do not terminate end in `limit`.** Termination of recursive clauses is not analyzed; `limit` is not failure.
- **Unsupported Terms end in `interpreter-stuck`.** There is no separate `invalid-program` status from section 7.4. Putting `gPar(a, b)` in the goal position ends in `interpreter-stuck` after one step. Answers found before the run got stuck are in `answers` (Δ=[a] with goal `a ⊕ (!b ⇒ b)` gives one).
- **It is not full classical linear logic.** `⅋`, `?`, and linear negation are outside the Lolli fragment. The full surface syntax of the Lolli distribution, arithmetic built-ins, I/O, and extra-logical guards are not included (initial non-goals in section 4 of the plan).
- **It is slow.** Queries run synchronously; one recipe query takes about 0.5 s in Node (about 2 s for the failing one), mostly in the kernel's matching.
- **The oracle comparisons are small.** The propositional fragment uses atoms `a`, `b`; the first-order fragment uses constants `a`, `b`, a function `f`, two query variables and non-recursive programs. The property checks run on generated queries and prove nothing; a failure names a seed to set in `LOLLI_PROPERTY_SEED` to run it again. IO equivalence from section 10.2 does not apply, as there is no I/O optimization.

## Comparison with a reference Lolli implementation

Not run, so this example does not claim compatibility with the original Lolli.

- Why: section 10.3 of the plan names the original Lolli and CMU's Standard ML implementation as comparison targets. The development environment of this repository (Windows, Node) has no SML runtime (`sml`, `mlton`, `poly`) and no Lolli executable, and no system packages were installed (checked 2026-12-11).
- What serves as the reference instead: the independent oracle in [reference.test-support.ts](../../ko/lolli-interpreter/reference.test-support.ts), a TypeScript recursive solver that shares no matching, splitting, or search code with the interpreter, compared on 465 cases. That is a comparison with the exact-context semantics of section 6.1 of the plan, not with the original implementation.

## Reproduced by the reflective interpreter

The [reflective interpreter](../reflective-interpreter/README.md) takes the 180 Lolli interpreter rules as data and interprets them. For the smallest query Δ = {a} ⊢ a the result is compared with the direct run (`ko/lolli-interpreter/reflection.test.ts`).

- The final term (`exhausted(cons(answer(nil()), nil()))`), the object step count (32), and the (rule label, path) of all 32 steps match the direct run.
- Cost: 32 object steps take 27,711 steps of the reflective interpreter (measured 2026-12-24). At the same ratio the recipe query (6,818 steps) would take millions, so it was not attempted.
