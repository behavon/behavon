import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { BasicMachineMetaPort } from "./basic-machine-meta";

export function BasicMachineMetaView({
  supervisor,
}: {
  readonly supervisor: TypedModelRef<BasicMachineMetaPort>;
}) {
  const view = useSyncExternalStore(
    Behavon.subscribe(supervisor.view),
    Behavon.getSnapshot(supervisor.view),
  );
  if (view === undefined) return null;
  return (
    <section aria-label="Machine rule reflection and meta-operations exercise">
      <p>
        Target term: <output data-target-term>{view.targetTerm}</output> / Target rules:{" "}
        <span data-target-rules>{view.targetRules.join(", ")}</span>
      </p>
      <p data-supervisor>Supervisor meta result: {view.supervisorResult}</p>
      <div>
        <button type="button" onClick={() => supervisor.metaApplyApprove()}>Apply approve (metaApply)</button>
        <button type="button" onClick={() => supervisor.metaUpgradeVip()}>Upgrade approve to VIP (metaReplaceRule)</button>
        <button type="button" onClick={() => supervisor.metaResetAndStep()}>Reset to draft & step (metaSeq)</button>
        <button type="button" onClick={() => supervisor.metaAddArchive()}>Add archive rule (metaAddRule)</button>
        <button type="button" onClick={() => supervisor.metaDelArchive()}>Delete archive rule (metaDelRule)</button>
        <button type="button" onClick={() => supervisor.controllerResetStandard()}>Restore standard draft (controller)</button>
      </div>
      <p data-reflection>
        q/unquote: {view.reflection.quotedOp} → {view.reflection.unquotedFormatted} | up/down:{" "}
        {view.reflection.liftedFormatted} → {view.reflection.loweredFormatted}
      </p>
    </section>
  );
}
