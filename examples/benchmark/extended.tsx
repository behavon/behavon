import {useEffect,useRef,useState, type ComponentType} from "react";
import { libraries, measure, type Library, type Sample, type Variant } from "./measure";
import { distribution } from "./statistics";

const copy = [
  ["생성과 폐기","Lifecycle","도메인 모듈 단위(상태·파생·명령·활성 구독)를 일괄 생성해 실행한 뒤 구독과 모듈을 명시적으로 해제합니다.","Create domain module units (state, derivation, action and active subscription) together, run them and tear down subscriptions and modules.","도메인 모듈 단위를 하나씩 생성·실행하고 즉시 구독과 모듈을 해제합니다.","Create, run and tear down one domain module unit at a time.","단일 공유 컨테이너의 Map에 엔티티 항목을 일괄 등록하고 비웁니다.","Insert and clear a batch of keyed entities in one shared Map."],
  ["구독 교체","Subscription churn","구독자를 모두 등록하고 한 번 알린 뒤 해제 후 재호출 여부를 확인합니다.","Subscribe all, notify once and check for calls after removal.","100명 중 한 명씩 다른 키로 교체합니다.","Rotate one of 100 listeners onto a new key.","키 1만 개에서 100개씩 관찰 범위를 옮깁니다.","Slide 100 subscriptions across 10,000 keys."],
  ["파생 계산","Derived values","20단계를 거쳐 각 단계에서 1을 더합니다.","Add one at each of 20 sequential stages.","20개 파생값을 병렬 분기로 갱신합니다.","Update 20 independent branches from one input.","두 분기의 합을 계산하고 두 값이 달랐던 순간을 셉니다.","Sum two branches and count transient mismatches."],
  ["동일 값 입력","Repeated values","처음과 같은 0만 씁니다.","Write the initial zero repeatedly.","100회마다 값이 한 번 바뀝니다.","Change the value once every 100 writes.","매번 입력이 바뀌고 표시값은 100회마다 바뀝니다.","Each input changes, but the display changes every 100 writes."],
  ["일괄 처리","Batching","독립 상태 1,000개에 각각 알립니다.","Notify 1,000 independent cells.","값 1,000개를 한 상태로 교체해 한 번 알립니다.","Replace 1,000 values in a single notification.","한 상태에 1,000번 쓰고 마지막에만 읽습니다.","Write one cell 1,000 times and read only at the end."],
  ["대규모 상태","Large state","객체 배열의 한 항목을 교체합니다.","Replace one item in an object array.","깊이 20인 경로의 끝값을 바꿉니다.","Replace the leaf of a depth-20 path.","숫자 ID로 찾은 100개 항목을 한 번에 갱신합니다.","Update 100 indexed records together."],
  ["비동기 작업","Async work","마지막 요청만 남기고 취소합니다.","Cancel all but the latest request.","독립 요청의 절반을 취소합니다.","Cancel half the independent requests.","응답을 역순으로 전달하고 오래된 응답은 무시합니다.","Deliver replies in reverse and ignore stale replies."],
  ["장시간 실행","Sustained load","고정된 상태에 계속 씁니다.","Keep updating the same cell.","매번 새 상태를 만들고 폐기합니다.","Create and release a cell on every update.","구독하고 비동기 작업 후 갱신하고 해제합니다.","Subscribe, await, write and unsubscribe."],
  ["동적 의존성","Dynamic dependencies","두 입력 중 활성 입력을 번갈아 바꿉니다.","Alternate the active input between two sources.","연속 입력 4개를 한 칸씩 이동합니다.","Shift a group of four inputs one position.","8개 입력을 일곱 칸씩 옮기고 비활성 입력 누출을 검사합니다.","Move eight inputs by seven and check inactive writes."],
  ["모델 간 전달","Messaging","한 발신자와 한 수신자를 연결합니다.","Connect one sender and one recipient.","하나의 값을 다수의 독립 수신자에게 전달합니다.","Broadcast one value to independent recipients.","100단계를 거쳐 메시지를 전달합니다.","Relay each message through 100 stages."],
  ["React 생명주기","React lifecycle","카드 전체를 마운트하고 해제합니다.","Mount and unmount every card.","두 페이지를 번갈아 표시합니다.","Alternate between two pages.","10개 카드 창을 한 칸씩 이동합니다.","Slide a ten-card window one position."],
  ["이벤트 유입","Event bursts","타이머 사이마다 한 건씩 보냅니다.","Send one event per timer turn.","한꺼번에 큐에 넣고 순서대로 처리합니다.","Queue a single burst and drain in order.","열 번의 유입과 휴지기를 교차합니다.","Alternate ten bursts with idle periods."],
  ["프레임 유지","Frame pacing","화면 갱신마다 카드 하나를 변경합니다.","Update one card per display tick.","목록을 스크롤하면서 값을 바꿉니다.","Update values while scrolling.","전체 카드를 바꾸며 화면 요소를 이동합니다.","Animate the panel and update every card."]
];
const variants:Variant[]=["A","B","C"];
const ids=copy.map((_,i)=>8+i);
type Report = {
  id:number; variant:Variant; scale:number; seconds:number; repeats:number;
  measurements: Sample[]; samples: Sample[][];
  distributions:Partial<Record<Library,ReturnType<typeof distribution>>>;
};
type Props = { ko:boolean; preset:string; repeat:number; busy:boolean; onBusy:(value:boolean)=>void;
  Distribution:ComponentType<{result:Report}> };

