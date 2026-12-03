import { useState, useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { FamilyPort } from "./family";

export function FamilyView({ family }: { readonly family: TypedModelRef<FamilyPort> }) {
  const view = useSyncExternalStore(Behavon.subscribe(family.view), Behavon.getSnapshot(family.view));
  const [parent, setParent] = useState("");
  const [child, setChild] = useState("");
  if (view === undefined) return null;
  const older = parent.trim();
  const younger = child.trim();
  const given = view.facts.filter((fact) => fact.startsWith("parent("));
  const derived = view.facts.filter((fact) => fact.startsWith("ancestor("));
  // The Model would keep the same fact twice, so a fact that is already there is not sent again.
  const known = given.includes(`parent(${older}, ${younger})`);
  return (
    <section>
      <label>부모 <input aria-label="부모" value={parent} onChange={(event) => setParent(event.target.value)} /></label>
      <label>자식 <input aria-label="자식" value={child} onChange={(event) => setChild(event.target.value)} /></label>
      <button
        type="button"
        disabled={older === "" || younger === "" || known}
        onClick={() => {
          family.addParent(older, younger);
          setParent("");
          setChild("");
        }}
      >
        사실 추가
      </button>
      <button type="button" onClick={() => family.infer()}>추론</button>
      {known && <p role="status">이미 있는 사실입니다</p>}
      <h3>주어진 사실</h3>
      <ul data-given>{given.map((fact) => <li key={fact}>{fact}</li>)}</ul>
      <h3>끌어낸 사실</h3>
      <ul data-derived>{derived.map((fact) => <li key={fact}>{fact}</li>)}</ul>
    </section>
  );
}
