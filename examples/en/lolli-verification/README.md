# Differential verification of Lolli interpreter

An example that checks on screen whether the interpreter of [Lolli linear-logic proof search interpreter](../lolli-interpreter/) proves correctly. It runs two things.

- **Oracle comparison**: draws queries from a family of 1,020 first-order queries (4 Γ × 5 Δ × 51 goals) and compares the answers of the rl-rule interpreter with those of a separately written oracle. The oracle implements the same exact-context semantics as TypeScript recursion and shares no matching, splitting, unification or search code with the interpreter. Answers are compared as the values of the query variables X and Y; `_0` and `_1` are variables the answer leaves unbound.
- **Property checks**: checks properties linear logic must keep on queries generated from a seed. The list and meanings are in the [Properties](#properties) section below.

The code is shared with the Korean example: [verification.ts](./verification.ts) re-exports `../../ko/lolli-verification/verification.ts`, and only the screen text in [verification-view.tsx](./verification-view.tsx) is separate. The context section below is generated from [context-explanation.ts](../../ko/lolli-verification/context-explanation.ts), which reads the contexts from the query family, runs the examples on the interpreter and the oracle, and holds every text of the explanation in both languages; the screen shows the same text through [context-help.tsx](../../ko/lolli-verification/context-help.tsx). [readme.test.ts](../../ko/lolli-verification/readme.test.ts) fails when this README differs from the code; `npm run docs:lolli-verification` in `examples` rewrites the section. The property section is generated the same way from [property-explanation.ts](../../ko/lolli-verification/property-explanation.ts): the list, order, seed offsets and English text come from `LOLLI_PROPERTIES`, and only the Korean text is written there.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `lolli-verification` · **Tier**: Showcase · Domain theme · **Topic**: Language implementation and verification
- **When to read**: When cross-checking a rule-based language interpreter against an independent oracle via seeded property testing
- **Keywords**: `#Logic, constraints & PL` `#DevTools, lint & verification`
<!-- catalog-meta:end -->

1. **Purpose** — Compares the interpreter of the linear logic recipe proof with a separately written oracle, and checks 10 linear logic properties on queries generated from a seed. The same seed gives the same queries.
2. **APIs used** — `useState`
3. **Prerequisites** — [Lolli linear-logic proof search interpreter](../lolli-interpreter/)
4. **Run and observe** — Press 'Draw and compare a query'. Γ#2 Δ#0 goal#39 is drawn; the interpreter and the oracle both have 'No answers', so the verdict is 'Agree'. Press 'Draw and compare a query' again. Γ#3 Δ#1 goal#43 is drawn; both sides give 'X = a, Y = _0'. Press 'Compare the whole family'. All 1020 queries are compared: provable 207, disagreements 0, with 'Run 1' and the time taken. Pressing it again gives the same result as 'Run 2'. Press 'Check all properties'. All 10 properties show 'Passed (40 cases, …)' with 'run 1' and the time taken, and the whole check shows its run number and time. Enter 7 as the seed and press 'Apply seed'. The results go back to 'Not checked'; pressing 'Check' on the multiplicity property passes with seed 9.
5. **Try changing** — Challenge: Apply different PRNG seeds (7, 42, 99) and re-run the property checks to verify zero disagreements between the `rl` interpreter and the TypeScript oracle.
6. **Related examples** — [Lolli linear-logic proof search interpreter](../lolli-interpreter/), [Multi-trader market exchange simulation](../market-simulation/)

<!-- context-section:start — generated from ko/lolli-verification/context-explanation.ts; run `npm run docs:lolli-verification` in examples to update -->
## What are the contexts (Γ, Δ)?

Every query asks: "can the goal be proven from this Γ and Δ, and if so, what must X and Y be?" "Γ#2 Δ#0 goal#39" means Γ number 2, Δ number 0 and goal number 39 of the lists below. Opening "What are the contexts (Γ, Δ)?" on screen shows the same explanation.

- **Persistent context Γ**: facts and rules that may be used any number of times, or not at all.
- **Linear context Δ**: facts that must each be used exactly once. A proof fails if one is left over or used twice.

| Context | Contents | In words |
| --- | --- | --- |
| Γ#0 | (empty) | No rules to use |
| Γ#1 | `∀Z. eq(Z, Z)` | "Anything equals itself", usable any number of times |
| Γ#2 | `p(a), p(b), q(b)` | p(a), p(b), q(b) hold, usable any number of times |
| Γ#3 | `p(a), ∀Z. r(f(Z)) :- p(Z)` | p(a) holds, and the rule "if p(Z) then r(f(Z))" is usable any number of times |
| Δ#0 | (empty) | Nothing that must be used |
| Δ#1 | `p(a)` | p(a) must be used exactly once |
| Δ#2 | `q(b)` | q(b) must be used exactly once |
| Δ#3 | `p(a), q(b)` | Both must be used once each |
| Δ#4 | `∀Z. q(Z)` | "q(anything)" must be used exactly once, for one chosen value |

The same goal `p(X)` has different answers in different contexts. The answers below come from running the interpreter. The interpreter and the oracle give the same answers.

| Query | Answers | Why |
| --- | --- | --- |
| Γ#2 · Δ#0 | X = a, X = b | Facts in Γ are persistent, so either may be used and the rest left unused. |
| Γ#0 · Δ#3 | none | If p(X) uses p(a) from Δ, q(b) is left over. |
| Γ#2 · Δ#3 | none | Even with p(b) from Γ, the q(b) left in Δ makes it fail. |
| Γ#0 · Δ#1 | X = a | It uses p(a) from Δ exactly once. |

In ordinary logic a fact left over does no harm. In Δ it makes the proof fail, which is what lets a proof count resources and require that all are used.
<!-- context-section:end -->

<!-- property-section:start — generated from ko/lolli-verification/property-explanation.ts; run `npm run docs:lolli-verification` in examples to update -->
## Properties

Checks 10 linear-logic properties. Each property generates 40 queries from the seed plus its own offset, so the same seed checks the same queries. A pass means nothing went wrong on the generated queries; it is not a proof.

| Property | Meaning | Seed offset |
| --- | --- | --- |
| Exchange | the order of the linear and persistent contexts does not matter | 1 |
| Multiplicity | two copies of a resource differ from one | 2 |
| Linear use | a tensor of atoms uses exactly the linear facts, and ⊤ is the only way to erase | 3 |
| Persistent use | a persistent clause may be left unused or used many times | 4 |
| Tensor split | G1 ⊗ G2 holds exactly when Δ splits into parts proving each | 5 |
| Additive sharing | G1 & G2 gives the same linear context to both | 6 |
| Scope | an assumption holds only inside its implication | 7 |
| Failure isolation | a failed alternative leaves no resources or bindings behind | 8 |
| Bang | !G holds exactly when Δ is empty and G holds with an empty Δ | 9 |
| Alpha invariance | renaming bound variables keeps the answers | 10 |
<!-- property-section:end -->

## Run

```sh
cd examples
node ../scripts/run-vitest.mjs run en/lolli-verification
npm run demo:en   # pick 'Linear logic interpreter verification'
```

## Screen

| Control | What it does |
| --- | --- |
| Apply seed | Changes the seed, restarts the draws, and clears the property results. Input that does not start with an integer is ignored. |
| Draw and compare a query | Draws one query of the family from the seed, runs both sides, and shows the answers and the verdict. |
| Compare the whole family | Compares all 1,020 queries and shows the counts, up to five disagreements or unfinished queries, the run number and the time taken. The family does not depend on the seed, so the result is the same every time; the run number and the time show that it ran again. |
| Check all properties / Check | Checks the properties with the current seed. A failure shows the case, what did not hold, and the seed. Each property shows its run number (its own button and "check all" both count) and the time taken; "check all" shows its run number and total time. A new seed clears the results and starts the counts again. |

With the default seed 20261211 the checks are the same cases as [properties.test.ts](../../ko/lolli-interpreter/properties.test.ts). Comparing the whole family and checking all properties run the interpreter 1,020 and 1,294 times (the second count is for the default seed and varies with the seed), about a second each under Node; the screen does not respond meanwhile.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Differential verification of Lolli interpreter' in the demo app (`npm run demo:en`) and try the following.

1. Press 'Draw and compare a query'. Γ#2 Δ#0 goal#39 is drawn; the interpreter and the oracle both have 'No answers', so the verdict is 'Agree'.
2. Press 'Draw and compare a query' again. Γ#3 Δ#1 goal#43 is drawn; both sides give 'X = a, Y = _0'.
3. Press 'Compare the whole family'. All 1020 queries are compared: provable 207, disagreements 0, with 'Run 1' and the time taken. Pressing it again gives the same result as 'Run 2'.
4. Press 'Check all properties'. All 10 properties show 'Passed (40 cases, …)' with 'run 1' and the time taken, and the whole check shows its run number and time.
5. Enter 7 as the seed and press 'Apply seed'. The results go back to 'Not checked'; pressing 'Check' on the multiplicity property passes with seed 9.
<!-- demo-guide:end -->

## Implementation notes

| File | Role |
| --- | --- |
| `verification.ts` | `LolliVerificationDemo` Model (re-exported from `../../ko/lolli-verification/verification.ts`): holds the seed, draw state, last comparison, whole-family result, and property results, and publishes them as a snapshot. |
| `verification-view.tsx` | Screen (`LolliVerificationPanel`). |
| [context-explanation.ts](../../ko/lolli-verification/context-explanation.ts) | Source of the context explanations (lives in `examples/ko/lolli-verification/`). Contexts come from the query family and example answers are computed by running the interpreter and oracle. Headings, copy, table headers, and the "In words" / "Why" notes for both Korean and English live here; the Contexts section of this README is generated from it. |
| [property-explanation.ts](../../ko/lolli-verification/property-explanation.ts) | Source of property names and descriptions (lives in `examples/ko/lolli-verification/`). The list, order, seed offsets, and English text come from `LOLLI_PROPERTIES`, while Korean text lives here; the screen's property names and the Properties section of this README come from it. |
| [context-help.tsx](../../ko/lolli-verification/context-help.tsx) | Context explanation panel (`ContextHelp`, lives in `examples/ko/lolli-verification/`), shared by the Korean and English screens using the text from `context-explanation.ts`. |
| [readme.test.ts](../../ko/lolli-verification/readme.test.ts) | Checks that the generated sections of the Korean and English READMEs match what the code produces (lives in `examples/ko/lolli-verification/`); run `npm run docs:lolli-verification` to regenerate them. |
| [verification.test.ts](../../ko/lolli-verification/verification.test.ts) | Model behavior tests (lives in `examples/ko/lolli-verification/`). |
| `verification-view.test.tsx` | Screen test that follows the demo guide steps. |

The verification logic is not duplicated in this folder; it reuses the modules from [lolli-interpreter](../../ko/lolli-interpreter/) directly so tests and this example run the same code:

- [first-order-oracle.ts](../../ko/lolli-interpreter/first-order-oracle.ts): independent oracle (`solveFirstOrderOracle`) and answer normalization (`canonicalAnswer`)
- [first-order-family.ts](../../ko/lolli-interpreter/first-order-family.ts): query family, single-query comparison (`compareWithOracle`), and whole-family comparison (`compareFamily`)
- [properties.ts](../../ko/lolli-interpreter/properties.ts), [property-generators.ts](../../ko/lolli-interpreter/property-generators.ts): property definitions (`LOLLI_PROPERTIES`, `checkLolliProperty`) and seeded random/query generators

## Limitations

- The comparison is small: constants `a`, `b`, a function `f`, two query variables, non-recursive programs. The property checks run on generated queries and prove nothing.
- The oracle stops at search depth 16. A query that reaches the limit is not counted as a disagreement and shows 'Not compared (oracle depth limit)'. No query of this family reaches it.
- The oracle is also hand-written code. If both sides are wrong in the same way, the comparison does not catch it.
- IO equivalence from section 10.2 is not checked, as the interpreter has no I/O optimization.
