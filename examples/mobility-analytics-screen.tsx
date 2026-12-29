import { useEffect, useRef, useState } from "react";
import { ALL, SIZES, type Backend, type Query, type Result } from "./mobility-types";
import { assessLatency, currentOnly, type Comparison, type Request, type Response } from "./mobility-analytics";
import { MobilityCharts } from "./mobility-charts";

const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const ms = (n: number) => n.toFixed(2) + " ms";
const quantile = (samples: number[], p: number) => [...samples].sort((a,b) => a-b)[Math.ceil(samples.length * p) - 1];

export function MobilityScreen({ lang, benchmark }: { lang: "ko" | "en"; benchmark: boolean }) {
  const t = (ko: string, en: string) => lang === "ko" ? ko : en;
  const worker = useRef<Worker | null>(null);
  const [gate] = useState(currentOnly);
  const [size, setSize] = useState<number>(SIZES[0]);
  const [loaded, setLoaded] = useState(false);
  const [backend, setBackend] = useState<Backend>("auto");
  const [query, setQuery] = useState(ALL);
  const [published, setPublished] = useState(ALL);
  const [job, setJob] = useState<Request["op"] | null>(null);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<Result>();
  const [report, setReport] = useState<Comparison[]>();
  const [repeats, setRepeats] = useState(4);
  const [prep, setPrep] = useState(0);
  const [timing, setTiming] = useState({total:0, paint:0, fps:0});
  const raf = useRef(0);
  useEffect(() => () => {
    gate.next();
    worker.current?.terminate();
    worker.current = null;
    cancelAnimationFrame(raf.current);
  }, [gate]);
  function reset() {
    gate.next();
    worker.current?.terminate();
    worker.current = null;
    cancelAnimationFrame(raf.current);
    setLoaded(false); setResult(undefined); setReport(undefined); setJob(null); setError(""); setProgress(0);
  }
  function run(op: Request["op"], q = query, engine = backend) {
    if (op === "prepare") {
      reset();
      const ram = (navigator as Navigator & {deviceMemory?: number}).deviceMemory;
      if (size >= 50_000_000 && ram && ram < (size === 100_000_000 ? 8 : 4)) {
        setError(t("메모리가 부족합니다. 더 작은 규모를 선택하세요.", "Insufficient memory. Choose fewer rows.")); return;
      }
    }
    const id = gate.next();
    const start = performance.now();
    setError(""); setTiming({total:0,paint:0,fps:0}); setReport(undefined); setProgress(0); setJob(op);
    cancelAnimationFrame(raf.current);
    let frames = 0;
    const count = () => { frames++; raf.current = requestAnimationFrame(count); };
    raf.current = requestAnimationFrame(count);
    const fail = (message: string) => {
      if (!gate.accept(id)) return;
      reset(); setError(message);
    };
    try {
      const w = worker.current ??= new Worker(new URL("./mobility-worker.ts", import.meta.url), {type: "module"});
      w.onerror = e => fail(e.message || "Worker error");
      w.onmessageerror = () => fail("Worker message error");
      w.onmessage = ({data}: MessageEvent<Response>) => {
        if (!gate.accept(data.id) || data.id !== id) return;
        if (data.type === "progress") { setProgress(data.fraction); return; }
        cancelAnimationFrame(raf.current);
        const received = performance.now();
        setJob(null);
        if (data.type === "error") {
          setError(data.message);
          if (op !== "compare") setResult(undefined);
          return;
        }
        if (data.type === "report") setReport(data.report);
        else { setPublished(q); setLoaded(true); setResult(data.result); setPrep(data.prepareMs); }
        raf.current = requestAnimationFrame(() => {
          raf.current = requestAnimationFrame(() => {
            if (gate.accept(id)) setTiming({total: performance.now()-start, paint: performance.now()-received,
              fps: frames > 2 ? frames * 1000 / (received-start) : 0});
          });
        });
      };
      w.postMessage({ id, op, size, query:q, backend:engine, repeats } satisfies Request);
    } catch (e) { fail(String(e)); }
  }
  function change(q: Query) {
    if (locked) return;
    setQuery(q);
    if (loaded) run("query", q);
  }
  const s = result?.stats;
  const busy = job !== null;
  const locked = job === "prepare" || job === "compare";
  const updating = job === "query";
  const metrics = s ? [
    [t("운행 건수","Trips"), fmt(s[0])], [t("총 운임","Total fare"), "$"+fmt(s[1]/100)],
    [t("평균 시간","Mean time"), s[0] ? fmt(s[2]/s[0])+" min" : "—"],
    [t("평균 거리","Mean distance"), s[0] ? fmt(s[3]/s[0]/1000)+" km" : "—"],
    [t("운임 범위","Fare range"), s[0] ? "$"+fmt(s[4]/100)+" – $"+fmt(s[5]/100) : "—"],
  ] : [];
  return <section className="trip-lab" data-mobility={benchmark ? "benchmark" : "dashboard"}>
    <style>{`
      .trip-lab {color:#152f43; background:#f2f6f8;padding:clamp(12px,2vw,28px);border-radius:16px;font:14px/1.55 system-ui;min-width:0;font-variant-numeric:tabular-nums}
      .trip-lab .trip-bar {display:flex;flex-wrap:wrap;align-items:end;gap:10px;margin:12px 0}
      .trip-lab .trip-bar label{display:grid;gap:4px;font-size:12px;font-weight:600}
      .trip-lab .trip-bar :is(select,button) {background:white;color:#12334b;border:1px solid #b7cbd6;border-radius:7px;padding:8px;min-height:38px;max-width:100%}
      .trip-lab .trip-bar button:not(:disabled){cursor:pointer}
      .trip-lab .trip-bar button.primary {background:#04675f;color:white;border-color:#04675f}
      .trip-lab button:disabled {opacity:.5}
      .trip-lab .trip-kpis {display:grid;grid-template-columns:repeat(auto-fit,minmax(132px,1fr));gap:8px;margin:14px 0}
      .trip-kpis>div {background:#11364b;color:#ceebe9;border-radius:10px;padding:14px}
      .trip-kpis strong{display:block;color:white;font-size:clamp(15px,1.4vw,21px);overflow-wrap:anywhere}
      .trip-lab table {width:100%;white-space:nowrap;background:white;border-collapse:collapse}
      .trip-lab td,.trip-lab th {padding:9px;border-bottom:1px solid #d7e1e7;text-align:left}
      .trip-lab progress{accent-color:#04675f;max-width:100%}
    `}</style>
    <strong style={{color:"#04675f",letterSpacing:2}}>METRO / {benchmark ? "BENCHMARK" : "MOBILITY"}</strong>
    <h2>{benchmark ? t("같은 질의, 세 가지 엔진","One query, three engines") : t("출근 시간, 어느 구역에 차량이 필요한가요?","Where do commuters start their morning trips?")}</h2>
    <p>{benchmark ? t("데이터를 준비한 뒤 엔진별 시간과 458개 집계값의 일치를 확인하세요.","Prepare data, then compare timings and all 458 statistics.") :
      t("07–10시를 선택하고 출발이 많은 구역과 공항(15) 경로를 찾으세요. 운행 기록만으로 실제 공급 부족을 판단할 수 없습니다.","Select 07–10 and find busy origins and airport routes (15). Trips alone cannot establish a shortage.")}</p>
    <p>{t("합성 데이터 · 16개 구역 · 28일씩 두 기간 · UTC","Synthetic data · 16 zones · two 28-day periods · UTC")}</p>
    <div className="trip-bar">
      <label>{t("행 수","Rows")}<select value={size} disabled={busy} onChange={e=>{reset();setSize(+e.target.value);}}>
        {SIZES.map(n=><option key={n} value={n}>{fmt(n)} · {n*24/1e6} MB</option>)}</select></label>
      <label>{t("요청 엔진","Requested engine")}<select disabled={locked} value={backend} onChange={e=>{
        const value = e.target.value as Backend;setBackend(value);if(loaded)run("query",query,value);
      }}>{["auto","js","wasm","webgpu"].map(b=><option key={b}>{b}</option>)}</select></label>
      <button className="primary" disabled={busy} onClick={()=>run("prepare")}>{t("데이터 준비","Prepare data")}</button>
      {(busy || loaded) && <button onClick={reset}>{t("취소 및 메모리 해제","Cancel and release")}</button>}
    </div>
    {size>=50_000_000 && <p role="note">{t("실험 규모입니다. 열 저장 외 추가 메모리가 필요하고 탭이 종료될 수 있습니다.","Experimental size. Extra memory is required and the tab may close.")}</p>}
    {error && <p role="alert">{error} · {t("JS 또는 더 작은 규모로 다시 시도하세요.","Retry with JS or fewer rows.")}</p>}
    {loaded && <div className="trip-bar">
      <label>{t("출발 구역","Origin")}<select disabled={locked} value={query.zone} onChange={e=>change({...query,zone:+e.target.value})}>
        <option value={-1}>{t("전체","All")}</option>{Array.from({length:16},(_,i)=><option key={i} value={i}>{i}</option>)}</select></label>
      <label>{t("기간","Period")}<select disabled={locked} value={query.period} onChange={e=>change({...query,period:+e.target.value})}>
        <option value={-1}>{t("전체","All")}</option><option value={0}>{t("이전","Previous")}</option><option value={1}>{t("현재","Current")}</option></select></label>
      <label>{t("최소 거리","Min distance")}<select disabled={locked} value={query.minMeters} onChange={e=>change({...query,minMeters:+e.target.value})}>
        {[0,5000,10000,20000].map(d=><option key={d} value={d}>{d/1000} km</option>)}</select></label>
      <button disabled={locked} onClick={()=>change({...query,from:7,to:10})}>{t("출근","Morning")} 07–10</button>
      <button disabled={locked} onClick={()=>change(ALL)}>{t("필터 초기화","Reset filters")}</button>
    </div>}
    {busy && <p role="status">{job}… <progress value={progress || undefined} max={1}/></p>}
    {s && result && <div aria-busy={updating}>
      {updating && <p>{t("이전 결과 표시 중 · 새 조건을 계산하고 있습니다.", "Showing previous results while the new query runs.")}</p>}
      <div className="trip-kpis">{metrics.map(([label,value])=><div key={label}>{label}<strong>{value}</strong></div>)}</div>
      <p data-timing>{result.reason} · {t("준비","Prepare")} {ms(prep)} · {t("엔진 초기화","Init")} {ms(result.initMs)} · {t("필터와 집계","Filter + aggregate")} {ms(result.elapsed)} · {result.blocks} blocks</p>
      <div className="trip-bar">
        <label>{t("엔진별 실행","Runs per engine")}<select disabled={busy} value={repeats} onChange={e=>{setRepeats(+e.target.value);setReport(undefined);}}>
          {[1,4,16,34].map(n=><option key={n}>{n}</option>)}</select></label>
        <button className="primary" disabled={busy} onClick={()=>run("compare")}>{t("비교 실행","Compare engines")}</button>
      </div>
      {report && <div style={{overflowX:"auto"}}><table data-comparison><thead><tr>{["Engine",t("판정","Check"),"Init","First","p50","p95","M rows/s",t("복사 / 연산·대기 평균","Mean copy / compute + wait"),t("쓰기 / 제출 / 읽기 합계","Writes / submits / reads"),t("입력 바이트 합계","Input bytes"),t("인코딩 / 제출 / 매핑 / GPU / 병합 평균","Mean encode / submit / map / GPU / merge"),t("원자료 (ms)","Samples (ms)")].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{report.map(r=>{
        const verdict = assessLatency(size,r);
        const samples=r.samples.slice(r.samples.length === 34 ? 4 : 1);
        const median=quantile(samples,0.5);
        return <tr key={r.backend}><th>{r.backend}</th><td>{r.status} {r.error}
            {verdict === "met" && t(" · p95 목표 달성"," · p95 met")}
            {verdict === "missed" && t(" · p95 목표 미달"," · p95 missed")}
          </td><td>{ms(r.initMs)}</td>
          <td>{r.samples.length ? ms(r.samples[0]) : "—"}</td><td>{samples.length ? ms(median) : "—"}</td>
          <td>{samples.length ? ms(quantile(samples,0.95)) : "—"}</td><td>{median ? fmt(size/median/1000) : "—"}</td><td>{r.counters ? ms(r.counters.copyMs/r.samples.length)+" / "+ms(r.counters.computeMs/r.samples.length) : "—"}</td><td>{r.counters ? [r.counters.writes,r.counters.submissions,r.counters.reads].join(" / ") : "—"}</td><td>{r.counters?.inputBytes ?? "—"}</td>
          <td>{[r.counters?.encodeMs,r.counters?.submitMs,r.counters?.mapMs,r.counters?.gpuMs,r.counters?.mergeMs].map(value=>value === undefined || !r.samples.length ? "—" : ms(value/r.samples.length)).join(" / ")}</td><td>{r.samples.map(ms).join(" · ")}</td></tr>;
      })}</tbody></table></div>}
      {!busy && timing.total>0 && <p>{t("최근 요청 → 두 번째 프레임","Last request → second frame")} {ms(timing.total)} · {t("결과 수신 후","After response")} {ms(timing.paint)} · {timing.fps ? fmt(timing.fps)+" rAF/s" : "—"} · {t("실제 표시 프레임 수는 미측정", "Displayed frame count is unmeasured")}</p>}
      <p>{t("잠정 p95 목표는 100만 행 100ms, 1천만 행 300ms입니다. 34회는 첫 실행과 예열 3회를, 나머지는 첫 실행만 제외합니다. 전송과 읽기를 포함합니다. 두 슬롯의 대기 시간은 겹치며 GPU 계측 미지원은 —로 표시합니다.","Provisional p95 targets are 100 ms at 1M and 300 ms at 10M. Statistics exclude the first scan and, for 34 runs, three warmups. Includes transfers and readback. Slot waits overlap. Unavailable GPU timestamps show —.")}</p>
      <MobilityCharts lang={lang} stats={s} query={updating ? query : published} onChange={change}/>
    </div>}
  </section>;
}
