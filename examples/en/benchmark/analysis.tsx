import { scenarios, variants, type CaseId, type ScenarioResult, type Measurement } from "./types";

const notes: Record<CaseId, string> = {
  "pure-updates/A": "Consecutive updates within each chunk coalesce before settling. Compare Behavon's microtask batching against per-call synchronous store replacements.",
  "pure-updates/B": "Only the final value is needed. Behavon uses a mutable accumulator. Zustand still replaces state and Redux Toolkit runs a reducer even without notifications.",
  "pure-updates/C": "All three use the same reducer function including the peak. Compare Behavon's batched `useReducer` against synchronous store dispatches.",
  "high-freq-boundary/A": "Behavon skips publishing unchanged rounded values. The other stores check for changes inside subscription callbacks.",
  "high-freq-boundary/B": "Reading only the final average removes subscription checks. Inspect window mutation versus array replacement.",
  "high-freq-boundary/C": "Display and alert are observed separately. Callbacks can run without crossing the alert threshold, so checks can exceed notifications.",
  "isolated-concerns/A": "Isolated panel state only wakes the target subscriber. Setup time captures the cost of creating those stores or models.",
  "isolated-concerns/B": "Each update is read back directly. Zero checks means no subscription callbacks. Reads still take time.",
  "isolated-concerns/C": "Panels subscribe to shared state. Even when few keys change, other panels can check their own values.",
  "subscriber-fanout/A": "Multiple observers share a channel. Multiple notifications on the target channel are expected. Check unrelated notifications separately.",
  "subscriber-fanout/B": "Each subscriber has isolated state. Few checks during updates can come with higher setup time.",
  "subscriber-fanout/C": "Subscribers share central state. Even with few notifications, checking all selected values can take time.",
  "incremental-array/A": "All three maintain a single 2D grid state. Behavon uses dirty row indices while the stores compare old and new maxima on the updated row.",
  "incremental-array/B": "Cell deltas accumulate until the final read. Zero maximum updates still includes edits and arithmetic.",
  "incremental-array/C": "Cell deltas update a live total. Subscription work remains even without recalculating row maxima.",
  "atomic-transaction/A": "After crediting first, Behavon rolls back a rejection while the stores compensate. A settled pass can coexist with intermediate balances visible to direct observers.",
  "atomic-transaction/B": "One state checks funds before writing. Rejections are expected inputs and do not exercise rollback.",
  "atomic-transaction/C": "Balances and success count update together. Distinguish settled inconsistencies from expected rejections.",
  "react-e2e/A": "Cards update independently. Equal render counts can hide different state propagation and React costs. Paint is excluded.",
  "react-e2e/B": "Up to four changes flush together. Renders count card calls. Commit count and paint time are not measured.",
  "react-e2e/C": "Cards select from shared state. Snapshot reads and selector checks can remain even without unrelated renders. Paint is excluded.",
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
  if (rows.some(m => !m.valid)) return { message: "Validation failed. The failing row shows a failed sample. Timing comparison skipped." };
  if (rows.some(m => !Number.isFinite(m.totalMs) || m.totalMs < 0.01))
    return { message: "Insufficient timing precision. Try a higher load." };
  const sorted = [...rows].sort((a,b) => a.totalMs - b.totalMs);
  const first = sorted[0], last = sorted[sorted.length - 1];
  const ms = (m: Measurement) => m.totalMs.toFixed(2);
  if (ms(first) === ms(last)) return { message: "All displayed times are equal." };
  const names = (m: Measurement) => sorted.filter(r => ms(r) === ms(m)).map(r => r.library).join(", ");
  const overlap = result.repeats > 1 && range(result, first).max >= range(result, last).min;
  const ratio = (last.totalMs / first.totalMs).toFixed(2);
  return { first, last, ms, overlap, message: `Shortest ${names(first)} ${ms(first)} ms · Longest ${names(last)} ${ms(last)} ms · Longest/shortest ${ratio}×` };
}

function counts(id: CaseId, m: Measurement) {
  if (id.startsWith("react-e2e")) return `Renders ${m.renders} · Unrelated ${m.unrelated}`;
  if (id.startsWith("atomic-transaction")) return `Rejected ${m.rejected} · Settled mismatches ${m.glitches}`
    + (id.endsWith("/A") ? ` · Exposures on success/rejection ${m.rawSuccess}/${m.rawFailure}` : "");
  if (id.startsWith("incremental-array")) return `Rows with maximum updates ${m.rows} · Notifications ${m.notifications}`;
  return `Callback checks ${m.checks} · Notifications ${m.notifications}`;
}

export function ResultAnalysis({ result }: { result: ScenarioResult }) {
  const comparison = compare(result);
  return <div className="hint" data-analysis={code(result.id)}>
    <strong>{code(result.id)} · {comparison.message}</strong>
    {comparison.overlap && <p>The shortest and longest implementations have overlapping ranges. Interpret the order cautiously.</p>}
    <p>{notes[result.id]}</p>
    <details><summary>Evidence and sample ranges</summary>
      {result.measurements.map(m => {
        const { min, max } = range(result, m);
        return <p key={m.library}>{m.library} · {counts(result.id, m)} · Setup {m.setupMs.toFixed(2)} ms · {min.toFixed(2)}–{max.toFixed(2)} ms</p>;
      })}
      Setup is excluded. Implementation differences suggest possible causes. Their costs were not timed separately.
    </details>
  </div>;
}

export function Overview({ results }: { results: Partial<Record<CaseId, ScenarioResult>> }) {
  const all = Object.values(results);
  if (all.length !== scenarios.length * variants.length) return null;
  const cases = all.map(result => ({ result, ...compare(result) }));
  const list = (items: typeof cases) => items.map(c => code(c.result.id)).join(", ") || "—";
  return <div data-overview>
    <h3>Overview of 21 cases</h3>
    <p>Times exclude setup and are compared within each case. Ties are shared. Start profiling with the implementation notes for the longest cases.</p>
    <p>Skipped or all tied · {list(cases.filter(c => !c.first))} · Validation failures · {list(cases.filter(c => c.result.measurements.some(m => !m.valid)))}</p>
    <p>{all[0].repeats === 1 ? "Single samples cannot show variability. Run multiple times." :
      "Overlapping shortest and longest ranges · " + list(cases.filter(c => c.overlap))}</p>
    {all[0].measurements.map(({ library }) => {
      const row = (r: ScenarioResult) => r.measurements.find(m => m.library === library)!;
      const spikes = (key: "relative" | "absolute") => list(cases.filter(({result}) =>
        (result.distributions?.[library]?.[key] ?? 0) > 0));
      const coverage = cases.filter(({result}) => result.distributions?.[library]?.p99Us != null).length;
      const at = (edge: "first" | "last") => list(cases.filter(c => c.ms && c[edge] && c.ms(row(c.result)) === c.ms(c[edge])));
      const setup = all.filter(r => row(r).valid).sort((a,b) => row(b).setupMs - row(a).setupMs)[0];
      return <p key={library}><strong>{library}</strong> · Shortest {at("first")} · Longest {at("last")}<br/>
        {setup && <>Longest setup {code(setup.id)} ({row(setup).setupMs.toFixed(2)} ms) · </>}
        6A · {counts("atomic-transaction/A", row(results["atomic-transaction/A"]!))}<br/>
        Cases with p99 {coverage}/{all.length} · Relative spikes observed {spikes("relative")} · Absolute spikes observed {spikes("absolute")}
      </p>;
    })}
  </div>;
}
