import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { LambdaPort } from "./lambda";

// "limit" means the asked number of steps was applied. Whether more is left is not known until the next step.
const statusText = {
  ready: "Not started",
  stuck: "Nothing left to reduce",
  limit: "Reduced this far. There may be more",
};

export function LambdaView({ lambda }: { readonly lambda: TypedModelRef<LambdaPort> }) {
  const view = useSyncExternalStore(Behavon.subscribe(lambda.view), Behavon.getSnapshot(lambda.view));
  if (view === undefined) return null;
  const finished = view.status === "stuck";
  return (
    <section>
      <output>{view.term}</output>
      <p>{statusText[view.status]}</p>
      <p>Rules applied: {view.steps}</p>
      <button type="button" disabled={finished} onClick={() => lambda.reduce(1)}>One step</button>
      <button type="button" disabled={finished} onClick={() => lambda.reduce(50)}>50 steps</button>
    </section>
  );
}
