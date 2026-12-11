import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import { formatTerm } from "../reflective-order/format";
import { sApply, sLimit, sRepeat, sSeq, sSkip, sStep, type StrategyDemoPort, type StrategyOutcome } from "./strategy";

const strategies = [
  { name: "repeat(step)", strategy: sRepeat(sStep()) },
  { name: "seq(skip, seq(apply(ab), skip))", strategy: sSeq(sSkip(), sSeq(sApply("ab"), sSkip())) },
  { name: "limit(1, seq(skip, apply(ab)))", strategy: sLimit(1, sSeq(sSkip(), sApply("ab"))) },
];

function outcomeText(outcome: StrategyOutcome): string {
  const applied = "appliedCount" in outcome ? `, applied ${outcome.appliedCount} times` : "";
  return `${outcome.status}: ${formatTerm(outcome.term)}${applied}`;
}

export function StrategyPanel({ demo }: { readonly demo: TypedModelRef<StrategyDemoPort> }) {
  const view = useSyncExternalStore(Behavon.subscribe(demo.view), Behavon.getSnapshot(demo.view));
  if (view === undefined) return null;
  const run = view.run;

  return (
    <section>
      <p>
        Rules of the target machine: <code>ab: a → b</code>, <code>bc: b → c</code> / Initial term: <code>a</code>
      </p>
      <fieldset>
        <legend>Run a strategy</legend>
        {strategies.map(({ name, strategy }) => (
          <button key={name} type="button" onClick={() => demo.run(strategy)}>
            {name}
          </button>
        ))}
      </fieldset>

      {run === undefined ? (
        <p>Pick a strategy to run it as written and after optimizing, on the same target.</p>
      ) : (
        <dl>
          <dt>Strategy as written</dt>
          <dd>
            <code data-strategy>{formatTerm(run.strategy)}</code>
          </dd>
          <dt>Run as written</dt>
          <dd>
            <output data-original>{outcomeText(run.original)}</output>
          </dd>
          <dt>Optimized strategy</dt>
          <dd>
            <code data-optimized>{formatTerm(run.optimized)}</code>
          </dd>
          <dt>Run after optimizing</dt>
          <dd>
            <output data-after>{outcomeText(run.afterOptimizing)}</output>
          </dd>
        </dl>
      )}
    </section>
  );
}
