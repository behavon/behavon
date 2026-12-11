import { scenarios, variants, type CaseId, type ScenarioResult, type Measurement } from "./types";

const notes: Record<CaseId, string> = {
  "pure-updates/A": "구간마다 연속 상태 갱신을 배칭해 확정한 뒤 최종 검증값을 공개합니다. Behavon의 마이크로태스크 병합과 동기 스토어의 매 호출 상태 교체 비용을 비교해 보세요.",
  "pure-updates/B": "마지막 값만 필요해 Behavon은 가변 누산기를 씁니다. 알림이 없어도 Zustand의 상태 교체와 Redux Toolkit의 리듀서 실행 비용은 남습니다.",
  "pure-updates/C": "최댓값까지 같은 리듀서 함수로 계산합니다. 구간 배칭 아래에서 Behavon `useReducer`와 각 스토어의 상태 적용 경로를 비교하세요.",
  "high-freq-boundary/A": "반올림 값이 유지되면 Behavon은 발행을 건너뜁니다. 다른 두 구현은 구독 콜백 안에서 변경 여부를 확인합니다.",
  "high-freq-boundary/B": "마지막 평균만 읽어 구독 검사가 없습니다. 가변 창과 새 배열을 만드는 방식의 비용을 비교할 수 있습니다.",
  "high-freq-boundary/C": "표시값과 경보를 따로 관찰합니다. 경보 기준을 넘나들지 않아도 콜백이 실행될 수 있어 검사와 알림 수가 달라집니다.",
  "isolated-concerns/A": "패널마다 상태를 분리해 대상 구독자만 깨웁니다. 이 구조를 만드는 비용은 준비 시간에서 확인하세요.",
  "isolated-concerns/B": "갱신 직후 값을 직접 읽습니다. 검사 0회는 구독 콜백이 없다는 뜻이며 직접 읽기는 실행 시간에 포함됩니다.",
  "isolated-concerns/C": "한 상태를 여러 패널이 구독합니다. 일부 키만 바뀌어도 다른 패널은 자기 값이 바뀌었는지 확인할 수 있습니다.",
  "subscriber-fanout/A": "같은 채널을 여러 명이 구독합니다. 대상 채널의 여러 알림은 의도한 동작이므로 비대상 알림과 구분하세요.",
  "subscriber-fanout/B": "구독자별로 상태를 분리합니다. 실행 중 검사 수가 작아도 초기화 비용이 클 수 있어 준비 시간을 함께 보세요.",
  "subscriber-fanout/C": "중앙 상태를 구독자가 함께 봅니다. 알림이 적어도 전체 구독자의 값 비교가 실행 시간에 영향을 줄 수 있습니다.",
  "incremental-array/A": "모두 단일 2차원 격자 상태를 유지하며 수정된 행의 최댓값으로 합계를 보정합니다. Behavon은 변경 인덱스를 쓰고 두 스토어는 단일 격자에서 이전·새 최댓값을 비교합니다.",
  "incremental-array/B": "셀 차이만 누적해 마지막 합계를 읽습니다. 최댓값 갱신이 0이어도 셀 수정과 누적 계산은 실행됩니다.",
  "incremental-array/C": "셀 차이를 적용하고 합계 변경을 알립니다. 행 최댓값을 구하지 않아도 구독 처리 비용은 남습니다.",
  "atomic-transaction/A": "먼저 입금한 뒤 거부되면 Behavon은 롤백하고 두 스토어는 보상 갱신합니다. 완료 판정이 통과해도 계좌별 구독자는 중간 잔액을 볼 수 있습니다.",
  "atomic-transaction/B": "한 상태에서 잔액을 먼저 검사해 거부 시 쓰기를 피합니다. 거부 횟수는 정상 입력에 따른 결과이며 복구 비용을 측정하지 않습니다.",
  "atomic-transaction/C": "잔액 두 개와 성공 건수를 함께 갱신합니다. 완료 시 불일치와 거부 건수를 구분해 읽으세요.",
  "react-e2e/A": "카드별로 독립 갱신합니다. 렌더 수가 같아도 상태 전달과 React 처리 시간은 다를 수 있습니다. 화면 그리기는 제외됩니다.",
  "react-e2e/B": "최대 네 변경을 묶어 React에 반영합니다. 렌더 수는 카드 호출 수이며 커밋 횟수나 화면 그리기 시간은 측정하지 않습니다.",
  "react-e2e/C": "중앙 상태에서 카드 값을 선택합니다. 비대상 렌더가 없어도 스냅샷 조회와 선택자 비교는 남을 수 있습니다. 화면 그리기는 제외됩니다.",
};

function code(id: CaseId) {
  return String(scenarios.findIndex(s => id.startsWith(s + "/")) + 1) + id.slice(-1);
}

function range(result: ScenarioResult, m: Measurement) {
  const times = (result.samples ?? [result.measurements]).flat()
    .filter(row => row.library === m.library).map(row => row.totalMs);
  return { min: Math.min(...times), max: Math.max(...times) };
}

