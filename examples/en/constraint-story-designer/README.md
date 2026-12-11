# Arc-consistency constraint story designer

Interactive finite-domain constraint propagation (arc consistency) and reflective genre rule switching built with `useMachine`.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `constraint-story-designer` · **Tier**: Showcase · Domain theme · **Topic**: Rule rewriting and constraint solving
- **When to read**: When pruning finite-domain choices via arc-consistency constraint propagation with hot-swappable genre packs
- **Keywords**: `#Logic, constraints & PL`
<!-- catalog-meta:end -->

1. **Purpose** — Constraints between goal, method, and ending are propagated: values that cannot be picked are turned off, and a value left alone is forced. Changing the design mode changes the genre constraints.
2. **APIs used** — `createMachine`, `useMachine`, `metaAddRule`, `metaDelRule`, `q`, `bag`, `term`, `crl`
3. **Prerequisites** — [Basic: Rule-based state machine (useMachine)](../basic-machine/), [Basic: Runtime rule reflection & hot-swapping (meta*)](../basic-machine-meta/), [Forward-chaining Datalog-style inference](../forward-chaining/)
4. **Run and observe** — Under Goal, press 'Escape'. 'Confront' under Method turns off. Under Ending, press 'Revealed'. Method becomes 'Bargain [forced]' and 'Stealth' turns off. Press 'Revealed [selected]' to clear it. 'Stealth' turns on again. Press 'Tragic'. Ending becomes 'Revealed [forced]'.
5. **Try changing** — Challenge: Define a 'Comedy' genre constraint pack and switch modes at runtime to watch arc-consistency propagation prune incompatible endings.
6. **Related examples** — [Forward-chaining Datalog-style inference](../forward-chaining/), [Policy-driven live order rule hot-swapping](../reflective-order/), [Live-compiled order approval workflow](../reflective-workflow/)

## Overview

- **StoryMachine**: propagates bidirectional domain constraints over `bag(domain("goal", ...), domain("method", ...), domain("ending", ...))` until a fixed point (`stuck`).
- **ModePolicyMachine**: switches between `free`, `tragic`, and `optimistic` modes at runtime via `metaAddRule` / `metaDelRule`, then triggers re-propagation.
- **Explicit vs. forced choices**: keeps explicit user selections separate from propagated forced values so clearing a choice re-enables pruned options.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Arc-consistency constraint story designer' in the demo app (`npm run demo:en`) and try the following.

1. Under Goal, press 'Escape'. 'Confront' under Method turns off.
2. Under Ending, press 'Revealed'. Method becomes 'Bargain [forced]' and 'Stealth' turns off.
3. Press 'Revealed [selected]' to clear it. 'Stealth' turns on again.
4. Press 'Tragic'. Ending becomes 'Revealed [forced]'.
<!-- demo-guide:end -->

## Implementation notes

### Files

| File | Contents |
| --- | --- |
| `story.ts` | Re-exports `examples/ko/constraint-story-designer/story.ts` unchanged |
| `story-view.tsx` | The screen (`StoryDesignerPanel`) with English text |
| `story-view.test.tsx` | Screen test |

The Model, the two Machines, and the Model/Machine tests (`story.test.ts`) live in the Korean folder; this folder only has its own screen text. Both are listed in the example index ([../README.md](../README.md)) and in the demo (`constraint-story-designer` in `../demo/cases.tsx`).

### State term and base constraints

The state is `bag(domain("goal", bag(...)), domain("method", bag(...)), domain("ending", bag(...)))` (`initialTerm`). A variable with an explicit choice starts with a domain of that one value.

`compileConstraints` unfolds both relations (goal–method, method–ending) in both directions and emits one `prune:*` rule for every pair of "left domain subset × right domain subset" in which the left side can shrink. The left-hand side is a top-level bag pattern, so it matches two `domain` entries of the state bag and leaves the rest. `propagate` calls `rewrite(100)` and throws if the result is not `stuck`.

### Genre constraints (rules per mode)

| Mode | Rules | Effect |
| --- | --- | --- |
| `free` | none | Base constraints only. |
| `tragic` | `genre:tragic`, `genre:tragic-single` | Removes `escaped` from the ending domain. |
| `optimistic` | `genre:optimistic`, `genre:optimistic-single` | Removes `confront` from the method domain. |

Why two rules each: a bag pattern below the top has to match the whole subject bag (`matchBag(..., true)` called by `matchTerm` in `src/internal/machine/match.ts`), and then the last variable takes everything that is left, at least one element (`takeAll` in `matchVariables` inside `matchBag`). So `bag("escaped", Rest)` does not match a one-element domain such as `bag("escaped")`; the `-single` rule turns that case into an empty domain.

### Mode machine (`ModePolicyMachine`)

- State term: `state(mode)`, starting at `state("free")`.
- `setMode(next)` does nothing when `next` is the current mode. Otherwise it replaces the term with `transition(current, next)` and calls `rewrite(10)`.
- Six transition rules (`to-<next>-from-<current>`) rewrite `transition` to `done(next, metaSeq(...))`. Building that right-hand side runs `metaDelRule` and `metaAddRule`, which remove and add the genre rules of the story machine. The old mode's rules are removed first, so labels never collide.
- `finish-mode` rewrites `done(Next, Result)` to `state(Next)`; no rule matches after that, so the rewrite ends `stuck`.
- Changing rules does not make the story machine rewrite by itself, so `setMode` ends by calling `propagate` with the current selection.

### `modules` wiring and `q(rule)`

- `ModePolicyMachine` receives the story machine as `story` through `useMachine(..., { modules: { story: storyRef } })`, where `storyRef` is the pair `[storyMachine.get, storyMachine]`. The first argument `"story"` of each meta operation is that name.
- The rule argument of `metaAddRule` must be `q(rule)`; otherwise it throws `Behavon meta operation requires its rule argument as q(rule)` (`quotedRule` in `src/internal/machine/reflection.ts`, called by `metaAddRule`). `instantiate` leaves quotes untouched, so variables of the rule being added, such as `Rest`, are not substituted with the transition rule's bindings.

### Port, Signals, Snapshot

`StoryDesignerPort` has one Snapshot, `view`, and five Signals (`select`, `clear`, `setSelection`, `setMode`, `reset`), all published with `useExport`. An effect builds `view` from both machines' states, the explicit selection, and the story machine's trace (`rule-added`, `rule-removed`, `apply: ...`) and publishes it. The story machine uses `notify: "manual"` and calls `publish()` once after propagation. A value outside the choices passed to `select` or `setSelection` throws `Invalid selection` and leaves the selection unchanged.

### Assigning values together (`setSelection`)

The screen disables pruned choices, so `escape` and then `confront` cannot be picked one after the other. `setSelection({ goal: "escape", method: "confront" })` replaces the whole selection at once, so both values are assigned together; propagation empties the domains and the view reports `conflict` (test "detects constraint conflicts...").

### Mode-switch scenario

The order checked by the test "switches genre constraints...":

1. `tragic`: the genre rules become `genre:tragic`, `genre:tragic-single`; ending is forced to `revealed`, method keeps `bargain`, `confront`.
2. Select goal `escape`: method is forced to `bargain`.
3. `optimistic`: the tragic rules are removed and the optimistic ones added; method is `stealth`, `bargain`, ending is `escaped`, `revealed`.
4. Pick the same mode again: nothing changes.
5. `free`: all genre rules are removed.

Rewriting again after propagation completes finds no applicable rule, ends `stuck` at once, and leaves the term unchanged (test "reports stuck with no further transition...").
