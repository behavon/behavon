import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { BasicMemoPort } from "./basic-memo";

export function BasicMemoScreen({ model }: { readonly model: TypedModelRef<BasicMemoPort> }) {
  const view = useSyncExternalStore(
    Behavon.subscribe(model.view),
    Behavon.getSnapshot(model.view),
  );
  if (view === undefined) return null;
  return (
    <section>
      <output aria-label="List recomputations" data-revisions>{view.listRevisions}</output>
      <p data-note-count>Unrelated clicks: {view.noteCount}</p>
      <p data-query>Filter: {view.query || "all"}</p>
      <ul aria-label="Filtered items">
        {view.matches.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <button type="button" onClick={() => model.setQuery("ap")}>Filter 'ap'</button>
      <button type="button" onClick={() => model.setQuery("be")}>Filter 'be'</button>
      <button type="button" onClick={() => model.bumpNote()}>Change unrelated state</button>
      <button type="button" onClick={() => model.reset()}>Reset</button>
    </section>
  );
}
