# Basic: Rule-based state machine (useMachine)

Models structured state with `bag` and `term`, running conditional rules (`crl`), targeted `apply`, single `step`, multi-step `rewrite`, and `trace.read()`.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-machine` · **Tier**: Basic · Single feature · **Topic**: Machines and rules
- **When to read**: When replacing nested branches with declarative pattern-matching rewrite rules (rl/crl) and traces
- **Keywords**: `#State machines & workflows`
<!-- catalog-meta:end -->

1. **Purpose** — Understand how `rl` and conditional `crl` match subsets of a `bag` with variable bindings `v("C")`, how `apply(label)`, `step()`, and `rewrite(maxSteps)` differ, and how `machine.trace.read()` records transitions.
2. **APIs used** — [`createMachine` / `useMachine`](../../../docs/en/api/useMachine.md) (`trace: true`), `term`, `bag`, `v`, `rl`, `crl`, `machine.apply`, `machine.step`, `machine.rewrite`, and `machine.trace.read()`.
3. **Prerequisites** — Only basic familiarity with [`useState`](../../../docs/en/api/useState.md) and [`useCallback`](../../../docs/en/api/useCallback.md); no prior machine example is required.
4. **Run and observe** — With `0` credits, click `Try open gate (apply open-gate)` to see `stuck` because `C >= 2` is false. Click `Add credit (apply)` twice to reach `2`, click `Try open gate` to switch the gate to `open`, and click `Pass gate (apply pass)` to close it while `Trace` logs every transition. After the pass no rule matches, so every button ends in `stuck`. Click 'Start over', then `Rewrite up to 10 (rewrite)`: four rules (`add-credit-0`, `add-credit-1`, `open-gate`, `pass`) apply in one command and it stops with `stuck`.
5. **Try changing** — Change `current >= 2` in [basic-machine.ts](./basic-machine.ts) to `current >= 1` so a single credit opens the gate.
6. **Related examples** — Continue to [`basic-machine-meta`](../basic-machine-meta/README.md) for runtime rule mutation and meta-operations, and see [`turnstile`](../turnstile/README.md) and [`vending-machine`](../vending-machine/README.md) for integrated domain flows.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Basic: Rule-based state machine (useMachine)' in the demo app (`npm run demo:en`) and try the following.

1. Click 'Add credit (apply)' once, then 'Try open gate (apply open-gate)' — 1 credit is not enough so the gate stays closed.
2. Click 'Add credit (apply)' a second time, then 'Try open gate (apply open-gate)' to satisfy credits >= 2 and open the gate.
3. Click 'Pass gate (apply pass)' and inspect the applied rule names in the transition trace.
4. Click 'Start over', then 'Rewrite up to 10 (rewrite)': four rules (add-credit-0, add-credit-1, open-gate, pass) apply in one command and it stops with stuck.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [basic-machine.ts](./basic-machine.ts) | `TicketGateMachine` definition and the `BasicMachine` Model exercising `apply`, `step`, `rewrite`, and `trace`. |
| [basic-machine-view.tsx](./basic-machine-view.tsx) | React view showing the formatted `Term`, gate state, command buttons, and `trace` entries. |
| [basic-machine.test.ts](./basic-machine.test.ts) | Verifies `crl` guards, `apply` vs `step` vs `rewrite`, and `trace.read()`. |
| [basic-machine-view.test.tsx](./basic-machine-view.test.tsx) | Verifies gate transitions and trace output via UI buttons. |

## Usage

```tsx
const model = Behavon.createModel(BasicMachine, 0)
root.render(<BasicMachineView model={model} />)
// after unmounting the screen
model.dispose()
```
