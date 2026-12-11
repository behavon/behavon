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
        Order: <strong>{view.orderId}</strong> / Current stage: <output>{view.activeStage}</output>
      </p>
      <p>
        Process: <code data-stages>{view.stages.join(" -> ")}</code>
      </p>
      <p>
        Installed rules: <code data-rules>{view.rules.join(", ")}</code>
      </p>
      {view.lastRejection ? <p role="alert">Rejected: {view.lastRejection}</p> : null}

      <fieldset>
        <legend>Advance the order</legend>
        {view.stages.slice(1).map((stage) => (
          <button key={stage} type="button" onClick={() => workflow.advance(stage)}>
            Advance to {stage}
          </button>
        ))}
      </fieldset>

      <fieldset>
        <legend>Policy commands (change the running workflow)</legend>
        <button type="button" onClick={() => workflow.insertBefore("ship", "inspect")}>
          Insert inspect before ship
        </button>
        <button type="button" onClick={() => workflow.insertBefore("inspect", "approve")}>
          Insert approve before inspect
        </button>
        <button type="button" onClick={() => workflow.removeStage("approve")}>
          Remove approve
        </button>
      </fieldset>

      <h3>History</h3>
      <ul data-trace>
        {view.trace.map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ul>
    </section>
  );
}
