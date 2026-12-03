import Behavon, { type Model, type Signal, type SnapshotRootId, type Term, bag, rl } from "behavon";

export interface TurnstileView {
  readonly locked: boolean;
  /** How many people went through. */
  readonly passed: number;
  /** Coins given back because the turnstile was already unlocked. */
  readonly refunds: number;
  /** The rule that handled the latest input. Undefined before the first input. */
  readonly last: string | undefined;
  /** How many inputs came in so far. */
  readonly inputs: number;
}

export interface TurnstilePort {
  view: SnapshotRootId<TurnstileView>;
  coin: Signal;
  push: Signal;
}

const turnstilePort = Behavon.createPort<TurnstilePort>({
  view: Behavon.SnapshotType(),
  coin: Behavon.SignalType(),
  push: Behavon.SignalType(),
});

// The state is a bag: "locked" or "unlocked", the events that came in, and what the turnstile gave out.
// Each rule takes the lock state together with one event, so every event is used exactly once.
const GateMachine = Behavon.createMachine({
  name: "TURNSTILE",
  initial: bag("locked"),
  rules: [
    rl("unlock", bag("locked", "coin"), "unlocked"),
    rl("pass", bag("unlocked", "push"), bag("locked", "passed")),
    rl("blocked", bag("locked", "push"), "locked"),
    rl("extra-coin", bag("unlocked", "coin"), bag("unlocked", "refund")),
  ],
});

function count(state: Term, name: string): number {
  if (typeof state !== "object" || state === null || !("items" in state)) return state === name ? 1 : 0;
  return state.items.filter((item) => item === name).length;
}

/** A turnstile whose inputs are put into the state and consumed by the rules. */
export const Turnstile: Model<undefined, undefined, TurnstilePort> = () => {
  const viewId = Behavon.useExport(turnstilePort, "view");
  const [state, machine] = Behavon.useMachine(GateMachine, undefined, { trace: { limit: 10 } });
  const [latest, setLatest] = Behavon.useState<{ readonly last: string | undefined; readonly inputs: number }>({ last: undefined, inputs: 0 });

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish({
      locked: count(state.term, "locked") === 1,
      passed: count(state.term, "passed"),
      refunds: count(state.term, "refund"),
      last: latest.last,
      inputs: latest.inputs,
    });
  }, [state, latest, publish]);

  const receive = Behavon.useCallback((event: string) => {
    // bag flattens the bag it is given, so this adds one event to the current state.
    machine.replaceTerm(bag(machine.get().term, event));
    // The trace keeps the latest entries; the last transition in it is the rule that handled this event.
    let last: string | undefined;
    if (machine.rewrite(10).steps > 0) {
      for (const entry of machine.trace.read()) {
        if (entry.kind === "transition") last = entry.ruleLabel;
      }
    }
    setLatest((previous) => ({ last, inputs: previous.inputs + 1 }));
  }, [machine]);

  const coin = Behavon.useCallback(() => receive("coin"), [receive]);
  Behavon.useSignal(turnstilePort, "coin", coin);
  Behavon.useExport(turnstilePort, "coin");

  const push = Behavon.useCallback(() => receive("push"), [receive]);
  Behavon.useSignal(turnstilePort, "push", push);
  Behavon.useExport(turnstilePort, "push");

  return undefined;
};
