import Behavon from "behavon";

export function makeMachine() {
  return Behavon.createMachine({ initial: "a", rules: [] });
}
