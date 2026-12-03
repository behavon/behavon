import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { OrderPort } from "./order";
import type { PolicyPort } from "./policy";

const statuses: Readonly<Record<string, string>> = {
  pending: "Pending",
  paid: "Paid",
  shipped: "Shipped",
  refunded: "Refunded",
};

export function OrderPanel({ order, policy }: {
  readonly order: TypedModelRef<OrderPort>;
  readonly policy: TypedModelRef<PolicyPort>;
}) {
  const view = useSyncExternalStore(Behavon.subscribe(order.view), Behavon.getSnapshot(order.view));
  const log = useSyncExternalStore(Behavon.subscribe(policy.log), Behavon.getSnapshot(policy.log));
  if (view === undefined) return null;
  // The buttons stay enabled. One whose rule is not in the machine now says so, and pressing it does nothing.
  const named = (rule: string, text: string) => (view.rules.includes(rule) ? text : `${text} (no rule)`);
  return (
    <section>
      <p>Order status: <output>{statuses[view.status] ?? view.status}</output></p>
      <p>Machine state: <code data-term>{view.term}</code></p>
      <p>Rules now: <code data-rules>{view.rules.join(", ")}</code></p>
      <fieldset>
        <legend>Order</legend>
        <button type="button" onClick={() => order.pay()}>{named("pay", "Pay")}</button>
        <button type="button" onClick={() => order.ship()}>{named("ship", "Ship")}</button>
        <button type="button" onClick={() => order.refund()}>{named("refund", "Refund")}</button>
      </fieldset>
      <fieldset>
        <legend>Policy</legend>
        <button type="button" onClick={() => policy.allowRefund()}>Allow refund</button>
        <button type="button" onClick={() => policy.holdShipping()}>Hold shipping</button>
      </fieldset>
      <h3>Order history</h3>
      <ul data-history>{view.history.map((line, index) => <li key={index}>{line}</li>)}</ul>
      <h3>What the policy did</h3>
      <ul data-policy>{(log ?? []).map((line, index) => <li key={index}>{line}</li>)}</ul>
    </section>
  );
}
