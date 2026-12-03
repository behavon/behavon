// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import Behavon from "behavon";
import { VendingMachine } from "./vending-machine";
import { VendingMachineView } from "./vending-machine-view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("VendingMachineView", () => {
  it("shows the coins, the stock, what came out, and why a drink cannot be bought", async () => {
    const vending = Behavon.createModel(VendingMachine, { cola: 2, water: 3 });
    const container = document.createElement("div");
    const root = createRoot(container);
    await act(async () => {
      root.render(<VendingMachineView vending={vending} />);
      await settle();
    });
    const coins = () => container.querySelector("output")?.textContent;
    const lines = () => [...container.querySelectorAll("p")].map((item) => item.textContent);
    const reasons = () => [...container.querySelectorAll("li")].map((item) => item.textContent);
    const click = async (label: string) => {
      const button = [...container.querySelectorAll("button")].find((item) => item.textContent === label);
      await act(async () => {
        button?.click();
        await settle();
      });
    };
    const cola = "콜라 (동전 2)";
    const coin = "동전 넣기";

    // One coin is not enough for a cola: nothing happens and the reason is listed.
    await click(coin);
    await click(cola);
    expect(coins()).toBe("1");
    expect(lines()[1]).toBe("재고: 콜라 2, 물 3");
    expect(reasons()).toEqual(["콜라: 동전이 1개 모자랍니다"]);

    await click(coin);
    expect(reasons()).toEqual([]);
    await click(cola);
    expect(coins()).toBe("0");
    expect(lines()[1]).toBe("재고: 콜라 1, 물 3");
    expect(lines()[2]).toBe("나온 음료: 콜라 1, 물 0");

    // The last cola: after it no cola can be bought, even with coins.
    await click(coin);
    await click(coin);
    await click(cola);
    await click(coin);
    await click(coin);
    await click(cola);
    expect(coins()).toBe("2");
    expect(lines()[2]).toBe("나온 음료: 콜라 2, 물 0");
    expect(reasons()).toEqual(["콜라: 재고가 없습니다"]);

    await click("반환");
    expect(coins()).toBe("0");
    expect(lines()[3]).toBe("돌려받은 동전: 2");
    await click("반환");
    expect(lines()[3]).toBe("돌려받은 동전: 2");

    await act(async () => root.unmount());
    vending.dispose();
  });
});
