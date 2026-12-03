import { useSyncExternalStore } from "react";
import Behavon, { type TypedModelRef } from "behavon";
import type { OrderPort } from "./order";
import type { PolicyPort } from "./policy";

const statuses: Readonly<Record<string, string>> = {
  pending: "결제 대기",
  paid: "결제됨",
  shipped: "배송됨",
  refunded: "환불됨",
};

export function OrderPanel({ order, policy }: {
  readonly order: TypedModelRef<OrderPort>;
  readonly policy: TypedModelRef<PolicyPort>;
}) {
  const view = useSyncExternalStore(Behavon.subscribe(order.view), Behavon.getSnapshot(order.view));
  const log = useSyncExternalStore(Behavon.subscribe(policy.log), Behavon.getSnapshot(policy.log));
  if (view === undefined) return null;
  // The buttons stay enabled. One whose rule is not in the machine now says so, and pressing it does nothing.
  const named = (rule: string, text: string) => (view.rules.includes(rule) ? text : `${text} (규칙 없음)`);
  return (
    <section>
      <p>주문 상태: <output>{statuses[view.status] ?? view.status}</output></p>
      <p>머신의 상태: <code data-term>{view.term}</code></p>
      <p>지금 있는 규칙: <code data-rules>{view.rules.join(", ")}</code></p>
      <fieldset>
        <legend>주문</legend>
        <button type="button" onClick={() => order.pay()}>{named("pay", "결제")}</button>
        <button type="button" onClick={() => order.ship()}>{named("ship", "배송")}</button>
        <button type="button" onClick={() => order.refund()}>{named("refund", "환불")}</button>
      </fieldset>
      <fieldset>
        <legend>정책</legend>
        <button type="button" onClick={() => policy.allowRefund()}>환불 허용</button>
        <button type="button" onClick={() => policy.holdShipping()}>배송 보류</button>
      </fieldset>
      <h3>주문 이력</h3>
      <ul data-history>{view.history.map((line, index) => <li key={index}>{line}</li>)}</ul>
      <h3>정책이 한 일</h3>
      <ul data-policy>{(log ?? []).map((line, index) => <li key={index}>{line}</li>)}</ul>
    </section>
  );
}
