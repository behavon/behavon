import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { LabPort } from "./selection-lab";
import { READINGS, type SiteId } from "./selection-observatory-data";

export function ObservatoryScreen({ model, lang }: { model: TypedModelRef<LabPort>; lang: "ko" | "en" }) {
  const frame = useSyncExternalStore(Behavon.subscribe(model.frame), Behavon.getSnapshot(model.frame));
  const panel = useRef<HTMLElement>(null);
  const sites = frame?.sites;
  const edges = frame?.links;
  const step = frame?.step;
  useLayoutEffect(() => {
    const root = panel.current;
    if (!sites || !edges || !root) return;
    // Read the last painted positions so an interrupted motion starts there.
    const points = new Map<string, { x: number; y: number }>();
    const moves = Array.from(sites, ({ __data__: { id, x, y, score } }) => {
      const marker = root.querySelector<SVGGElement>(`[data-point="${id}"]`)!;
      const bar = root.querySelector<HTMLElement>(`[data-bar="${id}"]`)!;
      const fromX = Number(marker.dataset.x ?? x);
      const fromY = Number(marker.dataset.y ?? y);
      const fromScore = bar.style.width ? parseFloat(bar.style.width) : step === 1 ? score : 0;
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
    const links = Array.from(edges, ({ __data__: { id, source, target } }) => ({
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
    draw(step === 1 ? start + 400 : start);
    return () => cancelAnimationFrame(handle);
  }, [sites, edges, step]);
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
    <a href="#selection-lab">{ko ? "D3 학습 갤러리" : "D3 learning gallery"}</a>
    <h2>{ko ? "별도 통합 실습 · 관측소" : "Separate exercise · sensor network"}</h2>
    <header style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      <strong>{ko ? "관측" : "Reading"} {frame.cursor + 1} · {frame.time}ms</strong>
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
            <button aria-pressed={frame.selectedId === d.id} onClick={() => model.select(d.id as SiteId)}>{d.rank}. {d.id}</button>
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
              <li key={datum.id} data-child={datum.id}><button aria-pressed={frame.selectedId === datum.id} onClick={() => model.select(datum.id as SiteId)}>{datum.id} · {datum.score}</button></li>)}</ul>
          </details>)}
      </div>
      <div>
        <h3>{ko ? "고정 인접선 AB · BC · CD" : "Fixed adjacency AB · BC · CD"}</h3>
        <svg viewBox="0 0 400 230" role="img" aria-label={ko ? "지점 연결망" : "Site network"} style={{ width: "100%", background: "#f2f6fb", borderRadius: 12 }}>
          {Array.from(frame.links, ({ __data__: link }) =>
            <line key={link.id} data-link={link.id} stroke="#8799b2" strokeWidth={2} />)}
          {Array.from(frame.sites, ({ __data__: d }) =>
            <g key={d.id} data-point={d.id} role="button" tabIndex={0} aria-label={d.id} aria-pressed={frame.selectedId === d.id} onClick={() => model.select(d.id as SiteId)} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); model.select(d.id as SiteId); } }}>
              <circle stroke={frame.selectedId === d.id ? "#e68a00" : "none"} strokeWidth={4} r={d.rank === 1 ? 21 : 16} fill={d.rank === 1 ? "#087d70" : "#374291"} />
              <text textAnchor="middle" dy="0.35em" fill="white" fontSize={15}>{d.id}</text>
            </g>)}
        </svg>
        <p>{ko ? "점수 합이 큰 지역 쪽으로 당깁니다. 북부는 왼쪽, 남부는 오른쪽입니다." : "The higher total attracts sites left for North or right for South."}</p>
      </div>
    </div>
    <section data-detail="" data-cursor={frame.cursor}>
      <h3>{ko ? "선택 지점 시계열" : "Selected site history"}</h3>
      <p>{ko ? "무단위 합성 점수 · 5시점 반복 시 시간이 초기화됩니다." : "Synthetic unitless scores · time resets after five readings."}</p>
      <button data-clear="" onClick={() => model.select(null)}>{ko ? "선택 해제" : "Clear selection"}</button>
      {frame.selectedId ? <>
        <p data-selected="">{frame.selectedId} · {frame.missing.includes(frame.selectedId) ? (ko ? "결측" : "Missing") : (READINGS[frame.cursor]![frame.selectedId.charCodeAt(0) - 65] ?? 0) >= 40 ? (ko ? "활성" : "Active") : (ko ? "비활성" : "Inactive")}</p>
        <svg viewBox="0 0 440 130" role="img" aria-label={ko ? "선택 지점 점수 추이" : "Selected site score history"}>
          {READINGS.map((reading, cursor) => {
            if (cursor > frame.cursor) return null;
            const index = frame.selectedId!.charCodeAt(0) - 65;
            const value = reading[index];
            if (value == null) return null;
            const previous = cursor > 0 ? READINGS[cursor - 1]![index] : null;
            return <g key={cursor}>
              {previous != null && <line data-history-line={cursor} x1={20 + (cursor - 1) * 100} y1={110 - previous} x2={20 + cursor * 100} y2={110 - value} stroke="#4655b5" />}
              <circle data-history-point={cursor} cx={20 + cursor * 100} cy={110 - value} r={4} fill="#087d70" />
            </g>;
          })}
        </svg>
        <ol>{READINGS.map((reading, cursor) => cursor <= frame.cursor ? <li key={cursor} data-history={cursor} data-missing={reading[frame.selectedId!.charCodeAt(0) - 65] === null}>
          {cursor * 1200}ms · {reading[frame.selectedId!.charCodeAt(0) - 65] ?? (ko ? "결측 —" : "Missing —")}
        </li> : null)}</ol>
      </> : <p>{ko ? "지점을 선택하세요." : "Select a site."}</p>}
    </section>
  </section>;
}
