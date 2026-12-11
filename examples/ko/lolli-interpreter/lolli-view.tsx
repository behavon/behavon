import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { LolliDemoPort } from "./lolli";

/** How many history entries the panel lists; the summary line counts all of them. */
const SHOWN = 12;

export function LolliRecipePanel({ demo }: {
  readonly demo: TypedModelRef<LolliDemoPort>;
}) {
  const view = useSyncExternalStore(Behavon.subscribe(demo.view), Behavon.getSnapshot(demo.view));
  if (view === undefined) return null;
  const branchCount = view.events.filter((event) => event.kind === "branch").length;
  const firstAnswer = view.events.findIndex((event) => event.kind === "answer");

  return (
    <section>
      <p>
        목표(Goal): <code data-goal>{view.goal}</code> / 전략: <code data-policy>{view.policy}</code>
      </p>
      <p>
        결과: <output>{view.status === "idle" ? "대기" : view.provable ? "증명 성공" : view.status === "limit" ? "판정 못 함(스텝 제한)" : view.status === "interpreter-stuck" ? "해석기 정지(오류)" : "증명 실패"}</output>{" "}
        (해: {view.answerCount}, 스텝: {view.steps})
      </p>

      <h3>지속 문맥 Γ (레시피)</h3>
      <ul data-persistent>
        {view.persistent.map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ul>

      <h3>선형 문맥 Δ (재료)</h3>
      <ul data-linear>
        {view.linear.map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ul>

      <fieldset>
        <legend>명령</legend>
        <button type="button" onClick={() => demo.run()}>
          질의 실행
        </button>
        <button type="button" onClick={() => demo.togglePolicy()}>
          탐색 전략 전환
        </button>
        <button type="button" onClick={() => demo.requireInspect()}>
          bread에 inspect 요구 추가
        </button>
        <button type="button" onClick={() => demo.reset()}>
          초기화
        </button>
      </fieldset>

      <h3>탐색 이력 (분기 선택과 해, 해석 머신의 trace에서 읽음)</h3>
      <p data-events-summary>
        분기 선택 {branchCount}회, 해 {view.answerCount}개{firstAnswer < 0 ? "" : ` (첫 해는 ${firstAnswer + 1}번째 이력)`}. 앞의 {SHOWN}개:
      </p>
      <ol data-events>
        {view.events.slice(0, SHOWN).map((event, index) => (
          <li key={index}>{event.kind === "branch" ? `분기: ${event.goal}` : `해 #${event.index + 1}`}</li>
        ))}
      </ol>
    </section>
  );
}
