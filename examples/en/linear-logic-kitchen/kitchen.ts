import Behavon, { type Model, type Signal, type SnapshotRootId, type Term, bag, rl } from "behavon";

export interface KitchenView {
  /** What is in the kitchen now, and how many of each. */
  readonly pantry: Readonly<Record<string, number>>;
  /** Whether the last recipe could be cooked. Undefined before the first one. */
  readonly cooked: boolean | undefined;
}

export interface KitchenPort {
  view: SnapshotRootId<KitchenView>;
  cook: Signal<[recipe: string]>;
}

const kitchenPort = Behavon.createPort<KitchenPort>({
  view: Behavon.SnapshotType(),
  cook: Behavon.SignalType(),
});

// A recipe reads as "from these, that": the ingredients on the left are used up and are gone.
// A tool is written on both sides, so it is needed and is still there afterwards.
const KitchenMachine = Behavon.createMachine<readonly string[]>({
  name: "KITCHEN",
  initial: (pantry) => bag(...pantry),
  rules: [
    rl("dough", bag("flour", "egg"), "dough"),
    rl("batter", bag("flour", "egg", "milk"), "batter"),
    rl("bread", bag("oven", "dough"), bag("oven", "bread")),
    rl("pancake", bag("pan", "batter", "butter"), bag("pan", "pancake")),
  ],
});

function countAll(state: Term): Record<string, number> {
  const counts: Record<string, number> = {};
  const items = typeof state === "object" && state !== null && "items" in state ? state.items : [state];
  for (const item of items) {
    const name = String(item);
    counts[name] = (counts[name] ?? 0) + 1;
  }
  return counts;
}

/** A kitchen where using an ingredient means it is no longer there. One egg cannot go into two recipes. */
export const Kitchen: Model<readonly string[], undefined, KitchenPort> = (pantry) => {
  const viewId = Behavon.useExport(kitchenPort, "view");
  const [state, machine] = Behavon.useMachine(KitchenMachine, pantry);
  const [cooked, setCooked] = Behavon.useState<boolean | undefined>(undefined);

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish({ pantry: countAll(state.term), cooked });
  }, [state, cooked, publish]);

  const cook = Behavon.useCallback((recipe: string) => {
    setCooked(machine.apply(recipe).status === "applied");
  }, [machine]);
  Behavon.useSignal(kitchenPort, "cook", cook);
  Behavon.useExport(kitchenPort, "cook");

  return undefined;
};
