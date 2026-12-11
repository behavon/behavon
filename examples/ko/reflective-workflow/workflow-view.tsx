import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { ReflectiveWorkflowPort } from "./workflow";

export function WorkflowPanel({ workflow }: {
  readonly workflow: TypedModelRef<ReflectiveWorkflowPort>;
}) {
  const view = useSyncExternalStore(Behavon.subscribe(workflow.view), Behavon.getSnapshot(workflow.view));
  if (view === undefined) return null;

  return (
    <section>
      <p>
        주문: <strong>{view.orderId}</strong> / 현재 단계: <output>{view.activeStage}</output>
      </p>
      <p>
        프로세스: <code data-stages>{view.stages.join(" -> ")}</code>
      </p>
      <p>
        설치된 규칙: <code data-rules>{view.rules.join(", ")}</code>
      </p>
      {view.lastRejection ? <p role="alert">거부 사유: {view.lastRejection}</p> : null}

      <fieldset>
        <legend>주문 진행</legend>
        {view.stages.slice(1).map((stage) => (
          <button key={stage} type="button" onClick={() => workflow.advance(stage)}>
            {stage} 진행
          </button>
        ))}
      </fieldset>

      <fieldset>
        <legend>정책 명령 (실행 중 워크플로우 변경)</legend>
        <button type="button" onClick={() => workflow.insertBefore("ship", "inspect")}>
          배송 전 검수 삽입
        </button>
        <button type="button" onClick={() => workflow.insertBefore("inspect", "approve")}>
          검수 전 승인 삽입
        </button>
        <button type="button" onClick={() => workflow.removeStage("approve")}>
          승인 단계 제거
        </button>
      </fieldset>

      <h3>실행 이력</h3>
      <ul data-trace>
        {view.trace.map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ul>
    </section>
  );
}
