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
    <section aria-label="useMachine 규칙 및 이력 실습">
      <p>
        개찰구: <output data-gate>{view.gate}</output> / 크레딧: <output data-credits>{view.credits}</output> / 통과 표시:{" "}
        <output data-passed>{view.passed}</output>
      </p>
      <p data-term>현재 Term: {view.formattedTerm}</p>
      <p data-command>마지막 명령: {view.lastCommand}</p>
      <div>
        <button type="button" onClick={() => model.addCredit()}>크레딧 추가 (apply)</button>
        <button type="button" onClick={() => model.applyOpenGate()}>문 열기 시도 (apply open-gate)</button>
        <button type="button" onClick={() => model.applyPass()}>통과 (apply pass)</button>
        <button type="button" onClick={() => model.stepOnce()}>한 단계 실행 (step)</button>
        <button type="button" onClick={() => model.rewriteAll()}>연속 실행 (rewrite 10)</button>
      </div>
      <p data-trace>이력(trace): {view.traceLines.join(" → ") || "없음"}</p>
    </section>
  );
}
