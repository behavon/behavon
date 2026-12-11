import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { BasicMutablePort } from "./basic-mutable";

export function BasicMutableScreen({ model }: { readonly model: TypedModelRef<BasicMutablePort> }) {
  const view = useSyncExternalStore(
    Behavon.subscribe(model.view),
    Behavon.getSnapshot(model.view),
  );
  if (view === undefined) return null;
  return (
    <section>
      <output aria-label="Flush count" data-flush-tick>{view.flushTick}</output>
      <ul aria-label="Published entries">
        {view.visibleEntries.map((entry) => (
          <li key={entry}>{entry}</li>
        ))}
      </ul>
      <button type="button" onClick={() => model.recordDraft("event")}>Record to buffer (no re-eval)</button>
      <button type="button" onClick={() => model.flush()}>Flush to screen (re-eval)</button>
      <button type="button" onClick={() => model.clear()}>Reset</button>
    </section>
  );
}
