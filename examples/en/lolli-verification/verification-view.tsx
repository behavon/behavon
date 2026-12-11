import { useState, useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import { formatAnswer } from "../../ko/lolli-interpreter/first-order-family";
import { ContextHelp } from "../../ko/lolli-verification/context-help";
import { propertyLabel } from "../../ko/lolli-verification/property-explanation";
import type { LolliVerificationPort } from "./verification";

const answersText = (answers: readonly string[]): string =>
  answers.length === 0 ? "No answers" : answers.map(formatAnswer).join(" | ");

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
        Seed: <code data-seed>{view.seed}</code>{" "}
        <input aria-label="Seed" value={seedText} onChange={(event) => setSeedText(event.target.value)} />
        <button type="button" onClick={() => demo.setSeed(Number.parseInt(seedText, 10))}>
          Apply seed
        </button>
      </p>

      <ContextHelp lang="en" examples={view.contextExamples} />

      <h3>Oracle comparison (family of {view.familySize} first-order queries)</h3>
      <fieldset>
        <legend>Compare</legend>
        <button type="button" onClick={() => demo.compareNext()}>
          Draw and compare a query
        </button>
        <button type="button" onClick={() => demo.compareAll()}>
          Compare the whole family
        </button>
      </fieldset>
      {query === undefined ? null : (
        <div data-query>
          <p>
            Query #{view.drawn} drawn: <code data-query-label>{query.label}</code>
          </p>
          <p>
            Persistent context Γ: <code>{query.gamma.length === 0 ? "empty" : query.gamma.join(", ")}</code> / Linear context Δ:{" "}
            <code>{query.delta.length === 0 ? "empty" : query.delta.join(", ")}</code> / Goal: <code data-query-goal>{query.goal}</code>
          </p>
          <p>
            Interpreter: <code data-interpreter>{answersText(query.interpreter)}</code> (steps: {query.steps})
          </p>
          <p>
            Oracle: <code data-oracle>{answersText(query.oracle)}</code>
          </p>
          <p>
            Verdict: <output data-agree>{query.status !== "exhausted" ? `Not compared (${query.status})` : query.oracleTruncated ? "Not compared (oracle depth limit)" : query.agree ? "Agree" : "Disagree"}</output>
          </p>
        </div>
      )}
      {family === undefined ? null : (
        <div data-family>
          <p data-family-summary>
            Compared {family.checked} of {family.total}, provable {family.provable}, disagreements {family.mismatches.length}, unfinished{" "}
            {family.limited.length + family.oracleTruncated.length}
          </p>
          <p data-family-run>
            Run {family.run}, took {(family.elapsedMs / 1000).toFixed(2)} s
          </p>
          <ul>
            {[...family.mismatches, ...family.limited, ...family.oracleTruncated].slice(0, 5).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}

      <h3>Property checks ({view.propertyCases} generated queries per property)</h3>
      <fieldset>
        <legend>Check</legend>
        <button type="button" onClick={() => demo.checkAllProperties()}>
          Check all properties
        </button>
      </fieldset>
      {view.allProperties === undefined ? null : (
        <p data-all-properties-run>
          Check all properties: run {view.allProperties.run}, took {(view.allProperties.elapsedMs / 1000).toFixed(2)} s
        </p>
      )}
      <ul data-properties>
        {view.properties.map(({ id, result, runInfo }) => (
          <li key={id} data-property={id}>
            <button type="button" onClick={() => demo.checkProperty(id)}>
              Check
            </button>{" "}
            {propertyLabel(id, "en")}:{" "}
            <output>
              {result === undefined
                ? "Not checked"
                : result.failure === undefined
                  ? `Passed (${result.cases} cases, seed ${result.seed})`
                  : `Failed at case ${result.failure.caseIndex + 1}: ${result.failure.detail} (seed ${result.seed})`}
            </output>
            {runInfo === undefined ? null : <span data-property-run> (run {runInfo.run}, {(runInfo.elapsedMs / 1000).toFixed(2)} s)</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
