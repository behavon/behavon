import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { BasicMachinePort } from "./basic-machine";

export function BasicMachineView({
  model,
}: {
  readonly model: TypedModelRef<BasicMachinePort>;
}) {
  const view = useSyncExternalStore(
    Behavon.subscribe(model.view),
    Behavon.getSnapshot(model.view),
  );
  if (view === undefined) return null;
  return (
    <section aria-label="useMachine rules and trace exercise">
      <p>
        Gate: <output data-gate>{view.gate}</output> / Credits: <output data-credits>{view.credits}</output> / Passed flag:{" "}
        <output data-passed>{view.passed}</output>
      </p>
      <p data-term>Current term: {view.formattedTerm}</p>
      <p data-command>Last command: {view.lastCommand}</p>
      <div>
        <button type="button" onClick={() => model.addCredit()}>Add credit (apply)</button>
        <button type="button" onClick={() => model.applyOpenGate()}>Try open gate (apply open-gate)</button>
        <button type="button" onClick={() => model.applyPass()}>Pass gate (apply pass)</button>
        <button type="button" onClick={() => model.stepOnce()}>Step once (step)</button>
        <button type="button" onClick={() => model.rewriteAll()}>Rewrite up to 10 (rewrite)</button>
      </div>
      <p data-trace>Trace: {view.traceLines.join(" → ") || "none"}</p>
    </section>
  );
}
