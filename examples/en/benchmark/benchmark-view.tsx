import { useState, useSyncExternalStore } from "react";
import { Extended } from "../../benchmark/extended";
import { repeatOptions } from "./statistics";
import { Distribution } from "./distribution";
import { Overview, ResultAnalysis } from "./analysis";
import Behavon, { type TypedModelRef } from "behavon";
import { dimensions, type BenchmarkControllerPort } from "./runner";
import { scenarios, variants, type LoadPreset, type ScenarioId } from "./types";

const labels: Record<ScenarioId, [string, string, string, string]> = {
  "pure-updates": ["State and derived values","Reactive derivation","Direct accumulation","Statistics command"],
  "high-freq-boundary": ["Sensor and display","Selective updates","No subscribers","Two selectors"],
  "isolated-concerns": ["Panel updates","Isolated panels","Direct readback","Central selection"],
  "subscriber-fanout": ["Large subscriber set","Channel fan-out","One to one","Central selection"],
  "incremental-array": ["Grid · ten columns","Per-row maxima","Direct delta","Live aggregate"],
  "atomic-transaction": ["Atomic transfers","Independent accounts","Single state","Transfer and audit"],
  "react-e2e": ["React commits","Isolated cards","Batched writes","Central selection"],
};

const explanations: Record<ScenarioId, [string, string, string, string]> = {
  "pure-updates": ["The input stream is identical. Read the checksum once at the end.","Recompute the sum and mean on each state change.","Calculate the same sum and mean inside the update.","Update sum, mean and maximum in one command. Include the maximum in the checksum."],
  "high-freq-boundary": ["Round the mean of the last ten readings to an integer.","Notify one display when its value changes.","Compute each value and read only the final result.","Observe the value and an alarm that activates at 23 or above."],
  "isolated-concerns": ["Update the first eight keys in turn and leave the others unchanged.","Each panel has independent state and one subscriber.","Write then immediately read the changed panel without subscribing.","All subscribers check their own key in a shared state."],
  "subscriber-fanout": ["Same input and subscriber count. Compare setup time and notices.","Spread readers across eight independent channels. All readers of the changed channel receive updates.","Give each reader its own store. Notify one per update.","All readers check a shared state. Only the changed key triggers a notice."],
  "incremental-array": ["All variants edit the same cells. A sums maxima. B and C sum cells.","Recompute the changed row’s maximum and adjust the sum of maxima.","Apply the cell delta and read the total once at the end.","One edit updates the cell and total. Subscribe to changes in the total."],
  "atomic-transaction": ["Every fifth transfer is refused. Settled balances must sum to 20,000. Refusals and inconsistent observations are separate.","Credit first and undo on refusal. Observe separate accounts and settlement notifications independently.","Check funds first and replace both balances together.","One command updates both balances and the accepted count. Refusals leave the count unchanged."],
  "react-e2e": ["Same card order. Excludes initial render and browser paint.","Commit each independent card update immediately.","Write up to four independent cards before committing the group.","Commit each update from a central store and check unrelated renders."],
};

const units: Partial<Record<ScenarioId, string>> = {
  "high-freq-boundary": "Window up to", "isolated-concerns": "Panels",
  "subscriber-fanout": "Subscribers", "incremental-array": "Rows",
  "atomic-transaction": "Accounts", "react-e2e": "Cards",
};

