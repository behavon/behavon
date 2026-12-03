import Behavon from "behavon";

const Machine = Behavon.createMachine({ initial: "a", rules: [] });

export function ConditionalMachineModel(enabled: boolean): unknown {
  if (enabled) {
    const [meta] = Behavon.useMachine(Machine, undefined);
    return meta.term;
  }
  return "a";
}
