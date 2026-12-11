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
    <section aria-label="useFuture latest exercise">
      <p>
        Current status: <output data-snapshot>{formatSnapshot(view.snapshot)}</output>
      </p>
      <div>
        <button type="button" onClick={() => model.requestA()}>Request A</button>
        <button type="button" onClick={() => model.requestB()}>Request B</button>
        <button type="button" onClick={() => model.resolveA()}>Resolve A</button>
        <button type="button" onClick={() => model.resolveB()}>Resolve B</button>
        <button type="button" onClick={() => model.abortActive()}>Abort active</button>
        <button type="button" onClick={() => model.rejectCancelledLate()}>Reject cancelled run late</button>
      </div>
      <ul aria-label="Run cancellation status" data-runs>
        {view.runs.map((run) => (
          <li key={run.id}>
            {run.task}#{run.id}: {run.phase} / signal.aborted={String(run.signalAborted)}
            {run.cancellationKind ? ` (${run.cancellationKind})` : ""}
          </li>
        ))}
      </ul>
      <p data-events>Events: {view.events.join(", ") || "none"}</p>
      <p data-diagnostics>Late rejections: {view.lateRejections.join(", ") || "none"}</p>
    </section>
  );
}
