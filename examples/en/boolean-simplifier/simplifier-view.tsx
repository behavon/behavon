import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { SimplifierPort } from "./simplifier";

export function SimplifierView({ simplifier }: { readonly simplifier: TypedModelRef<SimplifierPort> }) {
  const view = useSyncExternalStore(Behavon.subscribe(simplifier.view), Behavon.getSnapshot(simplifier.view));
  if (view === undefined) return null;
  // "done" is known only after a step found no law to apply. Until then more may or may not be left.
  const progress = view.done
    ? "Nothing left to simplify"
    : view.steps.length === 0 ? "Not simplified yet" : "A law was applied";
  return (
    <section>
      <output>{view.expression}</output>
      <p>{progress}</p>
      <button type="button" disabled={view.done} onClick={() => simplifier.step()}>One step</button>
      <button type="button" disabled={view.done} onClick={() => simplifier.simplify()}>To the end</button>
      <h3>Laws applied</h3>
      <ol>{view.steps.map((line, index) => <li key={index}>{line}</li>)}</ol>
    </section>
  );
}
