# Basic: Causality inspection & Hook lint (inspector · eslint)

Inspects evaluation causes, external correlation, output diffs, and offline session replay with `behavon/inspector`, alongside the public Hook list and rule catalog of `behavon/eslint`.

## Learning guide

<!-- catalog-meta:start (generated from catalog.ts; npm run docs:demo-guide) -->
- **ID**: `basic-inspector` · **Tier**: Basic · Single feature · **Topic**: Developer tools
- **When to read**: When tracing state-change causality, diffs, and offline replays or configuring Behavon's ESLint rules
- **Keywords**: `#DevTools, lint & verification`
<!-- catalog-meta:end -->

1. **Purpose** — Trace why a Model re-evaluated in development using `createInspectionCollector`, `withInspectionReason`, `recordExternalEvent`, and `withExternalCause`; analyze exported sessions with `createOfflineInspectionCollector`, `diffInspectionValues`, `lookupInspectionPath`, and `executeInspectionQuery` (which keep working even when live hooks are stripped in production builds); and inspect the 22 public Hooks and 5 rules from `behavon/eslint`.
2. **APIs used** — [`behavon/inspector`](../../../docs/en/api/inspector.md) (`runtimeInspector`, `createInspectionCollector`, `createOfflineInspectionCollector`, `withInspectionReason`, `withExternalCause`, `recordExternalEvent`, `diffInspectionValues`, `lookupInspectionPath`, `executeInspectionQuery`) and [`behavon/eslint`](../../../docs/en/lint.md) (`behavonPublicHookNames`, `behavonHooksPlugin`).
3. **Prerequisites** — Familiarity with the basic Model and Signal flow in [`counter`](../counter/README.md) makes recorded evaluations and output diffs straightforward to read.
4. **Run and observe** — Click `Bump with reason (withInspectionReason)` then `Re-query session (exportSession)` to see the `user-click` reason and serialized output diff. Next click `Record external cause (+5, recordExternalEvent)` then `Re-query session` to add an external event and `external-sync` cause. In production builds (`dist/prod`), `runtimeInspector.enabled` is `false` and offline replay runs against a sample `ExportedInspectionSession`.
5. **Try changing** — Change `"user-click"` in [basic-inspector.ts](./basic-inspector.ts) to a custom reason label, or change `"output.count"` in `lookupInspectionPath` to `"output.tag"` and observe the looked-up value update.
6. **Related examples** — Attach an inspection collector to [`counter`](../counter/README.md) or multi-Model simulations like [`market-simulation`](../market-simulation/README.md) to trace cross-Model propagation.

## Try it in the demo

<!-- demo-guide:start (generated from demo/cases.tsx; npm run docs:demo-guide) -->
Open 'Basic: Causality inspection & Hook lint (inspector · eslint)' in the demo app (`npm run demo:en`) and try the following.

1. Click 'Bump with reason (withInspectionReason)' then 'Re-query session (exportSession)' to inspect the user-click reason and output diff.
2. Click 'Record external cause (+5, recordExternalEvent)' then 'Re-query session (exportSession)' to see external event correlation.
3. Verify the 22 public Hook names and 5 ESLint rules from behavon/eslint listed below.
4. In development mode, click 'Collect and merge long-term stats'. A (1, 1 ms) and B (10 ms) combine into three samples with a mean of 4 ms and bin counts of two and one.
<!-- demo-guide:end -->

## Files

| File | Role |
| --- | --- |
| [basic-inspector.ts](./basic-inspector.ts) | Watched `SubjectCounter`, collector/offline replay/diff helpers, ESLint metadata helper, and `BasicInspector` Model. |
| [basic-inspector-view.tsx](./basic-inspector-view.tsx) | React view showing live vs stripped mode, reasons, diffs, path lookup, and ESLint rules. |
| [basic-inspector.test.ts](./basic-inspector.test.ts) | Verifies live causal recording, offline replay, diff/path lookup, and the 22 Hooks + 5 ESLint rules. |
| [basic-inspector-view.test.tsx](./basic-inspector-view.test.tsx) | Verifies UI buttons and rendered inspection summary. |

## Usage

```tsx
const driver = createInspectorDriver()
const model = Behavon.createModel(BasicInspector, driver)
const eslintMeta = getEslintPluginMetadata()
void eslintMeta.eslintRuleNames
root.render(<BasicInspectorView model={model} />)
// after unmounting the screen
model.dispose()
driver.dispose()
```
