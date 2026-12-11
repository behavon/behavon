import { useState } from "react";
import type { LibraryName, ScenarioResult as CoreResult, Measurement } from "./types";

type Row = Pick<Measurement,"library"|"chunkMs">;
type ScenarioResult = Pick<CoreResult,"distributions"> & { measurements: Row[]; samples?: Row[][] };

function Charts({ result, library }: { result: ScenarioResult; library: LibraryName }) {
  const values = (result.samples ?? [result.measurements]).flatMap(run =>
    run.find(m => m.library === library)?.chunkMs ?? []);
  const max = values.reduce((max,t)=>Math.max(max,t),0);
  const peak = max || 1;
  const bins = Array<number>(16).fill(0);
  for (const t of values) bins[Math.min(15, Math.floor(t / peak * 16))]++;
  const top = Math.max(...bins);
  return <div style={{display:"flex", gap:16, flexWrap:"wrap"}}>
    <div>구간 순서 · 0–{max.toFixed(3)} ms
      <svg role="img" aria-label="실행 순서별 구간 시간" viewBox="0 0 320 80" style={{display:"block",width:320,background:"#fff"}}>
        <polyline fill="none" stroke="#095579" strokeWidth="1.5" points={values.map((t,i) =>
          `${i * 319 / (values.length - 1)},${78 - t / peak * 76}`).join(" ")} />
      </svg>
    </div>
    <div>분포 · 0–{max.toFixed(3)} ms · 최다 {top}
      <svg role="img" aria-label="구간 시간별 빈도" viewBox="0 0 320 80" style={{display:"block",width:320,background:"#fff"}}>
        {bins.map((count,i) => <rect key={i} x={20*i} y={80-count/top*80} width={18} height={count/top*80} fill="#087442">
          <title>{(i*max/16).toFixed(3)}–{((i+1)*max/16).toFixed(3)} ms · {count}</title>
        </rect>)}
      </svg>
    </div>
  </div>;
}

const fmt = (n: number | null) => n == null ? "—" : n.toFixed(3);

export function Distribution({result}: {result: ScenarioResult}) {
  const [open,setOpen] = useState(false);
  return <details data-distribution onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>지연 분포와 스파이크 · p50 / p95 / p99 · σ · CV</summary>
    <p>반복 전체에서 같은 크기의 구간별 평균(µs/op)을 모았습니다. 개별 연산 지연은 알 수 없습니다. 짧은 마지막 구간은 처리량에만 포함됩니다. p95는 20개, p99는 100개부터 표시하며 경계 근처에서는 추정이 불안정합니다.</p>
    <p>상대 스파이크는 p50의 5배 초과, 절대 스파이크는 구간 전체가 16.67ms를 초과한 경우입니다. 화면 끊김을 직접 측정하지 않습니다. — 표시는 표본 부족 또는 계산 불가입니다.</p>
    {result.measurements.map(m => {
      const d = result.distributions?.[m.library];
      if (!d) return <p key={m.library}>{m.library} · 분포 산출 불가</p>;
      const rate = (n: number | null) => n === null ? "—" : `${n} (${(100*n/d.n).toFixed(2)}%)`;
      return <div key={m.library} style={{borderTop:"1px solid #ccd9df",padding:"10px 0"}}>
        <strong>{m.library}</strong> · {d.n} 구간 × {d.operations} ops<br/>
        평균 {fmt(d.meanUs)} · p50 {fmt(d.p50Us)} · p95 {fmt(d.p95Us)} · p99 {fmt(d.p99Us)} · 최대 {fmt(d.maxUs)} µs/op<br/>
        표준편차 {fmt(d.sdUs)} · CV {d.cvPercent === null ? "—" : fmt(d.cvPercent)+"%"} · 상대 {rate(d.relative)} · 절대 {rate(d.absolute)}
        {d.p99Us !== null && d.p50Us > 0 && <p>p99는 평소(p50)의 {(d.p99Us/d.p50Us).toFixed(2)}×</p>}
        {open && d.n > 1 && <Charts result={result} library={m.library}/>}
      </div>;
    })}
  </details>;
}
