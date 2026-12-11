import { useState } from "react";
import type { Strategy } from "../../ecs-verification/r1";
import { compareR0R1, type ComparisonResult } from "./compare";

const STRATEGIES: readonly Strategy[] = ["array", "label", "row"];

export function EcsVerificationPanel() {
  const [strategy, setStrategy] = useState<Strategy>("array");
  const [days, setDays] = useState(3);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<ComparisonResult | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);

  const run = () => {
    setRunning(true);
    setError(undefined);
    compareR0R1(strategy, days).then(
      (next) => { setResult(next); setRunning(false); },
      (reason: unknown) => { setError(String(reason)); setRunning(false); },
    );
  };

  return (
    <section>
      <h3>R0 vs R1</h3>
      <p>
        On the small world (420 provinces, 12 countries, 300 divisions), the baseline R0 and the Behavon
        implementation R1 run the same number of Ticks, and the digest of the state R1 publishes is compared
        with R0 on every Tick. The correctness conditions are checked once a day (24 Ticks).
        The result below comes from the run that just happened in this browser.
      </p>
      <label>
        Store layout{" "}
        <select value={strategy} onChange={(event) => setStrategy(event.target.value as Strategy)} disabled={running}>
          {STRATEGIES.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      </label>{" "}
      <label>
        Days{" "}
        <input
          type="number" min={1} max={60} value={days} disabled={running}
          onChange={(event) => setDays(Math.max(1, Math.min(60, Number(event.target.value) || 1)))}
        />
      </label>{" "}
      <button type="button" onClick={run} disabled={running}>{running ? "Running…" : "Run comparison"}</button>
      {error !== undefined ? <p role="alert">Error: {error}</p> : null}
      {result !== undefined ? (
        <dl data-result>
          <dt>Store layout</dt><dd>{result.strategy}</dd>
          <dt>Ticks compared</dt><dd>{result.ticks}</dd>
          <dt>Verdict</dt>
          <dd data-verdict>
            {result.mismatchTick !== undefined
              ? `Mismatch (Tick ${result.mismatchTick})`
              : result.violations.length > 0 ? "Condition violated" : "Match"}
          </dd>
          <dt>Frames published</dt><dd>{result.published}</dd>
          <dt>Digest of the last state</dt><dd><code>{result.digest}</code></dd>
          <dt>Time</dt><dd>{Math.round(result.elapsedMs)} ms (taken in this browser; not a performance measurement)</dd>
          {result.violations.length > 0 ? <><dt>Violations</dt><dd>{result.violations.join("; ")}</dd></> : null}
        </dl>
      ) : null}
      <p>
        This screen shows the correctness comparison only. Measurements by scale run separately with <code>node ecs-verification/run.mjs</code>.
      </p>
    </section>
  );
}
