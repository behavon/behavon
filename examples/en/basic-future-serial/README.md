# Basic: Sequential async queue (useFuture · serial)

Queues subsequent requests so each `factory` call waits until the preceding run finishes.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-future-serial` · **Tier**: Basic · Single feature · **Topic**: Async concurrency
- **When to read**: When queuing async tasks so each starts strictly after the previous one finishes or is cancelled
- **Keywords**: `#Async, network & resources`
<!-- catalog-meta:end -->

1. **Purpose** — Confirm that under `concurrency: "serial"`, enqueuing B while A is running does not even call `factory` for B until A completes.
2. **APIs used** — [`useFuture`](../../../docs/en/api/useFuture.md) (`concurrency: "serial"`, `start()`, `abort()`, `pending`/`fulfilled`/`rejected`) and `FutureCancellationError`.
3. **Prerequisites** — Pair with [`basic-future-latest`](../basic-future-latest/README.md) to contrast the two concurrency modes, or run standalone directly.
4. **Run and observe** — Click `Enqueue A` then `Enqueue B`: `Started factory calls` shows only `A#1` while `Queued` holds `B#2`. Clicking `Resolve B` early does nothing because B has not started; clicking `Resolve A` immediately starts `B#2`, and clicking `Resolve B` completes both in order.
5. **Try changing** — Click `Abort current` while `A#1` is active and `B#2` is queued to observe cancellation behavior, or switch `{ concurrency: "serial" }` in [basic-future-serial.ts](./basic-future-serial.ts) to `"latest"` to see B immediately supersede A.
6. **Related examples** — Contrast with [`basic-future-latest`](../basic-future-latest/README.md) and continue to [`upload-queue`](../upload-queue/README.md) for a multi-file upload queue.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Basic: Sequential async queue (useFuture · serial)' in the demo app (`npm run demo:en`) and try the following.

1. Click 'Enqueue A' then 'Enqueue B' and confirm started lists only A#1 while B#2 waits in queued.
2. Click 'Resolve A' to watch A#1 finish and B#2 start immediately.
3. Click 'Resolve B' to complete both runs in strict FIFO order.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [basic-future-serial.ts](./basic-future-serial.ts) | Manual driver `createManualSerialDriver` recording `factory` invocations and the `BasicFutureSerial` Model. |
| [basic-future-serial-view.tsx](./basic-future-serial-view.tsx) | React view showing `queued`, `started`, `completed`, and `cancelled` runs. |
| [basic-future-serial.test.ts](./basic-future-serial.test.ts) | Verifies that B never starts before A finishes and checks `abortCurrent`. |
| [basic-future-serial-view.test.tsx](./basic-future-serial-view.test.tsx) | Verifies sequential progression through UI buttons. |

## Usage

```tsx
const driver = createManualSerialDriver()
const model = Behavon.createModel(BasicFutureSerial, driver)
root.render(<BasicFutureSerialView model={model} />)
// after unmounting the screen
model.dispose()
```
