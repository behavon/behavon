# behavon-devtools-mcp

English | [한국어](./README.ko.md)

Model Context Protocol (MCP) server and WebSocket bridge host for debugging live and offline **Behavon** runtimes.

## Installation

Remote `ping` and `control` update the listed recording revision and return the latest status in `session`. Updated hosts propagate recording revisions discovered by ping without resending the session inventory. With an older host, query recording status or ping before retrying control; older consumers may require upgrading for list-based revision recovery.

```bash
npm install -D behavon-devtools-mcp
```

Use the same version as `behavon`. Node.js 24 or later is required.

## Features

- **Live WebSocket Bridge Mode**: Connects to running Behavon applications in browsers or Node.js (`connectInspectionBridge` from `"behavon/inspector"`) using on-demand Pull RPC without streaming overhead.
- **Offline JSON Session Mode**: Loads sessions exported via `collector.exportSession()` or the `export_session` tool and reconstructs the full Relationship Graph and bidirectional Causality DAG offline.
- **Multi-Session Isolation**: Tracks multiple concurrent browser tabs, backend services, and offline dumps independently by `sessionId` / `runtimeId` / `sessionLabel`.

## Connecting a Behavon App (Development & QA)

```ts
import { connectInspectionBridge } from "behavon/inspector";

const bridge = connectInspectionBridge({
  mcpHostUrl: "ws://127.0.0.1:9228/?token=my-dev-token",
  sessionLabel: "web-app",
});
```

This server accepts a connection only when the URL carries its token (`?token=`). In the default Streamable HTTP mode, the server prints the full `mcpHostUrl` and Bearer token to stdout; in `--stdio` mode, it writes them to stderr (and the MCP client restarts the server on reconnect). Without `--token` the token changes on every start, so pass a fixed token via `--token` (or `BEHAVON_DEVTOOLS_TOKEN`) and use the same one in both the MCP client and your app.

When `mcpHostUrl` is omitted, `connectInspectionBridge` connects to `ws://127.0.0.1:9228`, which has no token and is refused. The same call also connects to `behavon-devtools-ui` at `uiHostUrl` (default `ws://127.0.0.1:9229`); that server also accepts the connection only with the token in the URL it prints.

When resolved through the `"production"` export condition (`dist/prod/`), or when `process.env.NODE_ENV` is `"production"` (in Node.js, or after a bundler replaces it in a production build), `connectInspectionBridge` opens no socket and the collector it creates records nothing. Without the `"production"` export condition, a bundler that replaces `process.env.NODE_ENV`, or a `process` global, the bridge stays on. To keep the inspector code out of the production bundle, import it only in development, for example inside `if (import.meta.env.DEV)` with a dynamic `import("behavon/inspector")`.

By default the collector serializes Hook states, Inputs, Outputs and actions and sends them to this server. To hide sensitive values, pass `collectorOptions: { captureValues: (value) => ... }` and return a redacted value.

## Registering with an MCP Client

By default, `behavon-devtools-mcp` runs as a local Streamable HTTP MCP server (`http://127.0.0.1:9228/mcp`) sharing port `9228` with the WebSocket bridge (`/`). This works identically whether you run `npx behavon-devtools-mcp` directly or run the bundled MCP sidecar inside `behavon-devtools-app`.

Start the server with a fixed token:

```bash
npx behavon-devtools-mcp --token my-dev-token
```

Then configure your Streamable HTTP MCP client (Claude Code, Cursor, Windsurf, etc.):

```json
{
  "mcpServers": {
    "behavon-devtools": {
      "type": "http",
      "url": "http://127.0.0.1:9228/mcp",
      "headers": {
        "Authorization": "Bearer my-dev-token"
      }
    }
  }
}
```

For stdio-only MCP clients (such as Claude Desktop), pass `--stdio` explicitly:

```json
{
  "mcpServers": {
    "behavon-devtools": {
      "command": "npx",
      "args": ["behavon-devtools-mcp", "--stdio", "--token", "my-dev-token"]
    }
  }
}
```

