import { useState, useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import { formatAnswer } from "../lolli-interpreter/first-order-family";
import { ContextHelp } from "./context-help";
import { propertyLabel } from "./property-explanation";
import type { LolliVerificationPort } from "./verification";

const answersText = (answers: readonly string[]): string =>
  answers.length === 0 ? "해 없음" : answers.map(formatAnswer).join(" | ");

export function LolliVerificationPanel({ demo }: {
  readonly demo: TypedModelRef<LolliVerificationPort>;
}) {
  const view = useSyncExternalStore(Behavon.subscribe(demo.view), Behavon.getSnapshot(demo.view));
  const [seedText, setSeedText] = useState("");
  if (view === undefined) return null;
  const query = view.lastQuery;
  const family = view.family;

  return (
    <section>
      <p>
        시드: <code data-seed>{view.seed}</code>{" "}
        <input aria-label="시드" value={seedText} onChange={(event) => setSeedText(event.target.value)} />
        <button type="button" onClick={() => demo.setSeed(Number.parseInt(seedText, 10))}>
          시드 적용
        </button>
      </p>

      <ContextHelp lang="ko" examples={view.contextExamples} />

      <h3>오라클 비교 (1차 질의 {view.familySize}개 모음)</h3>
      <fieldset>
        <legend>비교</legend>
        <button type="button" onClick={() => demo.compareNext()}>
          질의 하나 뽑아 비교
        </button>
        <button type="button" onClick={() => demo.compareAll()}>
          모음 전체 비교
        </button>
      </fieldset>
      {query === undefined ? null : (
        <div data-query>
          <p>
            {view.drawn}번째로 뽑은 질의: <code data-query-label>{query.label}</code>
          </p>
          <p>
            지속 문맥 Γ: <code>{query.gamma.length === 0 ? "비어 있음" : query.gamma.join(", ")}</code> / 선형 문맥 Δ:{" "}
            <code>{query.delta.length === 0 ? "비어 있음" : query.delta.join(", ")}</code> / 목표: <code data-query-goal>{query.goal}</code>
          </p>
          <p>
            해석기: <code data-interpreter>{answersText(query.interpreter)}</code> (스텝: {query.steps})
          </p>
          <p>
            오라클: <code data-oracle>{answersText(query.oracle)}</code>
          </p>
          <p>
            판정: <output data-agree>{query.status !== "exhausted" ? `비교 못 함(${query.status})` : query.oracleTruncated ? "비교 못 함(오라클 깊이 한도)" : query.agree ? "일치" : "불일치"}</output>
          </p>
        </div>
      )}
      {family === undefined ? null : (
        <div data-family>
          <p data-family-summary>
            {family.total}개 가운데 {family.checked}개 비교, 증명 가능 {family.provable}개, 불일치 {family.mismatches.length}개, 끝나지 않은 질의{" "}
            {family.limited.length + family.oracleTruncated.length}개
          </p>
          <p data-family-run>
            {family.run}번째 실행, 걸린 시간 {(family.elapsedMs / 1000).toFixed(2)}초
          </p>
          <ul>
            {[...family.mismatches, ...family.limited, ...family.oracleTruncated].slice(0, 5).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}

      <h3>속성 검사 (속성마다 생성한 질의 {view.propertyCases}개)</h3>
      <fieldset>
        <legend>검사</legend>
        <button type="button" onClick={() => demo.checkAllProperties()}>
          모든 속성 검사
        </button>
      </fieldset>
      {view.allProperties === undefined ? null : (
        <p data-all-properties-run>
          모든 속성 검사 {view.allProperties.run}번째 실행, 걸린 시간 {(view.allProperties.elapsedMs / 1000).toFixed(2)}초
        </p>
      )}
      <ul data-properties>
        {view.properties.map(({ id, result, runInfo }) => (
          <li key={id} data-property={id}>
            <button type="button" onClick={() => demo.checkProperty(id)}>
              검사
            </button>{" "}
            {propertyLabel(id, "ko")}:{" "}
            <output>
              {result === undefined
                ? "검사 전"
                : result.failure === undefined
                  ? `통과 (${result.cases}개, 시드 ${result.seed})`
                  : `실패: ${result.failure.caseIndex + 1}번째 사례, ${result.failure.detail} (시드 ${result.seed})`}
            </output>
            {runInfo === undefined ? null : <span data-property-run> ({runInfo.run}번째 실행, {(runInfo.elapsedMs / 1000).toFixed(2)}초)</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
