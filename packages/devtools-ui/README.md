# behavon-devtools-ui

English | [한국어](./README.ko.md)

Standalone Web Inspector UI and HTTP + WebSocket bridge host for Behavon and `behavon-query`. When source maps or unbundled sources are available, DevTools automatically resolves and displays each Hook's source variable name alongside its Hook index.

## Installation

Causality resolves Hook names from graph nodes, events and causes before recent events, for live and offline sessions. Each snapshot fetches at most 32 uncached Models; missing retained names fall back to Hook indices. Refresh also pings the selected remote session so its recording revision can be used for the next control. Updated peers send single-session status changes; older consumers may need upgrading to recover through Refresh.

```sh
npm install -D behavon-devtools-ui
```

Use the same version as `behavon`. Node.js 24 or later is required.

## Quick Start

1. Start the Inspector UI server (default UI at `http://127.0.0.1:9229`, listening for bridge connections on `ws://127.0.0.1:9229`). It prints the bridge URL with its token:

```sh
npx behavon-devtools-ui --token my-dev-token
```

2. Connect any browser or Node.js Behavon application, in development or an explicitly selected `behavon-qa` build, with that URL:

```ts
if (import.meta.env.DEV) {
  const { connectInspectionBridge } = await import("behavon/inspector");
  connectInspectionBridge({
    uiHostUrl: "ws://127.0.0.1:9229/?token=my-dev-token",
    sessionLabel: "my-app",
  });
}
```

3. Or open `http://127.0.0.1:9229` and click **Import JSON** to inspect an offline `ExportedInspectionSession` file directly in the browser.

## Options

