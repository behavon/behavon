import { useState, useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { Backend, Options, TotalsPort } from "./selection-totals";

export function TotalsScreen({ model, lang }: { model: TypedModelRef<TotalsPort>; lang: "ko" | "en" }) {
  const ko = lang === "ko";
  const frame = useSyncExternalStore(Behavon.subscribe(model.frame), Behavon.getSnapshot(model.frame));
  const [options, setOptions] = useState<Options>({ moved: false, onlyB: false, visibleTotal: false, backend: "auto" });
  function change(update: Partial<Options>) {
    const next = { ...options, ...update };
    setOptions(next);
    model.run(next);
  }
  return <section>
    <p>A 10 · {options.moved ? "B" : "A"} 20 · B 30</p>
    <button onClick={() => change({ moved: !options.moved })}>
      {ko ? "20 이동" : "Move 20"} → {options.moved ? "A" : "B"}
    </button>
    <label><input type="checkbox" checked={options.onlyB}
      onChange={e => change({ onlyB: e.target.checked })} />{ko ? "B만 표시" : "Show B only"}</label>
    <label><input type="checkbox" checked={options.visibleTotal} disabled={!options.onlyB}
      onChange={e => change({ visibleTotal: e.target.checked })} />
      {ko ? "표시된 합계를 분모로 사용" : "Use visible total as denominator"}</label>
    <label>{ko ? "요청 경로" : "Requested backend"}
      <select value={options.backend} onChange={e => change({ backend: e.target.value as Backend })}>
        <option>auto</option><option>js</option><option>wasm</option><option>webgpu</option>
      </select>
    </label>
    <div role="status">
      {!frame ? (ko ? "집계 중…" : "Calculating…") : "error" in frame ? frame.error : <>
        <p>{ko ? "실행 경로" : "Actual backend"} · {frame.backend} {frame.reason}</p>
        <p>{ko ? "전체" : "Total"} · {frame.total}</p>
        {!options.onlyB && <p>A · {frame.a}/{frame.denominator} ({(100 * frame.a / frame.denominator).toFixed(1)}%)</p>}
        <p>B · {frame.b}/{frame.denominator} ({(100 * frame.b / frame.denominator).toFixed(1)}%)</p>
      </>}
    </div>
  </section>;
}
