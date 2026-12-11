import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { BasicResourcePort } from "./basic-resource";

export function BasicResourceView({
  resourceDemo,
}: {
  readonly resourceDemo: TypedModelRef<BasicResourcePort>;
}) {
  const view = useSyncExternalStore(
    Behavon.subscribe(resourceDemo.view),
    Behavon.getSnapshot(resourceDemo.view),
  );
  if (view === undefined) return null;

  return (
    <section aria-label="자원 수명과 action 격리">
      <p>
        자원 단계(<code>phase</code>): <output data-field="phase">{view.phase}</output>
      </p>
      <p>
        닫힌 원인(<code>closedBy</code>):{" "}
        <output data-field="closed-by">{view.closedBy ?? "-"}</output> (사유:{" "}
        <output data-field="reason">{view.reason ?? "-"}</output>)
      </p>
      <p>
        작업 상태: <output data-field="action-outcome">{view.actionOutcome}</output> (
        <output data-field="action-detail">{view.actionDetail}</output>)
      </p>
      <div>
        <button type="button" onClick={() => resourceDemo.requestOpen()}>열기 시작</button>
        <button type="button" onClick={() => resourceDemo.completeOpen()}>열기 완료</button>
        <button type="button" onClick={() => resourceDemo.startAction("job-1")}>작업 시작</button>
        <button type="button" onClick={() => resourceDemo.completeAction()}>작업 완료</button>
        <button type="button" onClick={() => resourceDemo.requestClose()}>
          정상 닫기 (close)
        </button>
        <button type="button" onClick={() => resourceDemo.completeClose()}>닫기 완료</button>
        <button type="button" onClick={() => resourceDemo.requestAbort()}>
          강제 중단 (abort)
        </button>
      </div>
    </section>
  );
}
