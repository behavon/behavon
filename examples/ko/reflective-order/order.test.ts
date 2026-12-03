import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { Order } from "./order";
import { Policy } from "./policy";

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("reflective order", () => {
  it("runs the order and its policy without a screen", async () => {
    const order = Behavon.createModel(Order, { itemId: "book", quantity: 2 });
    const policy = Behavon.createModel(Policy, order);
    const view = Behavon.getSnapshot(order.view);
    const log = Behavon.getSnapshot(policy.log);
    await settle();
    expect(view()).toEqual({ status: "pending", term: "{pending, item(book, 2)}", rules: ["pay", "ship"], history: [] });

    order.ship();
    order.refund();
    await settle();
    expect(view()?.status).toBe("pending");

    order.pay();
    await settle();
    expect(view()?.status).toBe("paid");
    expect(view()?.history).toEqual(["pay: pending, item(book, 2)"]);

    // The order has no refund rule until the policy installs one.
    order.refund();
    await settle();
    expect(view()?.status).toBe("paid");
    policy.allowRefund();
    await settle();
    expect(view()?.rules).toEqual(["pay", "ship", "refund"]);
    expect(log()).toEqual(["allow-refund: ok()"]);
    order.refund();
    await settle();
    expect(view()?.status).toBe("refunded");
    expect(view()?.history).toEqual([
      "pay: pending, item(book, 2)",
      "rule-added: refund",
      "refund: paid, item(book, 2)",
    ]);

    policy.dispose();
    order.dispose();
  });

  it("removes a rule from a running order and installs a rule only once", async () => {
    const order = Behavon.createModel(Order, { itemId: "pen", quantity: 1 });
    const policy = Behavon.createModel(Policy, order);
    const view = Behavon.getSnapshot(order.view);
    const log = Behavon.getSnapshot(policy.log);

    order.pay();
    policy.holdShipping();
    policy.allowRefund();
    policy.allowRefund();
    await settle();
    expect(view()?.rules).toEqual(["pay", "refund"]);
    expect(log()).toEqual(["allow-refund: ok()", "hold-shipping: true"]);

    order.ship();
    await settle();
    expect(view()?.status).toBe("paid");

    policy.holdShipping();
    await settle();
    expect(log()).toEqual(["allow-refund: ok()", "hold-shipping: false", "hold-shipping: true"]);

    policy.dispose();
    // The order keeps running after the policy that referred to it is disposed.
    order.refund();
    await settle();
    expect(view()?.status).toBe("refunded");
    order.dispose();
  });
});