export function compare(result: ScenarioResult) {
  const rows = result.measurements;
  if (rows.some(m => !m.valid)) return { message: "검증 실패가 있어 속도를 비교하지 않습니다. 실패 행은 실패한 표본입니다." };
  if (rows.some(m => !Number.isFinite(m.totalMs) || m.totalMs < 0.01))
    return { message: "표시 정밀도에서 비교하기 어렵습니다. 부하를 높여 보세요." };
  const sorted = [...rows].sort((a,b) => a.totalMs - b.totalMs);
  const first = sorted[0], last = sorted[sorted.length - 1];
  const ms = (m: Measurement) => m.totalMs.toFixed(2);
  if (ms(first) === ms(last)) return { message: "표시된 실행 시간이 모두 같습니다." };
  const names = (m: Measurement) => sorted.filter(r => ms(r) === ms(m)).map(r => r.library).join(", ");
  const overlap = result.repeats > 1 && range(result, first).max >= range(result, last).min;
  const ratio = (last.totalMs / first.totalMs).toFixed(2);
  return { first, last, ms, overlap, message: `최단 ${names(first)} ${ms(first)} ms · 최장 ${names(last)} ${ms(last)} ms · 최장/최단 ${ratio}×` };
}

function counts(id: CaseId, m: Measurement) {
  if (id.startsWith("react-e2e")) return `렌더 ${m.renders} · 비대상 ${m.unrelated}`;
  if (id.startsWith("atomic-transaction")) return `거부 ${m.rejected} · 완료 불일치 ${m.glitches}`
    + (id.endsWith("/A") ? ` · 성공/거부 중 노출 ${m.rawSuccess}/${m.rawFailure}` : "");
  if (id.startsWith("incremental-array")) return `최댓값 갱신 행 ${m.rows} · 알림 ${m.notifications}`;
  return `구독 검사 ${m.checks} · 알림 ${m.notifications}`;
}

export function ResultAnalysis({ result }: { result: ScenarioResult }) {
  const comparison = compare(result);
  return <div className="hint" data-analysis={code(result.id)}>
    <strong>{code(result.id)} · {comparison.message}</strong>
    {comparison.overlap && <p>최단·최장 구현의 측정 범위가 겹쳐 순위 해석에 주의가 필요합니다.</p>}
    <p>{notes[result.id]}</p>
    <details><summary>측정 근거와 반복 범위</summary>
      {result.measurements.map(m => {
        const { min, max } = range(result, m);
        return <p key={m.library}>{m.library} · {counts(result.id, m)} · 준비 {m.setupMs.toFixed(2)} ms · {min.toFixed(2)}–{max.toFixed(2)} ms</p>;
      })}
      준비는 실행 시간에서 제외됩니다. 구현 차이는 원인 후보이며 개별 비용은 분리 측정하지 않았습니다.
    </details>
  </div>;
}

export function Overview({ results }: { results: Partial<Record<CaseId, ScenarioResult>> }) {
  const all = Object.values(results);
  if (all.length !== scenarios.length * variants.length) return null;
  const cases = all.map(result => ({ result, ...compare(result) }));
  const list = (items: typeof cases) => items.map(c => code(c.result.id)).join(", ") || "—";
  return <div data-overview>
    <h3>21개 조건 종합 해설</h3>
    <p>같은 조건 안에서 준비를 제외한 실행 시간을 비교합니다. 동률은 함께 표시합니다. 각 최장 조건의 해설에서 먼저 점검할 구현 차이를 확인하세요.</p>
    <p>비교 보류 또는 전원 동률 · {list(cases.filter(c => !c.first))} · 검증 실패 · {list(cases.filter(c => c.result.measurements.some(m => !m.valid)))}</p>
    <p>{all[0].repeats === 1 ? "1회 결과로는 편차를 알 수 없습니다. 여러 번 재확인하세요." :
      "최단·최장 측정 범위가 겹친 조건 · " + list(cases.filter(c => c.overlap))}</p>
    {all[0].measurements.map(({ library }) => {
      const row = (r: ScenarioResult) => r.measurements.find(m => m.library === library)!;
      const spikes = (key: "relative" | "absolute") => list(cases.filter(({result}) =>
        (result.distributions?.[library]?.[key] ?? 0) > 0));
      const coverage = cases.filter(({result}) => result.distributions?.[library]?.p99Us != null).length;
      const at = (edge: "first" | "last") => list(cases.filter(c => c.ms && c[edge] && c.ms(row(c.result)) === c.ms(c[edge])));
      const setup = all.filter(r => row(r).valid).sort((a,b) => row(b).setupMs - row(a).setupMs)[0];
      return <p key={library}><strong>{library}</strong> · 최단 {at("first")} · 최장 {at("last")}<br/>
        {setup && <>가장 긴 준비 {code(setup.id)} ({row(setup).setupMs.toFixed(2)} ms) · </>}
        6A · {counts("atomic-transaction/A", row(results["atomic-transaction/A"]!))}<br/>
        p99 산출 가능 {coverage}/{all.length} · 상대 스파이크 관측 {spikes("relative")} · 절대 스파이크 관측 {spikes("absolute")}
      </p>;
    })}
  </div>;
}
