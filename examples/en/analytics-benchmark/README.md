# Mobility analytics engine comparison

Compare JS, WASM SIMD, WebGPU and auto using the dashboard's synthetic data and query. Read the requested path, actual path, fallback reason and observed timings together.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `analytics-benchmark` · **Tier**: Showcase · Domain theme · **Topic**: Architecture and performance comparison
- **When to read**: When exploring synthetic trip filters, aggregates and actual execution paths
- **Keywords**: `#Large arrays & high-perf` `#Data viz & D3 selection` `#React & UI binding`
<!-- catalog-meta:end -->

1. **Purpose** — Verification & experiments: Compare requested and actual JS, WASM SIMD, WebGPU and auto paths, fallback reasons and observed timings using the dashboard's synthetic data and query.
2. **APIs used** — `useSelection`
3. **Prerequisites** — [Selection group totals and ratios](../selection-totals/)
4. **Run and observe** — Keep the default 100,000 rows, select 'Prepare data' and wait for preparation to finish. Change zone, time and distance filters, then select 'Reset filters' to restore the full range. Select 'Compare engines' and inspect requested and actual paths, fallback reasons and timings. Results depend on device and support; no performance is guaranteed.
5. **Try changing** — Start with the default 100,000 rows, select 'Prepare data', change zone, time and distance filters, then 'Reset filters'. Use 'Compare engines' to inspect requested and actual paths and fallback reasons.
6. **Related examples** — [Urban mobility analytics](../mobility-analytics/), [Selection group totals and ratios](../selection-totals/)

## Running and controls

Prepare the library from the repository, then run `npm run demo:en` in examples and open `analytics-benchmark`. The default selection is 100,000 rows. Select 'Prepare data' and wait for preparation to finish. Change zone, time and distance filters, then select 'Reset filters' to restore the full range. Use 'Compare engines' to compare execution paths on the same data and query.

These are seeded synthetic trips, not real taxi records. Zone codes are 0–15; zone 15 is the airport. Times use UTC, fares cents, distances meters and durations minutes. The previous and current periods each span 28 days.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Mobility analytics engine comparison' in the demo app (`npm run demo:en`) and try the following.

1. Keep the default 100,000 rows and select 'Prepare data': the unfiltered trip count becomes 100,000 after preparation.
2. Select 07–10 to restrict the time range, then 'Reset filters': the full 0–24 hour range and 100,000 trips return. Zone and distance filters also reset.
3. Select 'Compare engines': inspect each engine's check and samples, plus the requested and actual paths and fallback reasons. Successful runs compare all 458 statistics against JS; an unsupported engine reports an error, not a speed result. Timings depend on the device.
<!-- demo-guide:end -->

## Implementation notes

Both cases use the [shared screen](../../mobility-analytics-screen.tsx); the `benchmark` prop selects the comparison view. `useSelection` binds chart targets inside [charts](../../mobility-charts.tsx). Read the [shared contract](../../mobility-types.ts), [data generator](../../mobility-data.ts), [analysis](../../mobility-analytics.ts), [Worker](../../mobility-worker.ts), [WASM](../../mobility-wasm.ts) and [GPU](../../mobility-gpu.ts) together.

Select 100,000, 1 million, 10 million, 50 million or 100 million rows. Data is generated once for the selected size and retained by the Worker. Raw data uses six columns and 24 bytes per row. Each query scans once, reusing fixed buffers in blocks of at most 65,536 rows. The 16MB working-buffer limit per path does not cap the full raw dataset.

## Limitations

Larger selections require memory and preparation time proportional to data size and may fail at device limits. Distinguish preparation cost from query execution; unreported internal stages are not measured. Inspect the actual engine and fallback reason alongside the requested engine. Auto does not guarantee the fastest path. Performance depends on device, browser, support and input; no latency or throughput is guaranteed. Check aggregate agreement in the comparison results as well as execution time.

Related: [Analytics dashboard](../mobility-analytics/README.md) · [Group totals and ratios](../selection-totals/README.md)

## Reading the results

UTC hour ranges include the start and exclude the end. Morning means 07:00 to just before 10:00. Compare two 28-day periods, not calendar months. Means divide by selected trip count. Empty means and ranges show —. Synthetic records have no missing fields. Repeated routes count as separate trips. Weather and vehicle supply are unknown.

Auto uses JS. Comparison forces JS, WASM SIMD and WebGPU and reports errors separately. All 458 integer aggregates must agree. Partial sums fit u32 within 65,536 rows and totals fit exact JS integers. The example Worker analyzes raw trips. useSelection binds the aggregated charts.

With 34 runs, p50 and p95 use 30 scans after the first and three warmups. Mean copy and compute/wait times use all 34 runs. GPU writes include settings. Device work and readback overlap. See [measurements and reproduction](../../../docs/webgpu-verification.md#paired-gpu-batches).

WebGPU writes up to 65,536 rows at a time and submits up to three blocks together. Two slots overlap. Each batch preserves sums as low and high 32-bit words. WebGPU retains six columns for up to 10 million trips (240 MB) on the first query. Changing a filter then uploads zero source bytes. GPU shows retained MB and ↑ shows MB uploaded for this query. Larger inputs, binding limits or allocation rejection use streaming slots. Switching engines, replacing data or starting a comparison releases the session. Input bytes count all runs. Encoding, mapping, GPU and merge times are means per run. Waits overlap. Dragging on the map selects the last zone.
