import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { BasicStatePort } from "./basic-state";

export function BasicStateScreen({ model }: { readonly model: TypedModelRef<BasicStatePort> }) {
  const view = useSyncExternalStore(
    Behavon.subscribe(model.view),
    Behavon.getSnapshot(model.view),
  );
  if (view === undefined) return null;
  return (
    <section>
      <output aria-label="Current count" data-count>{view.count}</output>
      <p data-step>Step: {view.step}</p>
      <button type="button" onClick={() => model.increment()}>Increment once</button>
      <button type="button" onClick={() => model.setStepAndRestart(2)}>Set step to 2 and restart</button>
      <button type="button" onClick={() => model.doubleDirect()}>Direct value twice</button>
      <button type="button" onClick={() => model.doubleFunctional()}>Functional twice</button>
      <button type="button" onClick={() => model.reset()}>Reset</button>
    </section>
  );
}
