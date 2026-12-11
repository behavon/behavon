import Behavon, { rl, type Model, type RuleTerm, type Signal, type SnapshotRootId, type Term } from "behavon";
import { optimizeStrategy, runStrategy, type StrategyOutcome } from "./strategy";

/** The object machine every demo strategy drives: a -> b -> c, starting at a. */
export const demoRules: readonly RuleTerm[] = [rl("ab", "a", "b"), rl("bc", "b", "c")];

export interface StrategyRun {
  readonly strategy: Term;
  readonly optimized: Term;
  readonly original: StrategyOutcome;
  readonly afterOptimizing: StrategyOutcome;
}

export interface StrategyDemoView {
  readonly run: StrategyRun | undefined;
}

export interface StrategyDemoPort {
  view: SnapshotRootId<StrategyDemoView>;
  run: Signal<readonly [strategy: Term]>;
}

const strategyDemoPort = Behavon.createPort<StrategyDemoPort>({
  view: Behavon.SnapshotType(),
  run: Behavon.SignalType(),
});

/** Runs a strategy as written and after optimizing it, on the same object machine. */
export const StrategyDemo: Model<undefined, undefined, StrategyDemoPort> = () => {
  const viewId = Behavon.useExport(strategyDemoPort, "view");
  const [last, setLast] = Behavon.useState<StrategyRun | undefined>(undefined);
  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish({ run: last });
  }, [last, publish]);

  const run = Behavon.useCallback(
    (strategy: Term) => {
      const optimized = optimizeStrategy(strategy);
      setLast({
        strategy,
        optimized,
        original: runStrategy(demoRules, "a", strategy),
        afterOptimizing: runStrategy(demoRules, "a", optimized),
      });
    },
    [setLast],
  );
  Behavon.useSignal(strategyDemoPort, "run", run);
  Behavon.useExport(strategyDemoPort, "run");
  return undefined;
};
