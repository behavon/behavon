# Basic: Replaceable timeout deadlines (Deadline)

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-deadline` · **Tier**: Basic · Single feature · **Topic**: Model composition and arrays
- **When to read**: When scheduling an absolute timeout deadline and cleanly replacing or cancelling it on retry
- **Keywords**: `#Time, ticks & deadlines` `#Model assembly & wiring`
<!-- catalog-meta:end -->

1. **Purpose** — Payment deadline
2. **APIs used** — [Deadline](../../../docs/en/api/time.md), [useListen](../../../docs/en/api/useListen.md), `usePort`
3. **Prerequisites** — [Basic: Signal/Slot wiring & event rules (useConnect · useListen · useRules)](../basic-connect/)
4. **Run and observe** — Approve within three seconds of requesting payment to cancel expiration.
5. **Try changing** — Request again to replace the deadline, then wait for expiration.
6. **Related examples** — [Basic: Effect setup & cleanup order (useEffect)](../basic-effect/)

[demo.tsx](demo.tsx) · [demo.test.tsx](demo.test.tsx)

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Basic: Replaceable timeout deadlines (Deadline)' in the demo app (`npm run demo:en`) and try the following.

1. Press Request, then Approve within three seconds: Approved remains visible past the original deadline.
2. Press Request, wait two seconds, then Request again. One second later it is still Pending; three seconds after the second request it becomes Expired. The second request replaces the first deadline.
<!-- demo-guide:end -->
