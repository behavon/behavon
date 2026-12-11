import { useSyncExternalStore } from "react";
import Behavon, { rl, term, v, type TypedModelRef } from "behavon";
import { formatTerm } from "../reflective-order/format";
import type { CompileOutcome, RuleCompilerPort } from "./compiler";

const forward = rl("forward", term("f", v("X")), term("g", v("X")));
const lossy = rl("lossy", term("f", v("X"), v("Y")), term("g", v("X")));

function outcomeText(outcome: CompileOutcome): string {
  switch (outcome.kind) {
    case "idle":
      return "아직 컴파일하지 않았습니다.";
    case "compiled":
      return `생성: ${formatTerm(outcome.rule)} (${outcome.installed ? "설치됨" : "설치 안 됨"})`;
    case "rejected":
    case "unsupported":
      return `${outcome.kind}: ${outcome.reason}`;
  }
}

export function RuleCompilerPanel({ compiler }: { readonly compiler: TypedModelRef<RuleCompilerPort> }) {
  const view = useSyncExternalStore(Behavon.subscribe(compiler.view), Behavon.getSnapshot(compiler.view));
  if (view === undefined) return null;

  return (
    <section>
      <p>
        대상 머신의 항: <output data-target>{formatTerm(view.targetTerm)}</output>
      </p>
      <p>
        대상 머신의 규칙: <code data-rules>{view.targetRules.length === 0 ? "(없음)" : view.targetRules.join(", ")}</code>
      </p>

      <fieldset>
        <legend>규칙 컴파일</legend>
        <button type="button" onClick={() => compiler.compileReverse(forward, "undo")}>
          f(X) → g(X) 반전
        </button>
        <button type="button" onClick={() => compiler.compileReverse(lossy, "undo-lossy")}>
          f(X, Y) → g(X) 반전
        </button>
      </fieldset>

      <button type="button" onClick={() => compiler.stepTarget()}>
        대상 한 단계
      </button>

      <p data-outcome role={view.outcome.kind === "rejected" ? "alert" : undefined}>
        {outcomeText(view.outcome)}
      </p>
    </section>
  );
}
