# Live search with stale-query cancellation

Searches on every keystroke and cancels the previous search that has not finished yet.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `search` · **Tier**: Integrated · Small flow · **Topic**: Async work and resource lifetime
- **When to read**: When cancelling in-flight search API requests automatically as the user types to eliminate race conditions
- **Keywords**: `#Async, network & resources` `#React & UI binding`
<!-- catalog-meta:end -->

1. **Purpose** — Searches on every keystroke, and a new search cancels the one before it.
2. **APIs used** — `useFuture`, `FutureCancellationError`, `useState`, `useEffect`
3. **Prerequisites** — [Basic: Keep latest async request (useFuture · latest)](../basic-future-latest/), [Basic: Effect setup & cleanup order (useEffect)](../basic-effect/)
4. **Run and observe** — Type a fruit name, or part of one, such as 'apple', 'pear', or just 'p'. The results come after 0.3 seconds. Typing 'slow' takes 2 seconds. It is not a fruit, so there are 0 results. Type 'slow', then change it to 'pear' before the 2 seconds are over. The log gets 'Cancelled: slow'. Every keystroke starts a search and cancels the one before it, so the log grows quickly.
5. **Try changing** — Require at least two characters in the search Signal handler before starting the Future, aborting and clearing results for single-character queries.
6. **Related examples** — [Basic: Keep latest async request (useFuture · latest)](../basic-future-latest/), [Sequential upload queue](../upload-queue/), [Concurrent multi-supplier quote aggregation](../quote-request/)

## What it shows

- `"latest"` of [`useFuture`](../../../docs/en/api/useFuture.md): a new search cancels the previous one
- Passing each run's cancellation signal (`AbortSignal`, the factory's `context.signal`) to the server call, so a cancelled request actually stops
- An activity log (start, done, cancelled, failed) from the `pending`, `fulfilled`, and `rejected` subscriptions
- Telling cancellation apart from failure with `FutureCancellationError`
- Keeping the previous results on screen while a new search runs. Clearing the search term calls `abort()` on the search in progress and discards the results, so they do not come back in a later search

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Live search with stale-query cancellation' in the demo app (`npm run demo:en`) and try the following.

1. Type a fruit name, or part of one, such as 'apple', 'pear', or just 'p'. The results come after 0.3 seconds.
2. Typing 'slow' takes 2 seconds. It is not a fruit, so there are 0 results.
3. Type 'slow', then change it to 'pear' before the 2 seconds are over. The log gets 'Cancelled: slow'.
4. Every keystroke starts a search and cancels the one before it, so the log grows quickly.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [search.ts](./search.ts) | The `Search` Model. Its input is a `SearchApi`. The status is `idle`, `searching`, `done`, or `failed`. |
| [search-view.tsx](./search-view.tsx) | Shows the search box, status, results, and log. |
| [fake-search-api.ts](./fake-search-api.ts) | A test server you answer by hand. You can check whether the cancellation signal (`AbortSignal`) of each request turned on. |
| [search.test.ts](./search.test.ts) | Checks cancellation, log order, keeping previous results, an empty search term, failure, and termination. |
| [search-view.test.tsx](./search-view.test.tsx) | Checks searching while typing on screen. |

## Usage

```tsx
declare const api: SearchApi // the search server client
const search = Behavon.createModel(Search, api)
root.render(<SearchView search={search} />)
// after unmounting the screen
search.dispose() // the request in progress is cancelled too
```
