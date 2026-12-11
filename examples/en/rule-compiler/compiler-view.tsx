import { useSyncExternalStore } from "react";
import Behavon, { rl, term, v, type TypedModelRef } from "behavon";
import { formatTerm } from "../reflective-order/format";
import type { CompileOutcome, RuleCompilerPort } from "./compiler";

const forward = rl("forward", term("f", v("X")), term("g", v("X")));
const lossy = rl("lossy", term("f", v("X"), v("Y")), term("g", v("X")));

function outcomeText(outcome: CompileOutcome): string {
  switch (outcome.kind) {
    case "idle":
      return "Nothing compiled yet.";
    case "compiled":
      return `Generated: ${formatTerm(outcome.rule)} (${outcome.installed ? "installed" : "not installed"})`;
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
        Target machine term: <output data-target>{formatTerm(view.targetTerm)}</output>
      </p>
      <p>
        Target machine rules: <code data-rules>{view.targetRules.length === 0 ? "(none)" : view.targetRules.join(", ")}</code>
      </p>

      <fieldset>
        <legend>Compile a rule</legend>
        <button type="button" onClick={() => compiler.compileReverse(forward, "undo")}>
          Reverse f(X) → g(X)
        </button>
        <button type="button" onClick={() => compiler.compileReverse(lossy, "undo-lossy")}>
          Reverse f(X, Y) → g(X)
        </button>
      </fieldset>

      <button type="button" onClick={() => compiler.stepTarget()}>
        Step the target
      </button>

      <p data-outcome role={view.outcome.kind === "rejected" ? "alert" : undefined}>
        {outcomeText(view.outcome)}
      </p>
    </section>
  );
}
