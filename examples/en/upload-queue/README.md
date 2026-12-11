# Sequential upload queue

Takes several files at once and uploads them one by one, in order.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `upload-queue` · **Tier**: Integrated · Small flow · **Topic**: Async work and resource lifetime
- **When to read**: When processing file uploads strictly one by one in a queue while allowing active-item cancellation
- **Keywords**: `#Async, network & resources` `#React & UI binding`
<!-- catalog-meta:end -->

1. **Purpose** — Queues files and uploads them one at a time.
2. **APIs used** — `useFuture`, `FutureCancellationError`, `useState`
3. **Prerequisites** — [Basic: Sequential async queue (useFuture · serial)](../basic-future-serial/)
4. **Run and observe** — Type 'a, b, c' and click Upload. They finish in order, one second each. Click Cancel current upload while one is running. That file is cancelled and the next one starts. Upload 'fail.txt, d'. Only the file with 'fail' in its name fails, and the next one carries on. Clear finished removes only the finished lines. Failed and cancelled lines stay.
5. **Try changing** — Add a 'Retry failed' Signal that re-enqueues failed items onto the serial Future so they run in order after current uploads.
6. **Related examples** — [Basic: Sequential async queue (useFuture · serial)](../basic-future-serial/), [Live search with stale-query cancellation](../search/), [Database session & in-flight query drain](../db-session/)

## What it shows

- `"serial"` of [`useFuture`](../../../docs/en/api/useFuture.md): the next upload starts only after the previous one ends. Only the file whose turn has actually come becomes `pending`.
- Updating each file's status (queued, uploading, done, failed, cancelled) from the `pending`, `fulfilled`, and `rejected` subscriptions
- `abort()` cancels only the file being uploaded now; the waiting files keep going
- When the Model is terminated, the file being uploaded is cancelled and the waiting files never start
- Remembering the next number, which needs no evaluation, with [`useMutable`](../../../docs/en/api/useMutable.md)

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Sequential upload queue' in the demo app (`npm run demo:en`) and try the following.

1. Type 'a, b, c' and click Upload. They finish in order, one second each.
2. Click Cancel current upload while one is running. That file is cancelled and the next one starts.
3. Upload 'fail.txt, d'. Only the file with 'fail' in its name fails, and the next one carries on.
4. Clear finished removes only the finished lines. Failed and cancelled lines stay.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [upload-queue.ts](./upload-queue.ts) | The `UploadQueue` Model. Its input is an `UploadApi`. |
| [upload-queue-view.tsx](./upload-queue-view.tsx) | File name input, progress, and the cancel and clear buttons. |
| [fake-upload-api.ts](./fake-upload-api.ts) | A test server where you finish uploads by hand. |
| [upload-queue.test.ts](./upload-queue.test.ts) | Checks order, adding in the middle, cancellation, failure, clearing, and termination. |
| [upload-queue-view.test.tsx](./upload-queue-view.test.tsx) | Checks handing over files and their progress on screen. |

## Usage

```tsx
declare const api: UploadApi // the upload server client
const queue = Behavon.createModel(UploadQueue, api)
root.render(<UploadQueueView queue={queue} />)
// after unmounting the screen
queue.dispose()
```
