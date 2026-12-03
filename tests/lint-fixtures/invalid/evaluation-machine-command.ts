import Behavon, { rl } from "behavon";

const Machine = Behavon.createMachine({ initial: "a", rules: [rl("ab", "a", "b")] });

export function InvalidMachineModel(): unknown {
  const [, machine] = Behavon.useMachine(Machine, undefined);
  machine.step();
  machine.apply("ab");
  machine.rewrite(3);
  machine.addRule(rl("bc", "b", "c"));
  machine.delRule("bc");
  machine.replaceRule("ab", rl("ab", "a", "c"));
  machine.replaceTerm("a");
  machine.publish();
  machine.trace.read();
  return machine.get().term;
}