| Option | Meaning |
| --- | --- |
| `--host <host>` | Host. Default `127.0.0.1`, or `BEHAVON_DEVTOOLS_HOST` (an empty value means the default). An empty `--host` is an error. A non-loopback address opens unencrypted HTTP to that network, so use it only on a trusted network |
| `--port <port>` | UI and bridge port. Default `9229`, or `BEHAVON_DEVTOOLS_PORT` |
| `--token <token>` | Token an app must present to connect (also read from `BEHAVON_DEVTOOLS_TOKEN`). Default: a new random token on every start |
| `--offline <file>`, `-f <file>` | Load an exported session file. Repeatable |
| `--no-static` | Disable static UI asset serving (API and WebSocket bridge only, used by `devtools-app` sidecars) |
| `--json-ready` | Emit a single-line JSON readiness payload to stdout once the server is listening |
| `--exit-on-stdin-eof` | Exit cleanly when stdin closes (used to prevent orphaned sidecar processes) |
| `--server-name <name>` | Override the server display name in logs and protocol-mismatch notices |
| `--peer-role <host\|consumer>` | Enable PQC `v2` remote peer transport as `host` (shares local sessions) or `consumer` (views remote sessions) |
| `--peer-listen <[host:]port>` | Bind a peer WebSocket listener (`host-listen` or `consumer-listen`, e.g. `0.0.0.0:9231`); default port 9231 |
| `--peer-connect <ws://...>` | Dial a remote peer WebSocket URL (`host-reverse` or `consumer-connect`, e.g. `ws://host:9231/peer`); use the remote listener's actual port |
| `--peer-token <secret>` | Shared PQC `v2` peer pre-shared key (at least 8 chars; also read from `BEHAVON_DEVTOOLS_PEER_TOKEN`) |
| `--peer-pair` | With `--peer-listen`: print a one-time pairing URI (valid 5 minutes) for the other peer. The listener may start without a token; pairing issues one |
| `--peer-await-pairing` | With `--peer-listen`: start without a stored token and wait for an incoming pairing offer initiated via the local HTTP API (`POST /api/peer/pair/start`) |
| `--peer-advertise <ws://host:port/peer>` | The address put in the pairing URI. Required when listening on all addresses (`0.0.0.0`, `::`) |
| `--peer-pair-uri <uri>` | Pair with the listener in the URI, store the issued key, and connect to it (`host` connects back, `consumer` connects) |
| `--peer-forget` | Delete the stored key for the given `--peer-listen` or `--peer-connect` address and exit |
| `--peer-label <label>` | Display label identifying this peer node to the remote side |
| `--block-after-delayed <n>` | Delayed-kind failures (wrong token, other version, timeout) in a row before an IP goes on the block list (default 3); integer from 1 to 1,000,000 |
| `--block-after-permanent <n>` | Failures of the permanent kind (data not in Behavon's format) before an IP goes on the block list (default 1); integer from 1 to 1,000,000 |

Arguments not in this table, and options missing their value, print the argument to stderr and exit with code 1. Pass a value that starts with `--` in the `--opt=value` form (a token can also come from `BEHAVON_DEVTOOLS_TOKEN`).

## Using it from Node

You can start the server from Node.js code instead of the CLI. `port: 0` picks a free port. Open the first printed address in a browser, and pass the second to the app as `uiHostUrl`.

```ts
import { once } from "node:events";
import { createDevToolsUiServer } from "behavon-devtools-ui";

const server = createDevToolsUiServer({ port: 0, token: "my-dev-token" });

try {
  const { httpUrl, bridgeUrls } = await server.start();
  console.log(`${httpUrl}/#token=${server.token}`, bridgeUrls[0]);
  await once(process, "SIGINT");
} finally {
  await server.stop();
}
```

`stop()` waits for long-term stats writes already started, then closes the connections and the port.

Register a collector from the same process with `server.registerCollectorSession(collector, { label })`. That session also shows what is recorded later and accepts recording control. `server.loadOfflineSession(session, label)` shows the data as of the export, read-only. A registered collector keeps recording after the server stops, so call `collector.disconnect()` yourself when you are done with it.

To work with the long-term stats files directly, use `createLongTermStatsStore({ statsDir })`. Without `statsDir` it uses `defaultLongTermStatsDir()` (`behavon-devtools/long-term-stats` in the user config folder). A running UI server also writes there by default, so choose another folder for separate records. The files are `<key>.jsonl` and `<key>.checkpoint.json`, with a key made from the label; `sanitizeStatsStorageKey(label)` returns it. Without a label the key is `default`. If you call `recordLiveSnapshot()` without awaiting it, wait for the remaining writes with `await store.flushAll()` before exiting.

## Long-term stats storage

**Single-writer local persistence**: `behavon-devtools-ui` (including the UI sidecar bundled in `behavon-devtools-app`) is the sole writer for `behavon-devtools/long-term-stats/<key>.jsonl` and atomic `<key>.checkpoint.json` archives under the user config directory (skipping truncated crash lines into `corruptLineCount` and pruning beyond 30 days / 200 runs), while `behavon-devtools-mcp` reads and merges live bridge reports with persisted archives in read-only mode. `<key>` comes from the session's `sessionLabel`, so the label decides the statistics file. A label of ASCII letters, digits and `._-`, at most 64 characters, is its own key. Any other label (other characters such as non-ASCII letters or spaces, leading or trailing `._-`, more than 64 characters) becomes its readable part followed by 12 hex characters of a hash of the whole label (for example `my app` → `my_app-cccdfa68ad0c`; `label-…` when no readable part is left). Without a label the key is `default`. On a case-insensitive disk (the Windows and macOS default) labels that differ only in case (`App` and `app`) share one statistics file.

## Things to know

- When resolved through the `"production"` export condition (`dist/prod/`), or when `process.env.NODE_ENV` is `"production"` (in Node.js, or after a bundler replaces it in a production build), `connectInspectionBridge` opens no socket and the collector it creates records nothing. Without the `"production"` export condition, a bundler that replaces `process.env.NODE_ENV`, or a `process` global, the bridge stays on. Importing it only in development, as above, also keeps the inspector code out of the production bundle.
- By default the collector serializes Hook states, Inputs, Outputs and actions and sends them to this server. To hide sensitive values, pass `collectorOptions: { captureValues: (value) => ... }` and return a redacted value.
- The app reaches this server through `uiHostUrl` (default `ws://127.0.0.1:9229`; `wss://` is also supported behind a TLS proxy). The bridge speaks `behavon-devtools-bridge/v2` with hybrid PQC (**X25519 + ML-KEM-768 + salted `scrypt` PSK + ChaCha20-Poly1305**). The raw `?token=` (at least 8 characters) is stripped from the Upgrade URL and never sent in plaintext or as an unsalted URL hash; authentication is performed inside the rate-limited post-connect PQC handshake. Without `--token` a 32-character random token is generated on every start. Port 9228 belongs to `behavon-devtools-mcp`.
- The HTTP API (`/api/...`) requires the same API token (`Authorization: Bearer <token>` or `X-Behavon-Token: <token>`) and refuses cross-origin browser requests (`403`). Open the `http://.../#token=...` URL printed at startup (the UI stores the token in `sessionStorage` and strips it from the address bar), or enter it when prompted on `401`. If the browser refuses `sessionStorage`, the token from the link is still used for the open page and a notice says it was not saved; after a reload, open the link again or enter the token when prompted. If the browser refuses to rewrite the address, a notice asks you to check the address bar before sharing it; links made with **Copy Deep Link URL** never include the token. Once authenticated with a valid token, requests via DNS hostnames and HTTPS reverse proxies are accepted.

## Remote PQC v2 Peering (`behavon-devtools-peer/v2`)

To inspect a Behavon app running on another machine without exposing plaintext HTTP or configuring nginx/TLS certificates, connect two DevTools nodes directly over the built-in PQC v2 peer channel (`X25519 + ML-KEM-768 + scrypt PSK + ChaCha20-Poly1305`):

