# Database session & in-flight query drain

Opens a DB session and queries orders by a minimum total. A query in progress can be cancelled, and the session can be closed after a query ends.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `db-session` · **Tier**: Integrated · Small flow · **Topic**: Async work and resource lifetime
- **When to read**: When running queries on a DB session resource and handling graceful drain (close) vs immediate abort
- **Keywords**: `#Async, network & resources` `#Server & backend`
<!-- catalog-meta:end -->

1. **Purpose** — Opens a database connection, runs a query, and cancels it or closes the connection while it runs.
2. **APIs used** — `createResource`, `useResource`, `useState`
3. **Prerequisites** — [Basic: Resource open, graceful close & abort (useResource)](../basic-resource/)
4. **Run and observe** — Wait half a second until it says Connected. Click Run query. After 2 seconds the orders at or above the minimum total appear, largest first: 3 rows for the initial 10000, 4 rows for 0. Click Run query again and then Close connection right away. The query runs to the end and shows its result, and then the connection closes. Click Reconnect. Click Run query and then Cancel right away. The query is cancelled and the connection is dropped with it. Click Reconnect before the next query.
5. **Try changing** — Add a customer name filter alongside the minimum total query parameter, then compare close() versus abort() while a query is running.
6. **Related examples** — [Basic: Resource open, graceful close & abort (useResource)](../basic-resource/), [Live chat & WebSocket lifecycle](../chat/), [Sequential upload queue](../upload-queue/)

## Parts

```text
OrdersReport (Model) → DbSession (Resource) → DB driver (JS library) → DB server
```

- **DB server**: a separate program such as PostgreSQL. It only understands network messages.
- **DB driver**: a JavaScript library running inside our program. It turns function calls into network messages for the DB server. The `DatabaseDriver` and `Connection` of this example are not a real library but a minimal interface the example defines; a real library is wrapped to fit this shape.
- **Cancellation signal (`AbortSignal`)**: a standard JavaScript object. DbSession passes it as an argument of the driver function when it calls a query. Whether to send a cancel message to the DB server or drop the connection when the signal turns on is up to the driver library.
- **Driver requirement**: this example uses a driver that supports the cancellation signal. `Connection.query` must end the Promise it returned once the signal turns on. For a library without that support, the wrapping code has to meet this requirement.

## What it shows

- Defining the DB session with [`createResource`](../../../docs/en/api/useResource.md). The driver that creates connections is received as input.
- The action `query` returns a Promise and passes the session's cancellation signal (`AbortSignal`, the action's `context.signal`) to the driver
- Cancelling is the session's `abort()`. That session's queries end with `ResourceActionSupersededError` even if the driver answers late, so their results never reach the screen.
- A normal `close()` closes after the query in progress ends. New queries do not run while it closes.
- Reconnecting and querying again

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Database session & in-flight query drain' in the demo app (`npm run demo:en`) and try the following.

1. Wait half a second until it says Connected.
2. Click Run query. After 2 seconds the orders at or above the minimum total appear, largest first: 3 rows for the initial 10000, 4 rows for 0.
3. Click Run query again and then Close connection right away. The query runs to the end and shows its result, and then the connection closes.
4. Click Reconnect.
5. Click Run query and then Cancel right away. The query is cancelled and the connection is dropped with it. Click Reconnect before the next query.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [db-session.ts](./db-session.ts) | The `DbSession` Resource and the driver types (`DatabaseDriver`, `Connection`). |
| [orders-report.ts](./orders-report.ts) | The `OrdersReport` Model. Its commands are `run`, `cancel`, `close`, and `connect`. |
| [orders-report-view.tsx](./orders-report-view.tsx) | Connection state, query form, the cancel, close, and reconnect buttons, and the results table. |
| [fake-database.ts](./fake-database.ts) | A test driver where you finish connections and queries by hand. `ignoresAbort` imitates a driver that ignores cancellation. |
| [orders-report.test.ts](./orders-report.test.ts) | Checks connecting, querying, running twice, failure, cancellation, late answers, closing, and termination. |
| [orders-report-view.test.tsx](./orders-report-view.test.tsx) | Checks querying and cancelling on screen. |

## Note

- After an `await` in an async callback, the Model may already be terminated. Using a [`useMutable`](../../../docs/en/api/useMutable.md) handle of a terminated Model is an error. Here, a query ends with `ResourceActionSupersededError` when the session is aborted, so on that error the callback returns without touching anything. A `useState` setter does nothing when called after termination.

## Usage

```tsx
declare const driver: DatabaseDriver // the real database driver
const report = Behavon.createModel(OrdersReport, { url: "postgres://shop", driver })
root.render(<OrdersReportView report={report} />)
// after unmounting the screen
report.dispose() // closes the connection right away
```
