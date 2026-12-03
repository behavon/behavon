// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { createBank } from "./bank";
import { BankView } from "./bank-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("BankView", () => {
  it("transfers, shows the balances and the record, and shows a refused transfer until the next one succeeds", async () => {
    const { bank, accounts, dispose } = createBank({
      accounts: { kim: { name: "김", balance: 5_000 }, lee: { name: "이", balance: 0 }, bank: { name: "수수료", balance: 0 } },
      feeAccount: "bank",
      fee: 100,
    });
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(<BankView bank={bank} accounts={accounts} />);
      await settle();
    });

    const run = async (action: () => void) => {
      await act(async () => {
        action();
        await settle();
      });
    };
    const field = () => container.querySelector("input[aria-label='금액']") as HTMLInputElement;
    const setAmount = (value: string) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field(), value);
      field().dispatchEvent(new Event("input", { bubbles: true }));
    };
    const submit = () => (container.querySelector("button[type='submit']") as HTMLButtonElement).click();
    const balances = () => [...container.querySelectorAll("ul[aria-label='계좌'] li")].map((item) => item.textContent);
    const log = () => [...container.querySelectorAll("ol li")].map((item) => item.textContent);
    const alert = () => container.querySelector("[role='alert']")?.textContent;

    // The amount starts at a value that can be sent, and the accounts are picked by name.
    expect(field().value).toBe("1000");
    expect([...container.querySelectorAll("select[aria-label='보내는 계좌'] option")].map((item) => item.textContent))
      .toEqual(["김", "이", "수수료"]);

    await run(() => setAmount("2000"));
    await run(submit);
    expect(balances()).toEqual(["김: 2900원", "이: 2000원", "수수료: 100원"]);
    expect(log()).toEqual(["김 → 이 2000원 (수수료 100원)"]);

    await run(() => setAmount("3000"));
    await run(submit);
    expect(balances()).toEqual(["김: 2900원", "이: 2000원", "수수료: 100원"]);
    expect(alert()).toBe("이체 2 실패: 김 잔액 부족: 잔액 2900원, 출금 3100원");

    // The failure is about the latest attempt only: it goes away when the next transfer succeeds.
    await run(() => setAmount("1000"));
    await run(submit);
    expect(balances()).toEqual(["김: 1800원", "이: 3000원", "수수료: 200원"]);
    expect(alert()).toBeUndefined();
    expect(log()).toHaveLength(2);

    await act(async () => root.unmount());
    container.remove();
    dispose();
  });
});