```bash
# Machine A (Host — runs the Behavon app): forward B → A listener on port 9231
npx behavon-devtools-ui --peer-role host --peer-listen 0.0.0.0:9231 --peer-token my-peer-secret --peer-label staging-a

# Machine B (Consumer — developer PC): connect outbound to Machine A
npx behavon-devtools-ui --peer-role consumer --peer-connect ws://<machine-a>:9231/peer --peer-token my-peer-secret

# Reverse direction (A → B, when Machine A is behind a firewall/NAT):
# Machine B: npx behavon-devtools-ui --peer-role consumer --peer-listen 0.0.0.0:9231 --peer-token my-peer-secret
# Machine A: npx behavon-devtools-ui --peer-role host --peer-connect ws://<machine-b>:9231/peer --peer-token my-peer-secret
```

- The external peer port accepts **only** `/peer` WebSocket upgrades (rejecting raw `?token=` query parameters with `400` and plain HTTP requests with `426 Upgrade Required`), authenticating peers via the rate-limited PQC v2 handshake. Failed connections are counted per IP and lead to a delayed block (`429`) and then the block list file (`403`); see [connection blocking](../../docs/en/api/inspector.md#connection-blocking-and-the-connection-log). A frame over 64 KiB before authentication is closed with 1009; authenticated peers may send frames up to 32 MiB. While one peer is connected, new upgrades get `503`. A dialer the listener refuses before authentication (close code 1008) shows the reason and stops redialing until its settings are applied again, except after a handshake timeout, which it redials. A dialer refused with `403`, `429`, or `503` shows the reason and keeps redialing. `--peer-connect` accepts `ws://` by default and optionally `wss://` (for TLS reverse proxies; set `NODE_EXTRA_CA_CERTS` if using a private CA).
- Local control endpoints `GET /api/peer/status` and `POST /api/peer/config` (protected by the local API token) allow switching peer settings dynamically at runtime without dropping active sessions.
- Works identically and interoperates across standalone `behavon-devtools-ui`, standalone `behavon-devtools-mcp`, and `behavon-devtools-app`.

### Pairing instead of a shared token

Instead of choosing and copying a peer token, pair once. The listener opens a one-time offer; the other peer pastes it:

```bash
# Listener (here Machine A, host)
npx behavon-devtools-ui --peer-role host --peer-listen 0.0.0.0:9231 --peer-pair --peer-advertise ws://<machine-a>:9231/peer
# prints: Pairing URI (valid once, until …): behavon-peer-pair:?url=…&secret=…&exp=…

# Other peer (Machine B, consumer)
npx behavon-devtools-ui --peer-role consumer --peer-pair-uri 'behavon-peer-pair:?url=…'
```

- The URI carries a 256-bit secret that authenticates the pairing handshake (the same PQC v2 handshake, with the secret as the PSK). Share it only with the other peer, over a channel you trust. It works once, expires after 5 minutes, and five failed handshakes across all IPs revoke it; each failure also counts toward that IP's connection block.
- Over that channel the listener issues a new 256-bit peer key. Both sides then print a six-digit code (`123 456`). Compare the two codes; a different code means someone else answered the offer, so forget the key and pair again.
- The key is stored in `behavon-devtools/peer-keys.json` under the user config folder (`%APPDATA%` on Windows, `~/Library/Application Support` on macOS, `$XDG_CONFIG_HOME` or `~/.config` elsewhere; override with `BEHAVON_DEVTOOLS_CONFIG_DIR`). Later starts with the same `--peer-listen` or `--peer-connect` address use it without `--peer-token`. A `--peer-connect` address without a path (`ws://host:port`, `ws://host:port/`) and one with a `token` query (`ws://host:port/peer?token=…`) count as the same address as its `/peer` form. An address whose dial URL differs, such as `/peer/`, is a different address. Without a stored key the start fails with `No stored peer key for connect ws://host:port/peer. Pass --peer-token or pair again.`, naming the address it looked up. On Unix the file is created with mode `0600`; Windows has no such mode and relies on the profile folder's default ACL.
- `--peer-token` and `BEHAVON_DEVTOOLS_PEER_TOKEN` still take precedence over a stored key. `--peer-forget` deletes a stored key.
- Over the HTTP API (local API token): `POST /api/peer/pair/start` (`{ url?, ttlMs? }`), `POST /api/peer/pair/cancel`, `POST /api/peer/pair/accept` (`{ pairingUri, role: "host" | "consumer", label? }`) and `GET /api/peer/token`. `GET /api/peer/status` shows the offer under `pairing`.

## Working on this package

From a clone of the repository:

```sh
npm run build
npm start
```

## Views

- **Model Explorer & Recent Activity Badges**: Live and disposed Model instances with latest-wave entry/update/rollback badges and one-line cause summaries.
- **Model Inspector**: Committed Input/Output, Hook states (`useState`, `useLabelState`, `useArrayState`, `useFuture`, `useResource`, `useMachine` with rules/candidates/transition diagram, etc.), Ports, Snapshots, structured **Diff** highlights, **Data Search** with auto-expand, **Watch** expressions, and Evaluation Reasons.
- **Watch defaults** come from [`viewDefaults` on the bridge](../../docs/en/api/inspector.md#setting-watch-defaults-in-code). Paths appear as **Declared** and Timeline can preselect one Watch Signal.
- **Watch History** shows oldest-first pages of up to 200 changes. Next page starts after the last shown sequence; First page and Apply return to the beginning with the current condition. Only the current page is retained. The sequence range, truncation and recording completeness are shown separately. Switching sessions or runtimes resets Inspector Diff, Signal drafts/results and open live drawers; polling the same session preserves Diff.
- **Open in editor** is available in the desktop app for live sessions. The browser UI and exported sessions omit the editor buttons.
- **Execution Timeline**: Sequence-ordered runtime and external (`behavon-query`) events with commit output diff preview, **Focus Window** sequence range filtering, runtime **Buffer / Depth** policy configuration, and a **Lifecycle & Signals** session timeline with Model lifetime bars and a **Watch Signal** plotter track.
- **Causality (DAG / UML Sequence / UML Timing)**: Switch seamlessly on any Backward ("Why did this evaluate?") or Forward ("What did this request impact?") trace between:
  - **2D Causality DAG**: Multi-cause joins, fan-outs, and external/unobserved boundaries.
  - **UML Sequence Diagram**: Lifelines (`External / View`, participating `Model #id` instances, external subsystems like `[behavon-query]`), synchronous Activation Bars, call/return/exception arrows, and `Microtask Scheduler Flush` phase boundaries.
  - **UML Timing Diagram**: Per-Model and external tracks with `Idle` (`IDL`), `Queued` (`QUE`), and `Active` (`ACT`: Dispatch / Evaluating / Effect) digital step-waveforms, colored state ribbons, cross-track causal arrows, and toggleable **Compress Idle Gaps** time scaling.
- **Relationship Graph**: Static structural wiring (`useModel`, `usePort`, 3-party `useConnect`, `useListen`, `useRules` inputs, `useSnapshot`, External Store) — Models linked by `useModel` are drawn inside one dashed box — with an optional **Latest Activity & Cause** overlay that highlights entry/updated/rolled-back Models, active edges, and jumps directly to the Causality DAG.
- **Signal Structure**: The Signals, Slots, Listeners and rules of one selected Model and how they connect, in one diagram.
- **Signals & Transactions**: Nested Signal → Slot delivery trees and multi-Model Transaction commit/rollback state diffs.
- **Problems / Performance**: Full-buffer diagnostics summary ranking slowest Models, wasted commits (`outputChanged === false`), evaluation errors, render-phase retries, duplicate active Signal → Slot connections, and top Signal frequencies with direct jumps to Inspector and Causality DAG. Experimental sections above them list anomalies (with Trace), pending and stalled operations, the latest failure with a **Copy AI Failure Brief** button, time by phase with `useMemo` hit rates, and **Long-Term Distribution & Leak Analysis** (`p50 · p90 · p95 · mean · σ · max`, `<=0.1ms` timer-resolution counts, causal **Spike Trace** jumps, IO waits, and managed-entity leak trends persisted across restarts under `behavon-devtools/long-term-stats/`); the tab badge adds active warning anomalies. A live session also has a **Track Disposed Access** switch and **Start / Stop / Reset** controls (with lightweight capture mode) for long-term stats. Sections whose query the connected behavon does not support are hidden.
- **Workspace UX**: Persisted UI tab/filter context (`localStorage`), **Command Palette** (`Ctrl+K` / `Cmd+K`), URL **Deep Links** (`?tab=...&model=...&op=...`) with **Copy Agent Context**, **Dark / Light / System Theme** toggle, and opt-in (`allowDispatch: true`) **Exported Signal Dispatch** in Model Inspector. Copying uses the Clipboard API and, where that is missing or refused, a temporary hidden text area that is removed again whatever the outcome; when neither works the button shows **Copy failed**. In the standalone UI the deep link is also the page address, so it can be copied from the address bar.

## QA reports

Select a field or event, open QA Report and enter reproduction steps, expected and actual results. The default file records location and recording status. Use Import JSON to reopen it and navigate while the same app is connected. Attach full session includes all retained history and current model snapshots for offline inspection. Deleted events cannot be recovered. Review attachments and free text before sharing. Notes are not automatically masked.
