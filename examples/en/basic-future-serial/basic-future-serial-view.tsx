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
    <section aria-label="useFuture serial exercise">
      <p>
        Status: <output data-status>{statusText}</output> / Active: <span data-active>{view.active ?? "none"}</span>
      </p>
      <div>
        <button type="button" onClick={() => model.enqueueA()}>Enqueue A</button>
        <button type="button" onClick={() => model.enqueueB()}>Enqueue B</button>
        <button type="button" onClick={() => model.resolveA()}>Resolve A</button>
        <button type="button" onClick={() => model.resolveB()}>Resolve B</button>
        <button type="button" onClick={() => model.abortCurrent()}>Abort current</button>
      </div>
      <p data-queued>Queued: {view.queued.join(", ") || "none"}</p>
      <p data-started>Started factory calls: {view.started.join(", ") || "none"}</p>
      <p data-completed>Completed: {view.completed.join(", ") || "none"}</p>
      <p data-cancelled>Cancelled: {view.cancelled.join(", ") || "none"}</p>
    </section>
  );
}
