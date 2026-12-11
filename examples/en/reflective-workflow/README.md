# Live-compiled order approval workflow

An example that changes the stage layout of a running order workflow (`order → pay → ship`) with policy commands (`insertBefore`, `removeStage`). A compiler machine checks each policy command with pure `rl` rules and turns it into a new list of transition rules, which are installed into the running workflow machine. If machines are new to you, read [Handling state with machines](../../../docs/en/machines.md) first.

The code is shared with the Korean example: [workflow.ts](./workflow.ts) re-exports `../../ko/reflective-workflow/workflow.ts`, and only the screen text in [workflow-view.tsx](./workflow-view.tsx) is separate.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `reflective-workflow` · **Tier**: Showcase · Domain theme · **Topic**: Servers and workflow automation
- **When to read**: When compiling and hot-installing new approval or audit stages into a live order workflow at runtime
- **Keywords**: `#State machines & workflows` `#Server & backend` `#Logic, constraints & PL`
<!-- catalog-meta:end -->

1. **Purpose** — The stages of an order workflow are transition rules of a machine, and policy commands compile and install new transition rules while it runs.
2. **APIs used** — `createMachine`, `useMachine`, `rl`, `term`
3. **Prerequisites** — [Basic: Rule-based state machine (useMachine)](../basic-machine/), [Policy-driven live order rule hot-swapping](../reflective-order/)
4. **Run and observe** — Press 'Advance to pay'. The current stage becomes pay. Press 'Insert inspect before ship'. The process becomes order -> pay -> inspect -> ship. Press 'Insert inspect before ship' again. The rejection shows duplicate-stage. Press 'Advance to ship'. It has not passed inspect, so the current stage stays pay. Press 'Advance to inspect' and then 'Advance to ship' to reach ship.
5. **Try changing** — Challenge: Tighten the workflow compiler rules so inserting a new stage before an already-completed stage is rejected with a clear reason.
6. **Related examples** — [Policy-driven live order rule hot-swapping](../reflective-order/), [Meta-rule safety checker & inverse compiler](../rule-compiler/), [Headless HTTP member API server](../api-server/)

## What it shows

- Each transition between stages is one machine rule (`to-<stage>`: `order(previous stage, Id) → order(next stage, Id)`). A transition with no rule does not happen, so `pay` cannot go straight to `ship`.
- A compiler machine (`workflowCompilerRules`) checks policy commands: it rejects a duplicate stage, a missing stage, an insertion before the current or a passed stage, removing the current or a passed stage, and removing the final stage. Otherwise it produces the new stage list and the adjacent transitions (`planned(stages, edges)`).
- A non-retroactive policy: only stages after the current one may be inserted before or removed.
- Replacing the rules of a running machine: all old transition rules are removed with `delRule` and the new ones installed with `addRule`.
- `notify: "manual"`: the intermediate state while rules change is not announced; `publish()` is called once at the end.
- `trace: { limit: 200 }` shows rule additions, removals and transitions on screen.

## Rejection reasons

When the compiler rejects a command, `lastRejection` holds the reason and the stages and rules stay as they were.

| Reason | When |
| --- | --- |
| `duplicate-stage` | The stage to insert already exists |
| `target-not-found` | The reference stage does not exist |
| `target-already-passed` | The reference stage is the current one or already passed |
| `stage-not-found` | The stage to remove does not exist |
| `cannot-remove-active-or-passed` | The stage to remove is the current one or already passed |
| `cannot-remove-final-stage` | The stage to remove is the final stage |

Besides these, `compiler-step-limit` is set when the compiler does not finish within 500 steps, and `unexpected-compiler-output` when its result has an unexpected form.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Live-compiled order approval workflow' in the demo app (`npm run demo:en`) and try the following.

1. Press 'Advance to pay'. The current stage becomes pay.
2. Press 'Insert inspect before ship'. The process becomes order -> pay -> inspect -> ship.
3. Press 'Insert inspect before ship' again. The rejection shows duplicate-stage.
4. Press 'Advance to ship'. It has not passed inspect, so the current stage stays pay.
5. Press 'Advance to inspect' and then 'Advance to ship' to reach ship.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [workflow.ts](./workflow.ts) | Re-exports the compiler rules `workflowCompilerRules`, the initial stages `INITIAL_STAGES`, the `ReflectiveWorkflow` Model and `ReflectiveWorkflowPort` from the Korean example. The list encoding comes from `ko/rule-compiler/encoding.ts`. |
| [workflow-view.tsx](./workflow-view.tsx) | The `WorkflowPanel` React component: current stage, stage list, installed rules, rejection reason and trace. |

The tests are in the Korean example: `workflow.test.ts` checks the initial flow (skipping `pay` to `ship` is refused), that inserting `inspect` before `ship` blocks `pay → ship`, and repeated insertions and removals with their rejection reasons; `workflow-view.test.tsx` checks the Korean screen.

## Caveats

- If installing the rules throws, `lastRejection` is set to `partial-installation-error` and the Model becomes `broken`: later policy commands are rejected with `workflow-broken-restart-required` and `advance` is ignored. Create a new Model to continue.
- The compiler state is a single `wf(command, continuation)` term, and every rule matches at the root only.

## Usage

```tsx
const workflow = Behavon.createModel(ReflectiveWorkflow, "ORD-1")
root.render(<WorkflowPanel workflow={workflow} />)
workflow.advance("pay")
workflow.insertBefore("ship", "inspect") // order -> pay -> inspect -> ship
// after unmounting the screen
workflow.dispose()
```
