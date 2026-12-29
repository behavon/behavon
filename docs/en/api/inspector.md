# `behavon/inspector`

Records what Models, Hooks, Signals and Transactions do in a running Behavon, and shows that record to the DevTools hosts (`behavon-devtools-ui`, `behavon-devtools-mcp`). Live inspection is available in development and explicitly selected QA builds.

```ts
import {
  createInspectionCollector,
  createOfflineInspectionCollector,
  connectInspectionBridge,
} from "behavon/inspector"

function createInspectionCollector(options?: {
  inspector?: RuntimeInspector
  autoConnect?: boolean
  appVersion?: string
  appCommit?: string
  maxEvents?: number
  maxDisposedModels?: number
  filter?: (event: InspectionEvent) => boolean
  captureValues?: boolean | InspectionSerializeOptions | ((value: unknown, context: InspectionValueCaptureContext) => unknown)
  trackDisposedAccess?: boolean
}): InspectionCollector

function connectInspectionBridge(options?: {
  mcpHostUrl?: string
  uiHostUrl?: string
  collector?: InspectionCollector
  collectorOptions?: InspectionCollectorOptions
  recordingMode?: "manual" | "on-connect"
  allowPeerControl?: boolean
  runtimeId?: string
  sessionLabel?: string
  viewDefaults?: {
    watch?: readonly { model: string | Model; path: string }[]
    watchSignal?: { model: string | Model; signal: string }
  }
  reconnect?: boolean
  reconnectIntervalMs?: number
  allowDispatch?: boolean
  createSocket?: (url: string) => InspectionBridgeSocket
}): InspectionBridgeClient

function createOfflineInspectionCollector(session: ExportedInspectionSession): InspectionCollector

type InspectionSerializeOptions = {
  maxDepth?: number
  maxEntries?: number
  maxStringLength?: number
  mask?: (key: string | number | undefined, value: unknown) => unknown
}
```

The four packages do this:

| Package | What it does | Where it runs |
| --- | --- | --- |
| `behavon/inspector` | The collector that records activity, and the bridge that shows the record to the hosts | In the same process as Behavon |
| [`behavon-devtools-ui`](../../../packages/devtools-ui/README.md) | The web inspector and a bridge host | A separate Node.js process |
| [`behavon-devtools-mcp`](../../../packages/devtools-mcp/README.md) | An MCP server (Streamable HTTP `/mcp` by default, `--stdio` opt-in) and a bridge host | A separate Node.js process (`npx behavon-devtools-mcp`) or `--stdio` |
| [`behavon-devtools-app`](../../../packages/devtools-app/README.md) | Tauri v2 desktop app bundling the UI and both UI/MCP local bridge sidecars | Standalone executable (Windows, macOS, Linux) |

## QA builds

Enable `behavon-qa` only for QA. It takes precedence over both `production` and `development`. In Node use `node --conditions=behavon-qa app.mjs`. In a QA-only Vite configuration add `"behavon-qa"` to `resolve.conditions`, retaining your existing conditions. Keep the usual core and Inspector imports. Connect from your QA entry point because `import.meta.env.DEV` is false in production mode.

QA disables development warnings and provides the full Inspector including host and peer helpers. Connecting alone does not start recording. Include Event Values defaults to on when starting a recording and can be turned off. Supply only public identifiers in `collectorOptions.appVersion` and `collectorOptions.appCommit`. Look for `build` in session status and exported files. Do not enable the QA condition for ordinary production releases.

## In production builds

`behavon` ships separate builds through `package.json` `exports` conditions (`"behavon-qa"` / `"production"` / `"development"` / `"default"`).

- **Vite production builds & webpack `mode: "production"`**: automatically select the `"production"` condition (`dist/prod/`), stripping dev-only warning branches, strings, and inspector hooks completely from the bundle.
- **esbuild & Rollup**: do not enable `"production"` by default, so they resolve `"default"` (`dist/`). Replacing `process.env.NODE_ENV` with `"production"` turns the inspector off at runtime; to strip dev-only strings from the bundle as well, pass the `"production"` export condition:
  - esbuild: `--conditions=production` (and `--define:process.env.NODE_ENV='"production"'` for `--platform=node`)
  - Rollup: pass `exportConditions: ["production"]` to `@rollup/plugin-node-resolve` (or replace `process.env.NODE_ENV` with `@rollup/plugin-replace`)
- **Node.js & bundler-less browsers**: the `"default"` build reads `process.env.NODE_ENV` once at module load. It turns off when `"production"`, and stays on without throwing when `process` is absent (late mutations to `process.env.NODE_ENV` after `import` are not observed). In Node, `node --conditions=production` selects the `"production"` build directly.

For the production entry or the default entry with `NODE_ENV=production`:

- The runtime reports no activity, so a collector records nothing. `runtimeInspector.enabled` is `false`.
- `connectInspectionBridge` opens no socket and does not connect the collector it creates.
- Offline replay (`createOfflineInspectionCollector`) and `serializeInspectionValue` continue to work.

```js
import { nodeResolve } from "@rollup/plugin-node-resolve"
import replace from "@rollup/plugin-replace"

export default {
  plugins: [
    nodeResolve({ exportConditions: ["production"] }),
    replace({ preventAssignment: true, "process.env.NODE_ENV": JSON.stringify("production") }),
  ],
}
```

To keep the inspector code itself out of the production bundle, load it only in development.

```ts
if (import.meta.env.DEV) {
  const { connectInspectionBridge } = await import("behavon/inspector")
  connectInspectionBridge({
    uiHostUrl: "ws://127.0.0.1:9229/?token=my-dev-token",
    mcpHostUrl: "ws://127.0.0.1:9228/?token=my-dev-token",
    sessionLabel: "my-app",
  })
}
```

## collector

`createInspectionCollector` receives the runtime's activity as events and keeps them in memory.

