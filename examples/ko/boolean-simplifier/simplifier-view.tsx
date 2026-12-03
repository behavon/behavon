import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { SimplifierPort } from "./simplifier";

export function SimplifierView({ simplifier }: { readonly simplifier: TypedModelRef<SimplifierPort> }) {
  const view = useSyncExternalStore(Behavon.subscribe(simplifier.view), Behavon.getSnapshot(simplifier.view));
  if (view === undefined) return null;
  // "done" is known only after a step found no law to apply. Until then more may or may not be left.
  const progress = view.done
    ? "더 줄일 것이 없습니다"
    : view.steps.length === 0 ? "아직 줄이지 않았습니다" : "법칙을 적용했습니다";
  return (
    <section>
      <output>{view.expression}</output>
      <p>{progress}</p>
      <button type="button" disabled={view.done} onClick={() => simplifier.step()}>한 단계</button>
      <button type="button" disabled={view.done} onClick={() => simplifier.simplify()}>끝까지</button>
      <h3>적용된 법칙</h3>
      <ol>{view.steps.map((line, index) => <li key={index}>{line}</li>)}</ol>
    </section>
  );
}
