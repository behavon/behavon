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
        Goal: <code data-goal>{view.goal}</code> / Policy: <code data-policy>{view.policy}</code>
      </p>
      <p>
        Result: <output>{view.status === "idle" ? "Idle" : view.provable ? "Provable" : view.status === "limit" ? "Undecided (step limit)" : view.status === "interpreter-stuck" ? "Interpreter stuck (error)" : "Not provable"}</output>{" "}
        (answers: {view.answerCount}, steps: {view.steps})
      </p>

      <h3>Persistent context Γ (recipes)</h3>
      <ul data-persistent>
        {view.persistent.map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ul>

      <h3>Linear context Δ (ingredients)</h3>
      <ul data-linear>
        {view.linear.map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ul>

      <fieldset>
        <legend>Commands</legend>
        <button type="button" onClick={() => demo.run()}>
          Run query
        </button>
        <button type="button" onClick={() => demo.togglePolicy()}>
          Switch search policy
        </button>
        <button type="button" onClick={() => demo.requireInspect()}>
          Require inspect for bread
        </button>
        <button type="button" onClick={() => demo.reset()}>
          Reset
        </button>
      </fieldset>

      <h3>Search history (branch selections and answers, read from the interpreter machine's trace)</h3>
      <p data-events-summary>
        {branchCount} branch selections, {view.answerCount} answers{firstAnswer < 0 ? "" : ` (first answer at entry ${firstAnswer + 1})`}. First {SHOWN}:
      </p>
      <ol data-events>
        {view.events.slice(0, SHOWN).map((event, index) => (
          <li key={index}>{event.kind === "branch" ? `branch: ${event.goal}` : `answer #${event.index + 1}`}</li>
        ))}
      </ol>
    </section>
  );
}
