# Concurrent multi-supplier quote aggregation

Asks several suppliers for quotes at once and collects the answers. Answers pile up in arrival order, and the offer with the lowest total is shown.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `quote-request` · **Tier**: Integrated · Small flow · **Topic**: Async work and resource lifetime
- **When to read**: When fanning out requests to multiple supplier Models concurrently and updating the best quote as replies arrive
- **Keywords**: `#Async, network & resources` `#Model assembly & wiring`
<!-- catalog-meta:end -->

1. **Purpose** — Asks three suppliers for the same quote, collects the answers as they arrive, and picks the lowest price.
2. **APIs used** — `usePort`, `useSignal`, `useSlot`, `useConnect`
3. **Prerequisites** — [Basic: Signal/Slot wiring & event rules (useConnect · useListen · useRules)](../basic-connect/)
4. **Run and observe** — Type 'pen' and 10 and request. The answers arrive at 0.4, 0.9, and 1.5 seconds, and the lowest price goes 1100, 1000, 900. Request 'screw' and Ganada answers Not available. Dara does not carry 'bolt', and Maba does not carry 'washer'. Request 'pen' and then 'ruler' before all the answers are in. The late answers of the first request do not get into the list.
5. **Try changing** — Wire a fourth supplier Model with its own delay and base price to watch the lowest quote update incrementally as responses arrive.
6. **Related examples** — [Live search with stale-query cancellation](../search/), [Team board](../team-board/), [Headless HTTP member API server](../api-server/)

## What it shows

- Connecting one Signal (`quoteRequested`) to a Slot (`quote`) on each supplier with [`useConnect`](../../../docs/en/api/useConnect.md)
- Sending a request object carrying the answer function `reply`, and piling up the suppliers' async answers in state
- Dropping late answers to an earlier request once a new request is sent. Each request gets a number (`round`), and `reply` compares the numbers in the updater of the state setter.
- The number of suppliers is not fixed, so the connection is made by a `QuoteLink` Model created per supplier. Hooks cannot be called inside a loop.
- The screen receives it as the `QuoteScreenPort` (`view`, `request`) type

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Concurrent multi-supplier quote aggregation' in the demo app (`npm run demo:en`) and try the following.

1. Type 'pen' and 10 and request. The answers arrive at 0.4, 0.9, and 1.5 seconds, and the lowest price goes 1100, 1000, 900.
2. Request 'screw' and Ganada answers Not available. Dara does not carry 'bolt', and Maba does not carry 'washer'.
3. Request 'pen' and then 'ruler' before all the answers are in. The late answers of the first request do not get into the list.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [quote.ts](./quote.ts) | The request (`QuoteRequest`) and answer (`QuoteAnswer`: offer, not available, error) types. |
| [supplier.ts](./supplier.ts) | The `Supplier` Model. Its input is a name and the price function `priceOf`. |
| [quote-board.ts](./quote-board.ts) | The `QuoteBoard` Model, the connecting `QuoteLink` Model, and the assembly function `createQuoteRequest`. |
| [quote-view.tsx](./quote-view.tsx) | Item and quantity input, the answer list, and the lowest price. |
| [fake-price-source.ts](./fake-price-source.ts) | A test price list you answer by hand. |
| [quote-request.test.ts](./quote-request.test.ts) | Checks delivery to every supplier, arrival order, the lowest price, new requests and late answers, two requests in the same tick, invalid input, and answers after termination. |
| [quote-view.test.tsx](./quote-view.test.tsx) | Checks requesting and the answers and lowest price on screen. |

## Note

- The answer function `reply` can be called after a new request, or after `QuoteBoard` is terminated. So inside `reply`, only the `useState` setter is used, not a [`useMutable`](../../../docs/en/api/useMutable.md) handle. A `useMutable` handle of a terminated Model throws, while a setter does nothing.

## Usage

```tsx
declare function fetchPrice(supplier: string, item: string, quantity: number): Promise<number | undefined> // supplier price lookup
const { board, dispose } = createQuoteRequest([
  { name: "Ganada", priceOf: (item, quantity) => fetchPrice("ganada", item, quantity) },
  { name: "Dara", priceOf: (item, quantity) => fetchPrice("dara", item, quantity) },
])
root.render(<QuoteView board={board} />)
// after unmounting the screen
dispose()
```