## Running the MCP Server

```bash
# Default: Streamable HTTP MCP at http://127.0.0.1:9228/mcp + live WS bridge on ws://127.0.0.1:9228
npx behavon-devtools-mcp --token my-dev-token

# Custom port or preloaded offline session file(s)
npx behavon-devtools-mcp --port 9228 --session ./debug-session.json

# Offline-only mode (HTTP /mcp only, no WebSocket listener)
npx behavon-devtools-mcp --no-bridge --session ./debug-session.json

# Stdio transport (opt-in for stdio-only MCP clients)
npx behavon-devtools-mcp --stdio --token my-dev-token
```

| Option | Meaning |
| --- | --- |
| `--http` | Explicit alias for the default Streamable HTTP (`/mcp`) transport |
| `--stdio` | Opt-in stdio transport (`StdioServerTransport`) for stdio-only MCP clients |
| `--host <host>` | Bind host. Default `127.0.0.1`, or `BEHAVON_DEVTOOLS_HOST` (an empty value means the default). An empty `--host` is an error. A non-loopback address opens unencrypted HTTP to that network, so use it only on a trusted network |
| `--port <port>` | Shared HTTP `/mcp` and WebSocket bridge port. Default `9228`, or `BEHAVON_DEVTOOLS_PORT` |
| `--token <token>` | Token (at least 8 characters) used for both HTTP `Authorization: Bearer` / `X-Behavon-Token` auth and PQC `v2` PSK bridge auth (`X25519 + ML-KEM-768 + scrypt + ChaCha20-Poly1305`). Default `BEHAVON_DEVTOOLS_TOKEN`, or a random token on every start |
| `--no-bridge` | Do not open the WebSocket bridge |
| `--session <file>` | Load an exported session file. Repeatable |
| `--session-dir <dir>` | Remote HTTP file tools are disabled by default. Set an existing dedicated directory writable only by trusted operators. Use relative paths, existing subdirectories and new filenames for exports. Omit for unrestricted loopback or stdio use. |
| `--json-ready` | HTTP mode only: emit one JSON ready line to stdout when listening (rejected with `--stdio`) |
| `--exit-on-stdin-eof` | HTTP mode only: shut down cleanly when stdin reaches EOF (rejected with `--stdio`) |
| `--peer-role <off\|host\|consumer>` | Enable PQC v2 remote peering (`behavon-devtools-peer/v2`). Default `off` |
| `--peer-listen <host:port>` | Listen address for `host` (forward `B→A`) or `consumer` (reverse `A→B`). Default port `9230` (plain HTTP rejected with `426`) |
| `--peer-connect <ws://host:port/peer>` | Outbound peer target URL for `consumer` (forward `B→A`) or `host` (reverse `A→B`) |
| `--peer-token <token>` | PQC v2 peer PSK (min 8 chars; falls back to `BEHAVON_DEVTOOLS_PEER_TOKEN`) |
| `--peer-pair` | With `--peer-listen`: print a one-time pairing URI (valid 5 minutes) for the other peer. The listener may start without a token; pairing issues one |
| `--peer-await-pairing` | With `--peer-listen`: start without a stored token and wait for an incoming pairing offer initiated via the local HTTP API (`POST /api/peer/pair/start`) |
| `--peer-advertise <ws://host:port/peer>` | The address put in the pairing URI. Required when listening on all addresses (`0.0.0.0`, `::`) |
| `--peer-pair-uri <uri>` | Pair with the listener in the URI, store the issued key, and connect to it (`host` connects back, `consumer` connects) |
| `--peer-forget` | Delete the stored key for the given `--peer-listen` or `--peer-connect` address and exit |
| `--peer-label <name>` | Optional peer display label shown on remote sessions |
| `--block-after-delayed <n>` | Delayed-kind failures (wrong token, other version, timeout) in a row before an IP goes on the block list (default 3); integer from 1 to 1,000,000 |
| `--block-after-permanent <n>` | Failures of the permanent kind (data not in Behavon's format) before an IP goes on the block list (default 1); integer from 1 to 1,000,000 |
| `--verbose` | Log loaded `--session` offline files to stderr |

Arguments not in this table, and options missing their value, print the argument to stderr and exit with code 1. Pass a value that starts with `--` in the `--opt=value` form (a token can also come from `BEHAVON_DEVTOOLS_TOKEN`).

> **Runtime peer control**: Local endpoints `GET /api/peer/status` and `POST /api/peer/config` (authenticated with the local MCP Bearer token) allow enabling, disabling, or switching peer direction without restarting the server or dropping active MCP/Behavon sessions.

### Pairing instead of a shared token

Instead of choosing and copying a peer token, pair once. The listener opens a one-time offer; the other peer pastes it:

```bash
# Listener (here Machine A, host)
npx behavon-devtools-mcp --peer-role host --peer-listen 0.0.0.0:9230 --peer-pair --peer-advertise ws://<machine-a>:9230/peer
# prints: Pairing URI (valid once, until …): behavon-peer-pair:?url=…&secret=…&exp=…

# Other peer (Machine B, consumer)
npx behavon-devtools-mcp --peer-role consumer --peer-pair-uri 'behavon-peer-pair:?url=…'
```

- The URI carries a 256-bit secret that authenticates the pairing handshake (the same PQC v2 handshake, with the secret as the PSK). Share it only with the other peer, over a channel you trust. It works once, expires after 5 minutes, and five failed handshakes across all IPs revoke it; each failure also counts toward that IP's connection block.
- Over that channel the listener issues a new 256-bit peer key. Both sides then print a six-digit code (`123 456`). Compare the two codes; a different code means someone else answered the offer, so forget the key and pair again.
- The key is stored in `behavon-devtools/peer-keys.json` under the user config folder (`%APPDATA%` on Windows, `~/Library/Application Support` on macOS, `$XDG_CONFIG_HOME` or `~/.config` elsewhere; override with `BEHAVON_DEVTOOLS_CONFIG_DIR`). Later starts with the same `--peer-listen` or `--peer-connect` address use it without `--peer-token`. A `--peer-connect` address without a path (`ws://host:port`, `ws://host:port/`) and one with a `token` query (`ws://host:port/peer?token=…`) count as the same address as its `/peer` form. An address whose dial URL differs, such as `/peer/`, is a different address. Without a stored key the start fails with `No stored peer key for connect ws://host:port/peer. Pass --peer-token or pair again.`, naming the address it looked up. On Unix the file is created with mode `0600`; Windows has no such mode and relies on the profile folder's default ACL.
- `--peer-token` and `BEHAVON_DEVTOOLS_PEER_TOKEN` still take precedence over a stored key. `--peer-forget` deletes a stored key.
- Over the HTTP API (local API token): `POST /api/peer/pair/start` (`{ url?, ttlMs? }`), `POST /api/peer/pair/cancel`, `POST /api/peer/pair/accept` (`{ pairingUri, role: "host" | "consumer", label? }`) and `GET /api/peer/token`. `GET /api/peer/status` shows the offer under `pairing`.

`behavon-devtools-ui` listens on 9229. One `connectInspectionBridge` call connects the app to both (`mcpHostUrl` for this server, `uiHostUrl` for the UI).

## Using it from code

You can start the servers from Node.js code instead of the CLI. Here an HTTP and a stdio MCP server share one session manager. `port: 0` picks a free port, and the addresses go to stderr because stdio MCP uses stdout. Install `@modelcontextprotocol/sdk` yourself.

```ts
import { once } from "node:events";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  createBehavonDevToolsMcpServer,
  createDevToolsMcpHttpServer,
  createDevToolsSessionManager,
} from "behavon-devtools-mcp";

const sessionManager = createDevToolsSessionManager();
const httpServer = createDevToolsMcpHttpServer({ sessionManager, port: 0, token: "my-dev-token" });
const mcp = createBehavonDevToolsMcpServer({ sessionManager, ownsSessionManager: false });

try {
  const { httpUrl, bridgeUrl } = await httpServer.start();
  console.error(httpUrl, bridgeUrl);
  await mcp.mcpServer.connect(new StdioServerTransport());
  await once(process, "SIGINT");
} finally {
  await mcp.close();
  await httpServer.stop();
  await sessionManager.closeAll();
}
```

With a single server, leave `sessionManager` out. The server creates the manager and closes everything in its own `stop()` or `close()`. If you create the manager and pass it in, call `sessionManager.closeAll()` last.

| Closing call | Bridge and live sessions | Offline and directly registered sessions |
| --- | --- | --- |
| HTTP server `stop()`, manager created by the server | Closed | Closed |
| HTTP server `stop()`, manager passed in | Closed | Kept |
| MCP server `close()`, default (including a manager passed in) | Closed | Closed |
| MCP server `close()`, `ownsSessionManager: false` | Kept | Kept |
| `sessionManager.closeAll()` | Closed | Closed |

A manager has one bridge. Stopping any HTTP server that shares the manager closes that bridge, so call `stop()` once no other server needs it.

## Available MCP Tools

| Tool | Purpose |
| --- | --- |
| `list_sessions` | List connected live runtimes, loaded offline sessions, and the bridge URL |
| `select_session` | Switch default target session when debugging multiple runtimes (kept active while connected even when new runtimes connect) |
| `load_offline_session` | Load an exported JSON session file from disk |
| `close_session` | Disconnect a live session or unload an offline session |
| `list_models` | Query active and disposed Model instances |
| `inspect_model` | Lazy deep inspection of one Model's Input, Output, Hooks, Ports, and Observers (supports optional `path` sub-tree extraction) |
| `inspect_machine` | Inspect `useMachine` hooks: current term, registered rules, pure side-effect-free candidate matches (never runs `crl` conditions), and trace entries |
| `inspect_object_handle` | Read-only live inspection of an object behind an `objectId` (`WeakRef`, paginated; never runs getters) |
| `evaluate_object_getter` | Explicitly invoke one getter property on a live `objectId` (may have side effects) |
| `get_relationship_graph` | Static Model relations (`observation`, `port-reference`, 3-party `connection`, `listener`, `rule-input`, `snapshot-channel`, `external-store`) |
| `get_timeline_events` | Filtered Execution Timeline events and drop ranges (`evicted`, `paused`, `filtered`) |
| `get_evaluation_reasons` | Joined Local Causes explaining why a Model evaluated (`commit`, `discard`, `retry`, `error`), with optional `includeDiff` structured diffs |
| `get_diagnostics_summary` | Aggregate performance & problem diagnostics: slowest Models, wasted commits (`outputChanged === false`), errors, retries, duplicate active connections, and top Signal frequencies |
| `get_anomalies` | Experimental. Automatic triage: storms, propagation cascades, wasted or unstable commits, slow work, instance/connection growth, stalled async work, late rejections, calls into disposed Models |
| `get_pending_operations` | Experimental. Unfinished `useFuture` runs, `useResource` opens/closes, open transactions and external operations, with stalled flags |
| `get_failure_context` | Experimental. One failure with the Model state, recent evaluations and diffs, causal chain, surrounding events, related anomalies and a Markdown brief |
| `get_performance_profile` | Experimental. Time by phase: flush and schedule latency, evaluations, Signals/Slots, Effects, transaction locks, async waits, `useMemo` hit rate |
| `get_value_history` | Query one Model's retained commits by `modelId` and `path` (e.g. `output.balance` or `input.stock`). With `where: { op: "<", value: 0 }`, `firstMatch` gives the earliest negative balance even when the row limit excludes it. Check `completeness` and `undecidedCommitCount` for gaps. Large live buffers can pause the app during a query. Use `fromSequence` and `toSequence` to narrow the range. |
| `get_long_term_stats` | Experimental. Streaming $O(1)$-memory long-term execution distributions (`p50/p90/p95/mean/stdDev/max`, top causal spikes), IO waits, and managed-entity leak trends (read-only merge with persisted `behavon-devtools/long-term-stats` runs when `includePersisted` is enabled; a `label` other than the session's reads only that label's runs) |
| `get_signals_and_transactions` | Nested Signal→Slot delivery trees and Transaction records |
| `trace_causality` | Reconstruct Backward ("why did this run?") or Forward ("what did this affect?") Causality DAG |
| `get_recording_status` | Paired peers are read-only unless the app enables `allowPeerControl: true`. Refresh recording state and read `data.recording.revision`. Session lists may be stale. |
| `control_recording` | For manual recording pass the latest `expectedRevision` with each action, including `start` (default `includeValues: true`) and `stop`. Changes affect all tools. Clear requires `sessionId` and `confirmClear: true`. Pause, resume, clear, configure (`maxEvents`, `maxDepth`, experimental `trackDisposedAccess`), or control long-term stats (`startLongTermStats`, `stopLongTermStats`, `resetLongTermStats`, `lightweightCapture`) on a live session |
| `dispatch_signal` | Opt-in (`allowDispatch: true`, `readOnlyHint: false`): invoke an exported Signal on a live Model with JSON args and `devtools-dispatch` cause tagging |
| `export_session` | Save a session snapshot to a JSON file |

When `inspect_model` receives a `path`, its link includes the field path. In Inspector, use ◎ to select a field, then **Copy Agent Context** to share its location. Dynamic keys are part of the path. The link omits the field value. A field outside the current snapshot is marked unavailable.

> **UI Deep Links (`uiPath`)**: `inspect_model`, `get_timeline_events`, `get_evaluation_reasons`, `trace_causality`, `get_diagnostics_summary`, the five experimental diagnostics tools, and `dispatch_signal` include a top-level relative `uiPath` (e.g. `?tab=causality&model=3&op=42&dir=backward`) that opens the exact inspection point in `behavon-devtools-ui` or `behavon-devtools-app` without exposing host ports or auth tokens.

## Available MCP Prompts

| Prompt | Purpose |
| --- | --- |
| `diagnose-error` | Guided workflow to diagnose a Model terminal error or thrown Signal/Slot, starting from `get_failure_context` |
| `trace-unexpected-update` | Guided workflow to trace why a Model re-evaluated unexpectedly and inspect field-level diffs |
| `audit-performance` | Guided workflow to audit anomalies, stalled work, time by phase, slow Models, wasted commits, retry loops, and duplicate connections |

## Available MCP Resources

| Resource URI | Purpose |
| --- | --- |
| `behavon://sessions` | JSON snapshot of connected live sessions, loaded offline sessions, and the bridge endpoint (`{ bridgeEndpoint, sessions }`) |
| `behavon://docs/overview` | Concise reference of Behavon core primitives and recommended DevTools MCP debugging workflow |
| `behavon://docs/hooks` | Mandatory Behavon Hook rules and built-in Hook catalog |

## QA runs

After business completion, compare the screen and model independently with a known expectation. Supplying expected to `inspect_model` requires sessionId and path. Missing, masked or truncated observations are unavailable. Use a stable checkpoint because reads are sequential.

```ts
import { checkQaTarget, compareQaStep, evaluateQaRegression } from "behavon-devtools-mcp";
const result = await checkQaTarget(client, { sessionId, modelId, path: "output.stock", expected: 5 }, readStock);
const diff = compareQaStep(left, right);
const verdict = evaluateQaRegression([result.outcome, diff.comparable ? diff.right.phase : undefined], samplesMs, conditions, baseline);
```

Each side supplies { session, step } and optionally state { key, path, value } observed at that step. Only matching business keys and paths allow scalar comparison. Gaps prevent comparison. Event type order spans the entire interval. includeValuesAtExport describes export time only.

Pass undefined for missing required checks. Encode input, machine, build and instrumentation in conditions. Maintain an approved baseline { approvedId, conditions, minimumSamples, p95Ms, toleranceMs } separately. Given matching conditions and sufficient samples, p95 above the reference plus tolerance signals regression. There is no default or automatic update.
