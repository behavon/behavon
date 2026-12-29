import { useLayoutEffect, useRef, useState } from "react";
import Behavon, { type SelectionTool } from "behavon";
import type { Query } from "./mobility-types";

type Bin = { key: string; kind: string; index: number; count: number };
type Target = { __data__: Bin; id: number };
const Display = (connect: (tool: SelectionTool<Bin>) => void) => {
  const tool = Behavon.useSelection<Bin>();
  connect(tool);
};

/** FEAT-084: fixed-size aggregate display only; never accepts trip rows.
 * Keys include the view and bin, so ranking changes cannot exchange targets.
 * The Query contract supports one origin: a map brush selects its last cell.
 */
export function MobilityCharts({ stats, query, onChange, lang }: {
  stats: number[]; query: Query; onChange: (q: Query) => void; lang: "ko" | "en";
}) {
  const [zoom, setZoom] = useState(false);
  const ko = lang === "ko";
  const [targets, setTargets] = useState<Target[]>([]);
  const owner = useRef<SelectionTool<Bin> | null>(null);
  const serial = useRef(0);
  const drag = useRef<{ kind: "zone" | "hour"; start: number } | null>(null);
  useLayoutEffect(() => {
    const model = Behavon.createModel(Display, tool => { owner.current = tool; });
    return () => { drag.current = null; owner.current = null; model.dispose(); };
  }, []);
  useLayoutEffect(() => {
    const bins: Bin[] = [];
    const add = (kind: string, offset: number, length: number) => {
      for (let index = 0; index < length; index++) {
        bins.push({ key: `${kind}:${index}`, kind, index, count: stats[offset + index] ?? 0 });
      }
    };
    add("zone", 6, 16); add("heat", 22, 168); add("od", 190, 256);
    add("fare", 446, 10); add("period", 456, 2);
    for (let hour = 0; hour < 24; hour++) {
      let count = 0;
      for (let day = 0; day < 7; day++) count += stats[22 + day * 24 + hour] ?? 0;
      bins.push({ key: `hour:${hour}`, kind: "hour", index: hour, count });
    }
    const joined = owner.current!.document.selectAll()
      .data(bins.filter(b => b.kind !== "od" || b.count > 0), b => b.key)
      .join(enter => enter.append(() => ({ id: ++serial.current })));
    // Copy only display descriptors: Selection owns the stable keyed targets.
    setTargets(Array.from(joined, node => ({ __data__: { ...node.__data__ }, id: (node as Target).id })));
  }, [stats]);
  const view = (kind: string) => targets.filter(node => node.__data__.kind === kind);
  const zones = view("zone"), hours = view("hour"), heat = view("heat");
  const ranked = [...zones].sort((a, b) => b.__data__.count - a.__data__.count || a.__data__.index - b.__data__.index);
  const od = view("od").sort((a, b) => b.__data__.count - a.__data__.count || a.__data__.index - b.__data__.index).slice(0, 8);
  const max = (nodes: Target[]) => Math.max(1, ...nodes.map(n => n.__data__.count));
  const format = (n: number) => n.toLocaleString(ko ? "ko-KR" : "en-US");
  const zoneName = (i: number) => `${i} · ${i === 15 ? (ko ? "공항" : "Airport") : (ko ? "구역" : "Zone")}`;
  const change = (patch: Partial<Query>) => onChange({ ...query, ...patch });
  const selectHour = (start: number, end: number) => change({ from: Math.min(start, end), to: Math.max(start, end) + 1 });
  const finish = (kind: "zone" | "hour", index: number) => {
    if (drag.current?.kind !== kind) return;
    if (kind === "hour") selectHour(drag.current.start, index);
    else change({ zone: drag.current.start === index && query.zone === index ? -1 : index });
    drag.current = null;
  };
  const days = ko ? ["월", "화", "수", "목", "금", "토", "일"] : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return <section className="mobility-charts" aria-label={ko ? "도시 이동 차트" : "City mobility charts"}
    onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onPointerLeave={() => { drag.current = null; }}>
    <style>{`
      .mobility-charts{--ink:#16344a;--accent:#087e8b;color:var(--ink);font:14px/1.5 system-ui;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:18px}
      .mobility-charts article{min-width:0;padding:22px;border:1px solid #dbe7ec;border-radius:20px;background:linear-gradient(145deg,#fff,#f2f8fa);box-shadow:0 6px 24px #17394c08}
      .mobility-charts h3{margin:0 0 14px;font-size:17px;letter-spacing:-.3px}.mobility-charts p{color:#527082;font-size:12px}
      .mobility-charts button{font:inherit;cursor:pointer;color:inherit;border:1px solid #c6dce1;border-radius:8px;padding:6px;background:#fff;touch-action:none}
      .mobility-charts button:focus-visible{outline:3px solid #ed9c37;outline-offset:2px}.mobility-charts button[aria-pressed=true]{outline:2px solid var(--accent);outline-offset:1px}
      .mobility-charts .map{display:grid;grid-template-columns:repeat(4,1fr);gap:7px}.mobility-charts .map button{aspect-ratio:1;font-size:12px}.mobility-charts .map strong{display:block;font-size:18px}
      .mobility-charts .hours{display:grid;grid-template-columns:repeat(24,1fr);gap:2px;align-items:end;height:135px}.mobility-charts .hours button{padding:0;border:0;border-radius:4px 4px 0 0;min-height:6px;font-size:9px}
      .mobility-charts .row{display:flex;gap:12px;justify-content:space-between;margin:9px 0;align-items:center}.mobility-charts .track{height:7px;background:#dce9ee;border-radius:5px;overflow:hidden}.mobility-charts .fill{height:100%;background:linear-gradient(90deg,#087e8b,#50bdac)}
      .mobility-charts .heat{display:grid;grid-template-columns:32px repeat(24,minmax(0,1fr));gap:2px;font-size:10px}.mobility-charts .heat i{height:18px;border-radius:2px}.mobility-charts svg{display:block;width:100%;height:auto}
    `}</style>
    <article><h3>{ko ? "도시의 흐름" : "The city in motion"}</h3>
      <button data-map-zoom aria-pressed={zoom} onClick={() => setZoom(!zoom)}>
        {zoom ? (ko ? "지도 축소" : "Zoom out") : (ko ? "지도 확대" : "Zoom in")}
      </button>
      <div style={{overflow:"auto",padding:5,maxHeight:440}}>
      <div className="map" style={{width:zoom ? "150%" : "100%"}} role="group" aria-label={ko ? "출발 지역 지도" : "Origin zone map"}>
        {zones.map(({ __data__: b, id }) => <button key={id} data-zone={b.index} data-selection-id={id}
          aria-pressed={query.zone === b.index} aria-label={`${zoneName(b.index)}: ${format(b.count)}`}
          style={{ background: `rgba(8,126,139,${.06 + .36 * b.count / max(zones)})` }}
          onClick={e => { if (!e.detail) change({ zone: query.zone === b.index ? -1 : b.index }); }}
          onPointerDown={() => { drag.current = { kind: "zone", start: b.index }; }}
          onPointerUp={() => finish("zone", b.index)}>{zoneName(b.index)}<strong>{format(b.count)}</strong></button>)}
      </div></div><p>{ko ? "4×4 개념 지도 · 드래그 끝 구역 선택 · 15 공항" : "4×4 schematic · brush selects end zone · 15 Airport"}</p>
      <button onClick={() => change({ zone: -1 })}>{ko ? "모든 지역" : "All zones"}</button>
    </article>
    <article><h3>{ko ? "시간대 리듬" : "Daily rhythm"} <small>{query.from}:00–{query.to}:00</small></h3>
      <div className="hours" role="group" aria-label={ko ? "시간대 선택" : "Hour range"}>
        {hours.map(({ __data__: b, id }) => <button key={id} data-hour={b.index}
          aria-label={`${b.index}:00 · ${format(b.count)}`} aria-pressed={b.index >= query.from && b.index < query.to}
          title={`${b.index}:00 · ${format(b.count)}`} style={{ height: `${8 + 85 * b.count / max(hours)}%`, background: b.index >= query.from && b.index < query.to ? "#087e8b" : "#b7d5db" }}
          onPointerDown={() => { drag.current = { kind: "hour", start: b.index }; }} onPointerUp={() => finish("hour", b.index)}
          onClick={e => { if (e.detail === 0) selectHour(b.index, b.index); }}
          onKeyDown={e => {
            if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectHour(b.index, b.index); }
            if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
              e.preventDefault();
              const next = Math.max(0, Math.min(23, b.index + (e.key === "ArrowRight" ? 1 : -1)));
              if (e.shiftKey) change({ from: Math.min(query.from, next), to: Math.max(query.to, next + 1) });
              else selectHour(next, next);
              (e.currentTarget.parentElement?.children[next] as HTMLElement)?.focus();
            }
          }}>{b.index % 6 === 0 ? b.index : ""}</button>)}
      </div><p>00:00 · 06:00 · 12:00 · 18:00 · 24:00</p>
      <p>{ko ? "드래그로 구간 선택 · 방향키 이동 · Shift+방향키 확장" : "Drag a range · arrows to move · Shift+arrow to extend"}</p>
      <button onClick={() => change({ from: 0, to: 24 })}>{ko ? "하루 전체" : "Full day"}</button>
    </article>
    <article><h3>{ko ? "지역 순위" : "Origin ranking"}</h3>{ranked.slice(0, 8).map(({ __data__: b, id }, rank) => <div key={id}>
      <div className="row"><button onClick={() => change({ zone: b.index })}>{rank + 1}. {zoneName(b.index)}</button><b>{format(b.count)}</b></div>
      <div className="track"><div className="fill" style={{ width: `${100 * b.count / max(zones)}%` }} /></div>
    </div>)}</article>
    <article><h3>{ko ? "주요 출발 → 도착" : "Top origin → destination"}</h3>{od.length ? od.map(({ __data__: b, id }) => <div className="row" key={id} data-od={`${Math.floor(b.index / 16)}:${b.index % 16}`}>
      <span>{zoneName(Math.floor(b.index / 16))} → {zoneName(b.index % 16)}</span><b>{format(b.count)}</b>
    </div>) : <p>{ko ? "일치하는 이동 없음" : "No matching trips"}</p>}</article>
    <article><h3>{ko ? "요일 × 시간" : "Weekday × hour"}</h3><div className="heat" role="img" aria-label={ko ? "요일별 24시간 이동 건수" : "Trip counts by weekday and hour"}>
      {days.map((day, d) => <div key={day} style={{ display: "contents" }}><span>{day}</span>{heat.slice(d * 24, d * 24 + 24).map(({ __data__: b, id }) => <i key={id} data-heat={b.index}
        title={`${day} ${b.index % 24}:00 · ${format(b.count)}`} style={{ background: `rgba(8,126,139,${.06 + .94 * b.count / max(heat)})` }} />)}</div>)}
    </div><p>00:00　　　　06:00　　　　12:00　　　　18:00</p></article>
    <article><h3>{ko ? "운임 분포" : "Fare distribution"}</h3><svg viewBox="0 0 320 150" role="img" aria-label={ko ? "운임 10구간 분포 (센트)" : "Ten fare bins (cents)"}>
      {view("fare").map(({ __data__: b, id }) => <g key={id}><title>{b.index * 1000}–{b.index * 1000 + 999} cents: {format(b.count)}</title>
        <rect x={b.index * 32 + 2} y={120 - 105 * b.count / max(view("fare"))} width={26} height={105 * b.count / max(view("fare"))} rx={3} fill="#087e8b" />
        <text x={b.index * 32 + 15} y={138} textAnchor="middle" fontSize={9} fill="currentColor">{b.index * 1000}</text></g>)}
    </svg><p>{ko ? "운임 (센트) · 각 구간 너비 1,000" : "Fare in cents · bin width 1,000"}</p></article>
    <article><h3>{ko ? "전후 기간 비교" : "Previous / current period"}</h3>{view("period").map(({ __data__: b, id }) => {
      const excluded = query.period !== -1 && query.period !== b.index;
      return <div key={id}>
        <div className="row"><span>{b.index === 0 ? (ko ? "이전 28일" : "Previous 28 days") : (ko ? "현재 28일" : "Current 28 days")}</span><b>{excluded ? "—" : format(b.count)}</b></div>
        {excluded ? <p>{ko ? "기간 필터로 제외됨" : "Excluded by period filter"}</p> :
          <div className="track"><div className="fill" style={{ width: `${100 * b.count / max(view("period"))}%` }} /></div>}
      </div>;
    })}<p>{ko ? "동일한 필터가 적용된 이동 건수" : "Trip counts under the same active filters"}</p></article>
  </section>;
}
