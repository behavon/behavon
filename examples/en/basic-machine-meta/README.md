# Basic: Runtime rule reflection & hot-swapping (meta*)

Mutates rules and terms at runtime through controller methods and a supervisor machine's `meta*` operations, alongside `q`/`unquote` and `up`/`down` roundtrips.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-machine-meta` · **Tier**: Basic · Single feature · **Topic**: Machines and rules
- **When to read**: When inspecting and hot-swapping a running machine's rules from a supervisor machine at runtime
- **Keywords**: `#Logic, constraints & PL` `#State machines & workflows`
<!-- catalog-meta:end -->

1. **Purpose** — Learn how a supervisor machine (`MetaSupervisor`) wired with `modules: { target }` rewrites a target machine (`GreetingTarget`) using `metaReplaceRule`, `metaAddRule`, `metaDelRule`, and `metaSeq(metaReplaceTerm, metaStep)`, and why rule arguments are quoted with `q(rule)`.
2. **APIs used** — [`useMachine`](../../../docs/en/api/useMachine.md) (`modules`, `notify: "on-commit"`, `addRule`, `delRule`, `replaceRule`, `replaceTerm`, `get`, `publish`), `q`, `unquote`, `up`, `down`, `metaStep`, `metaApply`, `metaAddRule`, `metaDelRule`, `metaReplaceRule`, `metaReplaceTerm`, and `metaSeq`.
3. **Prerequisites** — Start with [`basic-machine`](../basic-machine/README.md) for `createMachine`, `rl`, `apply`, and `step`.
4. **Run and observe** — Click `Apply approve (metaApply)` to move `"draft"` to `"ready"`. Then click `Upgrade approve to VIP (metaReplaceRule)` followed by `Reset to draft & step (metaSeq)`: `"approve"` now transitions `"draft"` to `"vip-ready"`. Toggle `Add archive rule` and `Delete archive rule` to watch the target's live rule list update.
5. **Try changing** — Change `"vip-ready"` in `vipApproveRule` inside [basic-machine-meta.ts](./basic-machine-meta.ts) to `term("ready", "priority")`, or try passing an unquoted rule in a test to see the runtime `q(rule)` guard.
6. **Related examples** — Review core rule matching in [`basic-machine`](../basic-machine/README.md), then explore policy reflection in [`reflective-order`](../reflective-order/README.md) and [`reflective-workflow`](../reflective-workflow/README.md).

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Basic: Runtime rule reflection & hot-swapping (meta*)' in the demo app (`npm run demo:en`) and try the following.

1. Click 'Apply approve (metaApply)' to transition the target from draft to ready.
2. Click 'Upgrade approve to VIP (metaReplaceRule)', then 'Reset to draft & step (metaSeq)' to reach vip-ready.
3. Click 'Add archive rule (metaAddRule)', 'Delete archive rule (metaDelRule)', and 'Restore standard draft (controller)' to observe live rule list edits.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [basic-machine-meta.ts](./basic-machine-meta.ts) | Target `GreetingTarget`, supervisor `MetaSupervisor`, and `q`/`unquote` + `up`/`down` roundtrip helper. |
| [basic-machine-meta-view.tsx](./basic-machine-meta-view.tsx) | React view showing target term/rules, supervisor result, and reflection roundtrips. |
| [basic-machine-meta.test.ts](./basic-machine-meta.test.ts) | Verifies `meta*` operations, controller reset, and `q`/`unquote` + `up`/`down` roundtrips. |
| [basic-machine-meta-view.test.tsx](./basic-machine-meta-view.test.tsx) | Verifies VIP rule replacement and `metaSeq` execution from the UI. |

## Usage

```tsx
const target = Behavon.createModel(GreetingTarget, undefined)
const supervisor = Behavon.createModel(MetaSupervisor, target)
root.render(<BasicMachineMetaView supervisor={supervisor} />)
// after unmounting the screen
supervisor.dispose()
target.dispose()
```
