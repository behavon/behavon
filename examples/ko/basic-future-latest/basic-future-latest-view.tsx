import { useSyncExternalStore } from "react";
import Behavon, { FutureCancellationError, type FutureSnapshot, type TypedModelRef } from "behavon";
import type { BasicFutureLatestPort } from "./basic-future-latest";

function formatSnapshot(snapshot: FutureSnapshot<string>): string {
  switch (snapshot.status) {
    case "idle":
    case "pending":
      return snapshot.status;
    case "fulfilled":
      return `fulfilled (${snapshot.value})`;
    case "rejected":
      return snapshot.reason instanceof FutureCancellationError
        ? `rejected (cancelled: ${snapshot.reason.kind})`
        : `rejected (${String(snapshot.reason)})`;
  }
}

export function BasicFutureLatestView({
  model,
}: {
  readonly model: TypedModelRef<BasicFutureLatestPort>;
}) {
  const view = useSyncExternalStore(
    Behavon.subscribe(model.view),
    Behavon.getSnapshot(model.view),
  );
  if (view === undefined) return null;
  return (
    <section aria-label="useFuture latest 실습">
      <p>
        현재 상태: <output data-snapshot>{formatSnapshot(view.snapshot)}</output>
      </p>
      <div>
        <button type="button" onClick={() => model.requestA()}>A 요청</button>
        <button type="button" onClick={() => model.requestB()}>B 요청</button>
        <button type="button" onClick={() => model.resolveA()}>A 완료</button>
        <button type="button" onClick={() => model.resolveB()}>B 완료</button>
        <button type="button" onClick={() => model.abortActive()}>명시적 취소 (abort)</button>
        <button type="button" onClick={() => model.rejectCancelledLate()}>취소된 실행 지연 오류 발생 (late-rejection)</button>
      </div>
      <ul aria-label="실행별 취소 상태" data-runs>
        {view.runs.map((run) => (
          <li key={run.id}>
            {run.task}#{run.id}: {run.phase} / signal.aborted={String(run.signalAborted)}
            {run.cancellationKind ? ` (${run.cancellationKind})` : ""}
          </li>
        ))}
      </ul>
      <p data-events>이벤트: {view.events.join(", ") || "없음"}</p>
      <p data-diagnostics>지연 오류 진단: {view.lateRejections.join(", ") || "없음"}</p>
    </section>
  );
}
