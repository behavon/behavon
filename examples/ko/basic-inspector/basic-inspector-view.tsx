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
    <section aria-label="behavon/inspector 및 behavon/eslint 실습">
      <p>
        대상 값: <output data-subject>{subject.count} ({subject.tag})</output> / 런타임 인스펙터:{" "}
        <span data-mode>{summary.inspectorEnabled ? "live (development)" : "stripped (production — offline replay)"}</span>
      </p>
      <div>
        <button type="button" onClick={() => model.clickWithReason()}>원인 태그 증가 (withInspectionReason)</button>
        <button type="button" onClick={() => model.syncExternalCause()}>외부 인과 기록 (+5, recordExternalEvent)</button>
        <button type="button" onClick={() => model.refreshReport()}>세션 재집계 (exportSession)</button>
      </div>
      <p data-reasons>
        기록된 평가: {summary.evaluationCount} / 원인(reason): {summary.latestReasons.join(", ") || "없음"} / 외부 이벤트:{" "}
        {summary.externalEventCount}
      </p>
      <p data-diff>
        마지막 출력 Diff: {summary.diffEntries.join(", ") || "변경 없음"} / 경로 조회(output.count):{" "}
        {String(summary.lookedUpCount)} / 오프라인 재생 Model 수: {summary.offlineModelCount}
      </p>
      {summary.inspectorEnabled ? (
        <div>
          <button type="button" onClick={() => model.mergeStats()}>장기 통계 수집 및 병합</button>
          <p>모의 요청 대기 시간 A = 1, 1 ms · B = 10 ms</p>
          {view.stats && (
            <table data-stats>
              <thead><tr><th>세션</th><th>건수</th><th>평균</th><th>구간별 건수</th></tr></thead>
              <tbody>{view.stats.map((row, index) => (
                <tr key={index}>
                  <th>{["A", "B", "A + B"][index]}</th>
                  <td>{row.count}</td><td>{row.meanMs} ms</td><td>{row.ranges.join(" · ")}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
      ) : <p>장기 통계 수집은 개발 모드에서 실행하세요.</p>}
      <p data-eslint>
        공개 Hook 수: {summary.publicHookCount} / ESLint 규칙: {summary.eslintRuleNames.join(", ")}
      </p>
    </section>
  );
}
