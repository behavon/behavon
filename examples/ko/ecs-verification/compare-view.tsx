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
      <h3>R0·R1 대조</h3>
      <p>
        작은 월드(프로빈스 420, 국가 12, 사단 300)에서 기준 구현 R0와 Behavon 구현 R1을 같은 Tick 수만큼 돌리고,
        매 Tick R1이 발행한 상태의 요약값을 R0와 비교합니다. 하루(24 Tick)마다 정답 조건도 검사합니다.
        아래 결과는 이 브라우저에서 방금 실행한 값입니다.
      </p>
      <label>
        저장소 방식{" "}
        <select value={strategy} onChange={(event) => setStrategy(event.target.value as Strategy)} disabled={running}>
          {STRATEGIES.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      </label>{" "}
      <label>
        일수{" "}
        <input
          type="number" min={1} max={60} value={days} disabled={running}
          onChange={(event) => setDays(Math.max(1, Math.min(60, Number(event.target.value) || 1)))}
        />
      </label>{" "}
      <button type="button" onClick={run} disabled={running}>{running ? "실행 중…" : "대조 실행"}</button>
      {error !== undefined ? <p role="alert">오류: {error}</p> : null}
      {result !== undefined ? (
        <dl data-result>
          <dt>저장소 방식</dt><dd>{result.strategy}</dd>
          <dt>비교한 Tick</dt><dd>{result.ticks}</dd>
          <dt>판정</dt>
          <dd data-verdict>
            {result.mismatchTick !== undefined
              ? `불일치 (Tick ${result.mismatchTick})`
              : result.violations.length > 0 ? "정답 조건 위반" : "일치"}
          </dd>
          <dt>발행된 프레임</dt><dd>{result.published}</dd>
          <dt>마지막 상태 요약값</dt><dd><code>{result.digest}</code></dd>
          <dt>걸린 시간</dt><dd>{Math.round(result.elapsedMs)} ms (이 브라우저에서 잰 값이며 성능 측정이 아닙니다)</dd>
          {result.violations.length > 0 ? <><dt>위반</dt><dd>{result.violations.join("; ")}</dd></> : null}
        </dl>
      ) : null}
      <p>
        이 화면은 정답 대조만 보여 줍니다. 규모별 측정은 <code>node ecs-verification/run.mjs</code>로 따로 실행합니다.
      </p>
    </section>
  );
}
