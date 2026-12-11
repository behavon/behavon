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
    <section aria-label="Resource lifecycle and action fencing">
      <p>
        Resource phase: <output data-field="phase">{view.phase}</output>
      </p>
      <p>
        Closed by (<code>closedBy</code>):{" "}
        <output data-field="closed-by">{view.closedBy ?? "-"}</output> (reason:{" "}
        <output data-field="reason">{view.reason ?? "-"}</output>)
      </p>
      <p>
        Action status: <output data-field="action-outcome">{view.actionOutcome}</output> (
        <output data-field="action-detail">{view.actionDetail}</output>)
      </p>
      <div>
        <button type="button" onClick={() => resourceDemo.requestOpen()}>Start open</button>
        <button type="button" onClick={() => resourceDemo.completeOpen()}>Finish open</button>
        <button type="button" onClick={() => resourceDemo.startAction("job-1")}>Start action</button>
        <button type="button" onClick={() => resourceDemo.completeAction()}>Finish action</button>
        <button type="button" onClick={() => resourceDemo.requestClose()}>
          Graceful close
        </button>
        <button type="button" onClick={() => resourceDemo.completeClose()}>Finish close</button>
        <button type="button" onClick={() => resourceDemo.requestAbort()}>
          Force abort
        </button>
      </div>
    </section>
  );
}
