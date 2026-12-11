import { useSyncExternalStore } from "react";
import Behavon, { rl, term, v, type TypedModelRef } from "behavon";
import { formatTerm } from "../reflective-order/format";
import type { InterpreterDemoPort } from "./interpreter";

const program = [
  rl("dup", term("pair", v("X"), v("X")), term("same", v("X"))),
  rl("other", term("pair", v("X"), v("Y")), term("diff", v("X"), v("Y"))),
];
const subject = term("wrap", term("pair", "k", "k"), term("pair", "x", "y"));

export function InterpreterPanel({ demo }: { readonly demo: TypedModelRef<InterpreterDemoPort> }) {
  const view = useSyncExternalStore(Behavon.subscribe(demo.view), Behavon.getSnapshot(demo.view));
  if (view === undefined) return null;
  const result = view.run?.result;

  return (
    <section>
      <h3>Rules to interpret</h3>
      <ul data-program>
        {program.map((rule, index) => (
          <li key={index}>{formatTerm(rule)}</li>
        ))}
      </ul>
      <p>
        Initial term: <code>{formatTerm(subject)}</code>
      </p>

      <fieldset>
        <legend>Run through the interpreter</legend>
        <button type="button" onClick={() => demo.run(program, subject, 10)}>
          Run with fuel 10
        </button>
        <button type="button" onClick={() => demo.run(program, subject, 1)}>
          Run with fuel 1
        </button>
      </fieldset>

      {result === undefined ? (
        <p>Not run yet.</p>
      ) : "term" in result ? (
        <>
          <p>
            Status: <output>{result.status}</output> / Result term: <code data-term>{formatTerm(result.term)}</code> / applied{" "}
            {result.steps} times / {result.driverSteps} interpreter machine steps
          </p>
          <h3>Order of application (rule @ path)</h3>
          <ol data-trace>
            {result.trace.map((step, index) => (
              <li key={index}>
                {step.label} @ [{step.path.join(", ")}]
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p role="alert">
          Status: <output>{result.status}</output> ({result.reason})
        </p>
      )}
    </section>
  );
}
