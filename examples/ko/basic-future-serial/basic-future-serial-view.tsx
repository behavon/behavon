import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { BasicFutureSerialPort } from "./basic-future-serial";

export function BasicFutureSerialView({
  model,
}: {
  readonly model: TypedModelRef<BasicFutureSerialPort>;
}) {
  const view = useSyncExternalStore(
    Behavon.subscribe(model.view),
    Behavon.getSnapshot(model.view),
  );
  if (view === undefined) return null;
  const statusText =
    view.snapshot.status === "fulfilled"
      ? `fulfilled (${view.snapshot.value})`
      : view.snapshot.status;
  return (
    <section aria-label="useFuture serial 실습">
      <p>
        상태: <output data-status>{statusText}</output> / 실행 중: <span data-active>{view.active ?? "없음"}</span>
      </p>
      <div>
        <button type="button" onClick={() => model.enqueueA()}>A 추가</button>
        <button type="button" onClick={() => model.enqueueB()}>B 추가</button>
        <button type="button" onClick={() => model.resolveA()}>A 완료</button>
        <button type="button" onClick={() => model.resolveB()}>B 완료</button>
        <button type="button" onClick={() => model.abortCurrent()}>진행 중 작업 취소 (abort)</button>
      </div>
      <p data-queued>대기 중(queued): {view.queued.join(", ") || "없음"}</p>
      <p data-started>시작된 factory 호출(started): {view.started.join(", ") || "없음"}</p>
      <p data-completed>완료됨(completed): {view.completed.join(", ") || "없음"}</p>
      <p data-cancelled>취소됨(cancelled): {view.cancelled.join(", ") || "없음"}</p>
    </section>
  );
}
