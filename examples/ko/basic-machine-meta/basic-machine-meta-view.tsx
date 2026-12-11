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
    <section aria-label="머신 규칙 교체와 메타 리플렉션 실습">
      <p>
        대상 상태: <output data-target-term>{view.targetTerm}</output> / 대상 규칙:{" "}
        <span data-target-rules>{view.targetRules.join(", ")}</span>
      </p>
      <p data-supervisor>감독자 메타 결과: {view.supervisorResult}</p>
      <div>
        <button type="button" onClick={() => supervisor.metaApplyApprove()}>승인 실행 (metaApply)</button>
        <button type="button" onClick={() => supervisor.metaUpgradeVip()}>VIP 승인 규칙 교체 (metaReplaceRule)</button>
        <button type="button" onClick={() => supervisor.metaResetAndStep()}>초안 복귀 후 1단계 (metaSeq)</button>
        <button type="button" onClick={() => supervisor.metaAddArchive()}>보관 규칙 추가 (metaAddRule)</button>
        <button type="button" onClick={() => supervisor.metaDelArchive()}>보관 규칙 제거 (metaDelRule)</button>
        <button type="button" onClick={() => supervisor.controllerResetStandard()}>기본 규칙·초안 복원 (controller)</button>
      </div>
      <p data-reflection>
        q/unquote: {view.reflection.quotedOp} → {view.reflection.unquotedFormatted} | up/down:{" "}
        {view.reflection.liftedFormatted} → {view.reflection.loweredFormatted}
      </p>
    </section>
  );
}