export function Extended({ko,preset,repeat,busy,onBusy,Distribution}:Props) {
  const t=(a:string,b:string)=>ko?a:b;
  const scale=preset==="normal"?1:preset==="heavy"?3:10;
  const [seconds,setSeconds]=useState(1);
  const [results,setResults]=useState<Record<string,Report>>({});
  const [status,setStatus]=useState("");
  const task=useRef<AbortController|null>(null);
  useEffect(()=>()=>task.current?.abort(),[]);
  const workloads=ids.flatMap(id=>variants.map(variant=>({id,variant})));
  async function run(list:typeof workloads) {
    if(task.current || busy) return;
    const controller=new AbortController();
    const signal=controller.signal;
    task.current=controller;
    onBusy(true);
    setResults(old=>{
      const next={...old};
      for(const {id,variant} of list) delete next[id+variant];
      return next;
    });
    try {
      let done=0;
      for(const {id,variant} of list) {
        const samples:Sample[][]=[];
        const repeats=id===15 && seconds>=60?1:repeat;
        for(let round=0;round<repeats;round++) {
          const group:Sample[]=[];
          for(let j=0;j<3;j++) {
            const library=libraries[(j+round+variants.indexOf(variant))%3];
            setStatus(`${done+1}/${list.length} · ${id}${variant} · ${library} · ${round+1}/${repeats}`);
            await new Promise(resolve=>setTimeout(resolve,10));
            signal.throwIfAborted();
            group.push(await measure(id,variant,library,{scale,seconds,signal}));
          }
          samples.push(group);
        }
        const distributions:Report["distributions"]={};
        const measurements=libraries.map(library=>{
          const rows=samples.map(run=>run.find(r=>r.library===library)!);
          const failed=rows.find(r=>!r.valid);
          if(failed) return failed;
          distributions[library]=distribution(rows.flatMap(r=>r.chunkMs),rows[0].width);
          const score=(row:Sample)=>row.totalMs/row.chunkMs.length;
          return rows.sort((a,b)=>score(a)-score(b))[Math.floor(repeats/2)];
        });
        const result={id,variant,scale,seconds,repeats,measurements,distributions,samples};
        setResults(previous=>({...previous,[id+variant]:result}));
        done++;
      }
      setStatus(t("완료","Completed"));
    } catch(error) {
      setStatus(signal.aborted?t("중단됨","Stopped"):String(error));
    } finally {
      task.current=null;
      onBusy(false);
    }
  }
  const reports=Object.values(results);
  const samples=reports.flatMap(r=>r.measurements);
  const duration=9*seconds*(seconds>=60?1:repeat);
  return <div>
    <h3>{t("확장 비교 8–20 · 39개 조건","Extended comparisons 8–20 · 39 cases")}</h3>
    <p className="hint">{t("A·B·C는 서로 다른 작업입니다. 같은 표 안에서 비교하세요. 각 조건은 동일한 입출력·관측 계약 아래 각 라이브러리의 고유 패턴(파생·배칭·경로 갱신·모듈 배선)으로 최종 상태 반영 완료까지 측정합니다. 20번은 탭을 화면에 유지하세요.","A, B and C are distinct tasks. Compare only within one table. Each task applies an identical input/output and observation contract using each library's own patterns (derivation, batching, path updates and module wiring) through settled completion. Keep the tab visible for 20.")}</p>
    <div className="tools">
      <label>{t("15번 · 구현별 시간 ","15 · duration per implementation ")}
        <select disabled={busy} value={seconds} onChange={e=>setSeconds(Number(e.target.value))}>
          {[1,60,300,600,1800].map(s=><option key={s} value={s}>{s===1?"1 s":s/60+" min"}</option>)}
        </select>
      </label>
      <button data-extended-all disabled={busy} onClick={()=>run(workloads)}>{t("확장 39개 실행","Run all 39")}</button>
      {variants.map(v=><button key={v} disabled={busy} onClick={()=>run(workloads.filter(w=>w.variant===v))}>{v} × 13</button>)}
      <button data-stop disabled={!busy} onClick={()=>task.current?.abort()}>{t("중단","Stop")}</button>
      <button data-export disabled={busy||!reports.length} onClick={()=>{
        const url=URL.createObjectURL(new Blob([JSON.stringify({preset,results})],{type:"application/json"}));
        const link=document.createElement("a");
        link.href=url;link.download="benchmark-extended.json";link.click();
        setTimeout(()=>URL.revokeObjectURL(url),1000);
      }}>{t("확장 JSON 저장","Save extended JSON")}</button>
    </div>
    <p className="hint">{t("15번은 1분 이상 선택 시 1회만 실행합니다. 15A–C 합계 예상 최소 시간","15 runs once for durations ≥ 1 min. Minimum total time for 15A–C")} · {duration} s</p>
    <p className="hint">{t("15번은 100회 처리 후 20ms 쉬며 최대 5초 단위로 기록합니다. 장기 실행은 이 탭을 계속 표시하세요. 부하를 바꾸면 기존 결과가 지워집니다.","15 pauses 20 ms after each 100 updates and records windows up to 5 s. Keep the tab visible for sustained runs. Changing load clears results.")}</p>
    <details className="hint"><summary>{t("측정 단위와 해석","Units and interpretation")}</summary>
      <p>{t("기본은 별도 준비 후 첫 실행부터 측정합니다. 반복 시 구간당 평균 시간이 가운데인 실행을 표시합니다. 15번은 대기 제외, 20번은 대기 포함입니다. 8번은 생성·해제를 포함하고 18번은 React 트리 교체를 포함합니다. 폐기는 구독 해제와 명시적 자원 반환을 뜻하며 GC 완료를 뜻하지 않습니다.","Measurement starts on the first operation after setup. The displayed run is the median by time per chunk. 15 excludes idle time and 20 includes frame waits. 8 includes creation and release. 18 includes React tree changes. Disposal covers explicit cleanup, not garbage collection.")}</p>
      <p>{t("8·12·13번의 단위는 처리 항목, 9번은 등록한 구독, 14번은 요청, 16번은 활성 소스, 18번은 화면 변경, 19번은 이벤트, 20번은 프레임입니다. 나머지는 입력 단위입니다. 구간 수가 적으면 백분위가 생략됩니다. 16번에서 Zustand·RTK는 활성 소스만 다시 구독하고, Behavon은 32개 소스를 모두 연결해 두고 활성 소스 목록만 바꿉니다.","Units are items in 8/12/13, subscriptions in 9, requests in 14, active sources in 16, screen changes in 18, events in 19 and frames in 20. Others count inputs. Small samples omit percentiles. In 16, Zustand and RTK resubscribe to the active sources only, while Behavon keeps all 32 sources connected and changes only the active source list.")}</p>
      <p>{t("events는 조건에 따라 구독 호출, 전달 또는 무시된 응답 수입니다. transient는 합산 중 두 분기가 달랐던 횟수입니다. heapDeltaBytes는 지원되는 브라우저에서만 보이는 전체 JS 힙 변화입니다. 20번은 실제 디스플레이 주기의 rAF 간격을 기록하며 페인트 완료나 입력 지연을 직접 측정하지 않습니다.","events counts callbacks, deliveries or stale responses depending on the task. transient counts mismatched branches. Optional heapDeltaBytes reflects the entire JS heap. 20 measures rAF intervals at the display refresh rate, not paint completion or physical input latency.")}</p>
    </details>
    <p role="status">{status} · {reports.length}/39 · PASS {samples.filter(s=>s.valid).length}/{samples.length}</p>
    {ids.map(id=>{
      const row=copy[id-8];
      return <section key={id}>
        <div className="tools">
          <h3>{id}. {t(row[0],row[1])}</h3>
          <button disabled={busy} onClick={()=>run(workloads.filter(w=>w.id===id))}>A · B · C</button>
        </div>
        <div className="choices">
          {variants.map((v,i)=><button key={v} disabled={busy} data-workload={id+v} onClick={()=>run([{id,variant:v}])}>
            <strong>{id}{v}</strong><span className="hint">{t(row[2+i*2],row[3+i*2])}</span>
          </button>)}
        </div>
        {variants.map(v=>{
          const report=results[id+v];
          if(!report) return null;
          const valid=report.measurements.every(m=>m.valid);
          const unit=(m:Sample)=>1000*m.totalMs/(m.chunkMs.length*m.width);
          const times=report.measurements.map(unit);
          const fastest=Math.min(...times), slowest=Math.max(...times);
          return <div key={v} data-extended-result={id+v} style={{overflowX:"auto"}}>
            <table>
              <caption>{id}{v} · × {report.repeats} {id===15&&" · "+report.seconds+" s"}</caption>
              <thead><tr><th>{t("라이브러리","Library")}</th><th>{t("준비","Setup")} ms</th><th>ms</th>
                <th>{t("작업 수","Units")}</th><th>µs/op</th><th>ops/s</th><th>events</th><th>{t("검증값 / 기대값","Actual / expected")}</th><th>{t("판정","Status")}</th></tr></thead>
              <tbody>{report.measurements.map(m=><tr key={m.library}>
                <td>{m.library}</td><td>{m.setupMs.toFixed(2)}</td><td>{m.totalMs.toFixed(2)}</td>
                <td>{m.chunkMs.length*m.width}</td><td>{unit(m).toFixed(3)}</td>
                <td>{m.totalMs?Math.round(1e6/unit(m)):"—"}</td><td>{m.events}</td>
                <td>{m.checksum} / {m.expected}</td><td>{m.valid?"PASS":"FAIL"}</td>
              </tr>)}</tbody>
            </table>
            <p className="hint">{!valid?t("검증 실패로 비교 보류","Validation failed. Comparison skipped."):
              fastest<0.001?t("시간 정밀도 부족","Insufficient timer resolution"):
              t("단위당 최장/최단","Longest/shortest per unit")+" · "+(slowest/fastest).toFixed(2)+"×"}
              {id===15&&t(" · 작업 수가 다르므로 단위당 시간을 비교하세요."," · Compare per-unit times as work counts vary.")}
              {id===20&&t(" · 60Hz 기준 초과가 프레임 손실을 의미하지는 않습니다."," · Above the 60 Hz budget does not imply a dropped frame.")}
            </p>
            {report.measurements.map(m=><div className="hint" key={m.library}>
              {m.library} · {Object.entries(m.details).map(([k,x])=>k+" "+Number(x.toFixed(3))).join(" · ")}
              {m.timeline.length>0&&<details><summary>{t("시간별 기록","Timeline")} · {m.timeline.length}</summary>
                {m.timeline.map(entry=><div key={entry.seconds}>{entry.seconds.toFixed(1)} s · {entry.batches} × 100 ·
                  p50 {entry.p50Us.toFixed(3)} · p99 {entry.p99Us?.toFixed(3)??"—"} µs/op ·
                  {t("상대 스파이크","Relative spikes")} {entry.spikes??"—"} · JS heap {entry.heapBytes==null?"—":(entry.heapBytes/1048576).toFixed(1)+" MiB"}</div>)}
              </details>}
            </div>)}
            <Distribution result={report}/>
          </div>;
        })}
      </section>;
    })}
  </div>;
}
