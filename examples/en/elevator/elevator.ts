import Behavon, {
  type MachineBindings,
  type MachineStrategy,
  type Model,
  type Signal,
  type SnapshotRootId,
  type Term,
  bag,
  crl,
  rl,
  term,
  v,
} from "behavon";

export interface ElevatorView {
  readonly floor: number;
  /** Floors that were called and not reached yet. */
  readonly calls: readonly number[];
}

export interface ElevatorPort {
  view: SnapshotRootId<ElevatorView>;
  call: Signal<[floor: number]>;
  move: Signal;
}

const elevatorPort = Behavon.createPort<ElevatorPort>({
  view: Behavon.SnapshotType(),
  call: Behavon.SignalType(),
  move: Behavon.SignalType(),
});

const at = (floor: Term) => term("at", floor);
const call = (floor: Term) => term("call", floor);
const target = (bindings: MachineBindings) => Number(bindings.get("Target"));

// The state is a bag with at(floor) and one call(floor) for each call.
// A move rule matches every call, and its condition keeps only the calls in that direction.
const ElevatorMachine = Behavon.createMachine({
  name: "ELEVATOR",
  initial: bag(at(1)),
  rules: [
    // The same variable written twice: the call is for the floor the elevator is at.
    rl("arrive", bag(at(v("Floor")), call(v("Floor"))), at(v("Floor"))),
    crl("up-1", bag(at(1), call(v("Target"))), bag(at(2), call(v("Target"))), (bindings) => target(bindings) > 1),
    crl("up-2", bag(at(2), call(v("Target"))), bag(at(3), call(v("Target"))), (bindings) => target(bindings) > 2),
    crl("up-3", bag(at(3), call(v("Target"))), bag(at(4), call(v("Target"))), (bindings) => target(bindings) > 3),
    crl("down-4", bag(at(4), call(v("Target"))), bag(at(3), call(v("Target"))), (bindings) => target(bindings) < 4),
    crl("down-3", bag(at(3), call(v("Target"))), bag(at(2), call(v("Target"))), (bindings) => target(bindings) < 3),
    crl("down-2", bag(at(2), call(v("Target"))), bag(at(1), call(v("Target"))), (bindings) => target(bindings) < 2),
  ],
});

function read(state: Term): ElevatorView {
  let floor = 0;
  const calls: number[] = [];
  const items = typeof state === "object" && state !== null && "items" in state ? state.items : [state];
  for (const item of items) {
    if (typeof item !== "object" || item === null || !("args" in item)) continue;
    if (item.op === "at") floor = Number(item.args[0]);
    if (item.op === "call") calls.push(Number(item.args[0]));
  }
  return { floor, calls: calls.sort((left, right) => left - right) };
}

/** Among the moves that are possible, goes toward the nearest call. Stopping at a called floor comes first. */
function nearest(floor: number): MachineStrategy {
  return (candidates) => {
    let chosen = 0;
    let best = Number.POSITIVE_INFINITY;
    candidates.forEach((candidate, index) => {
      const distance = candidate.ruleLabel === "arrive" ? 0 : Math.abs(target(candidate.bindings) - floor);
      if (distance < best) {
        best = distance;
        chosen = index;
      }
    });
    return chosen;
  };
}

/** An elevator with four floors. Conditions decide which moves are possible, and a strategy picks one. */
export const Elevator: Model<undefined, undefined, ElevatorPort> = () => {
  const viewId = Behavon.useExport(elevatorPort, "view");
  const [state, machine] = Behavon.useMachine(ElevatorMachine, undefined);

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish(read(state.term));
  }, [state, publish]);

  const callFloor = Behavon.useCallback((floor: number) => {
    if (!Number.isInteger(floor) || floor < 1 || floor > 4) return;
    machine.replaceTerm(bag(machine.get().term, call(floor)));
  }, [machine]);
  Behavon.useSignal(elevatorPort, "call", callFloor);
  Behavon.useExport(elevatorPort, "call");

  // One floor, or one stop, at a time.
  const move = Behavon.useCallback(() => {
    machine.step(nearest(read(machine.get().term).floor));
  }, [machine]);
  Behavon.useSignal(elevatorPort, "move", move);
  Behavon.useExport(elevatorPort, "move");

  return undefined;
};
