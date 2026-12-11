import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { LabPort } from "./selection-lab";
import { OriginalGallery } from "./d3-originals-screen";

export function LabScreen({ model, lang }: { model: TypedModelRef<LabPort>; lang: "ko" | "en" }) {
  const frame = useSyncExternalStore(Behavon.subscribe(model.frame), Behavon.getSnapshot(model.frame));
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const root = panel.current;
    if (!frame || !root) return;
    // Read the last painted positions so an interrupted motion starts there.
    const points = new Map<string, { x: number; y: number }>();
    const moves = Array.from(frame.sites, ({ __data__: { id, x, y, score } }) => {
      const marker = root.querySelector<SVGGElement>(`[data-point="${id}"]`)!;
      const bar = root.querySelector<HTMLElement>(`[data-bar="${id}"]`)!;
      const fromX = Number(marker.dataset.x ?? x);
      const fromY = Number(marker.dataset.y ?? y);
      const fromScore = bar.style.width ? parseFloat(bar.style.width) : frame.step === 1 ? score : 0;
      const position = { x: fromX, y: fromY };
      points.set(id, position);
      return (t: number) => {
        position.x = fromX + (x - fromX) * t;
        position.y = fromY + (y - fromY) * t;
        marker.dataset.x = String(position.x);
        marker.dataset.y = String(position.y);
        marker.setAttribute("transform", `translate(${position.x} ${position.y})`);
        bar.style.width = (fromScore + (score - fromScore) * t) + "%";
      };
    });
    const links = Array.from(frame.links, ({ __data__: { id, source, target } }) => ({
      line: root.querySelector<SVGLineElement>(`[data-link="${id}"]`)!,
      a: points.get(source.id)!, b: points.get(target.id)!,
    }));
    const start = performance.now();
    let handle = 0;
    function draw(now: number) {
      const t = Math.max(0, Math.min(1, (now - start) / 400));
      for (const move of moves) move(t * t * (3 - 2 * t));
      for (const { line, a, b } of links) {
        line.setAttribute("x1", String(a.x));
        line.setAttribute("y1", String(a.y));
        line.setAttribute("x2", String(b.x));
        line.setAttribute("y2", String(b.y));
      }
      if (t < 1) handle = requestAnimationFrame(draw);
    }
    draw(frame.step === 1 ? start + 400 : start);
    return () => cancelAnimationFrame(handle);
  }, [frame]);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => model.next(), 1200);
    return () => window.clearInterval(timer);
  }, [model, playing]);
  if (!frame) return null;
  const ko = lang === "ko";
  const list = (ids: string[]) => ids.join(", ") || "—";
  return <section ref={panel} data-lab={frame.step} style={{ maxWidth: 840, fontVariantNumeric: "tabular-nums" }}>
    <OriginalGallery ko={ko} />
    <h2>{ko ? "별도 통합 실습 · 관측소" : "Separate exercise · sensor network"}</h2>
    <header style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      <strong>{ko ? "관측" : "Reading"} {frame.step}</strong>
      <button data-next="" onClick={() => model.next()}>{ko ? "다음 관측" : "Next reading"}</button>
      <button data-play="" aria-pressed={playing} onClick={() => setPlaying(!playing)}>
        {playing ? (ko ? "일시정지" : "Pause") : (ko ? "연속 재생" : "Play stream")}
      </button>
    </header>
    <p aria-live="polite">
      <span data-enter="">Enter {list(frame.entered)}</span> · <span data-update="">Update {list(frame.updated)}</span>
      {" · "}<span data-exit="">Exit {list(frame.exited)}</span>
    </p>
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))", gap: 20 }}>
      <div>
        <h3>{ko ? "점수 40 이상 · 연속 진입 횟수" : "Score ≥ 40 · consecutive readings"}</h3>
        {Array.from(frame.sites, ({ __data__: d }) =>
          <div key={d.id} data-site={d.id} data-visits={d.visits} style={{ display: "grid", gridTemplateColumns: "50px 1fr 68px", alignItems: "center", gap: 8, marginBottom: 12 }}>
            <b>{d.rank}. {d.id}</b>
            <div style={{ background: "#dce5ef", borderRadius: 4 }}>
              <div data-bar={d.id} style={{ background: d.visits === 1 ? "#087d70" : "#4655b5", height: 16, borderRadius: 4 }} />
            </div>
            <span>{d.score} · ×{d.visits}</span>
          </div>)}
        <h3>{ko ? "지역 합계 · 펼쳐서 지점 확인" : "Regional totals · expand for sites"}</h3>
        {Array.from(frame.tree.selection, node =>
          <details key={node.__data__.id} data-zone={node.__data__.id}>
            <summary style={{ cursor: "pointer" }}>{ko ? (node.__data__.id === "North" ? "북부" : "남부") : node.__data__.id} · {node.__data__.total}</summary>
            <ul>{Array.from(frame.tree.children(node), ({ __data__: datum }) =>
              <li key={datum.id} data-child={datum.id}>{datum.id} · {datum.score}</li>)}</ul>
          </details>)}
      </div>
      <div>
        <h3>{ko ? "1위 지점과 연결된 네트워크" : "Network centered on the leader"}</h3>
        <svg viewBox="0 0 400 230" role="img" aria-label={ko ? "지점 연결망" : "Site network"} style={{ width: "100%", background: "#f2f6fb", borderRadius: 12 }}>
          {Array.from(frame.links, ({ __data__: link }) =>
            <line key={link.id} data-link={link.id} stroke="#8799b2" strokeWidth={2} />)}
          {Array.from(frame.sites, ({ __data__: d }) =>
            <g key={d.id} data-point={d.id}>
              <circle r={d.rank === 1 ? 21 : 16} fill={d.rank === 1 ? "#087d70" : "#374291"} />
              <text textAnchor="middle" dy="0.35em" fill="white" fontSize={15}>{d.id}</text>
            </g>)}
        </svg>
        <p>{ko ? "점수 합이 큰 지역 쪽으로 당깁니다. 북부는 왼쪽, 남부는 오른쪽입니다." : "The higher total attracts sites left for North or right for South."}</p>
      </div>
    </div>
  </section>;
}
