---
name: behavon-debugging
description: Debug a running Behavon app with the behavon-devtools-mcp tools — errors, unexpected re-evaluations, evaluation storms, stalled async work, leaks after dispose, and slow flushes. Use when a Behavon Model misbehaves and the behavon-devtools MCP server is available, or to set it up.
---

# Debugging Behavon with DevTools MCP

`behavon-devtools-mcp` reads a running Behavon app (or an exported session file) and answers with structured data. Prefer its tools to reading source and guessing: they show what actually ran, in what order, and why.

## Setup

1. Start the server with a fixed token: `npx behavon-devtools-mcp --token <token>`. It serves MCP at `http://127.0.0.1:9228/mcp` (send `Authorization: Bearer <token>`) and the app bridge on the same port.
2. In the app, in development or an explicitly selected QA build: `connectInspectionBridge({ mcpHostUrl: "ws://127.0.0.1:9228/?token=<token>", sessionLabel: "web-app" })` from `behavon/inspector`. Without the token in the URL the server refuses the connection.
3. Call `list_sessions` and, if there are several, `select_session`. For a copied UI context, use its `bridge:<id>` MCP selector. A UI session number is local to that host.
4. Check `get_recording_status` before interpreting history. Manual recording defaults to off. A gap has unknown coverage. If the user wants to record, call `control_recording` with `action: "start"` and the current `data.recording.revision` as `expectedRevision`. Include Event Values (`includeValues`) defaults to on and covers event values only. Refresh the revision before each change. Stop with `action: "stop"`. Controls affect every tool in the session. Paired peers are read-only unless the app explicitly enables peer control.

The bridge sends captured values (state, inputs, outputs, errors). Hide sensitive values with `collectorOptions: { captureValues: ... }`.

## By symptom

| Symptom | Start with | Then |
| --- | --- | --- |
| Not sure what is wrong | `get_anomalies` | `trace_causality` on an incident's `sampleOperationIds` |
| An error, a terminated Model, a thrown Signal | `get_failure_context` (one call: error, state, last evaluations with diffs, causal chain, events around it, a Markdown brief) | `trace_causality` backward from the earliest step if the chain is cut |
| When did a balance first go negative? | `get_value_history` with the Model ID, `path: "output.balance"` and `where: { op: "<", value: 0 }` | Trace backward from `firstMatch.operationId`. Check `completeness` and `undecidedCommitCount` before claiming there was no match. |
| A Model evaluates too often or unexpectedly | `get_anomalies` (`evaluation-storm`, `wasted-evaluation-streak`, `unstable-reference-churn`) | `get_evaluation_reasons` with `includeDiff: true`, then `trace_causality` backward |
| Something never finishes | `get_pending_operations` with `onlyStalled: true` | `trace_causality` from `startedByOperationId` |
| Slow | `get_performance_profile` (flush vs. evaluation, Signals, Effects, transaction locks, async waits, `useMemo` hit rate) | `get_diagnostics_summary` for the slowest Models |
| Rare latency spikes, tail latency, or slow multi-hour leaks | `control_recording` (`action: "startLongTermStats"`, `lightweightCapture: true`), then `get_long_term_stats` (`p50`/`p90`/`p95`/mean/stdDev, IO waits, and managed-entity `slopePerHour` trends merged across runs) | `trace_causality` on an `operationId` from `topSpikes` while it is still in the buffer |
| Instances keep growing, or something keeps running after `dispose()` | `get_anomalies` (`instance-growth`, `connection-growth`) | `control_recording` with `action: "configure"`, `trackDisposedAccess: true`, reproduce, then `get_anomalies` with `ruleIds: ["disposed-operation-access"]` and read `callerStack` in `get_timeline_events`; turn it off afterwards |

`get_anomalies`, `get_pending_operations`, `get_failure_context`, `get_performance_profile` and `get_long_term_stats` are experimental. On an app with an older behavon they report a missing capability; use `get_diagnostics_summary`, `list_models`, `inspect_model` and `get_evaluation_reasons` instead.

## Reading results

- `completeness: "lower-bound"` or `truncated: true` means older events were evicted from the buffer; the real counts may be higher and causes may be missing. Raise `maxEvents` with `control_recording` and reproduce.
- Times are milliseconds on the app's `performance.now()` clock, not wall-clock time.
- An offline session (`load_offline_session`) is read as of its export time.

## Common fixes

| Finding | Usual cause | Fix |
| --- | --- | --- |
| `unstable-reference-churn` | The Model returns a new object or array with equal content on each evaluation; outputs holding an empty object (private fields and Symbol keys serialize as `{}`) or an accessor at any depth cannot be proven equal and are not counted, and a function counts as equal only when it is the same function as in the previous output | `useMemo` with exact dependencies, or return primitives |
| `wasted-evaluation-streak` | Evaluations that end with the same output | Remove the state change that does not change the result, or split the state |
| `connection-growth`, duplicate connections | The same Signal and Slot joined more than once | Let one Model own the connection |
| `disposed-operation-access` | A timer, listener or Promise callback outlives its Model | Clear it in the `useEffect` cleanup, or use `useResource` |
| `stalled-future` | The async function never settles or ignores its `AbortSignal` | Settle it and honour `signal` |
| `stalled-transaction` | A transaction started but never committed or rolled back | Use `transaction.atomic` for a synchronous decision or end every `transaction.start` with `commit` or `rollback` |

The writing rules these fixes rely on are in the `behavon-authoring` skill.
