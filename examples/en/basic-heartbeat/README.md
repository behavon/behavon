# Basic: Shared periodic ticks (Heartbeat)

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-heartbeat` · **Tier**: Basic · Single feature · **Topic**: Model composition and arrays
- **When to read**: When sharing a single start/stop periodic tick source across Models via behavon/time
- **Keywords**: `#Time, ticks & deadlines` `#Model assembly & wiring`
<!-- catalog-meta:end -->

1. **Purpose** — Share a heartbeat
2. **APIs used** — [Heartbeat](../../../docs/en/api/time.md), [useListen](../../../docs/en/api/useListen.md), `usePort`
3. **Prerequisites** — [Basic: Signal/Slot wiring & event rules (useConnect · useListen · useRules)](../basic-connect/)
4. **Run and observe** — Start to see both observers receive the same sequence. Stop to freeze both counters.
5. **Try changing** — Restart and check the sequence.
6. **Related examples** — [Basic: Effect setup & cleanup order (useEffect)](../basic-effect/)

[demo.tsx](demo.tsx) · [demo.test.tsx](demo.test.tsx)

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Basic: Shared periodic ticks (Heartbeat)' in the demo app (`npm run demo:en`) and try the following.

1. Press Start and wait one second: 1 / 1. Press Stop before the next tick; both values stay 1 / 1 even after four seconds.
2. Press Start again: after one second it is 1 / 1, after two seconds 2 / 2. Restart begins a new sequence at 1.
<!-- demo-guide:end -->
