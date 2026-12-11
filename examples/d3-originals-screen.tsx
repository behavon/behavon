import { useEffect, useState, useSyncExternalStore } from "react";
import { ForceView } from "./selection-force";
import { HorizonView } from "./selection-horizon";
import { LetterView } from "./selection-letters";
import { StateChart } from "./selection-states";
import Behavon, { type TypedModelRef } from "behavon";
import { Original, type OriginalPort, type Case } from "./d3-originals";
import { TreeView } from "./selection-tree";

const sources = {
  letters: ["General Update Pattern", "https://observablehq.com/@d3/general-update-pattern"],
  states: ["Object Constancy", "https://bost.ocks.org/mike/constancy/"],
  tree: ["Collapsible Tree", "https://observablehq.com/@d3/collapsible-tree"],
  force: ["Force-Directed Graph", "https://observablehq.com/@d3/force-directed-graph"],
  horizon: ["Realtime Horizon Chart", "https://observablehq.com/@d3/realtime-horizon-chart"],
} as const;

function Example({ kind, ko }: { kind: Case; ko: boolean }) {
  const [model, setModel] = useState<TypedModelRef<OriginalPort>>();
  useEffect(() => {
    const current = Behavon.createModel(Original, kind);
    setModel(current);
    return () => current.dispose();
  }, [kind]);
  return model ? <Output model={model} ko={ko} /> : null;
}

export function OriginalGallery({ ko }: { ko: boolean }) {
  const [kind, choose] = useState<Case>("letters");
  return <section data-original-gallery="">
    <h2>{ko ? "useSelection으로 대상 연결하기" : "Bind data with useSelection"}</h2>
    <nav style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
      {(Object.keys(sources) as Case[]).map(id => <button key={id} data-example={id}
        aria-pressed={id === kind} onClick={() => choose(id)}>{sources[id][0]}</button>)}
    </nav>
    <p><a href={sources[kind][1]} target="_blank" rel="noreferrer">{ko ? "원본 열기" : "Open original"} ↗</a></p>
    <Example key={kind} kind={kind} ko={ko} />
  </section>;
}

function Output({ model, ko }: { model: TypedModelRef<OriginalPort>; ko: boolean }) {
  const frame = useSyncExternalStore(Behavon.subscribe(model.view), Behavon.getSnapshot(model.view));
  if (!frame) return null;
  if (frame.kind === "letters") return <LetterView frame={frame} act={model.act} ko={ko} />;
  if (frame.kind === "states") return <StateChart frame={frame} act={model.act} />;
  if (frame.kind === "tree") return <TreeView frame={frame} toggle={node => model.act(node)} />;
  if (frame.kind === "force") return <ForceView frame={frame} act={model.act} />;
  return <HorizonView frame={frame} />;
}
