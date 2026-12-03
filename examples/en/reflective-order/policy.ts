import Behavon, {
  type Model,
  type ModelInstance,
  type Signal,
  type SnapshotRootId,
  type Term,
  bag,
  crl,
  metaAddRule,
  metaDelRule,
  q,
  rl,
  term,
  v,
} from "behavon";
import { formatTerm } from "./format";
import type { OrderInput, OrderOutput, OrderPort } from "./order";

export interface PolicyPort {
  log: SnapshotRootId<readonly string[]>;
  allowRefund: Signal;
  holdShipping: Signal;
}

const policyPort = Behavon.createPort<PolicyPort>({
  log: Behavon.SnapshotType(),
  allowRefund: Behavon.SignalType(),
  holdShipping: Behavon.SignalType(),
});

// Quoted where it is installed, so its variable X stays a variable of the refund rule.
const refundRule = rl("refund", bag("paid", v("X")), bag("refunded", v("X")));

// The policy's term is a bag of requests. Each rule consumes one request, changes the order machine's rules,
// and leaves done(request, result) behind.
const PolicyMachine = Behavon.createMachine({
  name: "ORDER-POLICY",
  initial: bag(),
  rules: [
    crl(
      "allow-refund",
      bag("allow-refund"),
      term("done", "allow-refund", metaAddRule("order", q(refundRule))),
      // Reads the order machine's latest rules, so the rule is added only once.
      (_bindings, modules) => !modules.order[0]().rules.some((rule) => rule.args[0] === "refund"),
    ),
    rl("hold-shipping", bag("hold-shipping"), term("done", "hold-shipping", metaDelRule("order", "ship"))),
  ],
});

function logOf(current: Term): string[] {
  if (typeof current !== "object" || current === null || !("items" in current)) return [];
  const lines: string[] = [];
  for (const item of current.items) {
    if (typeof item === "object" && item !== null && "args" in item && item.op === "done") {
      lines.push(`${formatTerm(item.args[0])}: ${formatTerm(item.args[1])}`);
    }
  }
  // A bag has no order, so the lines are sorted to keep the screen stable.
  return lines.sort();
}

/** Changes the rules of one order while that order is running. Its input is the order instance. */
export const Policy: Model<ModelInstance<OrderInput, OrderOutput, OrderPort>, undefined, PolicyPort> = (target) => {
  const logId = Behavon.useExport(policyPort, "log");
  const [order] = Behavon.useModel(target);
  const [meta, machine] = Behavon.useMachine(PolicyMachine, undefined, { modules: { order: order.ref } });

  const [, publish] = Behavon.useSnapshot(logId);
  Behavon.useEffect(() => {
    publish(logOf(meta.term));
  }, [meta, publish]);

  const request = Behavon.useCallback((name: string) => {
    // bag flattens the bag it is given, so this adds one request to the current ones.
    machine.replaceTerm(bag(machine.get().term, name));
    machine.rewrite(10);
  }, [machine]);

  const allowRefund = Behavon.useCallback(() => request("allow-refund"), [request]);
  Behavon.useSignal(policyPort, "allowRefund", allowRefund);
  Behavon.useExport(policyPort, "allowRefund");

  const holdShipping = Behavon.useCallback(() => request("hold-shipping"), [request]);
  Behavon.useSignal(policyPort, "holdShipping", holdShipping);
  Behavon.useExport(policyPort, "holdShipping");

  return undefined;
};
