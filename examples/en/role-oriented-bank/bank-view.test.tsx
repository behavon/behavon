// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { Account, BankContext } from "./bank";
import { RoleBankView } from "./bank-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => Promise.resolve();

describe("RoleBankView", () => {
  it("binds savings, applies interest, and runs role-switched transfers with rollback on limit breach", async () => {
    const alice = Behavon.createModel(Account, { id: "A-1", owner: "Kim", initialBalance: 1_000 });
    const bob = Behavon.createModel(Account, { id: "B-1", owner: "Lee", initialBalance: 500 });
    const accounts = { "A-1": alice, "B-1": bob };
    const bank = Behavon.createModel(BankContext, { accounts });

    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => {
      root.render(<RoleBankView bank={bank} accounts={accounts} />);
      await settle();
    });

    const click = async (label: string) => {
      const btn = [...container.querySelectorAll("button")].find((b) => b.textContent === label);
      expect(btn, label).toBeDefined();
      await act(async () => {
        btn?.click();
        await settle();
      });
    };

    await click("Bind savings (10%)");
    await click("Apply interest");
    expect(container.querySelector("[data-account='A-1']")?.textContent).toBe("Kim (A-1): 1100 [savings]");

    await click("Run role transfer");
    expect(container.querySelector("[data-account='A-1']")?.textContent).toBe("Kim (A-1): 800 [savings]");
    expect(container.querySelector("[data-account='B-1']")?.textContent).toBe("Lee (B-1): 800");
    expect(container.querySelectorAll("[aria-label='Transfer history'] li")).toHaveLength(1);

    const limitInput = container.querySelector("input[aria-label='Limit']") as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(limitInput, "100");
      limitInput.dispatchEvent(new Event("input", { bubbles: true }));
      await settle();
    });
    await click("Run role transfer");
    expect(container.querySelector("[data-message]")?.textContent).toContain("transfer-failed:");
    expect(container.querySelector("[data-account='A-1']")?.textContent).toBe("Kim (A-1): 800 [savings]");
    expect(container.querySelectorAll("[aria-label='Transfer history'] li")).toHaveLength(1);

    const typeLimit = async (value: string) => {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(limitInput, value);
        limitInput.dispatchEvent(new Event("input", { bubbles: true }));
        await settle();
      });
    };
    // 0 and negative limits reach the Model, which refuses every transfer.
    for (const value of ["0", "-5"]) {
      await typeLimit(value);
      await click("Run role transfer");
      expect(container.querySelector("[data-message]")?.textContent, value).toContain(`daily limit ${value} exceeded`);
      expect(container.querySelector("[data-account='A-1']")?.textContent, value).toBe("Kim (A-1): 800 [savings]");
    }
    // A text that is not a number sends nothing.
    await typeLimit("abc");
    const before = container.querySelector("[data-message]")?.textContent;
    await click("Run role transfer");
    expect(container.querySelector("[data-message]")?.textContent).toBe(before);
    expect(container.querySelector("[data-account='A-1']")?.textContent).toBe("Kim (A-1): 800 [savings]");
    // A blank limit means no limit.
    await typeLimit("");
    await click("Run role transfer");
    expect(container.querySelector("[data-account='A-1']")?.textContent).toBe("Kim (A-1): 500 [savings]");
    expect(container.querySelectorAll("[aria-label='Transfer history'] li")).toHaveLength(2);

    await click("Unbind savings");
    expect(container.querySelector("[data-account='A-1']")?.textContent).toBe("Kim (A-1): 500");

    await act(async () => root.unmount());
    bank.dispose();
    bob.dispose();
    alice.dispose();
  });
});
