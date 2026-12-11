/**
 * Embedded documentation resources for `behavon-devtools-mcp`.
 *
 * Stored as TypeScript string constants (not runtime disk reads) so they work
 * identically in npm distributions (`files: ["dist"]`) and Node 24 SEA sidecars.
 */

export const BEHAVON_DOCS_OVERVIEW = `# Behavon Overview

Behavon is a Model-based reactive runtime with deterministic evaluation, explicit Ports (Signals/Slots), Snapshots, atomic Transactions, and Rewrite Machines.

## Core Primitives
- \`createModel(Model, input)\`: Instantiates a Model. Returns a live proxy exposing exported Signals/Snapshots and \`dispose()\`.
- \`createPort(spec)\`: Declares typed Signals (\`SignalType\`), Slots (\`SlotType\`), and Snapshot roots (\`SnapshotType\`).
- \`createId(spec)\`: Creates typed identities for \`useLabelState\` and atomic \`transaction\`.
- \`createMachine(def)\`: Declares a rewrite machine (\`initial\`, \`rules\` built with \`rl\`/\`crl\`, optional \`strategy\`) used inside \`useMachine(type, input, { modules })\`.
- \`transaction.atomic\` / \`transaction.start\` / \`transaction.run\` / \`transaction.commit\` / \`transaction.rollback\`: Locks \`useLabelState\` cells for atomic multi-Model reads and updates.

## Debugging Workflow with DevTools MCP
1. \`list_sessions\` -> identify the session, then call get_recording_status for current coverage. Manual recording defaults to off. Paired peers are read-only unless the app enables allowPeerControl. Empty history is inconclusive. For shared controls pass the returned data.recording.revision as expectedRevision to control_recording.
2. \`get_anomalies\` (experimental) -> automatic triage: storms, cascades, wasted or unstable commits, slow work, instance/connection growth, stalled async work, calls into disposed Models. \`get_pending_operations\` lists unfinished Futures, Resources, transactions and external operations.
3. \`get_failure_context\` (experimental) -> one failure with the Model state, last evaluations with diffs, causal chain, surrounding events, related anomalies and a Markdown brief.
4. \`get_performance_profile\` (experimental), \`get_long_term_stats\` (experimental), and \`get_diagnostics_summary\` -> short-term buffer phase timings vs. multi-hour/multi-day streaming distributions (p50/p90/p95/mean/stdDev/spikes), IO waits, and managed-entity leak trends; slow Models, wasted commits (\`outputChanged: false\`), retries, terminal errors, and duplicate Signal->Slot connections.
5. \`list_models\` & \`inspect_model\` (use \`path\` for targeted fields, and optional scalar \`expected\` with explicit \`bridge:<id>\` \`sessionId\` for QA assertions) -> inspect current Input, Output, Hooks, and Ports.
6. \`get_evaluation_reasons\` (use \`includeDiff: true\`) -> see joined causes and exact field-level diffs. Use \`get_value_history\` for changes to one input or output path and the earliest commit matching a scalar condition. Check completeness and undecidedCommitCount for gaps.
7. \`trace_causality\` (\`backward\` / \`forward\`) -> trace causal chains across Signals, Slots, Transactions, Futures, Resources, and Machines (returns a \`uiPath\` deep link for the DevTools UI).
8. \`inspect_machine\` -> inspect \`useMachine\` current term, registered rules, pure candidate matches (without executing \`crl\` conditions), and trace history.
9. \`dispatch_signal\` (opt-in via \`allowDispatch: true\`) -> invoke an exported Signal on a live Model with JSON args and \`devtools-dispatch\` cause tagging.
10. \`control_recording\` (\`configure\`, experimental \`trackDisposedAccess: true\`) -> record calls into disposed Models with caller stacks when a leak is suspected.
11. QA builds (\`behavon-qa\` export condition): strip dev warnings while retaining full Inspector, \`recordQaMarker(step, phase)\`, \`runQaCheckpoint(checkpoint, check)\`, and \`session.status.build\` (\`mode: "qa"\`, \`appVersion\`, \`appCommit\`).

The experimental tools need a bridge that advertises their capability; on an older behavon they report that and \`get_diagnostics_summary\` remains.
`;

export const BEHAVON_DOCS_HOOKS = `# Behavon Hook Rules & Catalog

## Mandatory Hook Rules
1. Call Hooks only at the top level of a Model function in a fixed, unconditional order (never inside conditionals, loops, or nested callbacks).
2. Keep Model evaluation bodies pure: never mutate external state or invoke side effects during evaluation (use \`useEffect\`, Signals, Slots, or \`useFuture\`/\`useResource\`).
3. Provide complete dependency arrays for \`useMemo\`, \`useCallback\`, and \`useEffect\`.
4. Pass static port/id descriptors to \`useSignal\`, \`useSlot\`, \`useExport\`, and \`useLabelState\`.
5. Never call \`dispose()\` on a Model from inside its own evaluation body.

## Built-in Hooks
- State: \`useState\`, \`useLabelState\`, \`useArrayState\`, \`useReducer\`, \`useMutable\`, \`useSelection\`
- Derivation & Effects: \`useMemo\`, \`useCallback\`, \`useEffect\`
- Composition & Ports: \`useModel\`, \`usePort\`, \`useSignal\`, \`useSlot\`, \`useConnect\`, \`useListen\`, \`useExport\`, \`useSnapshot\`, \`useSyncExternalStore\`
- Async & State Machines: \`useFuture\`, \`useResource\`, \`useMachine\`
- Rules: \`useRules\`
`;
