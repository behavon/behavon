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
      <output aria-label="현재 값" data-count>{view.count}</output>
      <p data-step>증가량: {view.step}</p>
      <button type="button" onClick={() => model.increment()}>한 번 증가</button>
      <button type="button" onClick={() => model.setStepAndRestart(2)}>증가량 2로 바꾸고 다시 시작</button>
      <button type="button" onClick={() => model.doubleDirect()}>일반 값 2회 호출</button>
      <button type="button" onClick={() => model.doubleFunctional()}>함수형 2회 호출</button>
      <button type="button" onClick={() => model.reset()}>초기화</button>
    </section>
  );
}
