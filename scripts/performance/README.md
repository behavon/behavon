# Behavon core diagnostics (FEAT-029)

Run from the repository root with the installed project dependencies and Node 24.13.0.
The runner uses the current working tree. Build before each revision. No browser or server is required.

```powershell
node scripts/build-lib.mjs
node --test scripts/performance/run.test.mjs
node scripts/performance/run.mjs D6 before-effects.json 21
node scripts/performance/run.mjs all before.json
# After the core change, keep the harness and environment fixed.
node scripts/build-lib.mjs
node scripts/performance/run.mjs all after.json
node scripts/performance/run.mjs compare before.json after.json
```

Choose D1 through D12 or all. The destination is overwritten. Defaults are all, plan/behavon-diagnostics.json and 11 rounds.
Supply a path outside plan on a checkout without that local directory. Three warmup rounds precede each pass.
The console shows batch milliseconds. JSON includes order, inputs, outcomes, individual samples,
median, median absolute deviation and nearest-rank p95. The seed fixes the shuffled order for each selection.
The same program can vary across processes. Repeat both revisions in alternating order on an idle host.
Compare matching selections only. Inspect outcome changes before interpreting times. The comparator rejects
different harness hashes, environments, settings, cases or semantic outcomes. It lists added and removed
metrics, reports evaluation and memo invocation counts separately, and computes deltas for shared metrics.
An intentional internal boundary change requires reviewing the probe anchors and count assertions.
Keep the same harness for both sides or establish a new baseline.

| ID | Input and interpretation |
|---|---|
| D1 | Await loop floor, repeated or increasing assignments and arithmetic controls |
| D2 | Immediate mutable read or write without scheduling |
| D3 | State update, same-value commit suppression and caller-side guard |
| D4 | Reducer dispatch and reducer invocation, including identical commands |
| D5 | Stable, varying or revisited key, consumed or unused result |
| D6 | Total effects, changed effects, optional cleanup |
| D7 | Listener count, repeated or varying snapshot, delivery order and value |
| D8 | Total connections, targets, array rows. Normalize by n. 1024 connections is stress only |
| D9 | Owner creation with wiring, one lookup plus delivery, manual disconnect |
| D10 | Ordinary signals or nested transfer, total accounts and active accounts. Rollback preserves balances |
| D11 | Creation with eager or deferred fixture work, first call, 64 calls, disposal |
| D12 | Paired prod/dev entries with no subscriber, counting or JSON observation |

Each sample constructs a fresh fixture. Setup includes construction and initial activation except for
the measured D9 owner and D11 model. Except for sync- controls the batch awaits each step so scheduled
updates settle. D7 listeners read the snapshot. D7 and D8 timed callbacks check values and order.
Verification and final teardown are outside the batch. D9 and D11 named phases are timed separately.
Heap deltas are noisy allocation indicators affected by GC and exclude setup. They cannot establish retained size.
Production and development files are fingerprinted separately. A second Vite in-memory build
instruments current source for D2–D11. Probe rows contain nested inclusive milliseconds,
.calls counts and .entries checkpoint collection sizes summed across captures. Missing spans were not observed.
Probe overhead, user callbacks and scheduling interact. Do not add nested times or subtract runs for pure function cost.
These fixtures do not measure React, rendering, the public benchmark or Inspector UI.
