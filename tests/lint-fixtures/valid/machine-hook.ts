import Behavon, { rl, type MachineRef, type Term } from "behavon";

const Machine = Behavon.createMachine({ initial: "a", rules: [rl("ab", "a", "b")] });

export function MachineModel(): { term: Term; ref: MachineRef; run: () => Term } {
  const [meta, machine] = Behavon.useMachine(Machine, undefined);
  const ref = Behavon.useMemo(() => [machine.get, machine] as const, [machine]);
  const run = Behavon.useCallback(() => {
    machine.rewrite(10);
    return machine.get().term;
  }, [machine]);
  Behavon.useEffect(() => {
    machine.step();
  }, [machine]);
  return { term: meta.term, ref, run };
}
