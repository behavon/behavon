import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { BasicMutablePort } from "./basic-mutable";

export function BasicMutableScreen({ model }: { readonly model: TypedModelRef<BasicMutablePort> }) {
  const view = useSyncExternalStore(
    Behavon.subscribe(model.view),
    Behavon.getSnapshot(model.view),
  );
  if (view === undefined) return null;
  return (
    <section>
      <output aria-label="반영 횟수" data-flush-tick>{view.flushTick}</output>
      <ul aria-label="화면에 반영된 기록">
        {view.visibleEntries.map((entry) => (
          <li key={entry}>{entry}</li>
        ))}
      </ul>
      <button type="button" onClick={() => model.recordDraft("event")}>버퍼에 기록 (재평가 없음)</button>
      <button type="button" onClick={() => model.flush()}>화면에 반영 (재평가)</button>
      <button type="button" onClick={() => model.clear()}>초기화</button>
    </section>
  );
}
