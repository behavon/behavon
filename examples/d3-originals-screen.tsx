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

const lessons = {
  letters: ["어떤 문자가 유지·제거·추가될까요?", "Which letters stay, leave and enter?", "ABC→BCD: B/C 유지, A 제거, D 추가 (750ms)", "ABC→BCD keeps B/C, removes A and adds D (750ms)"],
  states: ["연령을 바꾸면 Alaska는 어디로 이동할까요?", "Where does Alaska move after changing age?", "18–24→14–17: Alaska 5위→1위", "18–24→14–17: Alaska rank 5→1"],
  tree: ["analytics를 펼치면 무엇이 유지될까요?", "What stays when analytics expands?", "analytics 클릭: 35→42→35개, 부모 유지", "Click analytics: 35→42→35 nodes; parent stays"],
  force: ["인물을 끌었다 놓으면 어떻게 움직일까요?", "What happens after dragging and releasing a character?", "77명·254개 관계: 드래그 해제 후 물리 이동 재개", "77 characters, 254 links: release resumes motion"],
  horizon: ["밴드 수와 시간이 화면을 어떻게 바꿀까요?", "How do bands and time change the chart?", "밴드 변경, 20행·250ms 갱신 확인", "Change bands; observe 20 rows updating every 250ms"],
};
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
    <p data-question="">{lessons[kind][ko ? 0 : 1]}</p>
    <p data-expected="">{lessons[kind][ko ? 2 : 3]}</p>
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
