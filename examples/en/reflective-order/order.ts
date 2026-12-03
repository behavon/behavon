import Behavon, {
  type MachineMeta,
  type MachineRef,
  type MachineTraceEntry,
  type Model,
  type Signal,
  type SnapshotRootId,
  bag,
  rl,
  term,
  v,
} from "behavon";
import { formatTerm } from "./format";

export interface OrderInput {
  readonly itemId: string;
  readonly quantity: number;
}

/** What the screen needs, published as one snapshot. */
export interface OrderView {
  readonly status: string;
  readonly term: string;
  readonly rules: readonly string[];
  readonly history: readonly string[];
}

/** Other Models reach the order's machine through this reference. */
export interface OrderOutput {
  readonly ref: MachineRef;
}

export interface OrderPort {
  view: SnapshotRootId<OrderView>;
  pay: Signal;
  ship: Signal;
  refund: Signal;
}

const orderPort = Behavon.createPort<OrderPort>({
  view: Behavon.SnapshotType(),
  pay: Behavon.SignalType(),
  ship: Behavon.SignalType(),
  refund: Behavon.SignalType(),
});

// The order is a bag holding its status and its item. Each rule consumes the status it names.
const OrderMachine = Behavon.createMachine<OrderInput>({
  name: "ORDER-FLOW",
  initial: (input) => bag("pending", term("item", input.itemId, input.quantity)),
  rules: [
    rl("pay", bag("pending", v("X")), bag("paid", v("X"))),
    rl("ship", bag("paid", v("X")), bag("shipped", v("X"))),
  ],
});

function statusOf(meta: MachineMeta): string {
  const current = meta.term;
  if (typeof current !== "object" || current === null || !("items" in current)) return "unknown";
  return current.items.find((item): item is string => typeof item === "string") ?? "unknown";
}

/** Which rule consumed which resources, and which rules came and went. */
function historyOf(entries: readonly MachineTraceEntry[]): string[] {
  const lines: string[] = [];
  for (const entry of entries) {
    if (entry.kind === "transition") {
      const before = entry.before;
      const consumed = entry.path.length === 0 && typeof before === "object" && before !== null && "items" in before
        ? (entry.consumed ?? []).map((index) => formatTerm(before.items[index]))
        : [formatTerm(before)];
      lines.push(`${entry.ruleLabel}: ${consumed.join(", ")}`);
    } else if (entry.kind === "rule-added" || entry.kind === "rule-removed") {
      lines.push(`${entry.kind}: ${entry.label}`);
    }
  }
  return lines;
}

/** An order whose steps are rewrite rules. A policy can add or remove those rules while it runs. */
export const Order: Model<OrderInput, OrderOutput, OrderPort> = (input) => {
  const viewId = Behavon.useExport(orderPort, "view");
  const [meta, machine] = Behavon.useMachine(OrderMachine, input, { trace: true });
  const ref = Behavon.useMemo(() => [machine.get, machine] as const, [machine]);

  const [, publish] = Behavon.useSnapshot(viewId);
  Behavon.useEffect(() => {
    publish({
      status: statusOf(meta),
      term: formatTerm(meta.term),
      rules: meta.rules.map((rule) => String(rule.args[0])),
      history: historyOf(machine.trace.read()),
    });
  }, [meta, machine, publish]);

  // A rule that does not apply leaves the order as it is: nothing is published and the screen does not change.
  const pay = Behavon.useCallback(() => {
    machine.apply("pay");
  }, [machine]);
  Behavon.useSignal(orderPort, "pay", pay);
  Behavon.useExport(orderPort, "pay");

  const ship = Behavon.useCallback(() => {
    machine.apply("ship");
  }, [machine]);
  Behavon.useSignal(orderPort, "ship", ship);
  Behavon.useExport(orderPort, "ship");

  const refund = Behavon.useCallback(() => {
    machine.apply("refund");
  }, [machine]);
  Behavon.useSignal(orderPort, "refund", refund);
  Behavon.useExport(orderPort, "refund");

  return { ref };
};
