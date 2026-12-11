import { useState, useSyncExternalStore } from "react";
import { Extended } from "../../benchmark/extended";
import { repeatOptions } from "./statistics";
import { Distribution } from "./distribution";
import { Overview, ResultAnalysis } from "./analysis";
import Behavon, { type TypedModelRef } from "behavon";
import { dimensions, type BenchmarkControllerPort } from "./runner";
import { scenarios, variants, type LoadPreset, type ScenarioId } from "./types";

const labels: Record<ScenarioId, [string, string, string, string]> = {
  "pure-updates": ["상태 전이와 파생 계산","반응형 계산","직접 누적","명령과 통계"],
  "high-freq-boundary": ["센서와 화면 알림","선택적 발행","구독 없이 계산","두 값 구독"],
  "isolated-concerns": ["패널 부분 갱신","패널별 독립 구독","직접 쓰고 읽기","중앙 상태 구독"],
  "subscriber-fanout": ["대규모 구독","채널별 다중 구독","일대일 구독","중앙 상태에서 선택"],
  "incremental-array": ["격자 집계 · 10열","행별 최댓값 합산","변경량 직접 반영","편집과 실시간 합계"],
  "atomic-transaction": ["계좌 이체와 원자성","독립 계좌와 복구","단일 상태 이체","이체와 거래 집계"],
  "react-e2e": ["React 화면 반영","카드별 즉시 반영","직접 갱신 후 묶음 반영","중앙 상태에서 선택"],
};

const explanations: Record<ScenarioId, [string, string, string, string]> = {
  "pure-updates": ["같은 숫자열을 처리하고 마지막에 검증값을 한 번 공개합니다.","상태가 바뀔 때마다 합계와 평균을 다시 계산합니다.","같은 합계와 평균을 갱신 함수 안에서 바로 계산합니다.","한 명령에서 합계·평균·최댓값을 함께 갱신합니다. 검증값에 최댓값도 포함합니다."],
  "high-freq-boundary": ["같은 센서 입력에서 최근 10개의 평균을 정수로 반올림합니다.","표시값이 바뀔 때만 화면 한 곳에 알립니다.","매번 표시값을 계산하되 마지막에 한 번만 읽습니다.","표시값과 경보 상태를 각각 구독합니다. 23 이상이면 경보가 켜집니다."],
  "isolated-concerns": ["처음 8개 패널을 차례로 갱신하고 나머지는 그대로 둡니다.","각 패널의 상태와 구독자를 분리합니다. 변경된 패널만 알림을 받습니다.","구독자를 두지 않고 갱신한 패널의 값을 바로 확인합니다.","한 곳에 값을 보관하고 패널별로 자기 값이 바뀌었는지 검사합니다."],
  "subscriber-fanout": ["구독자 수와 갱신 순서를 고정합니다. 준비 시간과 알림 수를 함께 비교하세요.","8개 독립 채널에 구독자를 나눕니다. 변경된 채널의 모든 구독자가 알림을 받습니다.","구독자마다 독립 상태 하나를 연결합니다. 갱신당 한 명에게 알립니다.","전체 구독자가 중앙 상태 변경을 확인합니다. 자기 값이 달라진 한 명만 알림을 받습니다."],
  "incremental-array": ["세 조건에서 같은 셀을 수정합니다. A는 행 최댓값을, B와 C는 전체 합계를 구합니다.","수정된 행의 최댓값을 다시 구해 전체 행 최댓값의 합에 반영합니다.","이전 값과 새 값의 차이만 더하고 최종 합계를 한 번 읽습니다.","한 편집 명령으로 셀과 합계를 갱신하고 합계 변화를 구독합니다."],
  "atomic-transaction": ["5번째마다 잔액 부족으로 거부합니다. 완료 후 합계는 20,000이어야 합니다. 거부 건수와 중간 불일치는 따로 봅니다.","모두 계좌 두 개를 분리합니다. 먼저 입금하고 출금이 거부되면 되돌립니다. 계좌별 직접 구독과 완료 알림을 구분합니다.","한 상태에서 잔액을 먼저 확인하고 두 계좌를 함께 바꿉니다.","한 명령에서 두 잔액과 누적 성공 건수를 함께 갱신합니다. 거부된 거래는 집계하지 않습니다."],
  "react-e2e": ["같은 카드 순서로 값을 변경합니다. 초기 렌더와 브라우저 페인트는 측정에서 제외합니다.","독립 상태를 구독하는 카드 하나를 바꿀 때마다 React에 반영합니다.","독립 카드 최대 4개를 직접 바꾼 뒤 React에 한 번에 반영합니다.","중앙 상태를 갱신할 때마다 카드가 자신의 값을 선택합니다. 대상 외 렌더를 검사합니다."],
};

