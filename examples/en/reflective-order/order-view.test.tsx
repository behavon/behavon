// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { Order } from "./order";
import { OrderPanel } from "./order-view";
import { Policy } from "./policy";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function mount() {
  const order = Behavon.createModel(Order, { itemId: "book", quantity: 1 });
  const policy = Behavon.createModel(Policy, order);
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => {
    root.render(<OrderPanel order={order} policy={policy} />);
    await settle();
  });
  return {
    status: () => container.querySelector("output")?.textContent,
    text: (selector: string) => container.querySelector(selector)?.textContent,
    items: (selector: string) => [...container.querySelectorAll(`${selector} li`)].map((item) => item.textContent),
    labels: () => [...container.querySelectorAll("button")].map((item) => item.textContent),
    async click(label: string) {
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === label);
      expect(button, label).toBeDefined();
      await act(async () => {
        button?.click();
        await settle();
      });
    },
    async unmount() {
      await act(async () => root.unmount());
      policy.dispose();
      order.dispose();
    },
  };
}

describe("OrderPanel", () => {
  it("refunds only after the policy has added the refund rule", async () => {
    const screen = await mount();

    expect(screen.status()).toBe("Pending");
    expect(screen.text("[data-rules]")).toBe("pay, ship");
    await screen.click("Pay");
    expect(screen.status()).toBe("Paid");

    await screen.click("Refund (no rule)");
    expect(screen.status()).toBe("Paid");

    await screen.click("Allow refund");
    expect(screen.text("[data-rules]")).toBe("pay, ship, refund");
    expect(screen.items("[data-policy]")).toEqual(["allow-refund: ok()"]);
    // Allowing it again changes nothing.
    await screen.click("Allow refund");
    expect(screen.text("[data-rules]")).toBe("pay, ship, refund");

    await screen.click("Refund");
    expect(screen.status()).toBe("Refunded");
    expect(screen.text("[data-term]")).toBe("{refunded, item(book, 1)}");
    expect(screen.items("[data-history]")).toEqual([
      "pay: pending, item(book, 1)",
      "rule-added: refund",
      "refund: paid, item(book, 1)",
    ]);

    await screen.unmount();
  });

  it("cannot ship after the policy has removed the ship rule", async () => {
    const screen = await mount();

    await screen.click("Pay");
    await screen.click("Hold shipping");
    expect(screen.text("[data-rules]")).toBe("pay");
    expect(screen.labels()).toContain("Ship (no rule)");
    await screen.click("Ship (no rule)");
    expect(screen.status()).toBe("Paid");

    await screen.unmount();
  });
});
