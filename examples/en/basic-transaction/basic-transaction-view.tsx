import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { BasicTransactionPort } from "./basic-transaction";

export function BasicTransactionView({
  model,
}: {
  readonly model: TypedModelRef<BasicTransactionPort>;
}) {
  const view = useSyncExternalStore(
    Behavon.subscribe(model.view),
    Behavon.getSnapshot(model.view),
  );
  if (view === undefined) return null;
  return (
    <section aria-label="transaction and Undo/Redo exercise">
      <p>
        left: <output data-left>{view.left}</output> / right: <output data-right>{view.right}</output>
      </p>
      <p data-outcome>Last outcome: {view.lastOutcome} (Undo {view.undoDepth} / Redo {view.redoDepth})</p>
      <div>
        <button type="button" onClick={() => model.move(30)}>Move 30 (commit)</button>
        <button type="button" onClick={() => model.move(200)}>Try move 200 (rollback — insufficient)</button>
        <button type="button" disabled={!view.canUndo} onClick={() => model.undo()}>Undo</button>
        <button type="button" disabled={!view.canRedo} onClick={() => model.redo()}>Redo</button>
      </div>
    </section>
  );
}
