# Demo app

Each card and case opening shows a primary purpose alongside its difficulty: API learning focuses on calls and results; Integration on connecting APIs; Problem solving on a situation, action, and outcome; Architecture on design choices; Verification & experiments on reference values and comparisons. Start with selection and joins in `basic-selection`, then compare group totals and whole-data versus visible-data denominators in `selection-totals`.

Browse, filter by multi-domain theme keywords, and run all 61 cases in one React app.

## Running

```sh
# build behavon first, from the repository root
npm run build

cd examples
npm install
npm run demo:en
```

Opening the app without a hash shows the self-guided **Overview** map and the 6-step starter path; appending a stable case id such as `#counter` opens that case directly.

## What it shows

- **Self-explanatory Overview home**: Without reading any README first, visitors see the **6-step starter path** and cards for all 61 examples displaying their stable `id`, canonical title, **When to read** entry reason, and theme keywords.
- **14 multi-tag keyword chips**: Combine one or more chips across **Core mechanisms** (state, React, wiring, async, time), **Application domains** (high-perf arrays, transactions, D3 data viz, games/simulations, servers, architecture, DevTools), and **Machines & PL** (state machines/workflows, logic/PL) with live matching counts.
- **Consistent learning guide & editor file paths**: Above every running case, `DemoGuideView` displays the `id` badge, canonical title, **When to read**, clickable keyword chips, **Key files (`examples/...`)**, and the six learning questions (**1. Purpose · 2. APIs used · 3. Prerequisites · 4. Run and observe · 5. Try changing · 6. Related examples**).
- **Safe screen-before-Model teardown**: Renders the next screen (another case or the Overview home) via `flushSync` first, confirms the previous screen is unmounted, and only then calls `dispose()` on the previous Models.
- **Browser simulation services**: External services (search, upload, DB, quotes, WebSocket chat, and API server Gateway) run immediately in the browser against deterministic in-memory adapters (`browser-services.ts` and view harnesses), while full Node runtime code stays alongside in each example folder.

## Files

| File | Role |
| --- | --- |
| [../../catalog.ts](../../catalog.ts) | Single source of truth for canonical bilingual titles, `whenToRead`, 14 theme tags, key source paths, and the starter path. |
| [../../demo-overview.tsx](../../demo-overview.tsx) | Shared `DemoOverview` home component and multi-tag/tier/query filtering helpers. |
| [cases.tsx](./cases.tsx) | Per-case interactive `guide` steps and Model/screen lifecycle (`create`), enriched from `catalog.ts`. |
| [demo-guide.tsx](./demo-guide.tsx) | `DemoGuideView`: renders entry reasons, keyword chips, key source files, and the 6-question guide above a case. |
| [demo-host.tsx](./demo-host.tsx) | `createDemoHost`: switches cleanly between the Overview map and active cases while disposing Models safely. |
| [browser-services.ts](./browser-services.ts) | Browser fakes for the search, upload, DB, quote, and WebSocket services. |
| [main.tsx](./main.tsx), [index.html](./index.html) | Overview button, 14-tag filter bar, tier/search/case controls, Start over button, and `#id` routing. |
| [vite.config.ts](./vite.config.ts) | The configuration of `npm run demo:en`. |
| [demo-host.test.tsx](./demo-host.test.tsx) | Checks Model disposal when switching cases or returning to Overview, restarting, opening all 61 cases, and quoted source lines. |
| [guide-steps.test.tsx](./guide-steps.test.tsx) | Executes the interactive guide steps against real rendered demo cases. |
| [`ko/demo/readme-guide.test.ts`](../../ko/demo/readme-guide.test.ts) | Verifies `examples/README.md`, the generated catalog index in `ko/README.md` and `en/README.md`, and per-case `demo-guide` blocks. |
| [main.test.tsx](./main.test.tsx) | Loads `index.html` and `main.tsx` into jsdom and verifies the Overview home, multi-tag AND filtering, empty-result reset, and case navigation. |
| [browser-services.test.ts](./browser-services.test.ts) | Checks the answers and cancellation of the fake services. |