export function BenchmarkView({ controller }: { readonly controller: TypedModelRef<BenchmarkControllerPort> }) {
  const view = useSyncExternalStore(Behavon.subscribe(controller.view), Behavon.getSnapshot(controller.view));
  const [repeat, setRepeat] = useState(1);
  const [extended,setExtended] = useState(false);
  const [busy,setBusy] = useState(false);
  if (!view) return null;
  const { config, progress, results } = view;
  const running = busy || view.running;
  return <div style={{ maxWidth: 1060, margin: "auto", fontVariantNumeric: "tabular-nums", color: "#182c3a" }}>
    <style>{`
      button, select { padding: 6px 10px; font: inherit; border: 1px solid #aebdca; border-radius: 6px; background: white; }
      button:enabled { cursor: pointer; color: #095579; } button:enabled:hover { background: #e0eff9; }
      .tools { display:flex; flex-wrap:wrap; align-items:center; gap:8px }
      .choices { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(215px,100%),1fr)); gap:8px }
      .choices button { display:flex; flex-direction:column; gap:6px; padding:12px; text-align:left }
      .hint { color:#455f70; font-size:.9rem; line-height:1.5; word-break:keep-all }
      p.hint { margin:8px 0 12px } .tools h3 { margin:0; margin-right:auto }
      details { margin-top:10px; padding:10px; background:#f0f5f8 } summary { cursor:pointer }
      section { padding: 14px 0; border-bottom: 1px solid #cbd9df }
      h3 { margin: 0 0 10px; font-size: 1rem } table { width:100%; font-size: 0.88rem; text-align:right }
      th { background:#f0f5f8 } tr > :first-child { text-align:left } caption { text-align:left; padding:8px 0 }
    `}</style>
    <h2>Production benchmark · 20 × 3</h2>
    <div className="tools">
      <button aria-pressed={!extended} disabled={running} onClick={()=>setExtended(false)}>Core 1–7 · 21 cases</button>
      <button data-extended aria-pressed={extended} disabled={running} onClick={()=>setExtended(true)}>Extended 8–20 · 39 cases</button>
    </div>
    <div hidden={extended}>
    <p>A explores Behavon’s isolated state and publication, B explores Zustand’s direct updates, and C explores Redux Toolkit’s centralized commands. All three libraries run in every case.</p>
    </div>
    <div className="tools">
      <label htmlFor="load">Load</label>
      <select id="load" aria-label="Load" disabled={running} value={view.preset}
        onChange={e => controller.setPreset(e.target.value as LoadPreset)}>
        <option value="normal">Normal</option><option value="heavy">Heavy</option>
        <option value="extreme">Extreme</option>
      </select>
      <label htmlFor="repeat">Repeat</label>
      <select id="repeat" aria-label="Repeat" disabled={running} value={repeat} onChange={e => setRepeat(Number(e.target.value))}>
        {repeatOptions.map(n => <option key={n} value={n}>{n} runs</option>)}
      </select>
    </div>
    <div hidden={!extended}>
      <Extended key={view.preset} ko={false} preset={view.preset} repeat={repeat} busy={running} onBusy={setBusy} Distribution={Distribution}/>
    </div>
    <div hidden={extended}>
    <div className="tools">
      <button data-run-all disabled={running} onClick={() => controller.run(undefined, undefined, repeat)}>Run all 21</button>
      {variants.map(v => <button key={v} disabled={running} onClick={() => controller.run(undefined, v, repeat)}>{v} · {{ A: "Behavon", B: "Zustand", C: "Redux Toolkit" }[v]} × 7</button>)}
      <button disabled={running || !Object.keys(results).length} onClick={() => {
        const url = URL.createObjectURL(new Blob([JSON.stringify({ config, results }, null, 2)], { type: "application/json" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = "benchmark.json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }}>Save JSON</button>
    </div>
    <p className="hint">Changing load clears results. Order rotates and is balanced in multiples of three. Time scales with repeats. At 101 runs the full suite performs 6,363 measurements with setup and warmup.</p>
    <p className="hint">× 7 runs one column. Compare times within the same table. JSON includes individual runs.</p>
    <details className="hint"><summary>How to read the results</summary>
      <p>Compare PASS rows in the same table. FAIL indicates a failed check. ms is total time, µs/op is average time per operation and 60fps % is its share of a 16.67 ms frame.</p>
      <p>Setup time is separate. Notices count observed changes and checks count subscription callbacks. 6A validates settlement and reports intermediate account exposure separately.</p>
    </details>
    <p role="status">{running ? "Running" : "Results"} · {Object.keys(results).length}/21
      {progress && <> · {progress.round}/{repeat} · {progress.id} · {progress.library} <progress max={progress.total} value={progress.completed} /> {progress.completed}/{progress.total}</>}
    </p>
    {view.error && <p role="alert">{view.error}</p>}
    {!running && view.complete && <Overview results={results} />}
    {scenarios.map((scenario, index) => {
      const [count, size] = dimensions(config, scenario);
      return <section key={scenario}>
        <div className="tools">
          <h3>{index + 1}. {labels[scenario][0]}</h3>
          <span className="hint">{count.toLocaleString()} operations {size > 1 && <> · {units[scenario]} {size.toLocaleString()}</>}</span>
          <button disabled={running} onClick={() => controller.run(scenario, undefined, repeat)}>Run A, B and C</button>
        </div>
        <p className="hint">{explanations[scenario][0]}</p>
        <div className="choices">
          {variants.map((v, i) => <button key={v} disabled={running} onClick={() => controller.run(scenario, v, repeat)}
            aria-labelledby={`${scenario}-${v}-label`} aria-describedby={`${scenario}-${v}`}>
            <strong id={`${scenario}-${v}-label`}>{v} · {labels[scenario][i + 1]}</strong>
            <span className="hint" id={`${scenario}-${v}`}>{explanations[scenario][i + 1]}</span>
          </button>)}
        </div>
        {variants.map((v,i) => {
          const result = results[`${scenario}/${v}`];
          if (!result) return null;
          return <div key={v} style={{ overflowX: "auto" }}>
            <table>
              <caption>{v} · {labels[scenario][i + 1]} · {result.repeats} runs {result.repeats > 1 && (result.measurements.every(m => m.valid) ? "median" : "failed samples take priority")}</caption>
              <thead><tr><th>Library</th><th>Setup ms</th><th>ms</th><th>µs/op</th><th>ops/s</th><th>60fps %</th>
                {index === 6 ? <th>Renders</th> : <><th>Notices</th><th>Checks</th></>}
                {(index === 2 || index === 3) && <th>Unrelated</th>}
                {index === 4 && <th>Peak rows</th>}
                {index === 5 && <><th>Accepted</th><th>Refused</th><th>Settlement errors</th></>}
                {index === 6 && <th>Other renders</th>}
                <th>Checksum</th><th>{index === 5 ? "Settlement" : "Check"}</th></tr></thead>
              <tbody>{result.measurements.map(m => <tr key={m.library}>
                <td>{m.library}</td><td>{m.setupMs.toFixed(2)}</td><td>{m.totalMs.toFixed(2)}</td><td>{m.perOpUs.toFixed(3)}</td><td>{m.totalMs > 0 ? Math.round(1000 * result.operations / m.totalMs).toLocaleString() : "—"}</td><td>{(m.perOpUs * 0.006).toFixed(3)}</td>
                {index === 6 ? <td>{m.renders}</td> : <><td>{m.notifications}</td><td>{m.checks}</td></>}
                {(index === 2 || index === 3) && <td>{m.unrelated}</td>}
                {index === 4 && <td>{m.rows}</td>}{index === 5 && <><td>{m.accepted}</td><td>{m.rejected}</td><td>{m.glitches}</td></>}
                {index === 6 && <td>{m.unrelated}</td>}
                <td>{m.checksum}</td><td style={{ color: m.valid ? "#087442" : "#ba2020" }}>{m.valid ? "PASS" : "FAIL"}</td>
              </tr>)}</tbody>
            </table>
            {index === 5 && v === "A" && <aside className="hint">
              <strong>Direct account observations with inconsistent totals</strong>
              {result.measurements.map(m => <div key={m.library}>
                {m.library} · during success {m.rawSuccess} · during refusal {m.rawFailure}
                <strong style={{ color: m.rawConsistent ? "#087442" : "#ba2020" }}>{m.rawConsistent ? " · Consistent" : " · Intermediate state exposed"}</strong>
              </div>)}
              Behavon rolls back the transaction. Zustand and Redux Toolkit compensate the credit. PASS above covers settled balances and notices.
            </aside>}
            {!running && <ResultAnalysis result={result} />}
            {!running && <Distribution result={result} />}
          </div>;
        })}
      </section>;
    })}
    </div>
  </div>;
}
