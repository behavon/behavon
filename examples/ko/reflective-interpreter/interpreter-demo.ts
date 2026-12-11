import Behavon, { type Model, type RuleTerm, type Signal, type SnapshotRootId, type Term } from "behavon";
import { runInterpreter, type InterpretResult } from "./interpreter";

export interface InterpreterRun {
  readonly rules: readonly RuleTerm[];
  readonly subject: Term;
  readonly fuel: number;
  readonly result: InterpretResult;
}

export interface InterpreterDemoView {
  readonly run: InterpreterRun | undefined;
}

export interface InterpreterDemoPort {
  view: SnapshotRootId<InterpreterDemoView>;
  run: Signal<readonly [rules: readonly RuleTerm[], subject: Term, fuel: number]>;
}

const interpreterDemoPort = Behavon.createPort<InterpreterDemoPort>({
  view: Behavon.SnapshotType(),
  run: Behavon.SignalType(),
});

/** Runs an object program through the rewriting-rule interpreter and keeps the last run. */
export const InterpreterDemo: Model<undefined, undefined, InterpreterDemoPort> = () => {
  const viewId = Behavon.useExport(interpreterDemoPort, "view");
  const [last, setLast] = Behavon.useState<InterpreterRun | undefined>(undefined);
  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish({ run: last });
  }, [last, publish]);

  const run = Behavon.useCallback(
    (rules: readonly RuleTerm[], subject: Term, fuel: number) =>
      setLast({ rules, subject, fuel, result: runInterpreter(rules, subject, fuel) }),
    [setLast],
  );
  Behavon.useSignal(interpreterDemoPort, "run", run);
  Behavon.useExport(interpreterDemoPort, "run");
  return undefined;
};
