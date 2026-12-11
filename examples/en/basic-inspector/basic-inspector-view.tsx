import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { BasicInspectorPort } from "./basic-inspector";

export function BasicInspectorView({
  model,
}: {
  readonly model: TypedModelRef<BasicInspectorPort>;
}) {
  const view = useSyncExternalStore(
    Behavon.subscribe(model.view),
    Behavon.getSnapshot(model.view),
  );
  if (view === undefined) return null;
  const { subject, summary } = view;
  return (
    <section aria-label="behavon/inspector and behavon/eslint exercise">
      <p>
        Subject output: <output data-subject>{subject.count} ({subject.tag})</output> / Runtime inspector:{" "}
        <span data-mode>{summary.inspectorEnabled ? "live (development)" : "stripped (production — offline replay)"}</span>
      </p>
      <div>
        <button type="button" onClick={() => model.clickWithReason()}>Bump with reason (withInspectionReason)</button>
        <button type="button" onClick={() => model.syncExternalCause()}>Record external cause (+5, recordExternalEvent)</button>
        <button type="button" onClick={() => model.refreshReport()}>Re-query session (exportSession)</button>
      </div>
      <p data-reasons>
        Evaluations: {summary.evaluationCount} / Reasons: {summary.latestReasons.join(", ") || "none"} / External events:{" "}
        {summary.externalEventCount}
      </p>
      <p data-diff>
        Latest output diff: {summary.diffEntries.join(", ") || "no change"} / Path lookup (output.count):{" "}
        {String(summary.lookedUpCount)} / Offline replay models: {summary.offlineModelCount}
      </p>
      {summary.inspectorEnabled ? (
        <div>
          <button type="button" onClick={() => model.mergeStats()}>Collect and merge long-term stats</button>
          <p>Simulated request waits A = 1, 1 ms · B = 10 ms</p>
          {view.stats && (
            <table data-stats>
              <thead><tr><th>Session</th><th>Count</th><th>Mean</th><th>Counts by interval</th></tr></thead>
              <tbody>{view.stats.map((row, index) => (
                <tr key={index}>
                  <th>{["A", "B", "A + B"][index]}</th>
                  <td>{row.count}</td><td>{row.meanMs} ms</td><td>{row.ranges.join(" · ")}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
      ) : <p>Run in development mode to collect long-term stats.</p>}
      <p data-eslint>
        Public Hooks: {summary.publicHookCount} / ESLint rules: {summary.eslintRuleNames.join(", ")}
      </p>
    </section>
  );
}
