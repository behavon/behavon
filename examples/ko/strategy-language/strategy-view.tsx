import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import { formatTerm } from "../reflective-order/format";
import { sApply, sLimit, sRepeat, sSeq, sSkip, sStep, type StrategyOutcome } from "./strategy";
import type { StrategyDemoPort } from "./strategy-demo";

const strategies = [
  { name: "repeat(step)", strategy: sRepeat(sStep()) },
  { name: "seq(skip, seq(apply(ab), skip))", strategy: sSeq(sSkip(), sSeq(sApply("ab"), sSkip())) },
  { name: "limit(1, seq(skip, apply(ab)))", strategy: sLimit(1, sSeq(sSkip(), sApply("ab"))) },
];

function outcomeText(outcome: StrategyOutcome): string {
  const applied = "appliedCount" in outcome ? `, ${outcome.appliedCount}번 적용` : "";
  return `${outcome.status}: ${formatTerm(outcome.term)}${applied}`;
}

export function StrategyPanel({ demo }: { readonly demo: TypedModelRef<StrategyDemoPort> }) {
  const view = useSyncExternalStore(Behavon.subscribe(demo.view), Behavon.getSnapshot(demo.view));
  if (view === undefined) return null;
  const run = view.run;

  return (
    <section>
      <p>
        대상 머신의 규칙: <code>ab: a → b</code>, <code>bc: b → c</code> / 처음 항: <code>a</code>
      </p>
      <fieldset>
        <legend>전략 실행</legend>
        {strategies.map(({ name, strategy }) => (
          <button key={name} type="button" onClick={() => demo.run(strategy)}>
            {name}
          </button>
        ))}
      </fieldset>

      {run === undefined ? (
        <p>전략을 고르면 적은 그대로와 최적화한 뒤를 같은 대상에서 실행합니다.</p>
      ) : (
        <dl>
          <dt>적은 전략</dt>
          <dd>
            <code data-strategy>{formatTerm(run.strategy)}</code>
          </dd>
          <dt>그대로 실행</dt>
          <dd>
            <output data-original>{outcomeText(run.original)}</output>
          </dd>
          <dt>최적화한 전략</dt>
          <dd>
            <code data-optimized>{formatTerm(run.optimized)}</code>
          </dd>
          <dt>최적화한 뒤 실행</dt>
          <dd>
            <output data-after>{outcomeText(run.afterOptimizing)}</output>
          </dd>
        </dl>
      )}
    </section>
  );
}
