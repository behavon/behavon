import Behavon, { type Model, type Signal, type SnapshotRootId, type Term, rl, term, v } from "behavon";

export interface TrafficLightView {
  /** "red", "green", "yellow", or "blinking" while the light is out of order. */
  readonly color: string;
  readonly working: boolean;
}

export interface TrafficLightPort {
  view: SnapshotRootId<TrafficLightView>;
  next: Signal;
  fail: Signal;
  repair: Signal;
}

const trafficLightPort = Behavon.createPort<TrafficLightPort>({
  view: Behavon.SnapshotType(),
  next: Behavon.SignalType(),
  fail: Behavon.SignalType(),
  repair: Behavon.SignalType(),
});

// A working light is light(color). A light that is out of order is "blinking".
const LightMachine = Behavon.createMachine({
  name: "TRAFFIC-LIGHT",
  initial: term("light", "red"),
  rules: [
    rl("go", term("light", "red"), term("light", "green")),
    rl("slow", term("light", "green"), term("light", "yellow")),
    rl("stop", term("light", "yellow"), term("light", "red")),
    // One rule covers a failure at any color.
    rl("fail", term("light", v("Color")), "blinking"),
    rl("repair", "blinking", term("light", "red")),
  ],
});

function colorOf(state: Term): string {
  if (typeof state === "object" && state !== null && "args" in state) return String(state.args[0]);
  return String(state);
}

/** A traffic light as a finite state machine: one state, and one rule for each change. */
export const TrafficLight: Model<undefined, undefined, TrafficLightPort> = () => {
  const viewId = Behavon.useExport(trafficLightPort, "view");
  const [state, machine] = Behavon.useMachine(LightMachine, undefined);

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish({ color: colorOf(state.term), working: state.term !== "blinking" });
  }, [state, publish]);

  // A working light matches both its color rule and "fail". step() applies the one written first.
  const next = Behavon.useCallback(() => {
    if (machine.get().term !== "blinking") machine.step();
  }, [machine]);
  Behavon.useSignal(trafficLightPort, "next", next);
  Behavon.useExport(trafficLightPort, "next");

  const fail = Behavon.useCallback(() => {
    machine.apply("fail");
  }, [machine]);
  Behavon.useSignal(trafficLightPort, "fail", fail);
  Behavon.useExport(trafficLightPort, "fail");

  const repair = Behavon.useCallback(() => {
    machine.apply("repair");
  }, [machine]);
  Behavon.useSignal(trafficLightPort, "repair", repair);
  Behavon.useExport(trafficLightPort, "repair");

  return undefined;
};
