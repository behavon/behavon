import Behavon, { createMachine } from "behavon";

const extracted = Behavon.createMachine;
const { createMachine: destructured } = Behavon;
void extracted;
void destructured;

export function InvalidNestedMachineFactory() {
  return createMachine({ initial: "a", rules: [] });
}
