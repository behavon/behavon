import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { ArithmeticPort } from "./arithmetic";

export function ArithmeticView({ arithmetic }: { readonly arithmetic: TypedModelRef<ArithmeticPort> }) {
  const view = useSyncExternalStore(Behavon.subscribe(arithmetic.view), Behavon.getSnapshot(arithmetic.view));
  if (view === undefined) return null;
  // Once the term is a plain numeral no rule matches any more.
  const finished = view.result !== undefined;
  return (
    <section>
      <output>{`${view.expression} = ${view.result ?? "?"}`}</output>
      <p>Current term: <code>{view.term}</code></p>
      <p>Rules applied: {view.steps}</p>
      <button type="button" disabled={finished} onClick={() => arithmetic.calculate(1)}>One step</button>
      <button type="button" disabled={finished} onClick={() => arithmetic.calculate(1000)}>Calculate</button>
    </section>
  );
}
