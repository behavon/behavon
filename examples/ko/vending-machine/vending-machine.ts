import Behavon, { type Model, type Signal, type SnapshotRootId, type Term, bag, rl } from "behavon";

export interface VendingStock {
  readonly cola: number;
  readonly water: number;
}

export interface VendingView {
  /** Coins put in and not yet spent. */
  readonly coins: number;
  readonly colaStock: number;
  readonly waterStock: number;
  /** Drinks that came out. */
  readonly cola: number;
  readonly water: number;
  /** Coins given back. */
  readonly returned: number;
}

export interface VendingPort {
  view: SnapshotRootId<VendingView>;
  insertCoin: Signal;
  buyCola: Signal;
  buyWater: Signal;
  refund: Signal;
}

const vendingPort = Behavon.createPort<VendingPort>({
  view: Behavon.SnapshotType(),
  insertCoin: Behavon.SignalType(),
  buyCola: Behavon.SignalType(),
  buyWater: Behavon.SignalType(),
  refund: Behavon.SignalType(),
});

// Everything in the machine is a token in one bag. A rule takes the tokens it names and puts new ones in.
// A cola costs two coins and one cola in stock. A water costs one coin and one water in stock.
const VendingRules = Behavon.createMachine<VendingStock>({
  name: "VENDING-MACHINE",
  initial: (stock) => bag(
    ...Array.from({ length: stock.cola }, () => "cola-stock"),
    ...Array.from({ length: stock.water }, () => "water-stock"),
  ),
  rules: [
    rl("buy-cola", bag("coin", "coin", "cola-stock"), "cola"),
    rl("buy-water", bag("coin", "water-stock"), "water"),
    rl("refund", bag("coin"), "returned"),
  ],
});

function count(state: Term, name: string): number {
  if (typeof state !== "object" || state === null || !("items" in state)) return state === name ? 1 : 0;
  return state.items.filter((item) => item === name).length;
}

/** A vending machine as tokens that are spent and produced. A purchase needs every token its rule names. */
export const VendingMachine: Model<VendingStock, undefined, VendingPort> = (stock) => {
  const viewId = Behavon.useExport(vendingPort, "view");
  const [state, machine] = Behavon.useMachine(VendingRules, stock);

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish({
      coins: count(state.term, "coin"),
      colaStock: count(state.term, "cola-stock"),
      waterStock: count(state.term, "water-stock"),
      cola: count(state.term, "cola"),
      water: count(state.term, "water"),
      returned: count(state.term, "returned"),
    });
  }, [state, publish]);

  const insertCoin = Behavon.useCallback(() => {
    machine.replaceTerm(bag(machine.get().term, "coin"));
  }, [machine]);
  Behavon.useSignal(vendingPort, "insertCoin", insertCoin);
  Behavon.useExport(vendingPort, "insertCoin");

  // Without enough coins or stock the rule does not match and nothing changes.
  const buyCola = Behavon.useCallback(() => {
    machine.apply("buy-cola");
  }, [machine]);
  Behavon.useSignal(vendingPort, "buyCola", buyCola);
  Behavon.useExport(vendingPort, "buyCola");

  const buyWater = Behavon.useCallback(() => {
    machine.apply("buy-water");
  }, [machine]);
  Behavon.useSignal(vendingPort, "buyWater", buyWater);
  Behavon.useExport(vendingPort, "buyWater");

  // The refund rule returns one coin. It is applied until no coin is left.
  const refund = Behavon.useCallback(() => {
    let returned = machine.apply("refund");
    while (returned.status === "applied") returned = machine.apply("refund");
  }, [machine]);
  Behavon.useSignal(vendingPort, "refund", refund);
  Behavon.useExport(vendingPort, "refund");

  return undefined;
};
