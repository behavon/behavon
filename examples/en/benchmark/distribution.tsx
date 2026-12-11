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
    <div>Chunk order · 0–{max.toFixed(3)} ms
      <svg role="img" aria-label="Chunk times in execution order" viewBox="0 0 320 80" style={{display:"block",width:320,background:"#fff"}}>
        <polyline fill="none" stroke="#095579" strokeWidth="1.5" points={values.map((t,i) =>
          `${i * 319 / (values.length - 1)},${78 - t / peak * 76}`).join(" ")} />
      </svg>
    </div>
    <div>Histogram · 0–{max.toFixed(3)} ms · Peak count {top}
      <svg role="img" aria-label="Chunk duration frequencies" viewBox="0 0 320 80" style={{display:"block",width:320,background:"#fff"}}>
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
    <summary>Latency distribution and spikes · p50 / p95 / p99 · σ · CV</summary>
    <p>Pooled equal-size chunk averages (µs/op) across runs do not measure individual latency. Short tails count toward throughput only. p95 requires 20 chunks and p99 requires 100. Estimates near these limits are unstable.</p>
    <p>Relative spikes exceed 5× p50. Absolute spikes exceed 16.67 ms per whole chunk. These do not measure dropped frames. A dash marks insufficient or undefined data.</p>
    {result.measurements.map(m => {
      const d = result.distributions?.[m.library];
      if (!d) return <p key={m.library}>{m.library} · Distribution unavailable</p>;
      const rate = (n: number | null) => n === null ? "—" : `${n} (${(100*n/d.n).toFixed(2)}%)`;
      return <div key={m.library} style={{borderTop:"1px solid #ccd9df",padding:"10px 0"}}>
        <strong>{m.library}</strong> · {d.n} chunks × {d.operations} ops<br/>
        Mean {fmt(d.meanUs)} · p50 {fmt(d.p50Us)} · p95 {fmt(d.p95Us)} · p99 {fmt(d.p99Us)} · Max {fmt(d.maxUs)} µs/op<br/>
        Std dev {fmt(d.sdUs)} · CV {d.cvPercent === null ? "—" : fmt(d.cvPercent)+"%"} · Relative {rate(d.relative)} · Absolute {rate(d.absolute)}
        {d.p99Us !== null && d.p50Us > 0 && <p>p99 relative to p50 {(d.p99Us/d.p50Us).toFixed(2)}×</p>}
        {open && d.n > 1 && <Charts result={result} library={m.library}/>}
      </div>;
    })}
  </details>;
}
