import { useSyncExternalStore } from "react";
import Behavon, { rl, term, v, type TypedModelRef } from "behavon";
import { formatTerm } from "../reflective-order/format";
import type { InterpreterDemoPort } from "./interpreter-demo";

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
      <h3>해석할 규칙</h3>
      <ul data-program>
        {program.map((rule, index) => (
          <li key={index}>{formatTerm(rule)}</li>
        ))}
      </ul>
      <p>
        처음 항: <code>{formatTerm(subject)}</code>
      </p>

      <fieldset>
        <legend>인터프리터로 실행</legend>
        <button type="button" onClick={() => demo.run(program, subject, 10)}>
          연료 10으로 실행
        </button>
        <button type="button" onClick={() => demo.run(program, subject, 1)}>
          연료 1로 실행
        </button>
      </fieldset>

      {result === undefined ? (
        <p>아직 실행하지 않았습니다.</p>
      ) : "term" in result ? (
        <>
          <p>
            상태: <output>{result.status}</output> / 결과 항: <code data-term>{formatTerm(result.term)}</code> / 적용{" "}
            {result.steps}번 / 인터프리터 머신 {result.driverSteps}단계
          </p>
          <h3>적용 순서 (규칙 @ 위치)</h3>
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
          상태: <output>{result.status}</output> ({result.reason})
        </p>
      )}
    </section>
  );
}