const units: Partial<Record<ScenarioId, string>> = {
  "high-freq-boundary": "최근 표본 최대", "isolated-concerns": "패널",
  "subscriber-fanout": "구독자", "incremental-array": "행",
  "atomic-transaction": "계좌", "react-e2e": "카드",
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
    <h2>운영 빌드 벤치마크 · 20 × 3</h2>
    <div className="tools">
      <button aria-pressed={!extended} disabled={running} onClick={()=>setExtended(false)}>기본 1–7 · 21개</button>
      <button data-extended aria-pressed={extended} disabled={running} onClick={()=>setExtended(true)}>확장 8–20 · 39개</button>
    </div>
    <div hidden={extended}>
    <p>A는 Behavon의 독립 상태와 선택적 발행, B는 Zustand의 직접 갱신, C는 Redux Toolkit의 중앙 상태와 명령 처리를 살펴봅니다. 각 조건에서 세 라이브러리를 모두 실행합니다.</p>
    </div>
    <div className="tools">
      <label htmlFor="load">부하</label>
      <select id="load" aria-label="부하" disabled={running} value={view.preset}
        onChange={e => controller.setPreset(e.target.value as LoadPreset)}>
        <option value="normal">보통</option><option value="heavy">높음</option>
        <option value="extreme">매우 높음</option>
      </select>
      <label htmlFor="repeat">반복</label>
      <select id="repeat" aria-label="반복" disabled={running} value={repeat} onChange={e => setRepeat(Number(e.target.value))}>
        {repeatOptions.map(n => <option key={n} value={n}>{n}회</option>)}
      </select>
    </div>
    <div hidden={!extended}>
      <Extended key={view.preset} ko={true} preset={view.preset} repeat={repeat} busy={running} onBusy={setBusy} Distribution={Distribution}/>
    </div>
    <div hidden={extended}>
    <div className="tools">
      <button data-run-all disabled={running} onClick={() => controller.run(undefined, undefined, repeat)}>21개 모두 실행</button>
      {variants.map(v => <button key={v} disabled={running} onClick={() => controller.run(undefined, v, repeat)}>{v} · {{ A: "Behavon", B: "Zustand", C: "Redux Toolkit" }[v]} × 7</button>)}
      <button disabled={running || !Object.keys(results).length} onClick={() => {
        const url = URL.createObjectURL(new Blob([JSON.stringify({ config, results }, null, 2)], { type: "application/json" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = "benchmark.json";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }}>결과 저장</button>
    </div>
    <p className="hint">부하를 바꾸면 결과가 지워집니다. 반복마다 실행 순서를 바꾸며 3의 배수에서 순서가 균등합니다. 시간은 반복 횟수에 비례해 늘어납니다. 101회 전체 실행은 준비와 워밍업을 포함한 6,363개 측정입니다.</p>
    <p className="hint">× 7은 같은 열의 일곱 조건을 실행합니다. 속도는 같은 표 안에서 비교하세요. JSON에는 각 반복의 원자료가 포함됩니다.</p>
    <details className="hint"><summary>결과 표 읽는 법</summary>
      <p>같은 표에서 PASS인 결과를 비교하세요. FAIL은 검증에 실패한 측정입니다. ms는 총 시간, µs/op는 연산 한 번의 평균 시간, 60fps %는 한 프레임 약 16.67ms 중 평균 한 번이 차지하는 비율입니다.</p>
      <p>준비 시간은 상태와 구독 설정을 포함하며 실행 시간과 분리됩니다. 알림은 값의 변경, 검사는 구독 콜백 호출을 셉니다. 6A의 판정은 이체 완료 시점 기준이며 계좌별 중간 노출은 별도로 표시합니다.</p>
    </details>
    <p role="status">{running ? "실행 중" : "결과"} · {Object.keys(results).length}/21
      {progress && <> · {progress.round}/{repeat} · {progress.id} · {progress.library} <progress max={progress.total} value={progress.completed} /> {progress.completed}/{progress.total}</>}
    </p>
    {view.error && <p role="alert">{view.error}</p>}
    {!running && view.complete && <Overview results={results} />}
    {scenarios.map((scenario, index) => {
      const [count, size] = dimensions(config, scenario);
      return <section key={scenario}>
        <div className="tools">
          <h3>{index + 1}. {labels[scenario][0]}</h3>
          <span className="hint">{count.toLocaleString()}회 {size > 1 && <> · {units[scenario]} {size.toLocaleString()}</>}</span>
          <button disabled={running} onClick={() => controller.run(scenario, undefined, repeat)}>이 항목 A·B·C 실행</button>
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
              <caption>{v} · {labels[scenario][i + 1]} · {result.repeats}회 {result.repeats > 1 && (result.measurements.every(m => m.valid) ? "중앙값" : "실패 표본 우선")}</caption>
              <thead><tr><th>라이브러리</th><th>준비 ms</th><th>ms</th><th>µs/op</th><th>ops/s</th><th>60fps %</th>
                {index === 6 ? <th>렌더</th> : <><th>알림</th><th>리스너 검사</th></>}
                {(index === 2 || index === 3) && <th>비대상</th>}
                {index === 4 && <th>최댓값 갱신 행</th>}
                {index === 5 && <><th>성공</th><th>거부</th><th>완료 불일치</th></>}
                {index === 6 && <th>비대상 렌더</th>}
                <th>검증값</th><th>{index === 5 ? "완료 판정" : "판정"}</th></tr></thead>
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
              <strong>계좌별 직접 구독에서 합계가 깨진 횟수</strong>
              {result.measurements.map(m => <div key={m.library}>
                {m.library} · 성공 중 {m.rawSuccess}회 · 거부 중 {m.rawFailure}회
                <strong style={{ color: m.rawConsistent ? "#087442" : "#ba2020" }}>{m.rawConsistent ? " · 일관성 유지" : " · 중간 상태 노출"}</strong>
              </div>)}
              Behavon은 트랜잭션을 롤백하고, Zustand와 Redux Toolkit은 먼저 입금한 금액을 복구합니다. 위 표의 PASS는 완료 후 잔액과 알림 기준입니다.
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
