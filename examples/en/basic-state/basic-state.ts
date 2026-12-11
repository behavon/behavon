import Behavon, { type Model, type Signal, type SnapshotRootId } from "behavon";

export interface BasicStateView {
  readonly count: number;
  readonly step: number;
}

export interface BasicStatePort {
  view: SnapshotRootId<BasicStateView>;
  increment: Signal;
  setStepAndRestart: Signal<[nextStep: number]>;
  doubleDirect: Signal;
  doubleFunctional: Signal;
  reset: Signal;
}

const basicStatePort = Behavon.createPort<BasicStatePort>({
  view: Behavon.SnapshotType(),
  increment: Behavon.SignalType(),
  setStepAndRestart: Behavon.SignalType(),
  doubleDirect: Behavon.SignalType(),
  doubleFunctional: Behavon.SignalType(),
  reset: Behavon.SignalType(),
});

/** Demonstrates `useState` initial value, direct replacement, and functional accumulation. */
export const BasicState: Model<number, number, BasicStatePort> = (initial) => {
  const viewId = Behavon.useExport(basicStatePort, "view");
  const [count, setCount] = Behavon.useState(initial);
  const [step, setStep] = Behavon.useState(1);
  const [, publish] = Behavon.useSnapshot(viewId);

  Behavon.useEffect(() => {
    publish({ count, step });
  }, [count, step, publish]);

  const increment = Behavon.useCallback(() => {
    setCount((n) => n + step);
  }, [setCount, step]);
  Behavon.useSignal(basicStatePort, "increment", increment);
  Behavon.useExport(basicStatePort, "increment");

  const setStepAndRestart = Behavon.useCallback((nextStep: number) => {
    setStep(nextStep);
    setCount(initial);
  }, [initial, setCount, setStep]);
  Behavon.useSignal(basicStatePort, "setStepAndRestart", setStepAndRestart);
  Behavon.useExport(basicStatePort, "setStepAndRestart");

  const doubleDirect = Behavon.useCallback(() => {
    setCount(count + step);
    setCount(count + step);
  }, [count, setCount, step]);
  Behavon.useSignal(basicStatePort, "doubleDirect", doubleDirect);
  Behavon.useExport(basicStatePort, "doubleDirect");

  const doubleFunctional = Behavon.useCallback(() => {
    setCount((n) => n + step);
    setCount((n) => n + step);
  }, [setCount, step]);
  Behavon.useSignal(basicStatePort, "doubleFunctional", doubleFunctional);
  Behavon.useExport(basicStatePort, "doubleFunctional");

  const reset = Behavon.useCallback(() => {
    setStep(1);
    setCount(initial);
  }, [initial, setCount, setStep]);
  Behavon.useSignal(basicStatePort, "reset", reset);
  Behavon.useExport(basicStatePort, "reset");

  return count;
};