| Option | Meaning | Default |
| --- | --- | --- |
| `inspector` | Where activity comes from | `runtimeInspector` (this Behavon runtime) |
| `autoConnect` | Whether to start recording at once | `true` |
| `appVersion` | Public application version string recorded in session status and exported `build.appVersion` (at most 128 chars) | none |
| `appCommit` | Public application commit identifier recorded in session status and exported `build.appCommit` (at most 128 chars) | none |
| `maxEvents` | How many events to keep. Past that, the oldest are dropped. `RangeError` unless an integer in `1..100000` | `2000` |
| `maxDisposedModels` | How many disposed Models to keep a record of. `RangeError` unless an integer of 0 or more | `200` |
| `filter` | Events for which it returns `false` or throws are not kept | none |
| `captureValues` | How values are put into events and detail queries. See [Hiding values](#hiding-values) | serialized |
| `trackDisposedAccess` | Experimental. Whether to record calls into disposing or disposed Models as `disposed-access` events | `false` |

Dropped events stay in `getDrops()` as ranges. `kind` is `"evicted"` for overflow, `"paused"` for events dropped while paused, and `"filtered"` for events `filter` rejected (including events on which it threw).

| Member | What it does |
| --- | --- |
| `connect()` / `disconnect()` | Starts or ends recording. Read the state with `connected`. |
| `pause()` / `resume()` | Stops or restarts recording while staying connected. Read the state with `paused`. |
| `clear()` | Deletes what was recorded. |
| `getModels({ includeDisposed })`, `getModel(id)`, `getRecordedModel(id)` | The Model list, the detail of a live Model, the record of a disposed Model |
| `getEvents(filter?)`, `getDrops()`, `getRecordingIntervals()` | Events, dropped ranges, and subscription intervals that retain buffered events |
| `getRelationshipGraph(modelId?)` | Relations between Models (`useModel`, `usePort`, `useConnect`, `useListen`, `useRules` inputs, snapshots, external stores) |
| `getCausalityNode(id)`, `traceBackward(id)`, `traceForward(id)` | Why an operation happened and what it caused |
| `getEvaluationHistory`, `getSignalHistory`, `getTransactionHistory` | History of evaluations, Signal calls and Transactions (all accept optional `{ fromSequence?, toSequence? }`) |
| `getDiagnosticsSummary(options?)` | Full-buffer performance & problems summary (slow/wasted/error/retry Models, duplicate active connections, recursive Signal frequencies) |
| `getFailureContext(options?)`, `getPerformanceProfile(options?)` | Experimental. One failure with its context, and time per phase. See [Failure context and performance profile](#failure-context-and-performance-profile-experimental) |
| `getAnomalies(options?)`, `getPendingOperations(options?)` | Experimental. Deduplicated anomaly incidents and unfinished asynchronous work. See [Anomalies and pending operations](#anomalies-and-pending-operations-experimental) |
| `startLongTermStats(options?)`, `stopLongTermStats()`, `resetLongTermStats()`, `getLongTermStatsStatus()`, `getLongTermStats(options?)` | Experimental. Control and read long-term streaming execution distributions, IO waits, and managed-entity leak trends |
| `getConfig()`, `setConfig({ maxEvents?, maxDepth?, trackDisposedAccess? })` | Reads or updates runtime ring-buffer size (`1..100000`), serialization depth (`1..32`), and disposed-access tracking (rejected on offline collectors; preserves `captureValues: false` and `mask`) |
| `getHookSites(id)` | Returns per-Hook call stacks or resolved variable names (`ModelHookSites`) for a Model. Advertised via the `hook-sites-v1` bridge capability and exposed through the `getHookSites` query. Disposed sites follow disposed-Model retention (`maxDisposedModels`). Disposal with zero retention, while paused, filtered out, or disconnected retains no sites; reconnecting does not restore them. |
| `exportSession()` | Exports the record as a value that can be saved to a file. See [Offline format](#offline-format) |

A `useListen` connection appears as a `listener` relation and a bound `useRules` input as a `rule-input` relation. An input bound to `null` has no relation. In a Model's detail `useRules` is a `rules` Hook with its bound Signals, the Facts of each rule, its decisions and its clock. Items of take and window hold only the first Signal argument.

Listener calls are recorded as `listener-delivered`, `listener-returned` and `listener-thrown` events. Rules record a Fact load as `rule-facts-loaded`, `ask` as `rule-asked`, `decide` as `rule-decided`, and a replaced Signal or clock as `rule-bindings-changed`. In `getSignalHistory`, `kind` (`"slot"` or `"listener"`) tells the `deliveries` apart. A bridge that provides this data advertises `rules-v1` in `hello.capabilities`.

## Hiding values

By default the collector serializes values such as Hook states, Inputs, Outputs and actions into what it keeps, and the bridge sends them to the hosts. Hide sensitive values with `captureValues`.

| `captureValues` | Behavior |
| --- | --- |
| omitted, `true` | Serializes with the default limits. Past depth 6, 100 entries or 4096 characters, the rest is cut and marked. |
| an object | Serializes with those limits. `mask(key, value)` is called for each value (each property of an object), and what it returns is kept instead. |
| a function | Called as `(value, context)` for each value, and what it returns is kept. `context` provides `{ maxDepth, serialize }` so you can delegate remaining values to the built-in serializer with the current depth limit. Pass `(value) => value` if in-process code needs raw unserialized references. |
| `false` | Omits user values, replacing them with `{ __behavonInspect__: "Omitted" }`. Applies to events, `inspectModel`, and `exportSession()`. |

Where it applies:

- Values in the events the collector keeps: a Model's first Input, evaluation Inputs and Outputs, committed Inputs and Outputs, values of state and Input change requests, Signal, Slot and Listener arguments, arguments and results of rule `ask` and `decide` calls, errors, snapshot values, previous and next values in Transactions, values of `useFuture` and `useResource` transitions, actions, and data of external operations.
- The Input, Output, Hook values (Fact values and fold state of rules included) and snapshot values a host gets when it queries a Model's detail (`inspectModel`).
- The details of live Models that `exportSession()` includes.
- The entry values and the result of an evaluated getter when a host expands a live value (`inspectObject`).
- The error returned when a Signal call requested by a host (`dispatchSignal`) fails.

Structure such as Model and Hook names, Hook call-site stacks and script URLs, Signal names, names of rules, Facts and decisions, ids and times is not hidden. For an event of a type the collector does not know, only the common fields without values are kept. Sessions exported through `devtools-ui` (`ExportedInspectionSession.hookNames`) store only resolved Hook variable names — never local file paths or raw stack traces.

For live desktop navigation the UI server resolves call stacks and source maps into `getHookSites` result entries in `locations`, indexed by Hook. Each entry gives a file and one-based line and column, or `null` if unavailable. Web app paths are relative to the project folder selected for the given `origin`. Value masking does not remove user names from paths.

If the first Model construction fails after capturing only some Hook sites, the next successful construction of the same function fills missing sites. Internal slots of composite Hooks may use `null` instead of a separate call site. Offline sessions preserve their recorded `hookNames`.

The Causality UI prioritizes Hook names referenced by graph nodes, events and causes, including operations outside the recent 400-event tail. Live and offline snapshots retain the session/runtime cache and fetch at most 32 uncached Models per snapshot; Models beyond that limit or without retained names may show only Hook indices.

A value that throws while it is read (a Proxy trap or an accessor that throws), and a value on which the collector's `mask` or `captureValues` function throws, is recorded as `{ __behavonInspect__: "Unreadable" }`, and the values around it are serialized as usual. Map, Set, Date and RegExp are read through their built-in behavior, so methods and accessors overridden by a subclass do not run, and when `name` or `message` of an Error is an accessor that field takes its default (`"Error"`, `""`) and `stack` is left out. `__behavonInspect__` and `__behavonTruncatedKeys__` are names the serialized format uses, so a user key with the same name is read as that marker. The value of an own `__proto__` key is not recorded; the key is counted in the number of hidden keys (`__behavonTruncatedKeys__`).

A TypedArray (including TypedArray state of `useArrayState`) is serialized as `{ __behavonInspect__: "TypedArray", type, length, items, truncated? }` (`InspectionTypedArrayValue`). `type` is the element type such as `"Float32Array"`, `length` is the full length of the view, and `items` holds the leading elements up to the entry limit. Only the view's indices are read, so buffer contents outside a subview are never included. `truncated: true` marks cut elements; at the depth limit only `type` and `length` are kept, without `items`. `diffInspectionValues` and `lookupInspectionPath` treat the elements of `items` as `path[index]`.

### Object identity IDs (`objectIds`) and live handle inspection (`inspectObject`)

- In default serialization mode, events and `inspectModel` snapshots include an `objectIds` side-table (path → `WeakMap`-backed numeric ID) so you can compare object/array/function identity within the same `runtimeId`. Values replaced by `mask` or omitted by `captureValues: false` do not receive IDs.
- In a live session, `inspectObject` (MCP tool `inspect_object_handle`, or clicking `#id` in DevTools UI) inspects the **current live state** behind an `objectId` with pagination (`offset`/`limit`, depth 1).
- For an ordinary object, the default query lists only enumerable own properties with string keys in `entries`. A property missing from the list may still exist. These options widen the query; all three default to `false`. MCP `inspect_object_handle` accepts arguments with the same names.
  - `includeNonEnumerable`: adds non-enumerable own properties (`enumerable: false`).
  - `includeSymbols`: adds own properties with Symbol keys (`isSymbol: true`), including non-enumerable ones.
  - `includePrototype`: leaves `entries` unchanged and puts the prototype's `tag` and `objectId` in the result's `prototype`. To see properties that live on the prototype, such as class methods and getters, query that `objectId` with `includeNonEnumerable: true`.
- Arrays, TypedArrays, `Map`s and `Set`s list only their elements, so `includeNonEnumerable` and `includeSymbols` add nothing to `entries`.
- `limit` defaults to 50 and is at most 200. `inspectObject` changes a `limit` below 1 to 1, one above 200 to 200, and a negative `offset` to 0, and reports the values it used in the result's `offset` and `limit`. The MCP tool rejects arguments outside these ranges with an error. `totalCount` is the total number of entries under the chosen options; while `hasMore` is `true`, advance `offset` by `limit` to continue.
- Handles are backed by `WeakRef` + `FinalizationRegistry` so they never retain objects against GC (collected targets return `{ found: false, reason: "expired" }`). Getters are never invoked automatically; pass `evaluateGetterKey` (in MCP, the separate `evaluate_object_getter` tool) to evaluate a single getter explicitly (be mindful of side effects). Disabled for `captureValues: false`, offline sessions, and production builds (`dist/prod/`).

## bridge

`connectInspectionBridge` keeps one collector and opens one WebSocket to each of the two hosts.

| Option | Meaning | Default |
| --- | --- | --- |
| `mcpHostUrl` | Bridge address of `behavon-devtools-mcp` | `ws://127.0.0.1:9228` |
| `uiHostUrl` | Bridge address of `behavon-devtools-ui` | `ws://127.0.0.1:9229` |
| `collector` | The collector to use. If given, `close()` does not disconnect it. | a new one |
| `collectorOptions` | Options for the new collector when `collector` is not given | none |
| `recordingMode` | How a bridge-owned collector starts recording (`"manual"` waits for Start Recording from a host; `"on-connect"` records from first host connect until last disconnect) | `"manual"` |
| `allowPeerControl` | Allow paired remote PQC peers to control recording, close the session, and run explicit getter evaluations on this session | `false` |
| `runtimeId` | Runtime id reported to the hosts | `runtimeInspector.runtimeId` |
| `sessionLabel` | Name shown in the hosts | none |
| `viewDefaults` | Watch paths and one Watch Signal for Timeline | none |
| `reconnect` | Whether to connect again after a connection closes or fails | `false` |
| `reconnectIntervalMs` | How long to wait before connecting again | `2000` |
| `allowDispatch` | Opt-in: allow DevTools UI / MCP to invoke exported Signals on active live Models (`dispatchSignal`) | `false` |
| `createSocket` | Function that creates a socket | the global `WebSocket` |

The returned object exposes `mcpHostUrl`, `uiHostUrl`, `runtimeId`, `sessionLabel`, `collector`, `connected` and `close()`. A connected host can inspect current Models before recording. A bridge-owned collector defaults to manual recording. To restore recording from the first host connection until the last disconnect, pass `recordingMode: "on-connect"`. Pass `collectorOptions: { autoConnect: true }` to record before any host connects. The application manages the subscription of an injected collector.

To open an MCP `uiPath` use Open shared location in the web or desktop command palette. For the reverse direction, pass the `bridge:<id>` from Copy Agent Context as the MCP `sessionId`. For a single timeline event set `fromSequence` and `toSequence` to that same number in `get_timeline_events`. A bridge ID carries no credentials. Older links and offline files cannot guarantee the same live target.

Paired remote peers have read-only access by default. Setting `allowPeerControl: true` in the target application allows recording controls, session closure and explicit getter evaluation for that session. Signal dispatch also requires `allowDispatch: true`. Direct UI and MCP connections retain their shared controls. Update both hosts to enforce this policy.

Start Recording in the web or desktop UI affects all tools in the session. Include Event Values defaults to on. Turning it off omits values in new events and preserves application masking. Events already recorded, Model detail queries and `modelInspections` in exports are unaffected; only the application's `captureValues` hides those values. `recording.includeValues` in exports likewise describes event values only. Pause keeps the subscription. Stop Recording ends the subscription and any active long-term statistics. Manual recording also ends when the last host disconnects. Live Poll and anomaly watch default to off. With Live Poll on, each poll reads the Model list again (polling stops on the Relationship Graph and Problems / Performance tabs). A tab change does not read the Model list again, so with Live Poll off, use Refresh to update it. Gaps have unknown event counts. Exported `recording` describes the latest state. `recordingIntervals` contains each retained interval as [number, first sequence, last sequence, start time, stop time]. A null stop time means the interval was still open at export. Coverage is unknown in older files without this field.

### Tokens and post-quantum (PQC) transport (`behavon-devtools-bridge/v2`)

Both hosts accept only connections whose address carries their token (`?token=...`, **at least 8 characters**). A host generates a new 32-character random token every time it starts and prints the address with the token. The default addresses carry no token, so they are refused as they are. Pass an absolute address with its scheme, such as `ws://127.0.0.1:9229/?token=...`. A relative address such as `/bridge?token=...` has no base to resolve against, so `connectInspectionBridge` warns once and does not connect to that host.

- **Transport encryption**: `connectInspectionBridge` strips `?token=` from the WebSocket Upgrade URL and never sends the raw token or an unsalted hash on the wire (servers reject any Upgrade URL carrying `?token=`). Both `ws://` (default) and `wss://` (optional, e.g. behind a TLS reverse proxy) are supported. Immediately on connect, both sides complete a mutually authenticated **X25519 + ML-KEM-768 (FIPS 203)** hybrid key exchange bound to the PSK via **per-handshake 32-byte salted `scrypt`**, then encrypt every `hello`, request, and response frame with **ChaCha20-Poly1305** using directional keys and monotonic 64-bit counter nonces. Unauthenticated handshakes are protected by concurrent pending limits and per-IP connection blocking. Before authentication a frame over 64 KiB is refused and the socket closed with 1009; authenticated connections accept frames up to 32 MiB. If the bytes received before authentication pass 129 KiB in total, the socket is dropped at once without waiting for the frame to end.
- **Production builds and offline files**: PQC crypto code is inlined only into `dist/inspector.js`, `dist/dev/inspector.js`, and `dist/qa/inspector.js` (0 bytes in `dist/prod/`). Offline JSON files (`exportSession`) are outside the transport encryption scope.

```ts
connectInspectionBridge({
  mcpHostUrl: "ws://127.0.0.1:9228/?token=my-dev-token",
  uiHostUrl: "ws://127.0.0.1:9229/?token=my-dev-token",
  sessionLabel: "my-app",
  viewDefaults: {
    watch: [{ model: "Cart", path: "output.total" }],
    watchSignal: { model: "Cart", signal: "checkout" },
  },
})
```

### Setting Watch defaults in code

`viewDefaults.watch` adds paths to every Model with a matching name. Supply up to 50 entries, with paths up to 512 characters and Model and Signal names up to 200 characters each. Pass the Model function itself to match its runtime name even after minification. Unnamed functions match `AnonymousModel`. Keep the connection inside the `if (import.meta.env.DEV)` dynamic import block above to exclude the declarations and function references from production builds.

A manual path and a declared path appear only once. Removing a declared path hides it for that instance across refreshes and reconnects until you reopen the UI. Timeline selects one `watchSignal` on the first active matching Model. Selecting or clearing a Signal manually takes precedence.

The option never switches tabs, starts recording or dispatches Signals. The UI reads `getViewDefaults` on connections advertising `view-defaults-v1`. Connections without declarations and offline or in-process collectors return `{ viewDefaults: null }`.

### Connection lifetime

- When a connection opens, Behavon sends a `hello` with the runtime id, `sessionLabel` and collector status.
- After that the host asks and Behavon answers. Behavon does not push events on its own. A host can pause (`pause`), resume (`resume`), clear (`clear`), and update buffer/depth policy (`configure`) on the collector.
- When an answer would exceed the frame limit (32 MiB), Behavon answers only that query with an error and keeps the connection. The error message gives the answer size, the limit, and the arguments to reduce (`maxEntries`, `maxStringLength`, `maxDepth`).
- The two connections are independent. One connects even if the other host is not running.
- A failed connection, a send error, or a missing global `WebSocket` does not throw into Behavon. With `reconnect: true` it connects again after `reconnectIntervalMs`. It does not connect again when the URL has no `?token=` or one shorter than 8 characters, when the host rejects the token, or when the host fails to prove it holds the same token. A connection that was authenticated and then dropped on a transport error is connected again.
- `close()` closes both sockets and stops reconnecting. If the bridge created the collector, recording ends too.

### When versions differ

If Behavon and a host speak different bridge protocol versions, neither can read the other's messages. Both sides then say so.

- Behavon prints one `console.warn` per host with the host's address and both versions. It then closes the connection to that host and does not try again, even with `reconnect: true`. After the versions match, restart the app or call `connectInspectionBridge` again to reach that host. Connections to other hosts are unaffected.
- The host records both versions on that session and counts the connection as one failure of the delayed kind ([Connection blocking and the connection log](#connection-blocking-and-the-connection-log)). The UI shows a warning bar and "protocol mismatch" in the session list, and queries to that session from the UI or MCP fail with an error naming both versions.
- If the `protocol` the other side sends does not have the form `behavon-devtools-bridge/v<number>`, the host treats it as not Behavon: it keeps no session, closes the socket at once (1008), and counts one failure of the permanent kind. A first message that is not a JSON object is treated the same. The received value is neither stored nor sent back.

### Connection blocking and the connection log

`behavon-devtools-ui` and `behavon-devtools-mcp` count connections that fail before authentication, on the bridge port and the peer port, per IP. The Origin header does not tell callers apart.

- Permanent kind: something Behavon never sends. A first message not in Behavon's format, and going over the pre-authentication frame limit (64 KiB) or total (129 KiB). By default one of them puts the IP in the block list.
- Delayed kind: Behavon's format, but a failed connection. Another protocol version, a wrong token, and a handshake timeout. Each one blocks the IP for a while (60 seconds the first time, 10 minutes the next), answered with `429`. By default three in a row put the IP in the block list. One authenticated connection from that IP starts the count again.
- The block list is `behavon-devtools/blocked-ips.txt` in the user config folder (`BEHAVON_DEVTOOLS_CONFIG_DIR`, otherwise `%APPDATA%`, `~/Library/Application Support`, `$XDG_CONFIG_HOME` or `~/.config`), one IP per line. Upgrades from a listed IP are refused with `403` and not logged. Deleting the line lifts the block. Every app on the same PC is `127.0.0.1`, so a block on a local port stops every app on that PC.
- Both counts are set with the CLI flags `--block-after-delayed <n>` and `--block-after-permanent <n>`, and in the Devtools app's settings window.
- Each refused connection is written as one line to `connection-log.jsonl` in the same folder: time, port, IP, Origin, reason, the first 128 characters of what the other side sent and its length, and a count. The same refusal repeated within 60 seconds is folded into one line with its count. Past 1 MiB the file is moved to `connection-log.1.jsonl` and a new one is started.
- While an authenticated remote connection is open, the peer port refuses new connections with `503`, and takes them again once it closes. A connection that died without an answer frees its place when the keepalive finds it dead.
- The side dialing a peer port keeps dialing when it is refused with `403`, `429` or `503`, and puts the reason in an English sentence in the peer status `lastError`. A close with 1008 before authentication stops the dialing, except when the reason is a handshake timeout.

Install versions of `behavon` and the DevTools packages that use the same protocol, then start the app again to connect. The warning and the error text say the same.

## Running the hosts

**Node.js 24 or later** is required to run the DevTools host packages (`behavon-devtools-ui`, `behavon-devtools-mcp`).

The UI host opens the screen and the bridge on the same port (9229 by default).

```sh
npx behavon-devtools-ui --token my-dev-token
```

By default, `behavon-devtools-mcp` runs as a local Streamable HTTP MCP server at `http://127.0.0.1:9228/mcp` sharing port `9228` with the WebSocket bridge (`/`). Set the token with `--token` or `BEHAVON_DEVTOOLS_TOKEN`, then register the HTTP endpoint in your MCP client (or pass `--stdio` for stdio-only clients such as Claude Desktop):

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

### Remote PQC v2 Peering (4-Stage Architecture)

For remote debugging across machines without exposing plaintext HTTP or managing TLS certificates, connect Machine A DevTools (where the Behavon app runs) and Machine B DevTools (developer PC / AI agent) over `behavon-devtools-peer/v2` (`X25519 + ML-KEM-768 + salted scrypt PSK + ChaCha20-Poly1305`):

> `[Machine A] Behavon App ─(127.0.0.1 WS)─► DevTools A ══(PQC v2 /peer)══► DevTools B ─(127.0.0.1 /api, /mcp)─► UI / AI Agent [Machine B]`

- Both forward (`B → A`, Host listens on default `9231`/`9230`) and reverse (`A → B`, Consumer listens when Machine A is behind NAT/firewall) connections are supported.
- Standalone `behavon-devtools-ui` / `behavon-devtools-mcp` (`--peer-role`, `--peer-listen`, `--peer-connect`, `--peer-token`, `--peer-label`) and `behavon-devtools-app` (`Settings → Remote Peer (PQC v2)`) speak the exact same protocol and interoperate freely.
- Instead of a shared token, a listener can pair: it opens a one-time URI with a 256-bit secret (`--peer-pair`, or **Start Pairing** in the app), the other peer pastes it (`--peer-pair-uri`, or **Pair**), and the listener issues a 256-bit peer key over the authenticated channel. Both sides show a six-digit code to compare. The packages' READMEs describe the flags, where the key is stored, and how to forget it.
- Local UI, local MCP, remote UI peer, and remote MCP peer each use independent tokens (min 8 characters), and external peer ports reject non-WebSocket HTTP requests with `426 Upgrade Required`.
- A remote query is not cut off while its answer is still crossing; it fails only when nothing at all arrives for 5 seconds (`requestTimeoutMs`) plus 1 second. Peers ping each other every 15 seconds, and a link is dropped and dialed again only after two intervals in a row with nothing received. Bytes of a large answer still arriving count as received.

Both hosts take `--port` to change the port. If you change it, set `mcpHostUrl` or `uiHostUrl` to the same address. The other options are in each package's README.

## Offline format

`exportSession()` returns an `ExportedInspectionSession` that can be saved as JSON.

| Field | Meaning |
| --- | --- |
| `schemaVersion` | Exported session schema version (`INSPECTION_SESSION_SCHEMA_VERSION`) |
| `recording` | The latest recording state at export (`InspectionRecordingStatus`). Holds `state` (`"off"`, `"recording"`, `"paused"`, `"stopped"`), `includeValues`, `interval`, `revision`, `changedAt`, `source`, and `startedAt`, `stoppedAt`, `clearedAt` when they exist. Missing in older files. |
| `recordingIntervals` | The subscription intervals that still have events in the buffer. Each is `[number, first sequence, last sequence, start time, stop time]`, and a `null` stop time means the interval was still open at export. Times are runtime timestamps. Missing in older files. |
| `valuesTransformed` | `true` if the Collector changed recorded values with `mask` or a `captureValues` function, otherwise `false`. Missing in older files, where this is unknown. |
| `build` | The build kind of the Behavon that recorded it, `mode` (`"default"`, `"dev"`, `"prod"`, `"qa"`), its `version`, and `appVersion` and `appCommit` when set in the collector options (`InspectionBuildInfo`). Missing in older files. |
| `runtimeId` | The runtime that recorded it |
| `exportedAt` | When it was exported |
| `models` | Recorded Models, including disposed ones |
| `relations` | Relations between Models |
| `events` | The kept events |
| `drops` | Ranges of dropped events |
| `modelInspections` | Details of the Models that were live, with `captureValues` applied |
| `hookNames` | Optional map from Model ID strings to Hook-ordered `readonly (string \| null)[]` names resolved by the UI. Unknown names are `null`. Contains no local paths or call stacks; absent in older files. |
| `longTermStats` | Optional long-term execution distribution and leak-trend report (`LongTermStatsReport`) captured at export time. Unlike the default `limit` of `getLongTermStats()`, it holds every series of each category (at most 512 keys and the `(overflow)` buckets: one per category, and up to three in `io`, one per kind). |

`createOfflineInspectionCollector(session)` reads an exported record back and lets you query it the same way as a collector. It does not attach to a live runtime, so `connect()` does nothing and `exportSession()` returns the record it was given. It throws `TypeError` if the record does not match the format: `session.events` is not an array, `schemaVersion` is present but is not an integer from 1 to the current version, `valuesTransformed` is present but is not a boolean, `models`, `relations`, or `drops` is present but is not an array, or an element of `events` or `models` is not an object or has a field of the wrong type. Records without `schemaVersion` are read as older files.

The UI host reads the same file with the **Import JSON** button or `--offline <file>`, and the MCP host with `--session <file>`.

## Example

```ts
import { createInspectionCollector, createOfflineInspectionCollector } from "behavon/inspector"

const collector = createInspectionCollector({
  captureValues: {
    mask: (key, value) => (key === "password" ? "[hidden]" : value),
  },
})

const Login = (initial: { user: string; password: string }) => {
  const [form] = Behavon.useState(initial)
  return form.user
}

const login = Behavon.createModel(Login, { user: "kim", password: "hunter2" })

const session = JSON.parse(JSON.stringify(collector.exportSession()))
// The exported record has no "hunter2" and has "[hidden]"
collector.disconnect()

const replay = createOfflineInspectionCollector(session)
// replay.getModels() has the Login Model
```

## Example 2. Checking refund completion

Use a new `runId` for each run and increment `attempt` on each retry of the same step. Pass the function that waits for the refund result. It should stop waiting when the checkpoint’s signal aborts.

```ts
import { runQaCheckpoint } from "behavon/inspector"

function checkRefund(
  attempt: number,
  waitForRefund: (signal: AbortSignal) => Promise<boolean | undefined>,
  signal?: AbortSignal,
) {
  return runQaCheckpoint({
    scenarioId: "checkout", inputVersion: "v1", runId: "run-42",
    stepId: "refund", attempt, timeoutMs: 3000, signal,
  }, waitForRefund)
}
```

For example, `await checkRefund(1, waitForRefund)` maps the observer’s `true`, `false` and `undefined` to `passed`, `failed` and `unavailable`, respectively. Exceptions propagate. With the Inspector disabled, the checkpoint returns `unavailable` without calling the observer.

With the Inspector enabled, `timeoutMs` must be an integer from 1 through 2,147,483,647 or the call rejects with a `RangeError`. An already aborted signal returns `cancelled` without invoking the observer. During the wait, cancellation returns `cancelled` and expiry returns `timeout`. Both abort the signal passed to the observer.

Each of the four identifiers must contain a non-whitespace character. Use a positive safe integer for `attempt`. Invalid markers raise a `TypeError`. To see the result in the timeline, start recording first and look for `behavon.qa` events. The checkpoint never starts recording.

## Diagnostics, Diff, Path Lookup, Runtime Config, and Opt-in Dispatch

### Value comparison and evaluation history

- `diffInspectionValues(before, after, options?)`: Computes `added` / `removed` / `changed` entries on serialized snapshots.
  - Treats `__behavonInspect__` sentinels and `__behavonTruncatedKeys__` atomically. Map and Set sentinels are compared by serialized content as one entry at that path. Comparing cut sentinels sets `partial: true`.
  - `maxEntries` defaults to 200. A `NaN` `maxEntries` or `maxDepth` behaves as if omitted.
  - `basePath` (default: empty string) is a prefix for each result `path`. Comparing `{ a: 1, b: [1, 2] }` with `{ a: 1, b: [1, 3] }` reports the change at `b[1]` by default and at `output.b[1]` with `basePath: "output"`. It is not a filter that selects what to compare: with `basePath: "b"` the whole values are still compared and only the path becomes `b.b[1]`.
- `collector.getEvaluationHistory(options?)`: Filters by `fromSequence`/`toSequence`. `EvaluationRecord.previousOutput` is preserved from `model-committed` events. A `NaN` query `limit` uses the default.
- Bridge RPC `getEvaluationHistory` and MCP `get_evaluation_reasons` accept `includeDiff: true` to request additional diffs. Omitting it skips those diffs. This is separate from the core query options.

### Path lookup

- `lookupInspectionPath(root, path)`: Extracts a nested value by dot/index/quoted-key path (e.g. `output["a.b"][0]`, `hooks[0].value.count`), blocking prototype keys (`__proto__`, `constructor`, `prototype`) and reporting `omitted: true` when `captureValues: false`. Also available via `inspectModel({ modelId, path })`.

### Diagnostics and runtime config

- `collector.getDiagnosticsSummary(options?)`: Aggregates full-buffer performance and health metrics: slowest Models, wasted commits (`outputChanged === false`), retries, evaluation errors, duplicate active/manual Signal→Slot connections, and recursive Signal invocation frequencies (with `truncated` / `droppedEventCount` flags).
- `collector.getConfig()`: Reads the current runtime config.
- `collector.setConfig({ maxEvents?, maxDepth?, trackDisposedAccess? })`: Updates ring-buffer capacity and capture depth. Shrinking `maxEvents` immediately evicts oldest events. Preserves `captureValues: false` and custom `mask` functions; offline collectors reject changes.

### Opt-in Signal dispatch

- `connectInspectionBridge({ allowDispatch: true })`: Opt-in (default `false`) flag that advertises `"dispatch-signal"` in `hello.capabilities` and enables `dispatchSignal` / MCP `dispatch_signal` for **exported Signals on active live Models only**.
- `dispatchSignal`: Dispatches are wrapped in `withInspectionReason("devtools-dispatch", ...)` and return the exact outer `operationId` (preserving `operationId` and serialized error if the Signal throws). All dispatch code is stripped from `dist/prod/`.

## Finding the first matching commit

In Devtools, add an input or output path to Watch, open **History**, choose an operator and enter a JSON value. Select a commit number to trace its cause. String previews show up to 200 characters. Comparisons use the full recorded string when available.

To find the first recorded negative balance, query a live or offline collector with a Model ID from that session.

```ts
const history = executeInspectionQuery(collector, "getValueHistory", {
  modelId: 1,
  path: "output.balance",
  where: { op: "<", value: 0 },
  order: "newest",
  limit: 20,
})
```

Use `input` or `output` paths (up to 512 characters). Hook snapshots are unavailable per commit. The optional `where` accepts `<`, `<=`, `>`, `>=`, `==` or `!=` and a scalar JSON value. Comparisons never coerce types.

`rows` shows changes, including changes that fail the condition. `firstMatch` checks every retained commit in the inclusive `fromSequence`–`toSequence` range, even when the value stayed the same. The default is 200 rows in oldest-first order, with a maximum of 2,000. Changing the order or limit preserves the earliest match. Use its `operationId` to trace the cause. For a path that holds an array, object, or other container, a row can appear even though nothing changed, when the record cannot show that the value equals the previous commit. This happens when it contains a value cut by a serialization limit, a getter, a value that could not be read (`Unreadable`), or a function not known to be the same one as in the previous commit. A row whose value contains a cut part has the status `cut`.

Check `completeness` and `undecidedCommitCount` before ruling out a match. A missing key (`missing`) differs from a serialization limit (`cut`). Gaps, omitted values and unsupported comparisons can leave earlier matches unknown. The MCP tool is `get_value_history` and the bridge capability is `value-history-v1`.

Serialization records `undefined` as `{ __behavonInspect__: "Undefined" }` and an array hole as `{ __behavonInspect__: "Hole" }`, preserving both through JSON export. Value history treats an undefined value as `unsupported`, suppresses unchanged duplicates, and never matches it to `null`; a hole is `missing`. Older JSON exports that lost undefined properties or converted array entries to `null` cannot be restored. Merged drop ranges refresh analysis and history completeness counts even when no new event is retained.

`completeness.complete` is `true` only when the retained recording covers the Model from its creation to the query without gaps. For an offline session the end is the export. Giving `fromSequence` or `toSequence` does not narrow it: it is still judged over the whole record, and with `where`, `undecidedCommitCount` tells whether every retained commit in the range was decided. It is `false` in these cases.

- The Model was created before `connect()`, or `clear()` removed its creation record
- The query runs while recording is stopped by `disconnect()` or `pause()`, or the session was exported in that state
- Recording was stopped and started again, so the retained recording is not one continuous interval
- Events were evicted from the buffer or left out by a filter or `pause()`
- Values were not captured, the Collector changes values with `mask` or a `captureValues` function, or a value was cut or not comparable
- An offline session was opened from an older file without the `valuesTransformed` field, so whether values were changed is unknown

In a session exported by a Collector that changes values, conditions are not evaluated, as in a live query, and those commits count toward `undecidedCommitCount`.

When no commit matched, Watch History in the DevTools UI shows `No match` if `complete` is `true` and `undecidedCommitCount` is 0, and `Match unknown` otherwise.

Watch History displays up to 200 changes per page in oldest-first order. **Next page** queries from the last displayed sequence plus one; **First page** and **Apply** restart at the beginning with the current condition. Each page replaces the previous page without preloading or accumulating history. The displayed sequence range and truncation describe the current page; recording gaps and omitted values remain separate notices. Changing the session, Model or watched path resets history, and late responses cannot replace the current result. Changing the session or runtime also clears Inspector Diff, Signal drafts/results and live drawers; ordinary polling preserves Diff.

## Anomalies and pending operations (experimental)

These queries are experimental: their result types may change before they are stable. Both are computed from the collector's buffer when called, so they add no work while events are recorded. A result is reused until the buffer changes or 100 ms pass.

`collector.getAnomalies(options?)` returns an `AnomaliesReport` whose `incidents` are `AnomalyIncident`s: occurrences of one rule on one target, merged while they are at most `cooldownMergeMs` apart.

| Rule | Reported when (default threshold) | `thresholds` keys and defaults |
| --- | --- | --- |
| `evaluation-storm` | One Model is evaluated 25 times within 1000 ms (critical at 60) | `evaluationStormCount` 25, `evaluationStormCriticalCount` 60 |
| `flush-storm` | 45 flushes within 1000 ms (critical at 90) | `flushStormCount` 45 (critical at twice this value) |
| `signal-storm` | One Signal of one Model is invoked 25 times within 1000 ms | `signalStormCount` 25 |
| `snapshot-churn` | One snapshot path is published 25 times within 1000 ms; the summary counts publications without subscribers | `snapshotChurnCount` 25 |
| `propagation-cascade` | One root operation reaches a forward causal depth of 12 or 20 Models (the last 50 root operations are checked) | `propagationDepth` 12, `propagationModelCount` 20 |
| `wasted-evaluation-streak` | 8 consecutive commits without an output change (warning at 32) | `wastedStreakCount` 8 (warning at four times this value) |
| `unstable-reference-churn` | 3 consecutive commits whose output is a new reference with equal content. Values that were omitted or cut by the capture limits never count, since equality cannot be proven. Neither do outputs holding, at any depth, an empty object (private fields and Symbol keys serialize as `{}`), an accessor, `Unreadable`, or a `Symbol` marker; a function counts as equal only when it is the same function as at the same place in the previous output. This rule also skips sessions using a mask or capture function, and older sessions without value transformation metadata | `unstableReferenceCount` 3 |
| `slow-evaluation` | One evaluation takes 16 ms (critical at 50 ms) | `slowEvaluationMs` 16 ms, `slowEvaluationCriticalMs` 50 ms |
| `slow-flush-or-effect` | One flush or one Effect setup/cleanup takes 16 ms | `slowFlushMs` 16 ms |
| `instance-growth` | 60 more instances of one Model name were created than disposed in the buffer, fewer than 10% were disposed, and (live) 60 are alive | `instanceGrowthNetCount` 60 |
| `connection-growth` | Two active connections join the same Signal and Slot of the same Models, or 60 share one name pattern | `connectionGrowthCount` 60 (name patterns only; the duplicate limit of two is fixed) |
| `stalled-future`, `stalled-resource`, `stalled-transaction`, `stalled-external` | The elapsed time of a pending operation (below) reached its threshold | `stalledFutureMs` 5000 ms, `stalledResourceMs` 5000 ms, `stalledTransactionMs` 1000 ms, `stalledExternalMs` 5000 ms |
| `late-future-rejection` | A cancelled `useFuture` run rejected later | None |
| `disposed-operation-access` | A setter or dispatch of a disposed Model was called (only while disposed-access tracking is on, below) | None |

Keys ending in `Ms` are milliseconds, `propagationDepth` is a number of causal steps, and the rest are counts. Two keys are not in the table. `stormWindowMs` (default 1000 ms) is the time window in which `evaluation-storm`, `flush-storm`, `signal-storm` and `snapshot-churn` count, and `cooldownMergeMs` (default 2000 ms) is the gap within which occurrences merge into one incident.

`thresholds` applies only to the query that receives it. Keys you leave out use the default. `getAnomalies` also uses the default for keys set to a negative number, `NaN` or an infinity.

```ts
// Only this query reports a Model evaluated 20 times within 500 ms.
const strict = collector.getAnomalies({
  thresholds: { stormWindowMs: 500, evaluationStormCount: 20 },
})
// The next query uses the defaults again (25 times within 1000 ms).
const usual = collector.getAnomalies()
```

For a Model evaluated 20 times at 20 ms intervals, `strict` contains an `evaluation-storm` and `usual` does not.

The default thresholds are calibrated for business and domain Model workloads (avoiding warning false positives on fast keyboard input and ~20 Hz OS key repeat, multi-Model dashboards, and 25–50 row paginated tables while still catching unthrottled 30–60 Hz pointer or frame loops leaking into domain Models). Discrete time-stepped simulations that intentionally tick at 60 Hz (such as ECS worlds) should override them per query with `thresholds`. While `captureValues` is enabled, `flush-completed` (`slow-flush-or-effect`) durations include commit and snapshot value serialization overhead. Other options: `ruleIds`, `minSeverity`, `modelId`, `fromSequence` / `toSequence`, `referenceTimestamp`, `limit` (default 100).

`collector.getPendingOperations(options?)` returns a `PendingOperationsReport` listing unfinished `useFuture` runs, `useResource` opens and closes, transactions and external operations (`recordExternalEvent` with `status: "started"` or `"progress"`), and `lateRejections`. An operation is `stalled` once its elapsed time reaches its threshold (Future 5000 ms, Resource 5000 ms, transaction 1000 ms, external 5000 ms). `onlyStalled: true` returns only `stalled` operations. Change the thresholds with the per-kind keys (`stalledFutureMs`, `stalledResourceMs`, `stalledTransactionMs` and `stalledExternalMs` in `thresholds`) or with `stalledThresholdMs`, which applies to every kind. Operations of disposed Models are not listed. `lateRejections` is the exception: a run of a disposed Model that rejects later is still listed, under its Hook index.

`stalledThresholdMs` takes precedence over the per-kind values in `thresholds`. For a `useFuture` run that started 4000 ms ago, the results are:

```ts
collector.getPendingOperations({
  thresholds: { stalledFutureMs: 10_000 },
}) // thresholdMs: 10000, stalled: false

collector.getPendingOperations({
  stalledThresholdMs: 3000,
  thresholds: { stalledFutureMs: 10_000 },
}) // thresholdMs: 3000, stalled: true
```

What the results can and cannot tell:

- For a live collector the Hook state is the source of truth: a Future or Resource whose live Hook is idle is never listed, even if its completion event was filtered or evicted. Transactions are checked against the `locked` flag of their label states. External operations have no live view.
- `completeness` is `"exact"` when every event the rule needs was observed and `"lower-bound"` when some events may be missing (evicted, filtered, dropped while paused, or a start event outside the buffer). Paused or filtered gaps are not read as quiet periods.
- Times use the clock of the event timestamps (`performance.now()` where available), not wall-clock time. An offline session measures against its `exportedAt`, so opening it later does not make its operations look older. `referenceTimestamp` overrides the reference time.
- `incidentId` is `${ruleId}:${targetKey}:${firstSequence}` and stays the same while an incident continues after its first events are evicted, as long as it was queried before.
- `dist/prod` keeps the collector for offline replay, so these analyzers are part of the production `behavon/inspector` bundle; live recording does not run there.

Bridge hosts call them as `getAnomalies` and `getPendingOperations`. A bridge advertises them in `hello.capabilities` as `anomalies-v1` and `pending-ops-v1` (`inspectionQueryCapabilities`); a host must not call them on a bridge that lacks the capability.

### Calls into disposed Models (experimental)

The setter of `useState` and `useLabelState`, the `dispatch` of `useReducer` and the setter of `useArrayState` do nothing once their Model is disposing or disposed. A timer, listener or Promise callback that was never cleaned up can keep calling them without any sign. Turn on disposed-access tracking to see those calls:

- `createInspectionCollector({ trackDisposedAccess: true })` or `collector.setConfig({ trackDisposedAccess: true })`; the bridge `control` action `configure` with `trackDisposedAccess`, the MCP tool `control_recording`, and the "Track Disposed Access" switch of the devtools-ui Diagnostics tab do the same. `getConfig()` and the session status show the current value. Default `false`.
- While it is on, each dropped call is recorded as a `disposed-access` event with `modelId`, `modelName`, `api`, `hookIndex`, `phase` (`"disposing"` or `"disposed"`) and `accessCount`. The first three calls through one handle carry `callerStack`, the top frames of the call stack, which show where the call comes from (the first frames are runtime frames). After three calls only every power-of-two call is recorded, so a handle called by a timer does not fill the buffer.
- The setting is shared by every collector of the runtime: it stays on while any connected collector asks for it and goes off when the last one turns it off or disconnects. Without a collector nothing is recorded.
- Other operations — `useMutable`, `useFuture`, `useResource`, `useMachine` handles, Input setters — throw after dispose, so their stack already shows the caller; they are not tracked.
- Off, it costs one check per dropped call. On, the first calls capture a stack. Development builds also record the Model name and Hook position on these handles at dispose, so a Model disposed before tracking was turned on is still named. Production builds contain none of it.

## Failure context and performance profile (experimental)

`collector.getFailureContext(options?)` returns a `FailureContextReport`. Its `contexts` hold the latest failures first (default one, `limit` up to 20); `operationId` picks the failure of one operation and `modelId` the failures of one Model. A failure is an evaluation error, a thrown Signal, Slot or Listener (`listener-thrown`), an Effect error, a transaction rolled back by an exception, a rejected or late-rejected `useFuture` run, a failed `useResource` open or close, a Model disposed by an error, or an external operation with `status: "failed"`. Each `FailureContext` holds:

- `failure`: kind, event, sequence, operation, Model, Hook, the captured error and its `message`.
- `model`: `status` (`live`, `disposed`, `unknown`), the recorded summary (`disposeReason`, `terminalError`), and the Hook state now (live) or at export (offline). A disposed Model has no Hook state.
- `recentEvaluations`: up to three evaluations of the Model at or before the failure with `inputDiff` (from the evaluation before) and `outputDiff`.
- `causalChain`: the backward causal chain, root first, at most 25 steps nearest the failure, with `unobservedBoundaries`.
- `surroundingActivity`: up to 15 events before and 5 after the failure.
- `relatedAnomalies`: up to five incidents of the Model or of Models on the chain, from 5 s before to 1 s after the failure.
- `completeness`: `lower-bound` when earlier evaluations or causes may have been evicted.
- `markdownBrief`: the same as Markdown, to paste into a prompt or an issue. Error messages and labels go on one line, with newlines turned into spaces and Markdown characters escaped.

Evaluations and causes come from the buffer: once they are evicted they cannot be restored, and only the recorded summary of a disposed Model remains. The brief contains captured values and error messages; hide sensitive values with `captureValues` before you share it. In a live collector a result is reused until the buffer changes or 100 ms pass.

`collector.getPerformanceProfile(options?)` returns a `PerformanceProfile` aggregated from the buffer (`fromSequence` / `toSequence`, `limit` entries per table, default 20):

| Part | What it holds |
| --- | --- |
| `flush` | Flush times, the time from `model-scheduled` to the next flush, average scheduled Models, and `evaluationShare` (evaluation time inside flushes ÷ flush time) |
| `models` | Evaluations, commits, wasted commits, retries, errors and evaluation time per Model |
| `signals`, `slots` | Whole Signal call time (Slots and Listeners included) and average fan-out (`averageFanOut`, Slot and Listener deliveries per call); Slot handler time |
| `effects` | Setup and cleanup time and errors per Effect |
| `transactions` | Commits, rollbacks, lock time (commit `durationMs`, start-to-rollback time), participants, deferred updates |
| `async` | Started, succeeded, failed and cancelled runs and the wait time per `useFuture` and `useResource`. Runs and resources cancelled or aborted by Model disposal are recorded as events and counted as cancelled |
| `memo` | `useMemo` recomputations against the Model's commit count (`useRules` is not counted); `hitRate` is `1 - recomputeCount / commitCount` (lowest first). Live Models read the live Hooks, offline sessions the exported ones |
| `machines` | Commands and published events per `useMachine` |

Percentiles are nearest-rank; a distribution without samples has only `count: 0` and `totalMs: 0`.

Bridge hosts call them as `getFailureContext` and `getPerformanceProfile`; a bridge advertises `failure-context-v1` and `perf-profile-v1`.

### Long-term execution distributions and leak trends (experimental)

Because the short-term ring buffer (`maxEvents`) evicts older events, rare multi-hour latency spikes and slow growth of managed entities cannot be diagnosed from the ring buffer alone. Long-term stats aggregate events inside the collector in streaming $O(1)$ memory per series.

- `collector.startLongTermStats(options?)`: Starts recording and returns `LongTermStatsStatus`. Default `lightweightCapture: true` skips deep serialization of user values on ring-buffer events; `false` keeps full capture.
- `collector.stopLongTermStats()`: Stops accumulation and returns its status.
- `collector.resetLongTermStats()`: Resets accumulation and returns its status.
- Isolation from `collector.clear()`: `clear()` wipes only the short-term timeline ring buffer and never erases long-term stats. Events skipped while paused or filtered are counted separately in `excludedPausedCount` and `excludedFilteredCount`.
- Excluded events still update Model, Future, resource, and transaction lifetimes, but contribute no execution counts, success counts, or duration samples for those events. `openTransactions` counts independent root transactions; joined scopes share their root's lifetime. Committing or rolling back a root does not close other independent transactions.
- `collector.getLongTermStats(options?)`: Returns a `LongTermStatsReport` (`limit` defaults to 50, at most 515, which is everything a category can hold: 512 keys and the `(overflow)` buckets. Each category has one bucket, and `io` has one per kind (`future`, `resource`, `external`), so up to three).
  - `limit` cuts only the report that is returned; `exportSession()` and the devtools-ui disk archive hold every series whatever the `limit`:
  - **Bounded-memory distributions (`LongTermDurationStats`)**: Fixed 32-bin logarithmic histograms (`longTermHistogramBoundsMs`, with dedicated bins for `0ms` and `<=0.1ms` timer quantization reported in `subResolutionCount`), exact `count`, `totalMs`, `sumSqMs`, `meanMs`, `stdDevMs`, `minMs`, `maxMs`, histogram-estimated `p50Ms` / `p90Ms` / `p95Ms`, and top-5 causal spike samples (`spikes` carrying `operationId` and wall-clock `wallTimeMs`).
  - **Tracked series**: Scheduler and transaction phases (`phases`: `"flush"` | `"schedule-latency"` | `"transaction-lock"`), cross-session hierarchical Model lineage keys (`ParentModel > ChildModel`) for `models`, `signals`, `slots`, and `effects`, IO/async waits (`io`: `useFuture`, `useResource`, external operations), and managed-entity leak trends (`resourceTrend`: downsampled 360-point `LongTermResourceTrendPoint[]` series covering `liveModels`, `activeConnections`, `snapshotSubscribers`, `pendingFutures`, `openResources`, and `openTransactions`; `resourceTrendSummary`: `{ sampleCount, firstWallTimeMs, lastWallTimeMs, baseline, current, peak, netDelta }`). Each category caps keys at 512 and folds excess keys into an `(overflow)` bucket so multi-day runs stay bounded.
- `mergeLongTermStatsReports(older, newer, options?)`: Associatively merges multiple `LongTermStatsReport` snapshots across app restarts (summing histogram bins, recomputing exact mean and standard deviation, re-ranking top spikes, and summarizing combined resource trends).
  - When the union of keys in a category exceeds 512, the series at the end of the ranking and any `(overflow)` series of the inputs are folded into the `(overflow)` bucket with the same merge arithmetic, and `status.seriesOverflow` becomes `true`, so category totals are conserved whatever the merge order. `limit` then cuts only the report that is returned.
See [Devtools UI long-term stats storage](../../../packages/devtools-ui/README.md#long-term-stats-storage) for local files, compaction, retention, and label keys. MCP reads these files without writing.
- Bridge hosts query `getLongTermStats` and send `control` actions `startLongTermStats`, `stopLongTermStats`, and `resetLongTermStats`; bridges advertise `long-term-stats-v1` in `hello.capabilities`.

## External Causality, Serialization, Query, and PQC Transport Exports

### External causality (e.g., `behavon-query`)

- `withInspectionReason(reason, callback)`: Attaches a reason to operations during synchronous execution. Preserves the callback return value and exception, restoring the previous reason in `finally`. The callback also runs in production builds; the reason does not persist after `await`.
- `getCurrentCauseToken()`: Returns an opaque `CauseToken` for the currently active Behavon operation, or `undefined` outside an operation.
- `getCauseTokenForSignal(signal)`: Returns a `CauseToken` associated with a registered signal object (such as an `AbortSignal`), or `undefined` if none is recorded.
- `withCauseToken(token, fn)` / `withExternalCause(input, fn)`: Runs `fn` inside a causal context linked to an upstream `CauseToken` or external operation.
- `recordExternalEvent(event)`: Emits a structured external timeline/causality event (`source`, `eventKind`, `label`, `status`, `data`, etc.) into the active runtime inspector. Long-term stats `io` does not count `"progress"` events as completed operations or wait-time samples. An event without a status stays on the timeline only and is not counted in `io` counts or wait times; record an operation that finished in one step with `status: "completed"` and `durationMs`.
- `recordQaMarker(step, phase)` marks a step in the app. Use non-sensitive scenarioId, inputVersion, runId, stepId and a positive attempt number. It never enables recording. A returned token does not guarantee retention.
- `runQaCheckpoint({ ...step, timeoutMs: 3000 }, signal => waitForRefund(signal))` invokes the app completion check once. True, false and undefined yield passed, failed and unavailable. Cancellation and timeout yield cancelled and timeout. Handle the signal to stop underlying work. Exceptions propagate. Production without Inspector skips the callback.

### Serialization, schema, and query helpers

- `INSPECTION_SESSION_SCHEMA_VERSION`: Current numeric schema version written to `ExportedInspectionSession.schemaVersion`.
- `serializeInspectionValue(value, options?)`, `serializeInspectionValueWithIds(value, options?)`: Serializes a value to the inspection format, or returns `{ value, objectIds }` containing the path → `objectId` map.
- `diffInspectionValues(before, after, options?)`, `lookupInspectionPath(root, path)`: Computes structured diffs across serialized snapshots and safely extracts values by dot/index/quoted path.
- `inspectionBridgeProtocol`, `inspectionQueryCapabilities`: Current bridge protocol string (`"behavon-devtools-bridge/v2"`) and extended query capability identifiers.
- `executeInspectionQuery(collector, method, params?, options?)`: Executes a bridge RPC query directly against a collector (live or offline).
- `longTermHistogramBoundsMs`, `mergeLongTermStatsReports(older, newer, options?)`: Fixed histogram upper-bound array and associative multi-run `LongTermStatsReport` merger.

### PQC `v2` transport helpers and constants (used by bridge clients and hosts; stripped from `dist/prod/`):

- `inspectionBridgePqcSuite`, `inspectionBridgeMinTokenLength`, `inspectionBridgeHandshakeTimeoutMs`: Transport suite identifier, minimum token length (`8`), and handshake timeout constants.
- `inspectionBridgePreAuthMaxFrameBytes`, `inspectionBridgePreAuthMaxTotalBytes`, `inspectionBridgeMaxFrameBytes`, `isInspectionBridgeProtocolString(value)`: Frame limit before authentication (64 KiB), total byte limit before authentication (129 KiB), frame limit after it (32 MiB), and a check that a value has the form `behavon-devtools-bridge/v<number>`.
- `validateBridgeToken(token)`, `prepareBridgeConnectUrl(url)`, `isSafeBridgeUpgradeUrl(requestUrl)`, `createBridgeHandshakeRateLimiter(options?)`: Token validation, URL `?token=` stripping (without sending `?tokenId=`; it throws a `RangeError` for an address it cannot parse, such as a relative one, and for a token shorter than 8 characters), Upgrade-time raw-token guard, and per-IP/pending handshake rate limiting.
- `createBridgePqcServerHandshake(token)` / `createBridgePqcClientHandshake(token)`: Server- and client-side hybrid `X25519 + ML-KEM-768 + scrypt + ChaCha20-Poly1305` handshake state machines.
- `DEVTOOLS_PEER_PROTOCOL_V2`, `getPeerRoleForMode(mode)`, `isPeerConnectMode(mode)`, `isPeerListenMode(mode)`: Remote PQC `v2` peer protocol identifier and mode classification helpers.
- `parsePeerPairingUri(uri)`, `computePeerPairingSas(peerToken)`: One-time pairing URI parser and six-digit mutual verification code calculator.
- `validatePeerConfig(config)`, `preparePeerConnectUrl(url, token)`, `createDevToolsPeerController(options)`: Remote PQC `v2` peer configuration validation (`ws://` or optional `wss://`), clean peer URL preparation, and forward/reverse peer connection controller.
